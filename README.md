# AI Financial Reporting

> **Portfolio case study** · [View the full portfolio](https://guernot.github.io/#case-finance) · [Financial dashboard](https://guernot.github.io/ai-financial-reporting/)
>
> **Business challenge:** Monthly FP&A and pipeline reviews  
> **Demonstration:** Budget-to-actual reporting, CRM snapshots, revenue planning and forecast copilot.  
> **Synthetic reference:** 378 fictional FP&A records · 22 CRM snapshots · 10 forecast versions

**A reproducible FP&A reporting pipeline | Python · Data validation · Business intelligence · Optional AI-assisted management commentary**

A portfolio project by Guernot Exantus, demonstrating how a monthly finance or revenue operations reporting process can be automated from structured financial inputs to a management review pack.

> **Synthetic demonstration.** Every published input, business unit and result is fictional. No employer, customer or proprietary financial data is included. The repository does not connect to any ERP, CRM or live data source.

![Synthetic year-to-date revenue and operating-profit variance preview](examples/variance-preview.png)

**[Open the interactive financial reporting application](https://guernot.github.io/ai-financial-reporting/)** · **[Open the CRM & sales forecast cockpit](https://guernot.github.io/ai-financial-reporting/crm.html)** · **[Open Revenue Planning](https://guernot.github.io/ai-financial-reporting/planning.html)** · **[Open AI Sales Forecast Copilot](https://guernot.github.io/ai-financial-reporting/copilot.html)** — synthetic demos, no installation required.

Import CSV or Excel (.xlsx) locally, select the reporting month, business unit and comparison scenario, configure materiality thresholds, and export the scoped report as CSV, JSON or HTML. The browser performs all calculations; imported files are not sent to a server. The executive summary and review priorities update when the scope changes. See the [web application documentation](docs/web-application.md) for input restrictions, testing and local execution, or [enable live AI review locally](docs/ai-review.md).

## CRM & sales forecasting

The standalone [Revenue Operations workspace](https://guernot.github.io/ai-financial-reporting/crm.html) demonstrates point-in-time CRM snapshots, four open sales stages (Discovery, Qualification, Proposal, Negotiation), closed-won/lost, opportunity probabilities, forecast categories, monthly booking targets, region/segment/rep filtering, cumulative bookings and forecast scenario comparisons. Compare any earlier snapshot to the selected one and investigate a reconciled weighted-forecast movement bridge. A seeded generator produces all fictional opportunities and targets independently of any employer data. Import validated CSV snapshot and target packs locally, download synthetic examples or export the scoped forecast.

Bookings are intentionally kept separate from recognised P&L revenue. See the [CRM data contract and methodology](docs/crm-forecasting.md).

## AI sales forecasting copilot

The [Sales Forecast Copilot](https://guernot.github.io/ai-financial-reporting/copilot.html) fits a horizon-specific regularised logistic model on matured, fictional CRM snapshots, compares it with submitted CRM probabilities and a historical win-rate baseline through point-in-time walk-forward evaluation, and exposes probability calibration, sales-rep reliability (sample-size limits), closing-date movement, a prioritised risk queue, deal-level evidence and exportable weekly forecast meeting agendas. The statistical model runs locally; optional OpenAI prioritisation is consent-gated through the loopback server and receives only validated synthetic aggregates. No real business data or API keys are published. See [methodology and limitations](docs/sales-copilot.md).

## Revenue planning & renewal management

The [Revenue Planning cockpit](https://guernot.github.io/ai-financial-reporting/planning.html) extends the same synthetic CRM population with a fixed opening contract register, illustrative prior-year project contracts, ten dated forecast versions (FC3+9, FC6+6, FC9+3, each with F1/F2/F3, and a December latest estimate), monthly operating plan, exact-cent service and billing schedules, a version movement bridge, renewal retention/exposure, win/loss and observed stage transitions. Examine the complete schedule for any selected order, opening contract or projected opportunity and export the scoped model as JSON or monthly CSV. Twenty-two point-in-time CRM snapshots span March–December 2026.

The planning module is a self-contained **synthetic accounting simulation**, not a ledger, real Salesforce configuration, financial statement or trained predictive model. It does not consume imported CRM data; the standalone FP&A and optional local AI review remain separate. Read the [revenue planning methodology and limitations](docs/revenue-planning.md).

## Business case

At month-end, a finance or commercial operations team needs to compare actual performance with budget, forecast and prior year, identify material variances, reconcile the impact on profit, and review the full-year outlook.

This project automates that repeatable analysis. Financial calculations are deterministic; the optional AI step only prioritizes validated observations and associated review questions.

## Run the demo

Requires Python 3.10 or later (tested on Python 3.12). The core reporting pipeline and offline tests use only the Python standard library.

```bash
git clone https://github.com/Guernot/ai-financial-reporting.git
cd ai-financial-reporting
python3 -m finance_reporting --input data/demo_financials.csv --as-of 2026-06 --synthetic --output out/demo
```

Open `out/demo/dashboard.html` locally in a browser, or read `out/demo/summary.md`. No API key, internet connection or paid service is needed for report generation. Use a new output directory for each run; an existing output is refused.

## Example: June 2026 reporting close

The included dataset contains **378 records**, three fictional business units and four reporting scenarios. The actuals cover January–June; plan, forecast and prior year cover all twelve months.

| KPI | Actual / latest estimate | Budget | Variance |
| --- | ---: | ---: | ---: |
| YTD revenue | €6,824,160 | €7,170,000 | −4.82% |
| YTD operating profit | €1,329,084 | €1,658,400 | −19.86% |
| YTD operating margin | 19.48% | 23.13% | −3.65 pp |
| FY latest estimate revenue | €15,020,460 | €15,276,000 | −1.67% |
| FY latest estimate operating profit | €3,286,109 | €3,597,600 | −8.66% |

Four material business-unit/account variances meet the default review thresholds. The profit bridge reconciles the consolidated YTD operating-profit variance of **−€329,316** exactly. These are calculated results from fictional inputs, not observed company performance.

## Deliverables

| Output | Use |
| --- | --- |
| [Management summary](examples/demo_output/summary.md) | Management-ready narrative and financial tables |
| [HTML dashboard](examples/demo_output/dashboard.html) | Self-contained report; download and open locally |
| [Structured JSON report](examples/demo_output/report.json) | Machine-readable calculations and evidence IDs |
| [Metrics CSV](examples/demo_output/metrics.csv) | Consolidated and business-unit comparisons; downstream BI tools |
| [Material variance flags CSV](examples/demo_output/variance_flags.csv) | Threshold-based review list |
| [SHA-256 manifest](examples/demo_output/manifest.json) | Input provenance and output integrity checks |

## How it works

```mermaid
flowchart TD
    A[Monthly financial CSV] --> B[Validate schema and scenario coverage]
    B --> C[Deterministic KPIs and profit bridge]
    C --> D[Materiality flags and evidence catalog]
    D --> E[Offline rules or optional OpenAI selection]
    E --> F[Validate selected evidence and review actions]
    C --> G[Generate reporting pack]
    F --> G
    G --> H[HTML / Markdown / JSON / CSV / manifest]
```

- Strict ingestion rejects missing records, duplicates, invalid amounts, unsupported scenarios, mixed currencies and actuals beyond the reporting cutoff.
- Results include consolidated and business-unit YTD comparisons, gross cost and operating expense metrics, operating profit, operating margin, and full-year latest estimate.
- Financial amounts use integer cents. Variances compare actual minus reference; expense increases are unfavorable. Margins use percentage-point comparisons.
- Full-year latest estimate uses actuals through the cutoff plus the supplied forecast for the remaining months. This is not a predictive forecasting model.
- The materiality thresholds default to 25,000 currency units and 5%; both can be configured. Variance flags identify review priorities, not proven causes.
- The [data contract and calculation methodology](docs/data-contract.md) defines all required fields and boundaries.

## Optional AI-assisted commentary

### Interactive application

The public GitHub Pages demo stays offline. The optional loopback-only Python service supports a live review of the currently selected reporting scope, with preview and explicit consent for each OpenAI request. Financial calculations stay in the browser; only selected aggregate facts are sent. The API key stays in the local server environment. [Local setup, data boundaries and verification](docs/ai-review.md).

### Command-line reporting

The default `offline` mode uses deterministic rules, not generative AI. The optional `openai` mode uses the OpenAI Responses API with structured output to select evidence IDs and permissible follow-up actions. The model receives a limited catalog of derived financial observations, not the original CSV. It cannot change calculations or introduce arbitrary numeric claims into the report. Invalid selections are rejected rather than published.

To use the live integration, configure `OPENAI_API_KEY` securely in your local environment. Choose a supported OpenAI model that supports Structured Outputs and explicitly permit transmission of derived data:

```bash
python3 -m finance_reporting --input data/demo_financials.csv --as-of 2026-06 \
  --synthetic --output out/ai-demo --mode openai --model YOUR_MODEL_ID \
  --allow-external-data
```

External processing may incur API charges. Do not send confidential financial data without authorization. The implementation requests `store: false`; this is not a blanket guarantee of zero provider retention. Live API access has not been exercised in this project validation; response handling is covered using mocked API responses. No secrets are included.

References: [OpenAI Structured Outputs](https://platform.openai.com/docs/guides/structured-outputs) and [Responses API](https://platform.openai.com/docs/api-reference/responses/create).

## Verification and reproducibility

```bash
python3 -m unittest discover -s tests -v
node --test tests_web/*.test.mjs
```

Tests cover ingestion, completeness, cutoff enforcement, scenario comparisons, exact profit reconciliation, zero denominators, materiality, invalid AI responses, offline execution, deterministic output and output hashes.

Regenerate the fictional dataset:

```bash
python3 tools/generate_demo.py --output data/demo_financials.csv
```

To regenerate the optional README preview chart, install Matplotlib in an isolated environment and run:

```bash
python3 -m pip install matplotlib
python3 tools/plot_demo.py
```

## Project structure

```text
finance_reporting/   ingestion, calculations, commentary, reporting and CLI
data/                fictional financial input
examples/            reproducible report pack and visual preview
docs/                data contract and methodology
tests/               unit and integration tests
tools/               synthetic data and chart generators
web/                 browser application and fictional templates
tests_web/           JavaScript tests and Python parity checks
```

## Scope and next steps

This is an executable portfolio prototype, not audited production finance software or a statutory reporting engine. It intentionally excludes ERP credentials, actual ledgers, currency translation, consolidation eliminations, tax and accounting-standard adjustments, financial advice and automatic root-cause assertions. Real deployment would require an approved data pipeline, access controls, accounting review, and business-specific testing. Scheduling and n8n/Make orchestration are possible future integrations; they are not implemented here.

**Author:** Guernot Exantus · Revenue Operations, Business Intelligence & AI-enabled Business Automation
