# Local AI-assisted management review

The [public interactive demo](https://guernot.github.io/ai-financial-reporting/) runs without OpenAI requests. For an actual model-assisted review, run the same browser application with the optional local Python server on your own computer.

## Setup

Python 3.10 or later is required; no third-party Python dependencies are required. Clone the repository if you have not already done so:

```bash
git clone https://github.com/Guernot/ai-financial-reporting.git
cd ai-financial-reporting
```

If you already have a clone, update it to the current main branch using your usual Git workflow. Run the offline server without a key:

```bash
python3 -m finance_reporting.web_server
```

To enable OpenAI instead, obtain your own API key and confirm that your API project has billing and access to a model that supports both the Responses API and Structured Outputs. See the [official model catalog](https://developers.openai.com/api/docs/models) and [Structured Outputs guide](https://developers.openai.com/api/docs/guides/structured-outputs). In macOS's default zsh shell, enter the following commands (the key will not be displayed):

```zsh
read -s "OPENAI_API_KEY?OpenAI API key: "
echo
export OPENAI_API_KEY
read "OPENAI_MODEL?Supported OpenAI model ID: "
export OPENAI_MODEL
python3 -m finance_reporting.web_server --enable-ai
```

Use your actual model ID, not a display name from ChatGPT. Never paste your API key into a GitHub file, browser form, commit or chat. Open [http://127.0.0.1:8765/](http://127.0.0.1:8765/) in the browser on the same computer. Start with the synthetic demo. To generate each AI review, inspect the aggregate payload, authorize the transfer and select **Generate AI review**. The dashboard displays the selected model and the provenance of the review. Changing the report scope clears the previous AI result; each new request requires consent. Stop the server using Ctrl+C and optionally run `unset OPENAI_API_KEY OPENAI_MODEL` in that terminal.

## What the model does

The browser calculates the financial KPIs and executive summary locally. The server validates a bounded aggregate payload (selected month, currency, comparator, YTD and full-year totals, up to six anonymized unit-driver amounts and reconciliation residual, materiality flag count). It constructs evidence statements and permitted follow-up actions. The model chooses and orders up to five evidence/action pairs. The browser independently validates the returned IDs and renders statements from its own calculated evidence. The model cannot modify figures, introduce unsupported numeric statements, declare causes, execute business actions or access original records.

The data preview shows the aggregate payload sent to the local server. OpenAI receives the derived fact statements and permitted action IDs, not the source rows, filename, business-unit names or source hash. These aggregates can still be commercially sensitive; use authorized data only. The API key stays in the server environment and authenticates the HTTPS API request. The provider request specifies `store: false`, which is not a guarantee of zero provider retention. OpenAI usage may be billed separately. The default session permits ten provider attempts, including failed requests; no automatic retries occur. A browser cancellation cannot guarantee cancellation of a request already sent to the provider.

Review provenance and validated selected actions are included in scoped JSON and HTML exports. CSV remains a metrics-only export. Failed or invalid model responses leave the offline report available.

## Boundaries and verification

The local service binds exclusively to 127.0.0.1. It rejects unexpected Host and Origin headers, cross-site requests, malformed input, unconsented requests and unapproved evidence. It serves only explicitly allowed static assets and uses an in-memory session limit. No API key is included in the repository or built frontend. This is a local single-user portfolio prototype, not a hardened public multi-user backend. Do not expose this server through a proxy, public port or tunnel.

```bash
python3 -m unittest discover -s tests -v
node --test tests_web/*.test.mjs
```

The tests cover strict scope and amount validation, request limits, local HTTP restrictions, consent, provider failure and invalid response handling, and browser/Python evidence parity. Provider calls use mock responses during automated verification; an actual OpenAI API call has not been verified. The operator must validate live access with their own approved API project and synthetic data before using real data.
