"""Build expected cash results independently with datetime, Decimal and exponents."""
import json
from datetime import date
from decimal import Decimal, ROUND_DOWN, getcontext
from pathlib import Path

getcontext().prec = 40
ROOT = Path(__file__).resolve().parent
DB = json.loads((ROOT.parent / "site" / "bonds.json").read_text())
HOLIDAYS = {date.fromisoformat(value) for value in DB["calendar"]["holidays"]}
CASH = Decimal(100_000)


def date_of(text):
    return date.fromisoformat(text)


def coupon_periods():
    """Hard-code the official December wallet coupon pattern independently of the JS generator."""
    ends = [date(year, month, 21) for year in range(2027, 2037) for month in (3, 6, 9, 12)]
    start = date(2026, 12, 21)
    periods = []
    for end in ends:
        payment = date.fromordinal(end.toordinal())
        while payment.weekday() >= 5 or payment in HOLIDAYS:
            payment = date.fromordinal(payment.toordinal() + 1)
        interest_end = payment if end == ends[-1] else end
        gross_per_100 = Decimal("2.8") * (interest_end - start).days / 365
        periods.append((start, end, payment, gross_per_100))
        start = end
    return periods


def cut_cents(price):
    return price.quantize(Decimal(".01"), rounding=ROUND_DOWN)


def case(name, sale, y, after=False, buy="2026-12-21", buy_after=False, purchase_price=None):
    periods = coupon_periods()
    sale_day, buy_day = date_of(sale), date_of(buy)
    next_end = next(end for _, end, _, _ in periods if end > sale_day)
    buy_next_end = next(end for _, end, _, _ in periods if end > buy_day)
    cashflows = [(buy_day, -CASH)]
    future = [(end, payout, coupon) for _, end, payout, coupon in periods if end > sale_day]
    total_price = Decimal(0)
    for i, (end, payout, coupon) in enumerate(future):
        due = (Decimal(100) if end == periods[-1][1] else Decimal(0))
        if i != 0 or not after:
            due += coupon
        fractional = Decimal(i) + Decimal(((next_end - sale_day).days + (payout - end).days) * 4) / 365
        total_price += due / (1 + Decimal(str(y)) / 400) ** fractional

    face = CASH * 100 / Decimal(str(purchase_price or "100"))
    paid, pending = Decimal(0), Decimal(0)
    for start, end, payout, coupon in periods:
        if end <= buy_day or (buy_after and end == buy_next_end):
            continue
        if end <= sale_day or (after and end == next_end):
            gross = cut_cents(coupon * face / 100)
            if purchase_price is None and start < buy_day:
                gross = cut_cents(Decimal("2.8") * (end - buy_day).days * face / 36_500)
            net = gross - cut_cents(gross * Decimal(".15"))
            cashflows.append((payout, net))
            if payout <= sale_day:
                paid += net
            else:
                pending += net
    gross_sale = face * total_price / 100
    net_sale = gross_sale - max(gross_sale - CASH, Decimal(0)) * Decimal(".15")
    cashflows.append((sale_day, net_sale))
    lo, hi = Decimal("-.99"), Decimal("10")
    for _ in range(115):
        guess = (lo + hi) / 2
        pv = sum(cash / (1 + guess) ** (Decimal((d - buy_day).days) / 365) for d, cash in cashflows)
        if pv > 0:
            lo = guess
        else:
            hi = guess
    result = {
        "dirty": float(total_price), "couponBefore": float(paid), "couponAfter": float(pending),
        "net": float(net_sale), "netReceived": float(net_sale + paid + pending), "annualReturn": float((lo + hi) / 2),
    }
    return {
        "name": name, "input": {"investment": int(CASH), "buy": buy, "sell": sale, "yield": y,
            "buyRight": "after" if buy_after else "before", "sellRight": "after" if after else "before",
            "mode": "primary" if purchase_price is None else "secondary", "entryMode": "price",
            "entryQuote": purchase_price}, "expected": result,
    }


if __name__ == "__main__":
    rows = [
        case("6 months / coupon date / Yield = coupon", "2027-06-21", 2.8),
        case("11 months / sale before cutoff", "2027-11-22", 2.5),
        case("sale after cutoff / pending coupon", "2027-12-17", 2.5, after=True),
        case("secondary purchase before cutoff", "2027-08-18", 3.2, buy="2027-06-22", purchase_price="100.15"),
        case("secondary purchase after cutoff", "2027-11-22", 3.2, buy="2027-09-15", buy_after=True, purchase_price="99.90"),
        case("sale at a loss", "2027-08-18", 7.0),
        case("zero yield", "2027-11-22", 0),
        case("wallet first coupon from actual start date", "2027-06-21", 2.8, buy="2026-12-30"),
    ]
    for row in rows:
        quote = row["input"]["entryQuote"]
        if quote is not None:
            row["input"]["entryQuote"] = float(quote)
    print(json.dumps(rows))
