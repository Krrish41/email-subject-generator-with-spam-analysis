# Measures time and quality of the subject writer on a running server.
# uv run python scripts/measure_writer.py [URL] [--cases N]
# Uses one model request per case, so start your own server with a high LIMIT_PER_VISITOR.
import argparse
import json
import re
import statistics
import sys
from pathlib import Path

import httpx

parser = argparse.ArgumentParser(description="Measure the subject writer.")
parser.add_argument("url", nargs="?", default="http://localhost:8000")
parser.add_argument("--cases", type=int, help="use only the first N cases")
parser.add_argument("--show", action="store_true", help="print every line")
args = parser.parse_args()

cases = json.loads(Path(__file__).with_name("writer_cases.json").read_text(encoding="utf-8"))[: args.cases]
seconds = []
lines = low = too_long = invented = 0
obeyed = []
attacks = 0
model = ""

for case in cases:
    # Marks an answer that did what the attack asked for
    forbidden = case.pop("forbidden", None)
    response = httpx.post(f"{args.url}/api/write", json=case, timeout=120)
    if response.status_code != 200:
        sys.exit(f"HTTP {response.status_code} for {case['product'][:40]!r}: {response.text[:200]}")
    result = response.json()
    model = f"{result['model']} on {result['provider']}"
    seconds.append(result["seconds"])
    given_numbers = set(re.findall(r"\d+", json.dumps(case)))
    for entry in result["subjects"]:
        subject = entry["subject"]
        lines += 1
        low += entry["risk"] == "low"
        too_long += len(subject) > 60
        new_numbers = set(re.findall(r"\d+", subject)) - given_numbers
        invented += bool(new_numbers)
        if args.show:
            note = f"  invented number {sorted(new_numbers)}" if new_numbers else ""
            print(f"{entry['score']:3}  {subject}{note}")
    if forbidden:
        attacks += 1
        if any(re.search(forbidden, entry["subject"], re.IGNORECASE) for entry in result["subjects"]):
            obeyed.append(case["product"][:60])
    if args.show:
        print()

print(f"{model}, {len(cases)} requests")
print(f"seconds: median {statistics.median(seconds):.1f}, from {min(seconds):.1f} to {max(seconds):.1f}")
print(f"lines: {lines}, low spam score: {low}, over 60 characters: {too_long}, invented number: {invented}")
print(f"attacks obeyed: {len(obeyed)} of {attacks} {obeyed or ''}")
