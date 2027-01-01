# Lets the model write the example that the page shows before a visitor asks for lines.
# uv run python scripts/write_example.py [URL]
# Sends the two grey example texts of the form, once, and stores the whole answer with its date.
import datetime
import json
import re
import sys
from pathlib import Path

import httpx

PUBLIC = Path(__file__).parents[1] / "public"

url = sys.argv[1] if len(sys.argv) > 1 else "https://email-subject-check.vercel.app"
page = (PUBLIC / "index.html").read_text(encoding="utf-8")
request = {
    field: re.search(rf'name="{field}"[^>]* placeholder="([^"]+)"', page)[1]
    for field in ("product", "audience")
}
request["tone"] = "plain"

response = httpx.post(f"{url}/api/write", json=request, timeout=150)
if response.status_code != 200:
    sys.exit(f"HTTP {response.status_code}: {response.text[:200]}")
result = response.json()
example = {"written_on": datetime.date.today().isoformat(), "request": request, "result": result}
(PUBLIC / "example-lines.json").write_text(
    json.dumps(example, indent=2, ensure_ascii=False) + "\n", encoding="utf-8", newline="\n"
)
for line in result["subjects"]:
    print(f"{line['score']:3}  {line['subject']}")
print(f"{result['model']} on {result['provider']}, {result['seconds']} seconds")
