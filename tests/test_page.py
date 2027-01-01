"""The pages say what the measurement has written, and what the README says."""

import html
import json
import re
from pathlib import Path

from email_subjects.spam import score_subject

ROOT = Path(__file__).parents[1]
PUBLIC = ROOT / "public"


def test_numbers_on_the_page_are_the_measured_ones():
    page = (PUBLIC / "index.html").read_text(encoding="utf-8")
    mails = json.loads((PUBLIC / "scale" / "mails.json").read_text(encoding="utf-8"))
    groups = re.findall(r"<h3>(\d+) .*?<p>([\d.]+)% fall</p>\s*<canvas data-mails=\"(.*?)\"", page, re.DOTALL)

    assert {name for _, _, name in groups} == set(mails)
    for count, share, name in groups:
        assert int(count) == len(mails[name])
        assert share == f"{100 * mails[name].count('1') / len(mails[name]):.1f}"
    assert f"{sum(map(len, mails.values())):,} in all" in page


def test_example_lines_belong_to_the_texts_in_the_form_and_to_the_rules_of_today():
    page = (PUBLIC / "index.html").read_text(encoding="utf-8")
    example = json.loads((PUBLIC / "example-lines.json").read_text(encoding="utf-8"))

    assert f'placeholder="{example["request"]["product"]}"' in page
    assert f'placeholder="{example["request"]["audience"]}"' in page
    subjects = example["result"]["subjects"]
    assert len(subjects) == 5
    assert [score_subject(line["subject"]).model_dump() for line in subjects] == subjects


def test_readme_and_connect_page_give_the_same_commands_and_settings():
    readme = (ROOT / "README.md").read_text(encoding="utf-8")
    readme = readme[readme.index("## Use it in your AI app") : readme.index("### The tools")]
    page = (PUBLIC / "connect.html").read_text(encoding="utf-8")

    in_readme = re.findall(r"```(?:bash|json)\n(.*?)\n```", readme, re.DOTALL)
    on_page = [html.unescape(block) for block in re.findall(r"<pre><code.*?>(.*?)</code>", page, re.DOTALL)]

    assert in_readme == on_page
    assert [list(json.loads(block)) for block in in_readme if block.startswith("{")] == [["mcpServers"]]
