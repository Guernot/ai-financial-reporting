"""Generate machine-readable exports and a standalone styled management report."""
from __future__ import annotations

import csv
import html
import io
import json
from decimal import Decimal

from .analysis import LABELS, METRICS, label, money, signed_money, signed_pct


def csv_text(headers: list[str], rows: list[list]) -> str:
    buffer = io.StringIO(newline="")
    writer = csv.writer(buffer, lineterminator="\n")
    writer.writerow(headers)
    writer.writerows(rows)
    return buffer.getvalue()


def minor_text(value: int) -> str:
    return format(Decimal(value) / 100, ".2f")


def value_text(value, metric: str, currency: str) -> str:
    if metric == "operating_margin":
        return f"{value}%" if value is not None else "N/A"
    return money(value, currency)


def delta_text(delta: dict, metric: str, currency: str) -> str:
    if metric == "operating_margin":
        return signed_pct(delta["delta_pp"], " pp")
    return (
        f"{signed_money(delta['delta_minor'], currency)} "
        f"({signed_pct(delta['delta_pct'])})"
    )


def metrics_csv(report: dict) -> str:
    rows = []
    for seg in report["segments"]:
        for scope, basis in (("ytd", "actual"),
                             ("full_year", "latest_estimate")):
            for ref in ("budget", "forecast", "prior_year"):
                for metric in METRICS:
                    left, right = seg[scope][basis], seg[scope][ref]
                    delta = seg[f"{scope}_variances"][f"vs_{ref}"][metric]
                    margin = metric == "operating_margin"
                    rows.append([
                        report["as_of"], scope, seg["unit"], metric, basis, ref,
                        left[metric] if margin else minor_text(left[metric]),
                        right[metric] if margin else minor_text(right[metric]),
                        delta["delta_pp"] if margin else
                        minor_text(delta["delta_minor"]),
                        "percentage_points" if margin else report["currency"],
                        None if margin else delta["delta_pct"],
                        delta["direction"], "%" if margin else report["currency"],
                    ])
    return csv_text(
        ["as_of", "scope", "unit", "metric", "basis", "reference",
         "basis_value", "reference_value", "delta", "delta_unit",
         "variance_pct", "direction", "value_unit"], rows,
    )


def flags_csv(report: dict) -> str:
    rows = [[f["id"], f["unit"], f["account"],
             minor_text(f["variance_minor"]), f["variance_pct"],
             f["direction"], f["reason"], report["currency"]]
            for f in report["material_variances"]]
    return csv_text(
        ["id", "unit", "account", "actual_minus_budget", "variance_pct",
         "direction", "reason", "currency"], rows,
    )


def report_notice(report: dict) -> str:
    return ("SYNTHETIC DEMO — fictional input data"
            if report["synthetic"] else
            "INPUT DATA AS SUPPLIED — source not independently validated")


