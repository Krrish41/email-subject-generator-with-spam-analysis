FROM python:3.15-slim

COPY --from=ghcr.io/astral-sh/uv:0.14.0 /uv /usr/local/bin/uv
ENV UV_LINK_MODE=copy UV_COMPILE_BYTECODE=1

WORKDIR /app
COPY pyproject.toml uv.lock README.md LICENSE ./
RUN uv sync --frozen --no-dev --no-install-project

COPY src src
COPY public public
RUN uv sync --frozen --no-dev

USER nobody
EXPOSE 8000
CMD [".venv/bin/uvicorn", "email_subjects.api:app", "--host", "0.0.0.0", "--port", "8000"]
