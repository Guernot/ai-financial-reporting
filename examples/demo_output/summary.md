# Management report · 2026-06

> **SYNTHETIC DEMO — fictional input data**

Commentary mode: `offline_rules`.
Operating profit is revenue less COGS and OPEX; not statutory earnings.

## YTD performance

| Metric | Actual | Budget | vs Budget | vs Forecast | vs PY |
| --- | ---: | ---: | ---: | ---: | ---: |
| Revenue | EUR 6,824,160.00 | EUR 7,170,000.00 | −EUR 345,840.00 (-4.82%) | −EUR 425,340.00 (-5.87%) | +EUR 171,060.00 (+2.57%) |
| Cost of goods sold | EUR 3,680,676.00 | EUR 3,794,100.00 | −EUR 113,424.00 (-2.99%) | −EUR 144,185.00 (-3.77%) | +EUR 157,989.00 (+4.48%) |
| Operating expenses | EUR 1,814,400.00 | EUR 1,717,500.00 | +EUR 96,900.00 (+5.64%) | +EUR 62,550.00 (+3.57%) | +EUR 165,600.00 (+10.04%) |
| Operating profit | EUR 1,329,084.00 | EUR 1,658,400.00 | −EUR 329,316.00 (-19.86%) | −EUR 343,705.00 (-20.55%) | −EUR 152,529.00 (-10.29%) |
| Operating margin | 19.48% | 23.13% | -3.65 pp | -3.60 pp | -2.79 pp |

## Full-year latest estimate

Actuals through cutoff plus supplied forecast for remaining months.

| Metric | Latest estimate | Budget | Variance |
| --- | ---: | ---: | ---: |
| Revenue | EUR 15,020,460.00 | EUR 15,276,000.00 | −EUR 255,540.00 (-1.67%) |
| Cost of goods sold | EUR 8,002,861.00 | EUR 8,081,400.00 | −EUR 78,539.00 (-0.97%) |
| Operating expenses | EUR 3,731,490.00 | EUR 3,597,000.00 | +EUR 134,490.00 (+3.74%) |
| Operating profit | EUR 3,286,109.00 | EUR 3,597,600.00 | −EUR 311,491.00 (-8.66%) |
| Operating margin | 21.88% | 23.55% | -1.67 pp |

## Evidence-linked management review

- **ytd_operating_profit** — YTD operating profit: EUR 1,329,084.00 actual versus EUR 1,658,400.00 budget; variance −EUR 329,316.00 (-19.86%) [unfavorable].
  - Suggested follow-up (not a proven cause): Review gross margin and operating expense movements.
- **ytd_revenue** — YTD revenue: EUR 6,824,160.00 actual versus EUR 7,170,000.00 budget; variance −EUR 345,840.00 (-4.82%) [unfavorable].
  - Suggested follow-up (not a proven cause): Reconcile volume, pricing and mix using sales detail.
- **fy_operating_profit** — Full-year latest estimate operating profit: EUR 3,286,109.00 versus EUR 3,597,600.00 budget; −EUR 311,491.00 (-8.66%).
  - Suggested follow-up (not a proven cause): Validate remaining-month forecast assumptions.
- **driver_consumer_revenue** — Consumer revenue contributes −EUR 461,280.00 to the YTD operating-profit variance versus budget (actual EUR 2,838,720.00; budget EUR 3,300,000.00).
  - Suggested follow-up (not a proven cause): Reconcile volume, pricing and mix using sales detail.
- **driver_consumer_cogs** — Consumer cost of goods sold contributes +EUR 153,996.00 to the YTD operating-profit variance versus budget (actual EUR 1,760,004.00; budget EUR 1,914,000.00).
  - Suggested follow-up (not a proven cause): Reconcile spend, timing and cost classifications.

## YTD operating-profit variance bridge

| Business unit | Account | Contribution to actual vs budget |
| --- | --- | ---: |
| Consumer | Revenue | −EUR 461,280.00 |
| Consumer | Cost of goods sold | +EUR 153,996.00 |
| Enterprise | Revenue | +EUR 144,480.00 |
| Consumer | Operating expenses | −EUR 59,400.00 |
| Services | Revenue | −EUR 29,040.00 |
| Enterprise | Cost of goods sold | −EUR 24,240.00 |
| Services | Operating expenses | −EUR 20,625.00 |
| Enterprise | Operating expenses | −EUR 16,875.00 |
| Services | Cost of goods sold | −EUR 16,332.00 |
| **Consolidated variance** | | **−EUR 329,316.00** |

## Material variance flags

**4** unit/account observations.
These are threshold-based review flags, not explanations or errors.

| Unit | Account | Actual minus budget | Relative | Direction |
| --- | --- | ---: | ---: | --- |
| Consumer | Revenue | −EUR 461,280.00 | -13.98% | unfavorable |
| Consumer | Cost of goods sold | −EUR 153,996.00 | -8.05% | favorable |
| Enterprise | Revenue | +EUR 144,480.00 | +6.02% | favorable |
| Consumer | Operating expenses | +EUR 59,400.00 | +8.00% | unfavorable |

## Scope and provenance

- Input rows: 378.
- Input SHA-256: `572a63d32edcdd3ed75aca59701f0056d74f4b51f017c5ce1c43647cdf21c993`.
- Prior year is aligned to the same reporting months.
- When a comparison denominator is zero, the percentage is N/A.
- Values are calculated from inputs; no accounting system or live source was connected.
