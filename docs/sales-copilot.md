# Sales forecasting copilot

An independent, browser-based synthetic demonstration by Guernot Exantus. It uses the same fictional CRM snapshot history as the CRM and revenue planning modules. The stages remain Discovery, Qualification, Proposal, Negotiation, Closed Won and Closed Lost. The copilot does not import real records, connect to Salesforce or feed model scores into the accounting simulation.

## Forecast scope and model

Choose an as-of capture, compare capture, 30/60/90 calendar-day horizon, region, segment and sales rep. Eligible observations are open, non-omitted opportunities with expected close between the as-of date and inclusive horizon end. The model estimates the probability of a **closed-won actual close after the origin and on or before the deadline**; not eventual win probability, recognised revenue, or cash receipts. The fictional source has expected close dates only in 2026 and its last snapshot is 18 December 2026. Horizons extending into 2027 are therefore incomplete business coverage, not a 2027 forecast. Future labels are unavailable until the first snapshot at or after the horizon end. A closed-won recorded after the deadline is a non-win for that horizon. Closed lost, still open, or a later win are also non-wins.

For each horizon independently, train an L2-regularised logistic regression with 13 bounded observed features (CRM probability, stage indicators, forecast category indicators, renewal/expansion, expected close distance, opportunity age, inactivity, observed closing date pushes and cumulative delay). Training is portfolio-wide, using the latest matured observation per unique opportunity, only outcomes observable by the forecast date, excluding all currently eligible candidate IDs. The minimum sample is 30 distinct deals with at least five wins and five non-wins. If insufficient, no model prediction is displayed. Fixed gradient descent parameters: 350 iterations, learning rate 0.22, L2 penalty 0.035 (intercept unpenalised). Output rounded to basis points; booked-value expectations use exact integer minor units with half-up rounding. Conditional estimates are associations; model contributions are signed log-odds terms, not causal drivers. Filters change reporting scope, not training.

## Historical validation

Walk-forward evaluation fits an independent model at each earlier capture using only then-known outcomes and excluding its eligible candidate IDs. Score an opportunity only once across folds, at the first sufficiently trained, matured prediction. For the displayed capture, all evaluation outcomes were observed by that date. The Brier score is the mean squared difference between probabilities and binary outcomes (0 is perfect, 1 is worst); smaller is better. Compare the CRM probabilities (which may refer to eventual wins rather than the chosen horizon), learned probabilities, and a constant fold-specific training win rate. Calibration bands compare mean predictions and observed win rates; seller tables show unique outcomes and suppress rate and score metrics below eight occasions; Commit win rate suppressed below eight Commit observations. These are not employee performance rankings. Reported exposure-weighted values use original amounts at the prediction date, not actual signed amounts.

The synthetic generator is not a faithful distribution of any actual employer. It does not establish predictive validity on company data. Any real deployment requires prospective validation, a longer history spanning multiple years, horizon-specific labels, drift monitoring, and approvals for data handling. No hyperparameter selection based on test scores was performed. The model may be worse than a simple baseline in particular filters or windows.

## Slippage, risks and weekly meeting

The earlier eligible cohort uses the same horizon end as the current report. Every earlier opportunity is assigned exactly one observed movement bucket, with original amounts and counts reconciling. Current date movements compare both captures and include only unchanged-scope open deals with at least one date within the horizon. New entrants are shown separately at current amounts. This is a schedule movement view, not a claim of causality or lost revenue.

Risk queue includes overdue, omitted and newly pushed-out records alongside scored opportunities. Fixed flags include an overdue close, inactivity over 21 days, observed date pushes, inconsistent Commit fields, model probability below 50%, CRM probability at least 20 percentage points above model, or near-term renewal in an early stage. High priority is a deterministic review heuristic, not an observed loss. The diagnosis provides the opportunity's historical snapshots, model contributions and an evidence-based question. The agenda, risk register and evidence report export locally as Markdown, CSV and JSON. JSON monetary values are strings in minor units; probabilities in basis points where indicated; historical rates and Brier scores are decimal fractions.

## Optional local AI review

The public GitHub Pages application performs statistical calculations and writes a deterministic evidence-based meeting agenda without an external AI call, API key or installation. For optional OpenAI prioritisation, clone the repository and launch its loopback server:

```sh
# Without AI:
python -m finance_reporting.web_server
# Optional: configure OPENAI_API_KEY securely in your local environment.
# Set OPENAI_MODEL to a supported model available in your account.
python -m finance_reporting.web_server --enable-ai
```

Open `http://127.0.0.1:8765/copilot.html`. The local AI option previews a strict aggregate-only request with fixed fields (date, horizon, counts, amounts and evaluation scores); no names, opportunity IDs, individual records, user-entered prompts or API credentials. The API validates explicit consent, exact keys, allowed numbers and identities before sending reconstructed evidence to OpenAI. Structured results may select or reorder approved fact/action IDs; the browser reconstructs statements from locally calculated numbers, rejecting unexpected outputs. This provides optional agenda prioritisation, not model training, data enrichment or unaudited free-text analysis. External API charges may apply. The synthetic flag is not proof of provenance if someone calls the endpoint manually; never use real aggregates with this demonstration. No real provider call is needed to run the tests; the optional endpoint is tested with mocked responses.

## Verification

```sh
node --test tests_web/*.test.mjs
python -m unittest discover -s tests -v
```

The tests cover future-capture truncation invariance, distinct mature IDs, excluded train/test overlap, cohort reconciliation, deterministic horizons, evidence exports, strict aggregate consent and provider output allowlisting.
