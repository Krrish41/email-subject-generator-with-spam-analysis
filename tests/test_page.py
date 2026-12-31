"""The website may only say what the measurement has written into public/scale/mails.json."""

import json
import re
from pathlib import Path

PUBLIC = Path(__file__).parents[1] / "public"


def test_numbers_on_the_page_are_the_measured_ones():
    page = (PUBLIC / "index.html").read_text(encoding="utf-8")
    mails = json.loads((PUBLIC / "scale" / "mails.json").read_text(encoding="utf-8"))
    groups = re.findall(r"<h3>(\d+) .*?<p>([\d.]+)% fall</p>\s*<canvas data-mails=\"(.*?)\"", page, re.DOTALL)

    assert {name for _, _, name in groups} == set(mails)
    for count, share, name in groups:
        assert int(count) == len(mails[name])
        assert share == f"{100 * mails[name].count('1') / len(mails[name]):.1f}"
    assert f"{sum(map(len, mails.values())):,} in all" in page
