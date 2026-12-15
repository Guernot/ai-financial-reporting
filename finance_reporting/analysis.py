"""Deterministic P&L calculations and an evidence catalog."""
from __future__ import annotations

from decimal import Decimal, ROUND_HALF_UP

from .data import ACCOUNTS, SCENARIOS, Dataset

METRICS = (*ACCOUNTS, "operating_profit", "operating_margin")
COSTS = {"cogs", "opex"}
LABELS = {
    "revenue": "Revenue", "cogs": "Cost of goods sold",
    "opex": "Operating expenses", "operating_profit": "Operating profit",
    "operating_margin": "Operating margin",
}
ANSWERS = {
    "revenue_review": "Reconcile volume, pricing and mix using sales detail.",
    "cost_review": "Reconcile spend, timing and cost classifications.",
    "margin_review": "Review gross margin and operating expense movements.",
    "forecast_review": "Validate remaining-month forecast assumptions.",
    "monitor": "Monitor the next reporting period and confirm the baseline.",
}


def label(unit: str) -> str:
    return "Consolidated" if unit == "TOTAL" else unit.replace("_", " ").title()


def rounded(value: Decimal) -> str:
    quantized = value.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    return "0.00" if not quantized else format(quantized, "f")


def percent(numerator: int, denominator: int) -> str | None:
    return None if denominator == 0 else rounded(
        Decimal(numerator) * 100 / denominator
    )


def money(value: int, currency: str) -> str:
    return f"{currency} {Decimal(value) / 100:,.2f}"


def signed_money(value: int, currency: str) -> str:
    sign = "+" if value > 0 else "−" if value < 0 else ""
    return f"{sign}{money(abs(value), currency)}"


def signed_pct(value: str | None, suffix: str = "%") -> str:
    if value is None:
        return "N/A (zero denominator)"
    x = Decimal(value)
    sign = "+" if x > 0 else ""
    return f"{sign}{value}{suffix}"


def amount_statement(data: Dataset, unit: str, months: range,
                     scenario: str) -> dict:
    units = data.units if unit == "TOTAL" else (unit,)
    totals = {}
    for account in ACCOUNTS:
        totals[account] = sum(
            data.amount(m, u, "actual" if m <= data.cutoff else "forecast",
                        account)
            if scenario == "latest_estimate"
            else data.amount(m, u, scenario, account)
            for u in units for m in months
        )
    totals["operating_profit"] = (
        totals["revenue"] - totals["cogs"] - totals["opex"]
    )
    totals["operating_margin"] = percent(totals["operating_profit"],
                                          totals["revenue"])
    return totals


def favor(delta: int | Decimal, metric: str) -> str:
    economic_impact = -delta if metric in COSTS else delta
    return ("favorable" if economic_impact > 0 else
            "unfavorable" if economic_impact < 0 else "neutral")


def compare(left: dict, right: dict, metric: str) -> dict:
    if metric == "operating_margin":
        if left["revenue"] == 0 or right["revenue"] == 0:
            return {"delta_pp": None, "direction": "not_applicable"}
        delta = (
            Decimal(left["operating_profit"]) / left["revenue"]
            - Decimal(right["operating_profit"]) / right["revenue"]
        ) * 100
        return {"delta_pp": rounded(delta), "direction": favor(delta, metric)}
    delta = left[metric] - right[metric]
    return {
        "delta_minor": delta,
        "delta_pct": percent(delta, abs(right[metric])),
        "direction": favor(delta, metric),
    }


def segment(data: Dataset, unit: str) -> dict:
    ytd = {s: amount_statement(data, unit, range(1, data.cutoff + 1), s)
           for s in SCENARIOS}
    fy = {s: amount_statement(data, unit, range(1, 13), s)
          for s in ("budget", "forecast", "prior_year", "latest_estimate")}
    ytd_variances = {
        f"vs_{s}": {m: compare(ytd["actual"], ytd[s], m) for m in METRICS}
        for s in ("budget", "forecast", "prior_year")
    }
    fy_variances = {
        f"vs_{s}": {m: compare(fy["latest_estimate"], fy[s], m)
                    for m in METRICS}
        for s in ("budget", "forecast", "prior_year")
    }
    return {"unit": unit, "ytd": ytd, "full_year": fy,
            "ytd_variances": ytd_variances, "full_year_variances": fy_variances}


