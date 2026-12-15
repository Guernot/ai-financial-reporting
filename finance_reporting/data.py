"""Strict ingestion of aligned monthly financial scenarios."""
from __future__ import annotations

import csv
import hashlib
import io
import re
from dataclasses import dataclass
from decimal import Decimal
from pathlib import Path

ACCOUNTS = ("revenue", "cogs", "opex")
SCENARIOS = ("actual", "budget", "forecast", "prior_year")
COLUMNS = ("period", "business_unit", "scenario", "account",
           "currency", "amount")
PERIOD_RE = re.compile(r"(20\d{2})-(0[1-9]|1[0-2])")
UNIT_RE = re.compile(r"[a-z][a-z0-9_]{0,39}")
AMOUNT_RE = re.compile(r"[0-9]{1,10}(?:\.[0-9]{1,2})?")


class DataError(ValueError):
    """A source file violates the reporting data contract."""


@dataclass(frozen=True)
class Dataset:
    year: int
    cutoff: int
    currency: str
    units: tuple[str, ...]
    values: dict[tuple[int, str, str, str], int]
    source_sha256: str

    def amount(self, month: int, unit: str, scenario: str,
               account: str) -> int:
        return self.values[(month, unit, scenario, account)]


def parse_period(text: str) -> tuple[int, int]:
    match = PERIOD_RE.fullmatch(text)
    if not match:
        raise DataError("Period must be YYYY-MM, in years 2000–2099.")
    return int(match[1]), int(match[2])


def load_dataset(path: Path, as_of: str) -> Dataset:
    year, cutoff = parse_period(as_of)
    raw = path.read_bytes()
    try:
        source = raw.decode("utf-8-sig")
    except UnicodeDecodeError as exc:
        raise DataError("Input must be UTF-8 CSV.") from exc

    reader = csv.DictReader(io.StringIO(source, newline=""), strict=True)
    try:
        if tuple(reader.fieldnames or ()) != COLUMNS:
            raise DataError("Expected columns in order: " + ", ".join(COLUMNS))
    except csv.Error as exc:
        raise DataError(f"CSV parse error: {exc}") from exc

    values: dict[tuple[int, str, str, str], int] = {}
    units: set[str] = set()
    currencies: set[str] = set()

    try:
        for line, row in enumerate(reader, start=2):
            if None in row or any(value is None for value in row.values()):
                raise DataError(f"Line {line}: malformed row.")
            period, unit, scenario, account, currency, amount = (
                row[field].strip() for field in COLUMNS
            )
            row_year, month = parse_period(period)
            if row_year != year:
                raise DataError(f"Line {line}: unexpected reporting year.")
            if not UNIT_RE.fullmatch(unit):
                raise DataError(f"Line {line}: invalid business_unit.")
            if scenario not in SCENARIOS or account not in ACCOUNTS:
                raise DataError(f"Line {line}: unsupported scenario/account.")
            if not re.fullmatch(r"[A-Z]{3}", currency):
                raise DataError(f"Line {line}: invalid currency code.")
            if not AMOUNT_RE.fullmatch(amount):
                raise DataError(
                    f"Line {line}: amount must be non-negative, "
                    "with at most two decimal places."
                )
            if scenario == "actual" and month > cutoff:
                raise DataError(f"Line {line}: actual after as-of cutoff.")
            key = (month, unit, scenario, account)
            if key in values:
                raise DataError(f"Line {line}: duplicate record: {key}.")
            values[key] = int(Decimal(amount) * 100)
            units.add(unit)
            currencies.add(currency)
    except csv.Error as exc:
        raise DataError(f"CSV parse error: {exc}") from exc

    if not values:
        raise DataError("No data rows.")
    if len(currencies) != 1:
        raise DataError("Exactly one currency is required; no FX conversion.")

    missing = []
    for unit in sorted(units):
        for scenario in SCENARIOS:
            end = cutoff if scenario == "actual" else 12
            for month in range(1, end + 1):
                for account in ACCOUNTS:
                    key = (month, unit, scenario, account)
                    if key not in values:
                        missing.append(key)
    if missing:
        preview = ", ".join(str(key) for key in missing[:3])
        raise DataError(f"Missing {len(missing)} required records: {preview}")

    return Dataset(
        year, cutoff, next(iter(currencies)), tuple(sorted(units)),
        values, hashlib.sha256(raw).hexdigest(),
    )
