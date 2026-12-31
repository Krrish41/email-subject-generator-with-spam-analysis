"""Web server: the JSON API under /api, the MCP server at /mcp and, outside Vercel, the website."""

import logging
import os
from collections.abc import AsyncIterator, Mapping
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Annotated

import httpx
from fastapi import FastAPI, Request
from fastapi.responses import HTMLResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from mcp.server.transport_security import TransportSecuritySettings
from pydantic import BaseModel, Field
from starlette.exceptions import HTTPException

from email_subjects.limits import LimitReached, limit_from_environment
from email_subjects.mcp_server import Comparison, RuleBook, Subject, create_server, rule_book
from email_subjects.spam import (
    MAX_EMAIL_LENGTH,
    EmailCheck,
    SubjectScore,
    check_email,
    compare_subjects,
    score_subject,
)
from email_subjects.writer import (
    TIMEOUT_SECONDS,
    LinesWithheld,
    WriteRequest,
    WriteResult,
    WriterUnavailable,
    providers_from_environment,
    write_subjects,
)

log = logging.getLogger(__name__)

ON_VERCEL = os.environ.get("VERCEL") == "1"
MAX_BODY_BYTES = 64 * 1024
WEBSITE = Path(__file__).parents[2] / "public"
NOT_FOUND_PAGE = Path(__file__).with_name("404.html").read_text(encoding="utf-8")

providers = providers_from_environment()
limit = limit_from_environment()


class SubjectInput(BaseModel):
    subject: Subject


class SubjectsInput(BaseModel):
    subjects: Annotated[list[Subject], Field(min_length=2, max_length=20)]


class EmailInput(BaseModel):
    text: Annotated[str, Field(min_length=1, max_length=MAX_EMAIL_LENGTH)]


class Status(BaseModel):
    writer_available: bool
    models: list[str]


def _address(headers: Mapping[str, str], fallback: str) -> str:
    # Vercel sets this header itself, so a visitor can't fake it. Anywhere else a visitor could.
    return headers.get("x-real-ip", fallback) if ON_VERCEL else fallback


async def _write(request: WriteRequest, address: str, by_mcp: bool = False) -> WriteResult:
    if not providers:
        raise WriterUnavailable("No Granite model is set up on this server. The spam check still works.")
    try:
        await limit.use(address, by_mcp)
    except httpx.HTTPError as error:
        log.error("The counter for the daily limit failed: %s", type(error).__name__)
        raise WriterUnavailable(
            "The daily limit can't be checked right now. The spam check still works."
        ) from error
    async with httpx.AsyncClient(timeout=TIMEOUT_SECONDS) as client:
        return await write_subjects(request, providers, client)


async def _write_for_mcp(request: WriteRequest, headers: Mapping[str, str] | None) -> WriteResult:
    return await _write(request, _address(headers or {}, "local"), by_mcp=True)


def _allowed_hosts() -> list[str]:
    names = [
        os.environ.get(name) for name in ("VERCEL_PROJECT_PRODUCTION_URL", "VERCEL_URL", "VERCEL_BRANCH_URL")
    ]
    names += os.environ.get("ALLOWED_HOSTS", "").split(",")
    return [name.strip() for name in names if name and name.strip()] + ["localhost:*", "127.0.0.1:*"]


hosts = _allowed_hosts()
mcp_server = create_server(_write_for_mcp if providers else None)
mcp_app = mcp_server.streamable_http_app(
    stateless_http=True,
    json_response=True,
    max_request_body_size=MAX_BODY_BYTES,
    transport_security=TransportSecuritySettings(
        allowed_hosts=hosts,
        allowed_origins=[f"{scheme}://{host}" for host in hosts for scheme in ("https", "http")],
    ),
)


@asynccontextmanager
async def _lifespan(app: FastAPI) -> AsyncIterator[None]:
    async with mcp_server.session_manager.run():
        yield


app = FastAPI(
    title="E-mail subject generator",
    version="2.0.0",
    lifespan=_lifespan,
    docs_url=None,
    redoc_url=None,
    openapi_url="/api/openapi.json",
)


@app.middleware("http")
async def refuse_large_bodies(request: Request, call_next):
    length = request.headers.get("content-length", "0")
    if not length.isdigit() or int(length) > MAX_BODY_BYTES:
        return JSONResponse({"detail": "The request is larger than 64 KB."}, status_code=413)
    return await call_next(request)


@app.exception_handler(LimitReached)
async def limit_reached(request: Request, error: LimitReached) -> JSONResponse:
    return JSONResponse({"detail": str(error)}, status_code=429)


@app.exception_handler(LinesWithheld)
async def lines_withheld(request: Request, error: LinesWithheld) -> JSONResponse:
    return JSONResponse({"detail": str(error)}, status_code=422)


@app.exception_handler(WriterUnavailable)
async def writer_unavailable(request: Request, error: WriterUnavailable) -> JSONResponse:
    return JSONResponse({"detail": str(error)}, status_code=503)


# Vercel sends every address that is not in public/ to this app.
@app.exception_handler(404)
async def not_found(request: Request, error: HTTPException) -> Response:
    if request.url.path.startswith(("/api", "/mcp")):
        return JSONResponse({"detail": error.detail}, status_code=404)
    return HTMLResponse(NOT_FOUND_PAGE, status_code=404)


@app.get("/api/status")
def status() -> Status:
    return Status(writer_available=bool(providers), models=[p.model for p in providers])


@app.get("/api/rules")
def rules() -> RuleBook:
    return rule_book()


@app.post("/api/score")
def score(body: SubjectInput) -> SubjectScore:
    return score_subject(body.subject)


@app.post("/api/compare")
def compare(body: SubjectsInput) -> Comparison:
    return Comparison(ranking=compare_subjects(body.subjects))


@app.post("/api/check-email")
def check_text(body: EmailInput) -> EmailCheck:
    return check_email(body.text)


@app.post("/api/write")
async def write(body: WriteRequest, request: Request) -> WriteResult:
    return await _write(body, _address(request.headers, request.client.host if request.client else "local"))


# Added as a route and not mounted: a mount would redirect /mcp to /mcp/, which some clients don't follow.
app.router.routes.extend(mcp_app.routes)

# Vercel serves this folder itself.
if not ON_VERCEL and WEBSITE.is_dir():
    app.mount("/", StaticFiles(directory=WEBSITE, html=True))
