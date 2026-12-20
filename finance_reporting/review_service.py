"""Strict review request validation and redacted financial evidence catalog.

The browser has already validated and calculated the report. This boundary
rechecks aggregate identities; it does not certify the source ledger.
"""
from __future__ import annotations

import re
from collections import defaultdict
from decimal import Decimal

from .analysis import ACCOUNTS, LABELS, ANSWERS, favor, money, signed_money, signed_pct, percent
from .narrative import NarrativeError, openai_plan, validate_plan

MAX_MINOR = 10**18
REFERENCE_LABELS = {"budget": "Budget", "forecast": "Forecast", "prior_year": "Prior year"}
REQUEST_KEYS = {"schema_version", "consent", "as_of", "currency", "reference", "synthetic",
                "scope_type", "ytd_actual", "ytd_reference", "fy_latest", "fy_reference",
                "drivers", "other_impact_minor", "material_flag_count"}


def reject(message: str) -> None:
    raise NarrativeError(message)


def exact_keys(value: object, expected: set[str], message: str) -> dict:
    if type(value) is not dict or set(value) != expected:
        reject(message)
    return value


def cents(value: object, signed: bool = False) -> int:
    if type(value) is not str or not re.fullmatch(r"-?(0|[1-9][0-9]{0,18})" if signed else r"(0|[1-9][0-9]{0,18})", value):
        reject("Amounts must be exact integer minor-unit strings.")
    result = int(value)
    if abs(result) > MAX_MINOR or (not signed and result < 0):
        reject("Amount outside the supported range.")
    return result


def statement(raw: object) -> dict:
    raw = exact_keys(raw, set(ACCOUNTS), "Unexpected statement accounts.")
    out = {account: cents(raw[account]) for account in ACCOUNTS}
    out["operating_profit"] = out["revenue"] - out["cogs"] - out["opex"]
    out["operating_margin"] = percent(out["operating_profit"], out["revenue"])
    return out


def validate_request(raw: object) -> dict:
    p = exact_keys(raw, REQUEST_KEYS, "Invalid review request fields.")
    if type(p["schema_version"]) is not int or p["schema_version"] != 1:
        reject("Unsupported review schema.")
    if p["consent"] is not True:
        reject("Explicit consent is required for this OpenAI request.")
    if type(p["as_of"]) is not str or not re.fullmatch(r"20[0-9]{2}-(0[1-9]|1[0-2])", p["as_of"]):
        reject("Invalid reporting period.")
    if type(p["currency"]) is not str or not re.fullmatch(r"[A-Z]{3}", p["currency"]):
        reject("Invalid currency.")
    if type(p["reference"]) is not str or p["reference"] not in REFERENCE_LABELS:
        reject("Invalid comparison scenario.")
    if type(p["synthetic"]) is not bool or type(p["scope_type"]) is not str or p["scope_type"] not in {"unit", "consolidated"}:
        reject("Invalid source/scope indicator.")
    count = p["material_flag_count"]
    if type(count) is not int or not 0 <= count <= 100_000 or (p["scope_type"] == "unit" and count > 3):
        reject("Invalid flag count.")
    ya, yr, fy, fr = (statement(p[k]) for k in ("ytd_actual","ytd_reference","fy_latest","fy_reference"))
    for account in ACCOUNTS:
        if fy[account] < ya[account] or fr[account] < yr[account]:
            reject("Full-year statement cannot be below the corresponding nonnegative YTD accounts.")
        if p["as_of"].endswith("-12") and (fy[account] != ya[account] or fr[account] != yr[account]):
            reject("December full-year and YTD statements must agree.")
    if type(p["drivers"]) is not list or len(p["drivers"]) > 6:
        reject("At most six profit bridge drivers are allowed.")
    drivers, seen, actual_sums, reference_sums = [], set(), defaultdict(int), defaultdict(int)
    for i, item in enumerate(p["drivers"], 1):
        item = exact_keys(item, {"unit_index","account","actual_minor","reference_minor"}, "Invalid profit bridge driver fields.")
        unit, account = item["unit_index"],item["account"]
        if type(unit) is not int or not 1 <= unit <= 100_000 or (p["scope_type"]=="unit" and unit!=1) or type(account) is not str or account not in ACCOUNTS:
            reject("Invalid redacted unit/account.")
        if (unit,account) in seen:
            reject("Duplicate profit bridge driver.")
        seen.add((unit,account))
        a,b=cents(item["actual_minor"]),cents(item["reference_minor"])
        actual_sums[account]+=a; reference_sums[account]+=b
        impact = a-b if account=="revenue" else b-a
        if impact==0 or (drivers and abs(impact)>abs(drivers[-1]["impact"])):
            reject("Profit bridge drivers must be nonzero and ordered by absolute impact.")
        drivers.append({"id":f"driver_{i:02d}","unit":unit,"account":account,"actual":a,"reference":b,"impact":impact})
    for account in ACCOUNTS:
        if actual_sums[account]>ya[account] or reference_sums[account]>yr[account]:
            reject("Profit bridge account totals exceed the reported scope.")
    other=cents(p["other_impact_minor"],signed=True)
    if len(drivers)<6 and other !=0:
        reject("An omitted bridge impact is allowed only with six displayed drivers.")
    if sum(d["impact"] for d in drivers)+other!=ya["operating_profit"]-yr["operating_profit"]:
        reject("Profit variance bridge does not reconcile.")
    # Construct a new object; never pass user JSON, source name, raw rows,
    # hashes, unit identifiers, or any arbitrary text to the API.
    return {"as_of":p["as_of"],"currency":p["currency"],"reference":p["reference"],
            "synthetic":p["synthetic"],"scope_type":p["scope_type"],"flag_count":count,
            "ytd_actual":ya,"ytd_reference":yr,"fy_latest":fy,"fy_reference":fr,"drivers":drivers}