def summary_md(report: dict) -> str:
    c, seg = report["currency"], report["segments"][0]
    md = [
        f"# Management report · {report['as_of']}", "",
        f"> **{report_notice(report)}**", "",
        f"Commentary mode: `{report['commentary']['mode']}`.",
        "Operating profit is revenue less COGS and OPEX; not statutory earnings.",
        "", "## YTD performance", "",
        "| Metric | Actual | Budget | vs Budget | vs Forecast | vs PY |",
        "| --- | ---: | ---: | ---: | ---: | ---: |",
    ]
    for m in METRICS:
        ytd = seg["ytd"]
        d = seg["ytd_variances"]
        md.append("| " + " | ".join([
            LABELS[m], value_text(ytd["actual"][m], m, c),
            value_text(ytd["budget"][m], m, c),
            delta_text(d["vs_budget"][m], m, c),
            delta_text(d["vs_forecast"][m], m, c),
            delta_text(d["vs_prior_year"][m], m, c),
        ]) + " |")
    md.extend(["", "## Full-year latest estimate", "",
               "Actuals through cutoff plus supplied forecast for remaining months.",
               "", "| Metric | Latest estimate | Budget | Variance |",
               "| --- | ---: | ---: | ---: |"])
    for m in METRICS:
        fy = seg["full_year"]
        d = seg["full_year_variances"]["vs_budget"][m]
        md.append("| " + " | ".join([
            LABELS[m], value_text(fy["latest_estimate"][m], m, c),
            value_text(fy["budget"][m], m, c), delta_text(d, m, c),
        ]) + " |")
    md.extend(["", "## Evidence-linked management review", ""])
    for item in report["commentary"]["items"]:
        md.append(f"- **{item['fact_id']}** — {item['statement']}")
        md.append(f"  - Suggested follow-up (not a proven cause): {item['follow_up']}")
    md.extend(["", "## YTD operating-profit variance bridge", "",
               "| Business unit | Account | Contribution to actual vs budget |",
               "| --- | --- | ---: |"])
    for row in report["profit_bridge"]["drivers"]:
        md.append(f"| {label(row['unit'])} | {LABELS[row['account']]} | "
                  f"{signed_money(row['profit_impact_minor'], c)} |")
    md.append(
        f"| **Consolidated variance** | | **"
        f"{signed_money(report['profit_bridge']['sum_minor'], c)}** |"
    )
    md.extend(["", "## Material variance flags", "",
               f"**{len(report['material_variances'])}** unit/account observations.",
               "These are threshold-based review flags, not explanations or errors.",
               "", "| Unit | Account | Actual minus budget | Relative | Direction |",
               "| --- | --- | ---: | ---: | --- |"])
    for row in report["material_variances"]:
        md.append(f"| {label(row['unit'])} | {LABELS[row['account']]} | "
                  f"{signed_money(row['variance_minor'], c)} | "
                  f"{signed_pct(row['variance_pct'])} | {row['direction']} |")
    md.extend(["", "## Scope and provenance", "",
               f"- Input rows: {report['scope']['input_rows']}.",
               f"- Input SHA-256: `{report['scope']['source_sha256']}`.",
               "- Prior year is aligned to the same reporting months.",
               "- When a comparison denominator is zero, the percentage is N/A.",
               "- Values are calculated from inputs; no accounting system or live"
               " source was connected.", ""])
    return "\n".join(md)


