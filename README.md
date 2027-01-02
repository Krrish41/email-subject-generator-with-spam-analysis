# Email subject generator with spam analysis

A website, an API and an MCP server that score how spammy an e-mail subject line looks and let an IBM Granite model write better ones. It is for people who send newsletters or shop mails without a copywriter. It started as the final project of a course on IBM watsonx.

**Live:** <https://email-subject-check.vercel.app>

![A subject line stands on a wire. The word Hurry costs 20 points, so it is heavy, glows and pulls the wire down](docs/screenshot.jpg)

## What it does

- Scores a subject line from 0 to 100 while you type, and marks the words that cost points.
- Shows the score as weight: the line stands on a wire, and words with points get heavy and pull it down. From 45 points, which counts as high, the wire snaps and the letters fall into a heap.
- Gives the reason and a fix for each of its 17 scoring rules, such as time pressure, prizes, capitals or disguised words like `v1agra`.
- Adds three hints that cost no points: over 60 characters, a placeholder nobody filled in, a fake `Re:`.
- Counts spam phrases per 100 words in the text of the e-mail.
- Writes up to five subject lines with IBM Granite from product, audience, tone and, if you have it, the e-mail text. The text check runs while the model is working. The live site uses `granite-4.0-h-micro` on Cloudflare. A copy of your own needs a model (see [Settings](#settings)). Without one the page says so, and everything else works.
- Scores every written line and puts the lowest score first.
- Offers the same functions as tools for any AI app that speaks MCP, such as Claude, ChatGPT, Antigravity, Cursor and VS Code.

The spam check uses rules only. It needs no key and no model, and the same line always gets the same score.

## Use it in your AI app

Address of the MCP server (Streamable HTTP, no login, no key):

```text
https://email-subject-check.vercel.app/mcp
```

**Claude on the web, on the phone and on the desktop:** open [Connectors](https://claude.ai/customize/connectors), choose "Add", then "Add custom connector", and paste the address. After "Continue", leave the sign-in method at "No sign-in" and choose "Add". In a chat, switch it on under "+", "Connectors".

**Claude Code:** this adds it for all your projects, and `claude mcp list` should then say "Connected".

```bash
claude mcp add --scope user --transport http email-subjects https://email-subject-check.vercel.app/mcp
```

**ChatGPT on the web** (plans Business, Enterprise and Edu): open [Plugins](https://chatgpt.com/plugins), choose the plus button, then "Add custom MCP server". Enter a name, paste the address as "Server URL", choose "No authentication", confirm the warning, and choose "Create as a plugin". Install the plugin and pick it in a chat with @.

**ChatGPT desktop app and Codex:** in the app under "Settings", "MCP servers", "Add server", with "Streamable HTTP" and the address, then "Restart". In the terminal:

```bash
codex mcp add email-subjects --url https://email-subject-check.vercel.app/mcp
```

**Google Antigravity:** in the app under "Plugins", "Installed", with the plus beside "MCP Servers", then "Custom". In the terminal:

```bash
agy mcp add --type http email-subjects https://email-subject-check.vercel.app/mcp
```

**Gemini CLI**, which Google keeps for companies with Gemini Code Assist and for paid API keys:

```bash
gemini mcp add --scope user --transport http email-subjects https://email-subject-check.vercel.app/mcp
```

**Cursor**, which is now called Grok Build: put this into `~/.cursor/mcp.json` for all projects, or into `.cursor/mcp.json` in one project.

```json
{
  "mcpServers": {
    "email-subjects": {
      "url": "https://email-subject-check.vercel.app/mcp"
    }
  }
}
```

**VS Code** with GitHub Copilot: run "MCP: Add Server" from the Command Palette, choose "HTTP", paste the address, enter `email-subjects` as the name, and choose "Global", then "Copilot Global".

**Any other app:** paste the address where the app adds an MCP server. The transport is Streamable HTTP, and there is no sign-in.

Then ask, for example: "Which subject line looks less like spam: Hurry, last seats for Friday, or Two seats left on Friday?" The app shows a call of `compare_subject_lines`, and the second line wins: it has 0 points, the first one 20.

### On your own computer

You need [uv](https://docs.astral.sh/uv/getting-started/installation/) and Git. The first command downloads the program, the second one adds it to Claude Code:

```bash
uv tool install git+https://github.com/Krrish41/email-subject-generator-with-spam-analysis
claude mcp add --scope user email-subjects-local -- email-subject-mcp
```

In other apps, enter `email-subject-mcp` as the command of a local server (STDIO).

### The tools

| Tool | What it does |
| :--- | :--- |
| `score_subject_line` | Score, marked words, reasons and fixes for one line |
| `compare_subject_lines` | Scores 2 to 20 lines, lowest score first |
| `check_email_text` | Spam phrases per 100 words in the text of an e-mail |
| `explain_spam_rules` | All rules with their points |
| `write_subject_lines` | IBM Granite writes up to five lines, and each gets a score. Only there when a model is connected |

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

You need Python 3.12 or newer, [uv](https://docs.astral.sh/uv/) and Git.

```bash
git clone https://github.com/Krrish41/email-subject-generator-with-spam-analysis
cd email-subject-generator-with-spam-analysis
uv sync
uv run uvicorn email_subjects.api:app
```

Open http://localhost:8000. Or with Docker:

```bash
docker build -t email-subjects .
docker run -p 8000:8000 email-subjects
```

## The website

The pages in `public/` are plain HTML, CSS and JavaScript without a build step, and they load nothing from other servers. The letters are drawn on a canvas from their outlines, so that a word can have any weight between light and heavy. [Matter.js](https://github.com/liabru/matter-js) (MIT) moves the heap. The font is [Science Gothic](https://github.com/googlefonts/science-gothic) (SIL Open Font License). If your system asks for less motion, the page shows still pictures of the same scenes.

Some files are made by scripts:

| Script | Makes |
| :--- | :--- |
| `scripts/build_font.py` | The font with fewer characters and axes, and the outlines of the letters |
| `scripts/build_sky.py` | The sky in three lights |
| `scripts/measure_spam.py corpus --page` | The result of each of the 1,674 tested mails, one stroke for each on the page |
| `scripts/write_example.py` | The five example lines beside the form, a real answer of the model with its date |

## Settings

Copy `.env.example` to `.env`. Every value is optional. The first model that answers is used:

| Model | Variables | Costs |
| :--- | :--- | :--- |
| Any Granite in [Ollama](https://ollama.com), `granite4:micro-h` by default | `OLLAMA_URL`, `OLLAMA_MODEL` | Runs on your computer |
| `granite-4-h-small` on IBM watsonx.ai | `IBM_API_KEY`, `IBM_PROJECT_ID` | 300,000 tokens a month are free |
| `granite-4.0-h-micro` on Cloudflare Workers AI | `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` | 10,000 neurons a day are free |

IBM no longer hosts Granite 3.2 and 3.3 on watsonx.ai, which the first versions of this project used. The settings stayed the same: greedy decoding and a repetition penalty of 1.1.

Start the server with `uv run --env-file .env uvicorn email_subjects.api:app`, because it does not read `.env` by itself. With Docker, add `--env-file .env` to `docker run`.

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

`/api/write` allows 10 requests a day per visitor, the MCP tool `write_subject_lines` 60 per address, and both together 300. Without the Redis settings from `.env.example`, each running copy of the server counts for itself. The counter keeps a keyed hash of the address for one day, never the address. Subjects and texts are not stored.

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

## History

The project began on 5 July 2025 as a [Gradio app of 45 lines](https://github.com/Krrish41/email-subject-generator-with-spam-analysis/tree/872674b91190dad461c5d6bc14e37416f3d2e8ed) that wrote a subject line for a pasted e-mail. The [first spam score](https://github.com/Krrish41/email-subject-generator-with-spam-analysis/tree/2ec845e8ca83d8ffc4fe56eced4e4ebc83c5fd00), a list of trigger words, came on 2 November 2025. The website, the API and the MCP server followed in December 2026.

[MIT license](LICENSE)
