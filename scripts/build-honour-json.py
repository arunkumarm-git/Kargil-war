"""Parse soldiers.txt (National War Memorial Roll of Honour — Operation Vijay 1999)
into clean JSON at assets/data/operation-vijay-honour.json for the credits screen.
Run: python scripts/build-honour-json.py
"""
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "soldiers.txt"
OUT = ROOT / "assets" / "data" / "operation-vijay-honour.json"


def main():
    txt = SRC.read_text(encoding="utf-8-sig")
    raw_lines = [ln.strip() for ln in txt.splitlines() if ln.strip()]

    # Filter out repeated PDF/web copy-paste page headers
    body = [
        ln for ln in raw_lines
        if ln != "Roll of Honour" and not ln.startswith("Sr. No\t")
    ]

    if len(body) % 9 != 0:
        raise SystemExit(f"Expected multiple of 9 lines after removing headers, got {len(body)}")

    entries = []
    for i in range(0, len(body), 9):
        sr_s, name, op, unit, svc, wall, row, col, year = body[i : i + 9]
        if not re.fullmatch(r"\d+", sr_s):
            raise SystemExit(f"Bad serial at {i}: {sr_s!r}")
        if not re.fullmatch(r"\d{4}", year):
            raise SystemExit(f"Bad year at sr {sr_s}: {year!r}")
        if op.strip().upper() != "OPERATION VIJAY":
            continue
        entries.append({
            "sr": int(sr_s),
            "name": re.sub(r"\s+", " ", name).strip(),
            "unit": re.sub(r"\s+", " ", unit).strip(),
            "serviceNo": re.sub(r"\s+", " ", svc).strip(),
            "wall": re.sub(r"\s+", " ", wall).strip(),
            "row": re.sub(r"\s+", " ", row).strip(),
            "col": re.sub(r"\s+", " ", col).strip(),
            "year": year.strip(),
        })

    # Verify strict serial continuity
    srs = [e["sr"] for e in entries]
    assert len(entries) == len(set(srs)) == 674, f"Unexpected count: {len(entries)}"
    assert min(srs) == 1 and max(srs) == 674

    payload = {
        "operation": "OPERATION VIJAY",
        "year": "1999",
        "sourceName": "National War Memorial, Government of India",
        "sourceUrl": "https://nationalwarmemorial.gov.in/",
        "count": len(entries),
        "entries": entries,
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"WROTE {OUT} — {len(entries)} Operation Vijay bravehearts ({OUT.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
