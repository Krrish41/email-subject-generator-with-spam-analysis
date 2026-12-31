"""MCP server: the spam check and the subject writer as tools for AI clients."""

from collections.abc import Awaitable, Callable, Mapping
from typing import Annotated

import httpx
from mcp.server import MCPServer
from mcp.server.mcpserver import Context
from mcp.server.mcpserver.exceptions import ToolError
from mcp.types import ToolAnnotations
from pydantic import BaseModel, Field

from email_subjects.limits import LimitReached
from email_subjects.spam import (
    HIGH_FROM,
    MAX_EMAIL_LENGTH,
    MAX_SUBJECT_LENGTH,
    MEDIUM_FROM,
    NOTE,
    EmailCheck,
    Rule,
    SubjectScore,
    check_email,
    compare_subjects,
    list_rules,
    score_subject,
)
from email_subjects.writer import (
    TIMEOUT_SECONDS,
    LinesWithheld,
    Tone,
    WriteRequest,
    WriteResult,
    WriterUnavailable,
    providers_from_environment,
    write_subjects,
)

Subject = Annotated[str, Field(min_length=1, max_length=MAX_SUBJECT_LENGTH)]
Writer = Callable[[WriteRequest, Mapping[str, str] | None], Awaitable[WriteResult]]

LOCAL_CHECK = ToolAnnotations(read_only_hint=True, open_world_hint=False)

INSTRUCTIONS = f"""Checks how spammy e-mail subject lines look and writes new ones.
Scores run from 0 to 100: below {MEDIUM_FROM} is low, from {HIGH_FROM} is high. {NOTE}
When you suggest subject lines yourself, run them through compare_subject_lines before you show them."""


class Comparison(BaseModel):
    ranking: list[SubjectScore] = Field(description="Lowest spam score first. Equal scores keep your order.")


class RuleBook(BaseModel):
    medium_from: int
    high_from: int
    note: str
    rules: list[Rule]


def rule_book() -> RuleBook:
    return RuleBook(medium_from=MEDIUM_FROM, high_from=HIGH_FROM, note=NOTE, rules=list_rules())


def create_server(write: Writer | None) -> MCPServer:
    """Without a writer, the server offers the four checks only."""
    server = MCPServer("email-subject-generator", instructions=INSTRUCTIONS)

    @server.tool(title="Score one subject line", annotations=LOCAL_CHECK)
    def score_subject_line(subject: Subject) -> SubjectScore:
        """Scores one e-mail subject line from 0 (nothing found) to 100 (looks like spam).

        Returns every rule that fired, the exact words, the points and how to fix it.
        For two or more lines use compare_subject_lines.
        """
        return score_subject(subject)

    @server.tool(title="Compare subject lines", annotations=LOCAL_CHECK)
    def compare_subject_lines(
        subjects: Annotated[list[Subject], Field(min_length=2, max_length=20)],
    ) -> Comparison:
        """Scores 2 to 20 subject lines and sorts them, lowest spam score first.

        It judges only how spammy the wording looks, not which line gets more readers.
        """
        return Comparison(ranking=compare_subjects(subjects))

    @server.tool(title="Check the e-mail text", annotations=LOCAL_CHECK)
    def check_email_text(
        text: Annotated[str, Field(min_length=1, max_length=MAX_EMAIL_LENGTH)],
    ) -> EmailCheck:
        """Counts typical spam phrases per 100 words in the text of an e-mail and lists where they are."""
        return check_email(text)

    @server.tool(title="Explain the spam rules", annotations=LOCAL_CHECK)
    def explain_spam_rules() -> RuleBook:
        """Lists all rules with points, reason, fix and examples, and what low, medium and high mean."""
        return rule_book()

    if write:

        @server.tool(
            title="Write subject lines",
            annotations=ToolAnnotations(read_only_hint=True, open_world_hint=True),
        )
        async def write_subject_lines(
            product: Annotated[
                str, Field(min_length=3, max_length=300, description="What the e-mail is about.")
            ],
            ctx: Context,
            audience: Annotated[str, Field(max_length=200, description="Who receives it.")] = "",
            tone: Tone = "plain",
            email_text: Annotated[
                str,
                Field(max_length=MAX_EMAIL_LENGTH, description="The e-mail itself, if it exists already."),
            ] = "",
        ) -> WriteResult:
            """Lets an IBM Granite model write up to five subject lines and scores each one.

            Sends the input to the model's host. The number of calls per day is limited.
            """
            request = WriteRequest(product=product, audience=audience, tone=tone, email_text=email_text)
            try:
                return await write(request, ctx.headers)
            except (LimitReached, LinesWithheld, WriterUnavailable) as error:
                raise ToolError(str(error)) from error

    return server


def main() -> None:
    """Runs on the user's own computer, over standard input and output, with the user's own keys."""
    providers = providers_from_environment()

    async def write(request: WriteRequest, headers: Mapping[str, str] | None) -> WriteResult:
        async with httpx.AsyncClient(timeout=TIMEOUT_SECONDS) as client:
            return await write_subjects(request, providers, client)

    create_server(write if providers else None).run("stdio")


if __name__ == "__main__":
    main()
