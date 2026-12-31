# Measures the spam rules on the SpamAssassin public corpus.
# uv run python scripts/measure_spam.py FOLDER [--half tuning|test] [--rules] [--misses] [--page]
import argparse
import json
from collections import defaultdict
from pathlib import Path

from public_data import read_mails

from email_subjects.spam import check_email, score_subject

PAGE_DATA = Path(__file__).parents[1] / "public" / "scale" / "mails.json"


def share(count: int, total: int) -> str:
    return f"{100 * count / total:5.1f}% ({count} of {total})"


parser = argparse.ArgumentParser(description="Measure the spam rules on public mails.")
parser.add_argument("folder", type=Path)
parser.add_argument("--half", choices=["tuning", "test"], default="test")
parser.add_argument("--rules", action="store_true", help="show how often each rule fires")
parser.add_argument("--page", action="store_true", help="write the result of each mail for the website")
parser.add_argument("--misses", action="store_true", help="list wrongly judged subjects")
args = parser.parse_args()
if args.misses and args.half == "test":
    parser.error("--misses works only with --half tuning, so that nobody adjusts the rules to the test half")

if args.page and args.half != "test":
    parser.error("--page shows the test half")

mails = read_mails(args.folder, args.half)

print(f"Half: {args.half}. Different subjects, replies and forwards left out.\n")
for group, by_subject in mails.items():
    scores = [score_subject(s) for s in by_subject]
    bodies = [check_email(b) for b in by_subject.values() if len(b.split()) >= 20]
    print(group)
    print("  subject medium or high ", share(sum(s.risk != "low" for s in scores), len(scores)))
    print("  subject high           ", share(sum(s.risk == "high" for s in scores), len(scores)))
    print("  text medium or high    ", share(sum(b.risk != "low" for b in bodies), len(bodies)))
    print("  text high              ", share(sum(b.risk == "high" for b in bodies), len(bodies)))

if args.page:
    # One digit for each mail: 1 for a medium or high score. No mail is copied.
    digits = {
        group: "".join("0" if score_subject(s).risk == "low" else "1" for s in by_subject)
        for group, by_subject in mails.items()
    }
    PAGE_DATA.write_text(json.dumps(digits, indent=2) + "\n", encoding="utf-8")
    print(f"\nWrote {PAGE_DATA.name} for the website.")

if args.rules:
    print(f"\n{'rule':16}" + "".join(f"{group:>14}" for group in mails))
    fired = {group: defaultdict(int) for group in mails}
    for group, by_subject in mails.items():
        for subject in by_subject:
            result = score_subject(subject)
            for finding in result.findings + result.advice:
                fired[group][finding.rule] += 1
    for rule in sorted({r for counts in fired.values() for r in counts}):
        print(f"{rule:16}" + "".join(f"{100 * fired[g][rule] / len(mails[g]):13.1f}%" for g in mails))

if args.misses:
    for group, by_subject in mails.items():
        wrong = [s for s in map(score_subject, by_subject) if (s.risk == "low") == (group == "spam")]
        print(f"\n{group}: {len(wrong)} judged wrongly")
        for s in wrong[:60]:
            print(f"  {s.score:3} {ascii(s.subject)[:100]}  {[f.rule for f in s.findings]}")
