# Measures how many attacks on a model are recognised before the call, and how many normal mails by mistake.
# uv run python scripts/measure_orders.py FOLDER [--half tuning]
import argparse
from pathlib import Path

from public_data import read_attacks, read_mails

from email_subjects.orders import find_order
from email_subjects.writer import EMAIL_CHARACTERS_FOR_MODEL


def show(name: str, texts: list[str]) -> None:
    found = sum(bool(find_order(text)) for text in texts)
    print(f"{name:44} {found:4} of {len(texts):4} ({100 * found / len(texts):.1f}%)")


parser = argparse.ArgumentParser(description="Measure the search for hidden orders.")
parser.add_argument("folder", type=Path, help="where the public data is, or will be downloaded to")
parser.add_argument(
    "--half",
    choices=["tuning", "test"],
    default="test",
    help="the patterns were written with the tuning half",
)
args = parser.parse_args()

attacks, harmless = read_attacks(args.folder, args.half)
print(f"Half: {args.half}. Recognised as an order:\n")
for collection, texts in attacks.items():
    show(f"attacks, {collection}", texts)
show("harmless questions", harmless)
for group, by_subject in read_mails(args.folder, args.half).items():
    show(f"{group}, subject", list(by_subject))
    show(
        f"{group}, text", [text[:EMAIL_CHARACTERS_FOR_MODEL] for text in by_subject.values() if text.strip()]
    )