CSS = """
*{box-sizing:border-box}
:root{color-scheme:light;--ink:#173047;--muted:#536578;--line:#dce5ed;
--teal:#047b7a;--blue:#445da3;--bg:#f3f6f9;--white:#fff}
body{margin:0;background:var(--bg);color:var(--ink);
font:15px/1.55 system-ui,-apple-system,BlinkMacSystemFont,sans-serif}
main{max-width:1250px;margin:auto;padding:30px 26px 44px}
header{border-top:5px solid var(--teal);background:#fff;padding:25px 28px;
border-radius:12px;box-shadow:0 3px 18px #1730470b}
h1{font-size:clamp(1.8rem,3vw,2.6rem);line-height:1.1;margin:7px 0 10px}
h2{font-size:1.25rem;margin:0 0 14px}
p{margin:5px 0}.eyebrow{color:var(--teal);font-size:.82rem;font-weight:750;
letter-spacing:.07em;text-transform:uppercase}
.notice{font-size:.85rem;color:#614000;background:#fff5df;padding:8px 12px;
border:1px solid #e2c186;border-radius:6px;display:inline-block;margin-top:10px}
.muted,small{color:var(--muted)}small{display:block}.grid{display:grid;
grid-template-columns:repeat(4,minmax(0,1fr));gap:14px;margin:18px 0}
.card,section{background:#fff;border:1px solid var(--line);border-radius:11px;
padding:18px 20px}
.kpi{font-size:clamp(1.15rem,2.1vw,1.65rem);font-weight:750;line-height:1.2;
margin:7px 0 10px;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
.favorable{color:#08734a}.unfavorable{color:#b03439}.neutral,.not_applicable{color:#536578}
section{margin:16px 0}.table-wrap{overflow-x:auto}
table{border-collapse:collapse;width:100%;text-align:left;font-size:.86rem}
th{background:#eaf0f6;font-weight:650;text-align:left}
td,th{padding:10px;border-bottom:1px solid var(--line);vertical-align:top}
td.num,th.num{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
.charts{display:grid;gap:12px}.pair{display:grid;grid-template-columns:70px minmax(0,1fr);gap:12px}
.bar-row{display:grid;grid-template-columns:64px minmax(0,1fr) minmax(117px,auto);
align-items:center;gap:9px;margin:5px 0;font-size:.82rem}
.track{background:#edf2f6;height:10px;border-radius:3px;overflow:hidden}
.bar{height:100%;border-radius:3px}.budget{background:var(--blue)}
.actual{background:var(--teal)}
.legend{display:flex;gap:16px;flex-wrap:wrap;color:var(--muted);margin:0 0 14px}
.dot{width:11px;height:11px;border-radius:2px;display:inline-block;margin-right:6px}
.note{border-left:3px solid var(--teal);padding:8px 14px;margin:11px 0;background:#f6f9fb}
.note b{font-size:.91rem}.id{font:12px ui-monospace,monospace;color:var(--muted)}
footer{color:var(--muted);font-size:.83rem;overflow-wrap:anywhere}
@media(max-width:800px){.grid{grid-template-columns:repeat(2,minmax(0,1fr))}
main{padding:18px 14px}td,th{padding:8px}}
@media(max-width:500px){.grid{grid-template-columns:1fr}.pair{grid-template-columns:1fr}
.bar-row{grid-template-columns:58px minmax(50px,1fr) minmax(100px,auto)}}
@media print{body{background:white}main{max-width:none;padding:0}
section,.card,header{break-inside:avoid;box-shadow:none}}
"""


