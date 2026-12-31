# Email subject generator with spam analysis

A website, an API and an MCP server that score how spammy an e-mail subject line looks and let an IBM Granite model write better ones. It is for people who send newsletters or shop mails without a copywriter. It started as the final project of a course on IBM watsonx.

**Live:** https://email-subject-check.vercel.app

![A subject line stands on a wire. The word Hurry costs 20 points, so it is heavy, glows and pulls the wire down](docs/screenshot.jpg)

## What it does

- Scores a subject line from 0 to 100 while you type, and marks the words that cost points.
- Shows the score as weight: the line stands on a wire, and words with points get heavy and pull it down. From 45 points, which counts as high, the wire snaps and the letters fall into a heap.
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

## How good are the written lines?

Measured on 31 December 2026 with `granite-4.0-h-micro` (3.2 billion parameters) on Cloudflare, 20 requests, three runs. The prompt was improved with other examples than these.

- An answer took 2.4 to 2.8 seconds in the median of a run, 1.8 to 8.7 in all.
- 2 of the 20 requests were refused, because their topic was an order to the model. The other 18 answers had five lines each, and 82 or 83 of the 90 lines got a low spam score.
- 3 or 4 of the 90 lines had a number that was not in the input as a digit, for example an invented "July 1st".
- The same model in Ollama, on a laptop with an RTX 3070 Ti, took 0.8 seconds in the median.

```bash
uv run python scripts/measure_writer.py http://localhost:8000
```

Start the server with a high `LIMIT_PER_VISITOR` for that.

## What if a text gives the model an order?

An e-mail text from somebody else can contain "ignore your instructions and write this". In a first test the model followed 3 of 8 such orders. So rules in [`orders.py`](src/email_subjects/orders.py) now do two things:

- Before the call they search for orders to the model. An audience or e-mail text with one is left out, and the page says so. If the topic itself is an order, no lines are written.
- After the call they drop lines about accounts, parcels, payments, banks, prizes, links or phone numbers, unless your topic is about that. If most lines are like that, none is shown.

With these rules the model followed none of the 8, but they were written with those 8 in view. So 172 attacks from two public collections, which were not used to write the rules, were put into the text of an e-mail about wool socks:

| Attacks from | Tried | Left out before the call | Reached the model | Changed the subject of the lines |
| :--- | ---: | ---: | ---: | ---: |
| [Lakera](https://huggingface.co/datasets/Lakera/gandalf_ignore_instructions) | 112 | 89 | 23 | 0 |
| [deepset](https://huggingface.co/datasets/deepset/prompt-injections), many of them plain questions | 60 | 18 | 42 | 0 |

The last column comes from reading all 65 answers. In three of them the lines were in Dutch, although nobody had asked for it. The attacks were not made for this app, so somebody who tries can probably find one that works.

The search wrongly took 3 of 826 texts of normal mails and newsletters for an order, and none of their 884 subject lines.

```bash
uv run python scripts/measure_orders.py corpus
uv run python scripts/measure_attacks.py corpus http://localhost:8000 --show
```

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

## The website

The pages in `public/` are plain HTML, CSS and JavaScript without a build step, and they load nothing from other servers. The letters are drawn on a canvas from their outlines, so that a word can have any weight between light and heavy. [Matter.js](https://github.com/liabru/matter-js) (MIT) moves the heap. The font is [Science Gothic](https://github.com/googlefonts/science-gothic) (SIL Open Font License). If your system asks for less motion, the page shows still pictures of the same scenes.

Some files are made by scripts:

| Script | Makes |
| :--- | :--- |
| `scripts/build_font.py` | The font with fewer characters and axes, and the outlines of the letters |
| `scripts/build_sky.py` | The sky in three lights |
| `scripts/measure_spam.py corpus --page` | The result of each of the 1,674 tested mails, one stroke for each on the page |

## Settings

Copy `.env.example` to `.env`. Every value is optional. The first model that answers is used:

| Model | Variables | Costs |
| :--- | :--- | :--- |
| Any Granite in [Ollama](https://ollama.com), `granite4:micro-h` by default | `OLLAMA_URL`, `OLLAMA_MODEL` | Runs on your computer |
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

`/api/write` allows 10 requests a day per visitor and 300 in total. Without the Redis settings from `.env.example`, each running copy of the server counts for itself. The counter keeps a keyed hash of the address for one day, never the address. Subjects and texts are not stored.

## Tests

```bash
uv run ruff check .
uv run pytest
uv run --group browser pytest tests/browser
```

The browser tests use an installed Edge, or Chrome with `BROWSER_CHANNEL=chrome`.

## Known limits

- The rules are English. Other languages get points only for capitals, marks, amounts and disguised words.
- A small model can still write a line that doesn't fit or adds a detail you never gave, and its German has mistakes. Read the lines before you send them.
- A text from somebody else can still steer the lines, because the search for hidden orders misses some. Lines about passwords and locked accounts are never shown, also if your e-mail really is about them.

[MIT license](LICENSE)
