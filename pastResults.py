"""Fetch and validate historical EuroJackpot draw results.

Data source:
    https://www.eurojackpot.com/wlinfo/WL_InfoService (WestLotto / EuroJackpot).

Notice:
    Official lottery draw archives may be subject to operator Terms of Use and
    database rights. Verify applicable terms before redistributing fetched data
    or running automated bulk downloads.
"""

from __future__ import annotations

import argparse
import csv
import json
import os
import sys
import tempfile
import time
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

import requests
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry

FIRST_DRAW_DATE = date(2012, 3, 23)
ERA_2OF10_START = date(2014, 10, 10)
ERA_2OF12_START = date(2022, 3, 25)
TUESDAY_DRAWS_START = date(2022, 3, 29)

API_URL_TEMPLATE = (
    "https://www.eurojackpot.com/wlinfo/WL_InfoService"
    "?client=jsn&gruppe=ZahlenUndQuoten&ewGewsum=ja&historie=ja"
    "&spielart=EJ&adg=ja&lang=en&datum={draw_date}"
)
USER_AGENT = "lotto-numbers-dataset-updater/1.0 (+https://github.com/hambergjesse/lotto-numbers)"
DEFAULT_OUTPUT_CSV = Path("eurojackpot_data.csv")
DEFAULT_OUTPUT_JSON = Path("eurojackpot_data.json")


def helsinki_today() -> date:
    """Return current calendar date in Helsinki (EuroJackpot draw timezone)."""
    try:
        tz = ZoneInfo("Europe/Helsinki")
    except ZoneInfoNotFoundError:
        tz = timezone.utc
    return datetime.now(tz).date()


def expected_draw_dates(start_date: date, end_date: date) -> list[str]:
    """Generate expected EuroJackpot draw dates (Fri-only until 2022-03-29, Tue+Fri after)."""
    dates: list[str] = []
    current = max(start_date, FIRST_DRAW_DATE)
    while current <= end_date:
        weekday = current.weekday()  # Tue=1, Fri=4
        is_draw_day = weekday == 4 or (weekday == 1 and current >= TUESDAY_DRAWS_START)
        if is_draw_day:
            dates.append(current.isoformat())
        current += timedelta(days=1)
    return dates


def max_star_for_date(draw_date: date) -> int:
    if draw_date < ERA_2OF10_START:
        return 8
    if draw_date < ERA_2OF12_START:
        return 10
    return 12


def validate_draw(record: dict[str, Any]) -> dict[str, Any]:
    """Validate draw schema, uniqueness, ordering, and era bounds."""
    draw_date_str = str(record["date"])
    draw_date = date.fromisoformat(draw_date_str)
    weekday = draw_date.weekday()
    if weekday not in (1, 4) or (weekday == 1 and draw_date < TUESDAY_DRAWS_START):
        raise ValueError(f"Invalid EuroJackpot draw weekday for {draw_date_str}")

    mains = sorted(int(v) for v in record["numbers"])
    stars = sorted(int(v) for v in record["starNumbers"])

    if len(mains) != 5 or len(set(mains)) != 5:
        raise ValueError(f"Expected 5 unique main numbers for {draw_date_str}, got {mains}")
    if any(n < 1 or n > 50 for n in mains):
        raise ValueError(f"Main numbers out of range [1..50] for {draw_date_str}: {mains}")

    star_limit = max_star_for_date(draw_date)
    if len(stars) != 2 or len(set(stars)) != 2:
        raise ValueError(f"Expected 2 unique star numbers for {draw_date_str}, got {stars}")
    if any(s < 1 or s > star_limit for s in stars):
        raise ValueError(
            f"Star numbers out of range [1..{star_limit}] for {draw_date_str}: {stars}"
        )

    return {
        "date": draw_date_str,
        "numbers": [str(n) for n in mains],
        "starNumbers": [str(s) for s in stars],
    }


def build_session() -> requests.Session:
    session = requests.Session()
    retry = Retry(
        total=3,
        backoff_factor=0.5,
        status_forcelist=(429, 500, 502, 503, 504),
        allowed_methods=("GET",),
    )
    adapter = HTTPAdapter(max_retries=retry)
    session.mount("https://", adapter)
    session.headers.update({"User-Agent": USER_AGENT, "Accept": "application/json"})
    return session