def evidence_catalog(valid: dict) -> list[dict]:
    facts=[]; c=valid["currency"]; ref=REFERENCE_LABELS[valid["reference"]]
    ya,yr,fy,fr=(valid[k] for k in ("ytd_actual","ytd_reference","fy_latest","fy_reference"))
    def add(id_: str, kind: str, text: str, action: str) -> None:
        facts.append({"id":id_,"kind":kind,"statement":text,"allowed_actions":list(dict.fromkeys([action,"monitor"]))})
    # Include period and source context, not an identifiable business name.
    prefix=f"{valid['as_of']} {'synthetic example' if valid['synthetic'] else 'imported, not independently verified'}; {valid['scope_type']} scope. "
    for metric,action in (("operating_profit","margin_review"),("revenue","revenue_review"),("cogs","cost_review"),("opex","cost_review")):
        a,b=ya[metric],yr[metric];d=a-b
        add("ytd_"+metric,"ytd",prefix+f"YTD {LABELS[metric].lower()}: {money(a,c)} actual vs {money(b,c)} {ref}; variance {signed_money(d,c)} ({signed_pct(percent(d,abs(b)))}) [{favor(d,metric)}].",action)
    delta_pp=None
    if ya["revenue"] and yr["revenue"]:
        from .analysis import rounded
        delta_pp=rounded((Decimal(ya["operating_profit"])/ya["revenue"]-Decimal(yr["operating_profit"])/yr["revenue"])*100)
    add("ytd_operating_margin","ytd",f"YTD operating margin: {signed_pct(ya['operating_margin'])} vs {signed_pct(yr['operating_margin'])} {ref}; variance {signed_pct(delta_pp,' pp')}.","margin_review")
    for metric in ("operating_profit","revenue"):
        a,b=fy[metric],fr[metric];d=a-b
        add("fy_"+metric,"forecast",f"Full-year latest estimate {LABELS[metric].lower()}: {money(a,c)} vs {money(b,c)} {ref}; variance {signed_money(d,c)} ({signed_pct(percent(d,abs(b)))}).","forecast_review")
    add("material_flags","materiality",f"{valid['flag_count']} material unit/account variance flags in the selected scope.","monitor")
    for d in valid["drivers"]:
        account=d["account"]
        add(d["id"],"driver",f"Anonymous unit {d['unit']:02d} {LABELS[account].lower()} contributes {signed_money(d['impact'],c)} to YTD operating-profit variance vs {ref} (actual {money(d['actual'],c)}; reference {money(d['reference'],c)}).","revenue_review" if account=="revenue" else "cost_review")
    return facts


def generate_review(payload: object, model: str, api_key: str, opener=None) -> dict:
    valid=validate_request(payload)
    facts=evidence_catalog(valid)
    plan=openai_plan(facts,model,api_key,opener)
    checked=validate_plan(plan,facts)
    # No narrative text from the provider is trusted or forwarded.
    return {"mode":"openai_structured_plan","model":model,
            "items":[{"fact_id":item["fact_id"],"action_id":item["action_id"]} for item in checked]}
