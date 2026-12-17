"""Parse only plain fixed-rate bullet government bonds from the official BOT auction XLSX."""
import datetime as dt
import hashlib
import json
import math
import re
import sys
from pathlib import Path
from openpyxl import load_workbook

EXPECTED = {
    0: "Auction Date", 1: "Debt Securities Type", 2: "ThaiBMA Symbol",
    4: "CFI Code", 5: "Coupon Rate (%p.a.)", 7: "Payment Date",
    9: "Maturity Date", 17: "Grand Total (Mil.Baht)",
    18: "Accepted Lowest Yield (%)", 19: "Accepted Highest Yield (%)",
    20: "Weighted Average Accepted Yield (%)"
}
ROOT = "https://www.bot.or.th/content/dam/bot/debt-securities/bond-managment-team/e-bidding/AuctionResult"
def iso(value):
    if not isinstance(value, (dt.datetime, dt.date)):
        raise ValueError("Invalid auction date")
    return value.isoformat()[:10]

def num(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)

def parse(path, year, today):
    file = Path(path)
    workbook = load_workbook(file, read_only=True, data_only=True)
    sheet = workbook["EN"]
    rows = sheet.iter_rows(min_row=3, max_col=21, values_only=True)
    header = next(rows)
    for i, name in EXPECTED.items():
        if " ".join(str(header[i]).split()) != name:
            raise ValueError(f"BOT auction header mismatch column {i+1}")
    result = []
    seen = set()
    for row in rows:
        if row[1] != "Government Bonds" or row[4] != "DBFTFR":
            continue
        if isinstance(row[2], str) and row[2].startswith("SLB"):
            continue  # exclude sustainability-linked issues
        if not isinstance(row[2], str) or not re.fullmatch(r"LB[A-Z0-9]{3,10}", row[2]) or not num(row[5]):
            raise ValueError("Unrecognized fixed government bond")
        if num(row[17]) and row[17] == 0:
            continue
        if not all(num(row[i]) for i in [17, 18, 19, 20]) or row[17] <= 0 or not -10 <= row[18] <= row[20] <= row[19] <= 30:
            raise ValueError("Accepted yield or amount is invalid")
        auction, settlement, maturity = [iso(row[i]) for i in [0,7,9]]
        if not (auction[:4] == str(year) and auction <= today and auction <= settlement < maturity):
            raise ValueError("Auction chronology is invalid")
        key = (auction, row[2])
        record = {"auction": auction, "settlement": settlement, "maturity": maturity, "symbol": row[2], "yieldPct": row[20]}
        if key in seen:
            raise ValueError("Duplicate auction result")
        seen.add(key)
        result.append(record)
    if not result:
        raise ValueError("No eligible BOT auctions")
    return {"year": year, "url": ROOT + str(year) + ".xlsx", "sha256": hashlib.sha256(file.read_bytes()).hexdigest()}, result

if __name__ == "__main__":
    today = sys.argv[1]
    sources, rows = [], []
    for i in range(2, len(sys.argv), 2):
        source, records = parse(sys.argv[i+1], int(sys.argv[i]), today)
        sources.append(source)
        rows.extend(records)
    rows.sort(key=lambda x: (x["auction"], x["symbol"]))
    print(json.dumps({"schema":1,"kind":"bot-primary-auction","sources":sources,"observations":rows}, separators=(",", ":")))
