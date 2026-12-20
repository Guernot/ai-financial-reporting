# Revenue planning and order-to-revenue simulation

[Open the live Revenue Planning cockpit](https://guernot.github.io/ai-financial-reporting/planning.html).

This original portfolio demonstration models a fictional subscription/services business. It reuses the same independently generated CRM snapshots as the CRM cockpit; 60 opening renewal contracts and 36 expired prior-year projects are generated independently, and order records derive from fictional won opportunities. No source customer, employer, private workbook or financial record is published. The standalone FP&A P&L dataset remains separate. Imported CRM snapshots are **not** automatically linked to these fictional contracts.

## Version calendar and controls

| Cycle | F1 | F2 | F3 frozen quarter end |
| --- | --- | --- | --- |
| FC3+9 | 2026-03-17 | 2026-03-24 | 2026-03-31 |
| FC6+6 | 2026-06-12 | 2026-06-19 | 2026-06-30 |
| FC9+3 | 2026-09-16 | 2026-09-23 | 2026-09-30 |

Latest estimate: 2026-12-18. Cycle names and submission dates are an illustrative workflow; F1 and F2 are preliminary submissions with a cutoff at the last completed month, while F3 represents the quarter-end snapshot with 3, 6 or 9 completed months. Earlier snapshots do not contain later opportunities or terminal outcomes. The initial planning view selects FC6+6 F3 versus FC3+9 F3 so the actual / remaining-year forecast split is visible. Select any prior version, month, quarter, year, rep, region, segment and scenario (weighted, commit or commit plus upside). All dimensions apply consistently across the same demo portfolio; empty denominators are N/A.

## Recognition and billing model (not a real general ledger)

- Commercial **bookings**: CRM won opportunity amount on actual close date. Booking outlook is signed plus eligible scenario amounts, reconciled to the CRM engine.
- Opening contracts are the exact renewal-register baseline, starting 12 months before their fixed due month. Prior-year-only fictional project contracts expire before 2026; both sets contribute to the modelled 2025 comparison.
- Every won opportunity becomes a modelled order with same value, attributable owner, region and segment. For new business and expansion, term is a deterministic 6, 12 or 24 months based on synthetic ID; renewals have 12 months. Service starts the month following commercial close, or the due month if later. Late renewals can therefore have a service gap. Closed months use schedules for contracts signed as of the selected version only. Full months, not day-level proration.
- Contract amount is allocated over term in cents; residual cents go to earliest months. Schedule total must equal order value. Bills are modelled monthly or quarterly in advance; full-term billing also reconciles to contract value. Invoices, collection, refunds, cash, taxes, FX, credit notes, IFRS/GAAP compliance and general-ledger postings are **not** evidenced.
- Eligible open deals receive an expected start and scenario-adjusted amount (weighted probability rounded per deal, full Commit, or full Commit + Upside), allocated in the same way separately. Projected service can only contribute after the closed-month cutoff. Projected invoice schedules are inspectable but excluded from signed billing totals.
- **Revenue outlook** = completed modelled service + secured future service + projected pipeline service. Operating plan is a fixed illustrative benchmark: opening service schedule for each month + 40% of that month's fixed booking target. Prior-year model is service from opening and expired project schedules in the same calendar month of 2025, not audited financial data. No scenario or version changes the OP or PY values.
- The bridge reconciles revenue outlook change to the three component changes (completed, secured, pipeline). Reclassification between completed and future months is not an economic driver; avoid interpreting buckets as causes. Booking outlook delta is separate.

## Renewal management

One opening contract per linked renewal opportunity; baseline and due month are frozen and independent of expected closing movements. In scope by **due month**, not booking month. Closed-won renewal value is capped at opening value for retained baseline; contraction and expansion are separated, lost = full opening value, pending = unresolved baseline. Exact reconciliation: opening baseline = retained + contraction + lost + pending; renewed value = retained + renewal expansion.

Resolved gross retention = retained / (baseline − pending). Resolved net renewal ratio = renewed / (baseline − pending); it is not company-wide NRR and does not include separate cross-sell. Realised cohort retention = retained / entire baseline. An open renewal whose due month is completed is overdue. Open and lost rows remain visible, and early or late wins are attributed to the original due cohort.

## Commercial excellence and exports

Closed-won/lost counts, win rate, won booking amount and mean days from creation to won close are grouped by deal type and booking period. Observed stage matrix compares two whole point-in-time snapshots (all close dates) within dimension scope. It reports same-stage and direct changes, new records and scope transfers, not a historical step-by-step conversion funnel. Review prompts are deterministic calculations and questions, not asserted causes and not AI commentary.

JSON export contains scoped exact minor-unit values, schedules, opening and projected orders, renewal register and bridge. Monthly CSV uses exact integer cents and includes version, date, cutoff, scenario and dimensions. No network calls, no credentials, no actual CRM or ERP integration. The UI defaults to the fictional portfolio and cannot import financial or contract data in this module.

## Verification

Run `node --test tests_web/*.test.mjs` and `python -m unittest discover -s tests -v`. Tests cover canonical stages and legacy mapping, month-end cutoffs, historical truncation/no future data leakage, revenue and billing schedule exact-cent totals, 10 versions × 17 periods × 4 scopes × 3 scenarios (2,040 calculations), invariant operating plan/prior year, version bridge, renewal reconciliation, scope, exports and existing FP&A regression/parity.
