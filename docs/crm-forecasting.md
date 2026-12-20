# CRM & booking forecast cockpit

[Open the live synthetic demo](https://guernot.github.io/ai-financial-reporting/crm.html).

The CRM module demonstrates an original commercial reporting workflow using independently generated fictional accounts, sales reps, regions, segments and deals. No actual corporate data, CRM configuration or workbook contents are included. Twenty-two point-in-time snapshots spanning March–December 2026 and a full-year monthly booking target grid are generated deterministically in the browser. The FP&A module calculates accounting-style operating P&L from a separate financial dataset. **Bookings and recognised revenue are not interchangeable**: no booking amount is added to recognised revenue. The [Revenue Planning model](revenue-planning.md) uses a separate fictional opening contract register and simulated schedules linked to the same demo CRM. It does not join imported CRM records or any real ledger.

## Import contract

From the cockpit, download the two synthetic example CSVs. Replace the data with authorised, validated exports (UTF-8 with comma delimiter, maximum 8 MiB each; exact header as specified below) and select both files. No data is uploaded by this static app. Inputs stay in browser memory; exports are explicit, and resetting or reloading restores the demo.

Opportunity snapshot CSV (maximum 50,000 data rows):

```csv
snapshot_date,opportunity_id,account,owner,region,segment,deal_type,stage,forecast_category,probability_pct,amount,currency,expected_close_date,created_date,last_activity_date,actual_close_date
```

Each row represents one opportunity as known at one snapshot date. Complete historical snapshots are required: every previously seen ID must appear in later captures, including won and lost deals. New IDs must have a creation date after the preceding snapshot; this prevents retrospective insertion without a new historical baseline. Actual close cannot be after the snapshot. This prototype rejects restatement of terminal outcome, amount, actual close or attribution (owner/region/segment) without separate reconciliation. One planning year and one currency; dates ISO YYYY-MM-DD; amounts positive with up to two decimal places. Opportunity type: `new_business`, `renewal`, `expansion`. Open stages: `discovery`, `qualification`, `proposal`, `negotiation`. Legacy V4 imports map `prospecting` to `discovery` and `contracting` to `negotiation` while preserving submitted probability and amount. Existing `discovery` and `qualification` stages retain their labels; imported chronology is not reinterpreted. Terminal stages: `closed_won`, `closed_lost`. Open categories: `pipeline`, `upside`, `commit`, `omitted`; closed category: `closed`. Open probability is integer 1–99, closed-won 100 and closed-lost 0. Open deals have blank actual_close_date.

Target CSV (maximum 20,000 data rows):

```csv
month,owner,region,segment,currency,target
```

Targets must include one nonnegative amount for all 12 months for every owner/region/segment combination in either input. The target grain is declared explicitly, so no deal count or duplicate join can multiply targets. Filtering by any available dimension applies equally to actual bookings, eligible pipeline and targets. Zero targets/denominators are marked N/A where necessary.

## Calculations

Each calculation uses the selected snapshot, selected calendar booking horizon (month, quarter or year), and selected region, segment and rep. No records from later snapshots are used.

- **Booked**: amount of closed-won opportunities with actual close date in the horizon.
- **Gross scheduled pipeline**: open deals with expected close in horizon before exclusions; stage/category distributions include overdue/omitted deals and are explicitly labelled scheduled.
- **Eligible open pipeline**: open, not omitted, expected close in horizon on or after snapshot date. Excluded deals remain visible for quality review.
- **Weighted pipeline**: eligible amount × stored probability, rounded per deal to integer minor units.
- **Commit outlook**: booked + eligible Commit amounts at full value.
- **Weighted outlook**: booked + weighted eligible pipeline for all open categories except omitted.
- **Best case**: booked + eligible Commit and Upside amounts at full value. Weighted can exceed Best case because early pipeline is included in weighted but excluded from Best case. These are distinct operational scenarios, not guaranteed upper and lower bounds.
- **Remaining gap**: max(target − booked, 0). Coverage = eligible open pipeline / positive remaining gap; N/A if no gap.
- **Win rate**: won count / (won + lost count), based only on deals closed in the horizon and known at the snapshot. Stage distribution is not a stage-conversion rate.
- **Movement bridge**: weighted outlook in an earlier snapshot + sum of per-ID changes = current weighted outlook. Each nonzero change belongs to one bucket, with precedence new opportunity, scope transfer, closed won, closed lost, closing-period movement, eligibility, then value/probability change. The bucket indicates observed movement, not an established cause.
- **Pipeline hygiene**: overdue expected close, more than 21 days since last activity, Commit below 75% probability, Commit before negotiation, renewals due within 30 days and below proposal stage, and omitted category. These are illustrative, adjustable-in-code operational review rules, not universal Salesforce policy.

The public app has no third-party calls. Imports are labelled unverified. Export deal CSV includes scope, exact minor units, currency, forecast eligibility, and flags; text starting with spreadsheet formula operators is neutralised. Export JSON contains exact monetary strings, full scoped metrics, deal details and the reconciled bridge. Both are local outputs; do not publicly share exports containing real data.

## Verification

```bash
node --test tests_web/*.test.mjs
python3 -m unittest discover -s tests -v
```

Tests verify exact forecast amounts, snapshot chronology, target completeness, category and terminal-state validation, formula-injection mitigation, all declared periods and multiple scope combinations, and reconciliation of forecast transitions. This is a prototype, not a live Salesforce connector, a probability-calibrated machine learning model, an ERP system or AI-generated forecasting.
