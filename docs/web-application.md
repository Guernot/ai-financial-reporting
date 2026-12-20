# Interactive browser application

Live demo: https://guernot.github.io/ai-financial-reporting/

The browser UI uses an independently implemented deterministic JavaScript engine with the same management-P&L formulas as the Python engine. It runs on static GitHub Pages. The public static mode does not use a backend, third-party runtime library, analytics, cookies, local storage or application API calls. File contents are processed in memory and never submitted as source files. The Content Security Policy disallows application network connections. Public static assets are served by GitHub Pages; downloads of public templates and navigation to the repository are ordinary site requests.

## How to use

1. Start with the fictional sample, or download the CSV/XLSX template.
2. Replace sample rows with approved data matching the [data contract](data-contract.md). Only share authorized data. Even though this application processes inputs locally, enterprise use should be subject to your own security and financial governance review.
3. Import the file, select a closed month, business unit and reference scenario. A rejected import leaves the previous report unchanged.
4. Adjust materiality and apply the thresholds.
5. Export the current scoped report as CSV, JSON or standalone HTML.

The browser validates the entire dataset through the latest actual month found in the file; earlier selected months use only actuals through that month and the supplied forecast thereafter. Each declared business unit must contain revenue, cogs and opex for all actual months from January through latest actual, and all 12 months for budget, forecast, and prior_year. No external unit master is available to detect an entirely absent activity. Selecting the earlier cutoff deliberately ignores later actuals for the FY estimate. The baseline selection applies consistently to the operating statement, estimate, bridge and flagged variances.

## Accepted files

- UTF-8 CSV, comma-delimited or semicolon-delimited (decimal comma accepted only for semicolon-delimited numeric amounts). Exact six-column header from the data contract. Maximum 8 MiB and 100,000 records.
- Standard unencrypted .xlsx files, literal values only, with a visible sheet named `financials` (or the first visible worksheet if no sheet has that name). The six columns A–F must match the contract. Excel periods must be text of form YYYY-MM, not serial dates. No formula cells (even cached ones), macro-enabled, password-protected, legacy XLS or XLSM workbooks; export values to CSV if necessary. Workbook ZIP entry sizes and CRCs are validated; DTDs, external worksheet relationships and unknown cell types are rejected. Only the selected worksheet is read for financial records.

Amounts must be nonnegative, with no thousands separators and no more than two decimal places. The three simplified accounts use positive expense inputs. Calculations use BigInt integer cents and exactly rounded percentages. Charts use floating-point display ratios only; exported amounts retain exact values. JSON stores monetary minor units as decimal strings to avoid JavaScript integer precision loss. CSV stores currency units with two decimals and labels the current scope and comparator. The fiscal year is calendar year. No FX, accounting-system integration, tax or statutory reporting.

Commentary uses deterministic evidence-linked rules; no live generative AI is called by the public site. The optional [local AI reviewer](ai-review.md) uses a loopback-only Python service and explicit consent to send selected aggregate evidence to OpenAI. It cannot change the calculations or return unverified facts or actions. No key is embedded in the webpage. Imported datasets are labeled unverified, even if the user imported the public example manually.

## Run locally and test

From the repository root:

```bash
python3 -m http.server 8080 --directory web
# Open http://localhost:8080/ in a modern browser.
```

For programmatic validation with Python 3.12 and Node.js 24:

```bash
python3 -m unittest discover -s tests -v
node --test tests_web/*.test.mjs
```

The web tests verify parity against the Python implementation for all available reporting months, each unit/consolidation, and all three reference scenarios (72 combinations using the demo). They also check malformed data, missing scenarios, duplicate rows, thresholds, exact arithmetic, exports, fixture fidelity and Excel ZIP integrity. Review tests additionally verify consent, payload data minimization, evidence-catalog parity over the same 72 combinations, and rejection of invalid selections. Local Python tests exercise the review service and its HTTP boundary using a mocked provider. Browser-specific UI and XML handling additionally require browser testing. GitHub Pages serves the published site from the dedicated `gh-pages` branch containing only the static demo assets, not Python source or private inputs. Imports are never committed automatically.