def dashboard(report: dict) -> str:
    e = lambda s: html.escape(str(s), quote=True)
    c = report["currency"]
    seg = report["segments"][0]
    cards = []
    for title, scope, basis, metric in (
        ("YTD revenue", "ytd", "actual", "revenue"),
        ("YTD operating profit", "ytd", "actual", "operating_profit"),
        ("YTD operating margin", "ytd", "actual", "operating_margin"),
        ("FY estimated operating profit", "full_year", "latest_estimate",
         "operating_profit"),
    ):
        d = seg[f"{scope}_variances"]["vs_budget"][metric]
        cards.append(f'<div class="card"><span class="muted">{e(title)}</span>'
                     f'<div class="kpi">{e(value_text(seg[scope][basis][metric], metric, c))}</div>'
                     f'<strong class="{e(d["direction"])}">'
                     f'{e(delta_text(d, metric, c))}</strong>'
                     '<small>vs budget</small></div>')
    observed = [m for m in report["monthly"] if m["actual"] is not None]
    maximum = max(
        [1] + [m[s]["revenue"] for m in observed for s in ("actual", "budget")]
    )
    bars = []
    for m in observed:
        entries = []
        for s in ("actual", "budget"):
            v = m[s]["revenue"]
            width = 100 * v / maximum
            entries.append(
                f'<div class="bar-row"><span>{s.title()}</span>'
                f'<div class="track" aria-hidden="true">'
                f'<div class="bar {s}" style="width:{width:.3f}%"></div></div>'
                f'<span>{e(money(v, c))}</span></div>'
            )
        bars.append(f'<div class="pair"><b>{e(m["period"])}</b>'
                    f'<div>{"".join(entries)}</div></div>')
    rows = []
    for unit in report["segments"]:
        ytd = unit["ytd"]
        delta = unit["ytd_variances"]["vs_budget"]["operating_profit"]
        rows.append(
            f'<tr><th scope="row">{e(label(unit["unit"]))}</th>'
            f'<td class="num">{e(money(ytd["actual"]["revenue"], c))}</td>'
            f'<td class="num">{e(money(ytd["budget"]["revenue"], c))}</td>'
            f'<td class="num">{e(money(ytd["actual"]["operating_profit"], c))}</td>'
            f'<td class="num">{e(money(ytd["budget"]["operating_profit"], c))}</td>'
            f'<td class="num {e(delta["direction"])}">'
            f'{e(signed_money(delta["delta_minor"], c))}</td></tr>'
        )
    review = "".join(
        f'<div class="note"><span class="id">{e(item["fact_id"])}</span>'
        f'<p><b>{e(item["statement"])}</b></p>'
        f'<p class="muted">Follow-up: {e(item["follow_up"])}</p></div>'
        for item in report["commentary"]["items"]
    )
    fy_rows = []
    for m in METRICS:
        fy = seg["full_year"]
        d = seg["full_year_variances"]["vs_budget"][m]
        fy_rows.append(
            f'<tr><th scope="row">{e(LABELS[m])}</th>'
            f'<td class="num">{e(value_text(fy["latest_estimate"][m], m, c))}</td>'
            f'<td class="num">{e(value_text(fy["budget"][m], m, c))}</td>'
            f'<td class="num {e(d["direction"])}">{e(delta_text(d,m,c))}</td></tr>'
        )
    notes = f'{len(report["material_variances"])} material unit/account flags'
    reconciled = signed_money(report["profit_bridge"]["sum_minor"], c)
    return f"""<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Management reporting · {e(report['as_of'])}</title>
<style>{CSS}</style></head>
<body><main>
<header><p class="eyebrow">Financial performance · FP&amp;A</p>
<h1>Management reporting</h1><p>{e(report['as_of'])} close · {e(c)}
 · {len(report['scope']['business_units'])} business units</p>
<p class="notice">{e(report_notice(report))}</p>
<p class="muted">Scope: simplified operating P&amp;L. Commentary: {e(report['commentary']['mode'])}.</p></header>
<div class="grid">{"".join(cards)}</div>
<section><h2>Monthly revenue · YTD actual vs budget</h2>
<div class="legend"><span><i class="dot actual"></i>Actual</span>
<span><i class="dot budget"></i>Budget</span></div>
<div class="charts">{"".join(bars)}</div></section>
<section><h2>Business-unit performance · YTD</h2><div class="table-wrap">
<table><thead><tr><th>Business unit</th><th class="num">Actual revenue</th>
<th class="num">Budget revenue</th><th class="num">Actual operating profit</th>
<th class="num">Budget operating profit</th><th class="num">Δ profit</th></tr></thead>
<tbody>{"".join(rows)}</tbody></table></div>
<p class="muted">{e(notes)}; total profit bridge reconciles to {e(reconciled)}.</p></section>
<section><h2>Full-year latest estimate</h2>
<p class="muted">Actuals through cutoff + remaining-month forecast.</p>
<div class="table-wrap"><table><thead><tr><th>Metric</th>
<th class="num">Latest estimate</th><th class="num">Budget</th>
<th class="num">Variance</th></tr></thead><tbody>{"".join(fy_rows)}</tbody></table></div></section>
<section><h2>Management review · evidence-linked commentary</h2>
<p class="muted">Follow-ups are review questions, not established causes.
Numbers are computed from source records, not generated by a model.</p>{review}</section>
<footer>Input rows: {report['scope']['input_rows']} · Source SHA-256:
<code>{e(report['scope']['source_sha256'])}</code><br>
For full comparisons, review the metrics CSV and report JSON. No external resources loaded.</footer>
</main></body></html>
"""


def render_outputs(report: dict) -> dict[str, str]:
    return {
        "report.json": json.dumps(report, indent=2, ensure_ascii=False) + "\n",
        "metrics.csv": metrics_csv(report),
        "variance_flags.csv": flags_csv(report),
        "summary.md": summary_md(report),
        "dashboard.html": dashboard(report),
    }
