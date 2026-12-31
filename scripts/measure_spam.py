# Measures the spam rules on the SpamAssassin public corpus (mails from 2002 to 2005).
# uv run python scripts/measure_spam.py FOLDER [--half tuning|test] [--rules] [--misses]
# Downloads five archives (7 MB) into FOLDER on the first run.
# The mails belong to their senders, so don't publish them.
import argparse
import email
import email.header
import email.message
import hashlib
import re
import tarfile
import urllib.request
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from email_subjects.spam import check_email, score_subject

SOURCE = "https://spamassassin.apache.org/old/publiccorpus/"
ARCHIVES = {
    "20030228_easy_ham.tar.bz2": "normal mail",
    "20030228_easy_ham_2.tar.bz2": "normal mail",
    "20030228_hard_ham.tar.bz2": "newsletters",
    "20030228_spam.tar.bz2": "spam",
    "20050311_spam_2.tar.bz2": "spam",
}


def download(folder: Path, name: str) -> None:
    target = folder / name
    if target.exists():
        return
    part = target.with_suffix(".part")
    with urllib.request.urlopen(SOURCE + name, timeout=60) as response:
        part.write_bytes(response.read())
    part.rename(target)


def subject_of(message: email.message.Message) -> str:
    raw = message.get("Subject", "")
    try:
        raw = str(email.header.make_header(email.header.decode_header(raw)))
    except (LookupError, UnicodeDecodeError, email.header.HeaderParseError):
        raw = str(raw)
    # Mailing lists put their name in front: "[ILUG] ..."
    return re.sub(r"^\s*(\[[\w .-]+\]\s*)+", "", " ".join(raw.split()))


def body_of(message: email.message.Message) -> str:
    for part in message.walk():
        if part.get_content_type() == "text/plain":
            return part.get_payload(decode=True).decode("latin-1")[:10_000]
    return ""


def half_of(subject: str) -> str:
    # Split by content, so the same subject never lands in both halves.
    digest = hashlib.sha256(subject.casefold().encode("utf-8", "replace")).digest()
    return "tuning" if digest[0] % 2 else "test"


def read(folder: Path, half: str) -> dict[str, dict[str, str]]:
    mails: dict[str, dict[str, str]] = defaultdict(dict)
    for name, group in ARCHIVES.items():
        with tarfile.open(folder / name) as archive:
            for member in archive:
                if not member.isfile() or member.name.endswith("cmds"):
                    continue
                message = email.message_from_bytes(archive.extractfile(member).read())
                subject = subject_of(message)
                is_reply = re.match(r"(?i)\s*(re|fwd?)\s*:", subject)
                if subject and not is_reply and half_of(subject) == half:
                    mails[group].setdefault(subject, body_of(message))
    return mails


def share(count: int, total: int) -> str:
    return f"{100 * count / total:5.1f}% ({count} of {total})"


parser = argparse.ArgumentParser(description="Measure the spam rules on public mails.")
parser.add_argument("folder", type=Path)
parser.add_argument("--half", choices=["tuning", "test"], default="test")
parser.add_argument("--rules", action="store_true", help="show how often each rule fires")
parser.add_argument("--misses", action="store_true", help="list wrongly judged subjects")
args = parser.parse_args()
if args.misses and args.half == "test":
    parser.error("--misses works only with --half tuning, so that nobody adjusts the rules to the test half")

args.folder.mkdir(parents=True, exist_ok=True)
with ThreadPoolExecutor() as pool:
    list(pool.map(lambda name: download(args.folder, name), ARCHIVES))
mails = read(args.folder, args.half)

print(f"Half: {args.half}. Different subjects, replies and forwards left out.\n")
for group, by_subject in mails.items():
    scores = [score_subject(s) for s in by_subject]
    bodies = [check_email(b) for b in by_subject.values() if len(b.split()) >= 20]
    print(group)
    print("  subject medium or high ", share(sum(s.risk != "low" for s in scores), len(scores)))
    print("  subject high           ", share(sum(s.risk == "high" for s in scores), len(scores)))
    print("  text medium or high    ", share(sum(b.risk != "low" for b in bodies), len(bodies)))
    print("  text high              ", share(sum(b.risk == "high" for b in bodies), len(bodies)))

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
