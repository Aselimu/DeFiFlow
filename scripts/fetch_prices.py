"""Downloads the hourly AVAX/USDT candles used by the backtest from Binance's public market data.

Usage: python scripts/fetch_prices.py
"""
import json
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

import httpx

URL = "https://data-api.binance.vision/api/v3/klines"
OUT = Path(__file__).resolve().parent.parent / "backend/data/avax_hourly.json"
NOW = datetime.now(timezone.utc).replace(minute=0, second=0, microsecond=0)
DAY = "%Y-%m-%d"
WINDOWS = [
    ("may21", "May 2021 crash", "Crypto-wide selloff", "2021-05-17", "2021-05-31"),
    ("luna22", "Terra/LUNA collapse", "UST lost its peg", "2022-05-05", "2022-05-19"),
    ("ftx22", "FTX collapse", "Exchange failure", "2022-11-05", "2022-11-19"),
    ("aug24", "August 2024 selloff", "Yen carry trade unwind", "2024-07-29", "2024-08-12"),
    ("oct25", "10 October 2025 crash", "Record leveraged liquidations", "2025-10-06", "2025-10-20"),
    ("recent", "Last 90 days", "Up to the download date", (NOW - timedelta(days=90)).strftime(DAY), NOW.strftime(DAY)),
]


def stamp(day: str) -> int:
    return int(datetime.strptime(day, DAY).replace(tzinfo=timezone.utc).timestamp() * 1000)


def candles(client: httpx.Client, start: int, end: int) -> list:
    rows = []
    while start < end:
        page = client.get(URL, params={"symbol": "AVAXUSDT", "interval": "1h", "startTime": start,
                                       "endTime": end - 1, "limit": 1000}).raise_for_status().json()
        if not page:
            break
        # Open time in seconds, low, close. Strings keep the exchange's exact decimals.
        rows += [[r[0] // 1000, r[3].rstrip("0"), r[4].rstrip("0")] for r in page]
        start = page[-1][0] + 3_600_000
        time.sleep(0.2)
    return rows


with httpx.Client(timeout=20) as http:
    windows = [{"id": i, "label": label, "note": note, "start": a, "end": b,
                "candles": candles(http, stamp(a), stamp(b))} for i, label, note, a, b in WINDOWS]
OUT.parent.mkdir(exist_ok=True)
OUT.write_text(json.dumps({"source": "Binance public market data, AVAX/USDT, 1 hour candles", "url": URL,
                           "fetched": NOW.strftime(DAY), "windows": windows}, separators=(",", ":")),
               encoding="utf-8", newline="\n")
for w in windows:
    lows, first = [float(c[1]) for c in w["candles"]], float(w["candles"][0][2])
    print(f"{w['id']:7} {len(w['candles'])} candles, first {first}, lowest {min(lows)} ({min(lows) / first - 1:.0%})")