def build_report(data: Dataset, abs_threshold_minor: int,
                 pct_threshold: Decimal) -> dict:
    if abs_threshold_minor < 0 or not pct_threshold.is_finite() or pct_threshold < 0:
        raise ValueError("Materiality thresholds must be non-negative.")
    segments = [segment(data, "TOTAL")] + [segment(data, u) for u in data.units]
    bridge = []
    flags = []
    for seg in segments[1:]:
        unit = seg["unit"]
        for account in ACCOUNTS:
            a, b = seg["ytd"]["actual"][account], seg["ytd"]["budget"][account]
            delta = a - b
            impact = -delta if account in COSTS else delta
            bridge.append({"id": f"driver_{unit}_{account}", "unit": unit,
                           "account": account, "actual_minor": a,
                           "budget_minor": b, "profit_impact_minor": impact})
            relative = None if b == 0 else abs(Decimal(delta) * 100 / b)
            is_material = (
                delta != 0 and abs(delta) >= abs_threshold_minor
                and (relative is None or relative >= pct_threshold)
            )
            if is_material:
                flags.append({
                    "id": f"flag_{unit}_{account}", "unit": unit,
                    "account": account, "variance_minor": delta,
                    "variance_pct": percent(delta, abs(b)),
                    "direction": favor(delta, account),
                    "reason": "zero budget baseline" if b == 0
                    else "absolute and relative thresholds met",
                })
    bridge.sort(key=lambda row: (-abs(row["profit_impact_minor"]), row["id"]))
    flags.sort(key=lambda row: (-abs(row["variance_minor"]), row["id"]))
    total = segments[0]
    delta_profit = total["ytd_variances"]["vs_budget"]["operating_profit"]["delta_minor"]
    if sum(row["profit_impact_minor"] for row in bridge) != delta_profit:
        raise ArithmeticError("Profit variance bridge did not reconcile.")

    monthly = []
    for month in range(1, 13):
        statements = {
            s: amount_statement(data, "TOTAL", range(month, month + 1), s)
            for s in ("budget", "forecast", "prior_year", "latest_estimate")
        }
        statements["actual"] = (
            amount_statement(data, "TOTAL", range(month, month + 1), "actual")
            if month <= data.cutoff else None
        )
        monthly.append({"period": f"{data.year}-{month:02d}",
                        "latest_basis": "actual" if month <= data.cutoff
                        else "forecast", **statements})

    report = {
        "schema_version": 1,
        "as_of": f"{data.year}-{data.cutoff:02d}",
        "currency": data.currency,
        "money_unit": "minor units (1/100 of currency)",
        "scope": {
            "basis": "management P&L; simplified revenue minus COGS and OPEX",
            "prior_year": "same-month prior-year values aligned to reporting year",
            "forecast": "supplied forecast; latest estimate uses actuals then forecast",
            "coverage": "complete input grid for declared scenarios",
            "source_sha256": data.source_sha256,
            "input_rows": len(data.values),
            "business_units": list(data.units),
        },
        "thresholds": {"absolute_minor": abs_threshold_minor,
                       "relative_percent": str(pct_threshold),
                       "zero_budget": "flag nonzero material absolute variance"},
        "segments": segments, "monthly": monthly,
        "profit_bridge": {"expected_minor": delta_profit,
                          "sum_minor": sum(r["profit_impact_minor"] for r in bridge),
                          "drivers": bridge},
        "material_variances": flags,
    }
    report["facts"] = evidence_catalog(report)
    return report


def evidence_catalog(report: dict) -> list[dict]:
    c = report["currency"]
    total = report["segments"][0]
    facts: list[dict] = []
    for metric, action in (("revenue", "revenue_review"),
                           ("operating_profit", "margin_review"),
                           ("operating_margin", "margin_review")):
        a = total["ytd"]["actual"][metric]
        b = total["ytd"]["budget"][metric]
        delta = total["ytd_variances"]["vs_budget"][metric]
        if metric == "operating_margin":
            actual_text = f"{a}%" if a is not None else "N/A"
            budget_text = f"{b}%" if b is not None else "N/A"
            difference = signed_pct(delta["delta_pp"], " pp")
        else:
            actual_text, budget_text = money(a, c), money(b, c)
            difference = (f"{signed_money(delta['delta_minor'], c)} "
                          f"({signed_pct(delta['delta_pct'])})")
        facts.append({
            "id": f"ytd_{metric}", "kind": "consolidated",
            "statement": (
                f"YTD {LABELS[metric].lower()}: {actual_text} actual versus "
                f"{budget_text} budget; variance {difference} "
                f"[{delta['direction']}]."
            ),
            "allowed_actions": [action, "monitor"],
        })
    for metric in ("revenue", "operating_profit"):
        fy = total["full_year"]
        delta = total["full_year_variances"]["vs_budget"][metric]
        facts.append({
            "id": f"fy_{metric}", "kind": "forecast",
            "statement": (
                f"Full-year latest estimate {LABELS[metric].lower()}: "
                f"{money(fy['latest_estimate'][metric], c)} versus "
                f"{money(fy['budget'][metric], c)} budget; "
                f"{signed_money(delta['delta_minor'], c)} "
                f"({signed_pct(delta['delta_pct'])})."
            ),
            "allowed_actions": ["forecast_review", "monitor"],
        })
    for row in report["profit_bridge"]["drivers"][:6]:
        impact = row["profit_impact_minor"]
        facts.append({
            "id": row["id"], "kind": "driver",
            "statement": (
                f"{label(row['unit'])} {LABELS[row['account']].lower()} "
                f"contributes {signed_money(impact, c)} to the YTD "
                "operating-profit variance versus budget "
                f"(actual {money(row['actual_minor'], c)}; "
                f"budget {money(row['budget_minor'], c)})."
            ),
            "allowed_actions": [
                "revenue_review" if row["account"] == "revenue" else "cost_review",
                "monitor",
            ],
        })
    return facts
