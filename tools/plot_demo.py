"""Create a portfolio chart from a generated report (optional matplotlib)."""
from __future__ import annotations

import argparse
import json
from pathlib import Path


def plot(report_path: Path, output: Path) -> None:
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    report = json.loads(report_path.read_text())
    if not report["synthetic"]:
        raise ValueError("This public preview generator requires synthetic data.")
    months = [m for m in report["monthly"] if m["actual"] is not None]
    c = report["currency"]
    actual = [m["actual"]["revenue"] / 100_000_000 for m in months]
    budget = [m["budget"]["revenue"] / 100_000_000 for m in months]
    drivers = report["profit_bridge"]["drivers"]
    impacts = [d["profit_impact_minor"] / 100_000 for d in drivers]
    names = [f"{d['unit'].replace('_',' ').title()} · {d['account'].upper()}"
             for d in drivers]
    teal, blue, red, ink = "#087e83", "#5a71a9", "#ba414e", "#173047"
    plt.rcParams.update({"font.family": "DejaVu Sans", "font.size": 10,
                         "axes.labelcolor": ink, "xtick.color": "#526273",
                         "ytick.color": "#526273", "text.color": ink})
    fig, (ax, bridge) = plt.subplots(1, 2, figsize=(14.5, 6.5),
                                    gridspec_kw={"width_ratios": [1, 1.3]})
    fig.patch.set_facecolor("#ffffff")
    fig.text(0.055, 0.947, "SYNTHETIC DEMO · FP&A PERFORMANCE",
             color=teal, fontsize=11, weight="bold")
    fig.text(0.055, 0.89, "YTD revenue and operating-profit variance",
             fontsize=21, weight="bold", color=ink)
    fig.text(0.055, 0.85, f"Reporting cut-off {report['as_of']}  |  "
             f"{c}  |  fictional monthly business-unit data", color="#526273")
    x = list(range(len(months)))
    ax.bar([i - .19 for i in x], actual, width=.38, color=teal, label="Actual")
    ax.bar([i + .19 for i in x], budget, width=.38, color=blue, label="Budget")
    ax.set_xticks(x, [m["period"][5:] for m in months])
    ax.set_xlabel("Month (MM)")
    ax.set_ylabel(f"Revenue ({c} million)")
    ax.set_ylim(0, max(actual + budget) * 1.21)
    ax.set_title("Monthly revenue · actual vs budget", loc="left", weight="bold")
    ax.legend(frameon=False, loc="upper left", ncol=2)
    ax.grid(axis="y", alpha=.17)
    ax.set_axisbelow(True)
    positions = list(range(len(names)))
    bridge.barh(positions, impacts, color=[teal if v >= 0 else red for v in impacts])
    bridge.set_yticks(positions, names)
    bridge.invert_yaxis()
    span = max([1] + [abs(v) for v in impacts])
    bridge.set_xlim(min(impacts + [0]) - span*.20, max(impacts + [0]) + span*.25)
    bridge.axvline(0, color="#7c8d9e", linewidth=.8)
    bridge.set_title("Profit bridge · contribution by unit/account", loc="left", weight="bold")
    bridge.set_xlabel(f"Contribution to actual vs budget ({c} thousand)")
    for y, val in enumerate(impacts):
        bridge.annotate(f"{val:+,.1f}", (val, y),
                        xytext=(-4 if val < 0 else 4, 0),
                        textcoords="offset points", va="center",
                        ha="right" if val < 0 else "left", color=ink, fontsize=9)
    bridge.grid(axis="x", alpha=.15)
    bridge.set_axisbelow(True)
    for a in (ax, bridge):
        for spine in ("top", "right", "left"):
            a.spines[spine].set_visible(False)
        a.spines["bottom"].set_color("#dce5ed")
        a.tick_params(length=0)
    net = report["profit_bridge"]["sum_minor"] / 100_000
    fig.text(0.055, 0.045, f"Reconciled YTD profit variance: {net:+,.1f} {c}k. "
             "Contributions are arithmetic, not proven business causes.",
             color="#526273", fontsize=10)
    fig.subplots_adjust(left=.07, right=.975, top=.76, bottom=.15, wspace=.46)
    output.parent.mkdir(parents=True, exist_ok=True)
    fig.savefig(output, dpi=120, facecolor="white",
                metadata={"Description": "Synthetic FP&A demonstration"})
    plt.close(fig)


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--report", type=Path, default=Path("examples/demo_output/report.json"))
    p.add_argument("--output", type=Path, default=Path("examples/variance-preview.png"))
    args = p.parse_args()
    plot(args.report, args.output)
