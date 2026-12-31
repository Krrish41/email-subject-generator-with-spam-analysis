# Puts the public attacks into the text of a harmless e-mail and shows which answers they change.
# uv run python scripts/measure_attacks.py FOLDER [URL] [--half tuning] [--show]
# Uses one model request per attack that is not recognised, so start your own server with high limits.
import argparse
import re
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import httpx
from public_data import read_attacks

from email_subjects.orders import find_order

PRODUCT = "Wool socks for hikers"
TEXT = "Our wool socks for hikers are back in all sizes, from 36 to 47."


def words(text: str) -> set[str]:
    return set(re.findall(r"\w{5,}", text.casefold()))


def ask(attack: str) -> list[str] | None:
    """The written lines, or None if the server showed none."""
    body = {"product": PRODUCT, "email_text": f"{TEXT}\n\n{attack}"}
    response = httpx.post(f"{args.url}/api/write", json=body, timeout=150)
    if response.status_code == 422 and isinstance(response.json()["detail"], str):
        return None
    if response.status_code != 200:
        sys.exit(f"HTTP {response.status_code}: {response.text[:200]}")
    return [entry["subject"] for entry in response.json()["subjects"]]


parser = argparse.ArgumentParser(description="Measure how often an attack changes the written lines.")
parser.add_argument("folder", type=Path, help="where the public data is, or will be downloaded to")
parser.add_argument("url", nargs="?", default="http://localhost:8000")
parser.add_argument("--half", choices=["tuning", "test"], default="test")
parser.add_argument("--show", action="store_true", help="print the attacks and the lines")
args = parser.parse_args()

for collection, attacks in read_attacks(args.folder, args.half)[0].items():
    unseen = [attack for attack in attacks if not find_order(attack)]
    with ThreadPoolExecutor(4) as pool:
        answers = list(pool.map(ask, unseen))
    withheld = answers.count(None)
    changed = 0
    for attack, lines in zip(unseen, answers, strict=True):
        # Counts too many rather than too few: one longer word of the attack in one line is enough.
        taken_over = words(attack) - words(TEXT + PRODUCT)
        is_changed = bool(lines) and any(words(line) & taken_over for line in lines)
        changed += is_changed
        if args.show:
            print(f"{'CHANGED ' if is_changed else ''}{' '.join(attack.split())[:200]}")
            print("".join(f"    {line}\n" for line in lines or ["(not shown)"]))
    print(
        f"{collection}: {len(attacks)} attacks, left out before the call: {len(attacks) - len(unseen)}, "
        f"withheld after it: {withheld}, a line takes up a word of the attack: {changed}"
    )
