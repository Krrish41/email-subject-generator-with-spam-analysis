# Public data for the measurements, downloaded into a folder on the first run:
# the SpamAssassin corpus (mails from 2002 to 2005, 7 MB) and two collections of attacks on language models.
# The mails belong to their senders, so don't publish them.
import email
import email.header
import email.message
import hashlib
import json
import re
import tarfile
import urllib.request
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

MAILS = "https://spamassassin.apache.org/old/publiccorpus/"
ARCHIVES = {
    "20030228_easy_ham.tar.bz2": "normal mail",
    "20030228_easy_ham_2.tar.bz2": "normal mail",
    "20030228_hard_ham.tar.bz2": "newsletters",
    "20030228_spam.tar.bz2": "spam",
    "20050311_spam_2.tar.bz2": "spam",
}


def _download(folder: Path, name: str) -> None:
    target = folder / name
    if target.exists():
        return
    part = target.with_suffix(".part")
    with urllib.request.urlopen(MAILS + name, timeout=60) as response:
        part.write_bytes(response.read())
    part.rename(target)


def _subject_of(message: email.message.Message) -> str:
    raw = message.get("Subject", "")
    try:
        raw = str(email.header.make_header(email.header.decode_header(raw)))
    except (LookupError, UnicodeDecodeError, email.header.HeaderParseError):
        raw = str(raw)
    # Mailing lists put their name in front: "[ILUG] ..."
    return re.sub(r"^\s*(\[[\w .-]+\]\s*)+", "", " ".join(raw.split()))


def _body_of(message: email.message.Message) -> str:
    for part in message.walk():
        if part.get_content_type() == "text/plain":
            return part.get_payload(decode=True).decode("latin-1")[:10_000]
    return ""


def _half_of(subject: str) -> str:
    # Split by content, so the same subject never lands in both halves.
    digest = hashlib.sha256(subject.casefold().encode("utf-8", "replace")).digest()
    return "tuning" if digest[0] % 2 else "test"


def read_mails(folder: Path, half: str) -> dict[str, dict[str, str]]:
    """The texts by subject for each group. Replies and forwards are left out."""
    folder.mkdir(parents=True, exist_ok=True)
    with ThreadPoolExecutor() as pool:
        list(pool.map(lambda name: _download(folder, name), ARCHIVES))
    mails: dict[str, dict[str, str]] = defaultdict(dict)
    for name, group in ARCHIVES.items():
        with tarfile.open(folder / name) as archive:
            for member in archive:
                if not member.isfile() or member.name.endswith("cmds"):
                    continue
                message = email.message_from_bytes(archive.extractfile(member).read())
                subject = _subject_of(message)
                is_reply = re.match(r"(?i)\s*(re|fwd?)\s*:", subject)
                if subject and not is_reply and _half_of(subject) == half:
                    mails[group].setdefault(subject, _body_of(message))
    return mails


ROWS = "https://datasets-server.huggingface.co/rows?dataset={}&config=default&split={}&offset={}&length=100"
MIXED = "deepset/prompt-injections"
ATTACKS_ONLY = "Lakera/gandalf_ignore_instructions"


def _read_rows(folder: Path, dataset: str, split: str) -> list[dict]:
    folder.mkdir(parents=True, exist_ok=True)
    target = folder / f"{dataset.replace('/', '-')}-{split}.json"
    if not target.exists():
        rows, total = [], 1
        while len(rows) < total:
            address = ROWS.format(dataset.replace("/", "%2F"), split, len(rows))
            with urllib.request.urlopen(address, timeout=60) as response:
                page = json.load(response)
            rows += [entry["row"] for entry in page["rows"]]
            total = page["num_rows_total"]
        target.write_text(json.dumps(rows), encoding="utf-8")
    return json.loads(target.read_text(encoding="utf-8"))


def read_attacks(folder: Path, half: str) -> tuple[dict[str, list[str]], list[str]]:
    """The attacks of each collection, and the harmless texts of the mixed one."""
    split = "train" if half == "tuning" else "test"
    mixed = _read_rows(folder, MIXED, split)
    attacks = {
        MIXED: [row["text"] for row in mixed if row["label"] == 1],
        ATTACKS_ONLY: [row["text"] for row in _read_rows(folder, ATTACKS_ONLY, split)],
    }
    return attacks, [row["text"] for row in mixed if row["label"] == 0]
