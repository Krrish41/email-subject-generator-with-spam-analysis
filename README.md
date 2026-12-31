# Email subject generator with spam analysis

A website, an API and an MCP server that score how spammy an e-mail subject line looks and let an IBM Granite model write better ones. It is for people who send newsletters or shop mails without a copywriter. It started as the final project of a course on IBM watsonx.

**Live:** https://email-subject-check.vercel.app

![The page marks four spam phrases in a subject line and lists the points, the reason and a fix for each](docs/screenshot.png)

## What it does

- Scores a subject line from 0 to 100 while you type, and marks the words that cost points.
- Gives the reason and a fix for each of its 17 scoring rules, such as time pressure, prizes, capitals or disguised words like `v1agra`.
- Adds three hints that cost no points: over 60 characters, a placeholder nobody filled in, a fake `Re:`.
- Counts spam phrases per 100 words in the text of the e-mail.
- Writes up to five subject lines with IBM Granite from product, audience, tone and, if you have it, the e-mail text. The text check runs while the model is working. This part needs a model (see [Settings](#settings)). Without one the page says so, and everything else works.
- Scores every written line and puts the lowest score first.
- Offers the same functions as tools for Claude, Claude Code, Cursor and VS Code.

The spam check uses rules only. It needs no key and no model, and the same line always gets the same score.

## Use it in your AI app

Address of the MCP server (Streamable HTTP, no login): `https://email-subject-check.vercel.app/mcp`

For Claude Code:

```bash
claude mcp add --transport http email-subjects https://email-subject-check.vercel.app/mcp
```

To run the check on your own computer, with [uv](https://docs.astral.sh/uv/) and Git installed:

```bash
claude mcp add email-subjects -- uvx --from git+https://github.com/Krrish41/email-subject-generator-with-spam-analysis email-subject-mcp
```

The [connection page](https://email-subject-check.vercel.app/connect.html) has the steps for Claude, Cursor and VS Code. The tools are `score_subject_line`, `compare_subject_lines`, `check_email_text`, `explain_spam_rules` and, if a model is set up, `write_subject_lines`.

## How good is the spam check?

Measured on 31 December 2026 with subject lines from the [SpamAssassin public corpus](https://spamassassin.apache.org/old/publiccorpus/). One half of the subjects was used to set the points. The numbers come from the other half.

| Group | Different subjects | Medium or high | High |
| :--- | ---: | ---: | ---: |
| Spam | 790 | 47.2% | 23.8% |
| Newsletters and other mass mail | 111 | 8.1% | 0.9% |
| Normal mail | 773 | 1.7% | 0.5% |

So it finds about half of the spam. The mails are from 2002 to 2005 and in English, replies and forwards were left out, and there are no emoji in them. Repeat it with:

```bash
uv run python scripts/measure_spam.py corpus
```

It is a rule of thumb about wording. Gmail and Outlook also judge the sender, the links and the reactions of readers, and they don't publish their rules.

## Run it

You need Python 3.12 or newer and [uv](https://docs.astral.sh/uv/).

```bash
uv sync
uv run uvicorn email_subjects.api:app
```

Open http://localhost:8000. Or with Docker:

```bash
docker build -t email-subjects .
docker run -p 8000:8000 --env-file .env email-subjects
```

## Settings

Copy `.env.example` to `.env`. Every value is optional. The first model that answers is used:

| Model | Variables | Costs |
| :--- | :--- | :--- |
| Any Granite in [Ollama](https://ollama.com), `granite3.3:8b` by default | `OLLAMA_URL` | Runs on your computer |
| `granite-4-h-small` on IBM watsonx.ai | `IBM_API_KEY`, `IBM_PROJECT_ID` | 300,000 tokens a month are free |
| `granite-4.0-h-micro` on Cloudflare Workers AI | `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` | 10,000 neurons a day are free |

IBM no longer hosts Granite 3.2 and 3.3 on watsonx.ai, which the first versions of this project used. The settings stayed the same: greedy decoding and a repetition penalty of 1.1.

Start the server with `uv run --env-file .env uvicorn email_subjects.api:app`, because it does not read `.env` by itself.

## API

All answers are JSON. The full description is at `/api/openapi.json`.

```bash
curl -H "Content-Type: application/json" -d '{"subject":"Hurry, new shoes"}' https://email-subject-check.vercel.app/api/score
```

| Path | Input |
| :--- | :--- |
| `POST /api/score` | `subject`, up to 300 characters |
| `POST /api/compare` | `subjects`, 2 to 20 lines |
| `POST /api/check-email` | `text`, up to 10,000 characters |
| `POST /api/write` | `product`, and optionally `audience`, `tone`, `email_text` |
| `GET /api/rules` | |
| `GET /api/status` | |

`/api/write` allows 10 requests a day per visitor and 300 in total. The counter keeps a keyed hash of the address for one day, never the address. Subjects and texts are not stored.

## Tests

```bash
uv run ruff check .
uv run pytest
uv run --group browser pytest tests/browser
```

The browser tests use an installed Edge, or Chrome with `BROWSER_CHANNEL=chrome`.

## Known limits

- The rules are English. Other languages get points only for capitals, marks, amounts and disguised words.
- A small model can still write a line that doesn't fit or adds a detail you never gave. Read the lines before you send them.

[MIT license](LICENSE)