def fetch_draw(session: requests.Session, draw_date: str, timeout: float = 15.0) -> dict[str, Any] | None:
    url = API_URL_TEMPLATE.format(draw_date=draw_date)
    response = session.get(url, timeout=timeout)
    response.raise_for_status()
    data = response.json()

    main_numbers: list[Any] = []
    bonus_numbers: list[Any] = []
    for draw in data.get("zahlen", {}).get("hauptlotterie", {}).get("ziehungen", []):
        label = draw.get("bezeichnung")
        if label == "5 of 50":
            main_numbers = draw.get("zahlenSortiert", [])
        elif label in ("2 of 8", "2 of 10", "2 of 12"):
            bonus_numbers = draw.get("zahlenSortiert", [])

    if not main_numbers or not bonus_numbers:
        return None

    return validate_draw(
        {"date": draw_date, "numbers": main_numbers, "starNumbers": bonus_numbers}
    )


def atomic_write_text(target: Path, content: str) -> None:
    target.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(dir=str(target.parent), prefix=f".{target.name}.", suffix=".tmp")
    tmp_path = Path(tmp_name)
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="") as handle:
            handle.write(content)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(tmp_path, target)
    except Exception:
        if tmp_path.exists():
            tmp_path.unlink(missing_ok=True)
        raise


def write_outputs(records: list[dict[str, Any]], csv_path: Path, json_path: Path) -> None:
    # Build CSV in memory then write atomically
    from io import StringIO

    buf = StringIO()
    writer = csv.writer(buf, lineterminator="\n")
    writer.writerow(["Date", "Main Numbers", "Bonus Numbers"])
    for row in records:
        writer.writerow(
            [row["date"], ",".join(row["numbers"]), ",".join(row["starNumbers"])]
        )
    atomic_write_text(csv_path, buf.getvalue())
    atomic_write_text(
        json_path,
        json.dumps(records, ensure_ascii=False, separators=(",", ":")),
    )


def load_existing(json_path: Path) -> dict[str, dict[str, Any]]:
    if not json_path.exists():
        return {}
    raw = json.loads(json_path.read_text(encoding="utf-8"))
    by_date: dict[str, dict[str, Any]] = {}
    for item in raw:
        valid = validate_draw(item)
        by_date[valid["date"]] = valid
    return by_date


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Refresh EuroJackpot historical draw datasets.")
    parser.add_argument("--full", action="store_true", help="Re-fetch all draws since 2012-03-23.")
    parser.add_argument("--delay", type=float, default=0.5, help="Delay in seconds between requests.")
    parser.add_argument("--timeout", type=float, default=15.0, help="HTTP request timeout in seconds.")
    parser.add_argument("--csv", type=Path, default=DEFAULT_OUTPUT_CSV, help="Output CSV path.")
    parser.add_argument("--json", type=Path, default=DEFAULT_OUTPUT_JSON, help="Output JSON path.")
    args = parser.parse_args(argv)

    today = helsinki_today()
    records_by_date = {} if args.full else load_existing(args.json)

    all_dates = expected_draw_dates(FIRST_DRAW_DATE, today)
    dates_to_fetch = [d for d in all_dates if d not in records_by_date]

    if not dates_to_fetch:
        ordered = [records_by_date[d] for d in sorted(records_by_date)]
        write_outputs(ordered, args.csv, args.json)
        print(f"Dataset is already up to date ({len(ordered)} draws).")
        return 0

    session = build_session()
    fetched = 0
    errors = 0

    for idx, draw_date in enumerate(dates_to_fetch):
        try:
            record = fetch_draw(session, draw_date, timeout=args.timeout)
            if record is not None:
                records_by_date[record["date"]] = record
                fetched += 1
                print(
                    f"Fetched {record['date']}: main={','.join(record['numbers'])} "
                    f"euro={','.join(record['starNumbers'])}"
                )
            else:
                print(f"No draw published yet for {draw_date}", file=sys.stderr)
        except (requests.RequestException, ValueError) as exc:
            errors += 1
            print(f"Error fetching {draw_date}: {exc}", file=sys.stderr)

        if idx + 1 < len(dates_to_fetch) and args.delay > 0:
            time.sleep(args.delay)

    if fetched == 0 and errors > 0:
        print("Aborting write: all fetch attempts failed.", file=sys.stderr)
        return 1

    ordered = [records_by_date[d] for d in sorted(records_by_date)]
    write_outputs(ordered, args.csv, args.json)
    print(
        f"Wrote {len(ordered)} draws (+{fetched} new, {errors} errors) to {args.csv} and {args.json}"
    )
    return 0 if errors == 0 else 1


if __name__ == "__main__":
    raise SystemExit(main())
