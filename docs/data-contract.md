# Data contract and methodology

## Input

UTF-8 CSV with the following six columns, in this order:

| Field | Contract |
| --- | --- |
| period | Reporting-year month, YYYY-MM (2000–2099). Prior-year values are aligned to the corresponding reporting-year month. |
| business_unit | Lowercase identifier, beginning with a letter; letters, digits and underscores, up to 40 characters. |
| scenario | actual, budget, forecast, prior_year |
| account | revenue, cogs, opex |
| currency | One consistent three-letter uppercase currency code; two-decimal amounts assumed. No foreign-exchange conversion or currency master validation. |
| amount | Non-negative decimal amount in currency units, no thousands separator, at most two decimal places. Costs are positive inputs. |

Example row (fictional):

```csv
period,business_unit,scenario,account,currency,amount
2026-01,consumer,budget,revenue,EUR,500000.00
```

For every business unit and account, actuals must exist for every month from January through the supplied cutoff. Budget, forecast and prior year must exist for January–December. Explicit zero amounts are required where applicable. Each month/unit/scenario/account combination must be unique. A missing entire business unit cannot be detected without an external unit master; the pipeline checks the set of units present in the file.

## Calculation rules

- Operating profit = revenue − COGS − OPEX.
- Operating margin = operating profit / revenue × 100 (undefined when revenue is zero).
- YTD: January through cutoff, same period for actual, budget, forecast and aligned prior year.
- Full-year estimate: YTD actual plus remaining-month forecast. Full-year comparisons use all twelve months of the reference scenario.
- Monetary variance = subject − reference. Relative variance = variance / absolute reference × 100, undefined for a zero reference. Percentage-point variance is used for margins.
- Favorability: higher revenue/profit/margin is favorable; higher cost is unfavorable. Equal amounts are neutral; an undefined margin difference is unavailable.
- Profit variance bridge: each unit contributes its revenue variance minus its COGS and OPEX variances. Contributions must reconcile exactly to consolidated YTD operating-profit variance.
- Material flags: unit/account YTD actual versus budget, requiring both absolute and relative thresholds; if the budget is zero, the absolute threshold applies. Flags are not accounting errors or diagnoses.
- Monetary calculations use two-decimal minor units represented by integers; percentage presentation uses decimal rounding.

The account set is deliberately simplified. Operating profit here is not a statutory earnings measure. The forecast is provided, not estimated by a machine learning system. The data cannot establish volume/price/mix, causal drivers, or business explanations without additional evidence.

## Narrative policy

The offline selector ranks predefined facts and associated follow-up questions. The optional live selector can only return permitted IDs, which are checked before rendering trusted text. The full report retains financial results independently of the selection. The model is not asked to calculate or freely generate management commentary. Follow-up questions indicate possible investigations, never validated causes.

## Provenance and retention

Every report contains the input hash and a manifest of output byte lengths and SHA-256 hashes. The offline demonstration is reproducible from the checked-in fictional input. The manifest does not sign or certify data authenticity. Output generation refuses existing directories.

Keep actual business datasets, generated confidential reports and API keys out of this public repository. The optional external API mode requires an explicit flag and may send sensitive aggregate observations. Use only approved data and services.
