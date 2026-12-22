"""Consent-gated synthetic sales review: fixed numeric aggregates only, no deal or owner records."""
from datetime import date, timedelta
from .narrative import NarrativeError, openai_plan, validate_plan
from .review_service import exact_keys, cents
from .analysis import money, signed_money

ACTIONS = {
    "validate_commit": "Request customer evidence for the expected close or Commit category.",
    "review_closing": "Confirm revised close date, next milestone and owner action.",
    "review_model": "Compare the model with the CRM baseline and inspect evaluation sample size.",
    "review_scope": "Reconcile the eligible pipeline cohort and exclusions.",
    "monitor": "Monitor changes at the next snapshot."
}
KEYS = {"schema_version", "consent", "synthetic", "snapshot_date", "horizon", "currency",
        "eligible_n", "gross_minor", "crm_minor", "model_minor", "high_n", "high_minor",
        "overdue_n", "overdue_minor", "excluded_n", "movement", "evaluation"}


def count(v):
    if type(v) is not int or not 0 <= v <= 50000:
        raise NarrativeError("Invalid count.")
    return v


def score(v):
    if type(v) is not int or not 0 <= v <= 10000:
        raise NarrativeError("Invalid rounded score.")
    return v


def validate_sales(payload):
    p = exact_keys(payload, KEYS, "Unexpected sales review fields.")
    if type(p["schema_version"]) is not int or p["schema_version"] != 1 or p["consent"] is not True or p["synthetic"] is not True:
        raise NarrativeError("Explicit consent and synthetic source required.")
    if type(p["snapshot_date"]) is not str:
        raise NarrativeError("Invalid snapshot date.")
    try:
        d = date.fromisoformat(p["snapshot_date"])
    except ValueError as exc:
        raise NarrativeError("Invalid snapshot date.") from exc
    if d.isoformat() != p["snapshot_date"] or d.year != 2026 or type(p["horizon"]) is not int or p["horizon"] not in (30,60,90) or p["currency"] != "EUR":
        raise NarrativeError("Unsupported synthetic planning scope.")
    eligible, high, overdue, excluded = (count(p[k]) for k in ("eligible_n","high_n","overdue_n","excluded_n"))
    gross, crm, hval, oval = (cents(p[k]) for k in ("gross_minor","crm_minor","high_minor","overdue_minor"))
    model = None if p["model_minor"] is None else cents(p["model_minor"])
    if high > eligible+excluded or overdue > excluded or overdue > high or oval > hval or crm > gross or (model is not None and model > gross) or (eligible == 0 and gross != 0) or (high == 0 and hval != 0) or (overdue == 0 and oval != 0):
        raise NarrativeError("Sales aggregates do not reconcile.")
    movement = None
    if p["movement"] is not None:
        m = exact_keys(p["movement"], {"push_n","pull_n","baseline_minor","pushed_out_minor"}, "Invalid movement fields.")
        push,pull,base,out = count(m["push_n"]),count(m["pull_n"]),cents(m["baseline_minor"]),cents(m["pushed_out_minor"])
        if out>base or (not push and out):
            raise NarrativeError("Movement exceeds baseline.")
        movement = (push,pull,base,out)
    e = exact_keys(p["evaluation"], {"n","wins","crm_brier_bps","model_brier_bps"}, "Invalid evaluation fields.")
    n,wins=count(e["n"]),count(e["wins"])
    if wins>n or (n==0 and (e["crm_brier_bps"] is not None or e["model_brier_bps"] is not None)):
        raise NarrativeError("Invalid evaluation sample.")
    scores=None if not n else (score(e["crm_brier_bps"]),score(e["model_brier_bps"]))
    return {"date":d.isoformat(),"end":(d+timedelta(days=p["horizon"])).isoformat(),"eligible":eligible,"gross":gross,"crm":crm,"model":model,"high":high,"high_value":hval,"overdue":overdue,"overdue_value":oval,"excluded":excluded,"movement":movement,"n":n,"wins":wins,"scores":scores}


def sales_catalog(v):
    def fact(id_,statement,*actions):
        return {"id":id_,"kind":"sales_forecast","statement":statement,"allowed_actions":list(dict.fromkeys([*actions,"monitor"]))}
    prefix=f"Fictional sales portfolio, snapshot {v['date']}, through {v['end']}. "
    facts=[fact("exposure",prefix+f"{v['eligible']} eligible deals, gross {money(v['gross'],'EUR')}, CRM-weighted {money(v['crm'],'EUR')}.","review_scope","validate_commit"),
           fact("model", "Model unavailable due to insufficient mature history." if v['model'] is None else f"Model-weighted open bookings {money(v['model'],'EUR')}, difference vs CRM {signed_money(v['model']-v['crm'],'EUR')}.","review_model","validate_commit"),
           fact("risk",f"{v['high']} high-priority records, scheduled value {money(v['high_value'],'EUR')}; {v['overdue']} overdue ({money(v['overdue_value'],'EUR')}); {v['excluded']} excluded from forecast.","review_closing","validate_commit")]
    m=v['movement'];facts.append(fact("slippage", "No comparison snapshot." if m is None else f"{m[0]} date pushes, {m[1]} pulls; {money(m[3],'EUR')} prior exposure pushed beyond horizon.","review_closing"))
    e=v['scores'];facts.append(fact("quality","No matured out-of-sample score available." if e is None else f"Walk-forward sample {v['n']} unique opportunities, {v['wins']} won within horizon; CRM Brier {e[0]/10000:.4f}, model Brier {e[1]/10000:.4f} (lower is better).", "review_model"))
    return facts


def generate_sales_review(payload, model, api_key, opener=None):
    facts=sales_catalog(validate_sales(payload))
    plan=openai_plan(facts,model,api_key,opener,actions=ACTIONS,domain="sales forecasting")
    checked=validate_plan(plan,facts,ACTIONS)
    return {"mode":"openai_structured_sales_plan","model":model,"items":[{"fact_id":i["fact_id"],"action_id":i["action_id"]} for i in checked]}
