"""Generate a deterministic, fictional monthly P&L fixture."""
from __future__ import annotations

import argparse
import csv
from pathlib import Path

PARAMETERS = {
    "consumer": (520_000, 12_000, 58, 120_000, 86, 98, 62, 108, 94),
    "enterprise": (380_000, 8_000, 52, 90_000, 106, 103, 50, 103, 91),
    "services": (230_000, 6_000, 43, 65_000, 98, 105, 45, 105, 93),
}
COLUMNS = ("period", "business_unit", "scenario", "account",
           "currency", "amount")


def generate(path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8", newline="") as file:
        writer = csv.writer(file, lineterminator="\n")
        writer.writerow(COLUMNS)
        for month in range(1, 13):
            for unit, p in PARAMETERS.items():
                base, step, cogs_rate, opex_base, a_rev, f_rev, a_cogs, a_opex, py = p
                revenue = base + step * (month - 1)
                budget = (revenue, revenue * cogs_rate // 100,
                          opex_base + 1_500 * (month - 1))
                forecast_revenue = budget[0] * f_rev // 100
                forecast = (
                    forecast_revenue, forecast_revenue * cogs_rate // 100,
                    budget[2] * 102 // 100,
                )
                previous_revenue = budget[0] * py // 100
                prior_year = (
                    previous_revenue, previous_revenue * cogs_rate // 100,
                    budget[2] * 96 // 100,
                )
                scenarios = {
                    "budget": budget, "forecast": forecast,
                    "prior_year": prior_year,
                }
                if month <= 6:
                    # Deterministic variation, not random or fitted data.
                    variation = (-2, 1, 0, -1, 2, 0)[month - 1]
                    actual_revenue = budget[0] * (a_rev + variation) // 100
                    scenarios["actual"] = (
                        actual_revenue, actual_revenue * a_cogs // 100,
                        budget[2] * a_opex // 100,
                    )
                for scenario, amounts in scenarios.items():
                    for account, amount in zip(
                        ("revenue", "cogs", "opex"), amounts
                    ):
                        writer.writerow((
                            f"2026-{month:02d}", unit, scenario, account,
                            "EUR", f"{amount}.00",
                        ))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path,
                        default=Path("data/demo_financials.csv"))
    args = parser.parse_args()
    generate(args.output)
