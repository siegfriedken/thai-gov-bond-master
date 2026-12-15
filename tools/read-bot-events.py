"""Extract the registrar's literal event rows. No implied XI date is constructed."""
import json
import re
import sys
from datetime import date, datetime
from openpyxl import load_workbook

columns = ("ลำดับที่", "วันที่", "ISIN Code", "ThaiBMA Symbol", "ชื่อย่อตราสารหนี้", "กำหนดการ")
with open(sys.argv[1], "rb") as file:
    sheet = load_workbook(file, read_only=True, data_only=True)["THAI"]
    rows = iter(sheet.values)
    next(rows)
    heading = next(rows)[0]
    years = set(re.findall(r"\b25\d{2}\b", str(heading)))
    expected_year = int(sys.argv[2])
    if years != {str(expected_year)} or tuple(next(rows)[:6]) != columns:
        raise ValueError("BOT workbook coverage or header changed")
    results = []
    for number, values in enumerate(rows, 4):
        _, observed, isin, symbol, _, event = values[:6]
        if event not in ("XI", "PI", "XP", "PP") or not observed or not symbol:
            continue
        if not isinstance(observed, date) or not isinstance(symbol, str):
            raise ValueError("Unexpected or incomplete BOT event")
        if isinstance(observed, datetime):
            observed = observed.date()
        if observed.year + 543 != expected_year:
            raise ValueError("BOT event falls outside its published calendar year")
        results.append({"row": number, "date": observed.isoformat(), "isin": isin,
                        "symbol": symbol, "event": event})
    if not results:
        raise ValueError("BOT workbook contains no readable events")
    print(json.dumps(results))
