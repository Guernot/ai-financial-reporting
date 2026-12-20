import copy
import io
import json
import http.client
import threading
import unittest
from pathlib import Path

from finance_reporting.narrative import NarrativeError, parse_response, request_payload
from finance_reporting.review_service import validate_request, evidence_catalog, generate_review
from finance_reporting.web_server import ReviewServer

ROOT=Path(__file__).resolve().parents[1]
DEMO=json.loads((ROOT/"examples/demo_output/report.json").read_text())
ACCOUNTS=("revenue","cogs","opex")
def sample_payload():
    s=DEMO["segments"][0]
    def acct(x):return {a:str(x[a]) for a in ACCOUNTS}
    drivers=DEMO["profit_bridge"]["drivers"][:6]
    return {"schema_version":1,"consent":True,"as_of":"2026-06","currency":"EUR","reference":"budget",
            "synthetic":True,"scope_type":"consolidated","ytd_actual":acct(s["ytd"]["actual"]),
            "ytd_reference":acct(s["ytd"]["budget"]),"fy_latest":acct(s["full_year"]["latest_estimate"]),
            "fy_reference":acct(s["full_year"]["budget"]),
            "drivers":[{"unit_index":DEMO["scope"]["business_units"].index(d["unit"])+1,"account":d["account"],
                        "actual_minor":str(d["actual_minor"]),"reference_minor":str(d["budget_minor"])} for d in drivers],
            "other_impact_minor":str(DEMO["profit_bridge"]["expected_minor"]-sum(d["profit_impact_minor"] for d in drivers)),
            "material_flag_count":4}

def response(plan,status="completed"):
    return {"status":status,"output":[{"type":"message","content":[{"type":"output_text","text":json.dumps(plan)}]}]}
GOOD={"items":[{"fact_id":"ytd_operating_profit","action_id":"margin_review"},{"fact_id":"driver_01","action_id":"revenue_review"}]}

class TestEvidenceBoundary(unittest.TestCase):
    def setUp(self): self.payload=sample_payload()
    def test_valid_aggregate_identity_and_anonymization(self):
        valid=validate_request(self.payload);facts=evidence_catalog(valid)
        self.assertEqual(valid["ytd_actual"]["operating_profit"],132908400)
        self.assertTrue(any("Anonymous unit" in f["statement"] for f in facts))
        serialized=json.dumps(facts).lower()
        for token in ("consumer","enterprise","services","source_sha256","demo_financials.csv"):
            self.assertNotIn(token,serialized)
        self.assertIn("−EUR 329,316.00",facts[0]["statement"])
    def test_requires_explicit_consent(self):
        for v in (False,1,"true",None):
            p=copy.deepcopy(self.payload);p["consent"]=v
            with self.assertRaises(NarrativeError):validate_request(p)
    def test_rejects_arbitrary_data_and_identity(self):
        for key in ("filename","raw_rows","business_unit","prompt","api_key"):
            p=copy.deepcopy(self.payload);p[key]="private"
            with self.assertRaises(NarrativeError):validate_request(p)
        p=copy.deepcopy(self.payload);p["drivers"][0]["name"]="private company"
        with self.assertRaises(NarrativeError):validate_request(p)
    def test_rejects_bad_cents(self):
        for v in (1,True,"1.1","-1","1e2","0001","1"*20):
            p=copy.deepcopy(self.payload);p["ytd_actual"]["revenue"]=v
            with self.assertRaises(NarrativeError):validate_request(p)
    def test_rejects_unreconciled_bridge(self):
        p=copy.deepcopy(self.payload);p["other_impact_minor"]="0"
        with self.assertRaisesRegex(NarrativeError,"reconcile"):validate_request(p)
    def test_rejects_excess_account_and_bad_driver(self):
        for change in ({"actual_minor":"9999999999999999"},{"unit_index":0},{"account":"tax"},{"unit_index":True}):
            p=copy.deepcopy(self.payload);p["drivers"][0].update(change)
            with self.assertRaises(NarrativeError):validate_request(p)
    def test_rejects_duplicate_driver(self):
        p=copy.deepcopy(self.payload);p["drivers"][1]=p["drivers"][0].copy()
        with self.assertRaisesRegex(NarrativeError,"Duplicate"):validate_request(p)
    def test_rejects_inconsistent_full_year(self):
        p=copy.deepcopy(self.payload);p["fy_latest"]["revenue"]="0"
        with self.assertRaisesRegex(NarrativeError,"Full-year"):validate_request(p)
        p=copy.deepcopy(self.payload);p["as_of"]="2026-12"
        with self.assertRaisesRegex(NarrativeError,"December"):validate_request(p)
    def test_provider_request_has_strict_schema_and_no_source_data(self):
        captured=[]
        def opener(req,timeout):
            self.assertEqual(req.full_url,"https://api.openai.com/v1/responses")
            self.assertEqual(timeout,60)
            self.assertEqual(req.get_header("Authorization"),"Bearer fake-test-key")
            captured.append(json.loads(req.data))
            return io.BytesIO(json.dumps(response(GOOD)).encode())
        out=generate_review(self.payload,"mock-model","fake-test-key",opener)
        self.assertEqual(out,{"mode":"openai_structured_plan","model":"mock-model","items":GOOD["items"]})
        call=captured[0]
        self.assertFalse(call["store"]);self.assertEqual(call["max_output_tokens"],2500)
        self.assertTrue(call["text"]["format"]["strict"])
        self.assertNotIn("fake-test-key",call["input"])
        self.assertNotIn("consumer",call["input"].lower())
        self.assertNotIn("business_unit",call["input"])
    def test_rejects_unapproved_facts_actions_duplicate_and_free_text(self):
        for plan in [
            {"items":[{"fact_id":"fictional","action_id":"monitor"}]},
            {"items":[{"fact_id":"ytd_operating_profit","action_id":"revenue_review"}]},
            {"items":[{"fact_id":"ytd_operating_profit","action_id":"margin_review","statement":"invented"}]},
            {"items":[GOOD["items"][0],GOOD["items"][0]]},
            {"items":[]}
        ]:
            with self.assertRaises(NarrativeError):
                generate_review(self.payload,"mock-model","fake-key",lambda *_a,**_k:io.BytesIO(json.dumps(response(plan)).encode()))
    def test_provider_duplicate_json_rejected(self):
        r=response(GOOD);r["output"][0]["content"][0]["text"]='{"items":[],"items":[{"fact_id":"ytd_operating_profit","action_id":"margin_review"}]}'
        with self.assertRaises(NarrativeError):parse_response(r)

class TestLocalReviewEndpoint(unittest.TestCase):
    def setUp(self):
        self.calls=[]
        def opener(req,timeout):
            self.calls.append(json.loads(req.data))
            return io.BytesIO(json.dumps(response(GOOD)).encode())
        self.server=ReviewServer(0,"mock-model","fake-test-key",max_requests=2,opener=opener)
        self.t=threading.Thread(target=self.server.serve_forever,kwargs={"poll_interval":.01},daemon=True);self.t.start()
    def tearDown(self):
        self.server.shutdown();self.server.server_close();self.t.join(timeout=2)
    def req(self,method,path,body=None,headers=None):
        h={"Origin":self.server.origin,"X-Financial-Review":"1","Content-Type":"application/json"}
        if headers:h.update(headers)
        c=http.client.HTTPConnection("127.0.0.1",self.server.server_port,timeout=5)
        try:
            c.request(method,path,body=json.dumps(body) if isinstance(body,dict) else body,headers=h)
            r=c.getresponse();return r.status,r.read(),dict(r.getheaders())
        finally:c.close()
    def test_index_csp_and_status(self):
        status,body,headers=self.req("GET","/")
        self.assertEqual(status,200);self.assertIn(b"financial-ai-local",body);self.assertIn(b"connect-src 'self'",body)
        self.assertIn("frame-ancestors 'none'",headers["Content-Security-Policy"])
        st,body,_=self.req("GET","/api/status");self.assertEqual(st,200);self.assertTrue(json.loads(body)["enabled"])
        self.assertNotIn(b"fake-test-key",body)
    def test_serves_only_allowlisted_assets(self):
        self.assertEqual(self.req("GET","/review.js")[0],200)
        for asset in ("app.js", "styles.css"):
            status, body, _ = self.req("GET", "/" + asset + "?v=20261220-ai1")
            self.assertEqual(status, 200)
            self.assertEqual(body, self.req("GET", "/" + asset)[1])
        self.assertEqual(self.req("GET", "/.env?v=20261220-ai1")[0], 404)
        self.assertEqual(self.req("GET", "/app.js?other=1")[0], 404)
        for asset in ("crm.html", "crm-app.js?v=20261220-crm1", "crm-engine.js", "crm-demo.js", "crm.css?v=20261220-crm1"):
            self.assertEqual(self.req("GET", "/" + asset)[0], 200)
        self.assertEqual(self.req("GET", "/.env?v=20261220-crm1")[0], 404)
        for asset in ("planning.html", "planning-app.js?v=20261220-plan1", "planning-engine.js?v=20261220-plan1", "planning.css?v=20261220-plan1", "crm-demo.js?v=20261220-plan1", "crm-engine.js?v=20261220-plan1"):
            self.assertEqual(self.req("GET", "/" + asset)[0], 200)
        self.assertEqual(self.req("GET", "/.env?v=20261220-plan1")[0], 404)
        for path in ("/../finance_reporting/narrative.py","/finance_reporting/narrative.py","/.env","/README.md","/package.json"):
            self.assertEqual(self.req("GET",path)[0],404)
    def test_valid_request_gated_and_returns_ids_only(self):
        st,body,_=self.req("POST","/api/review",sample_payload())
        self.assertEqual(st,200);self.assertEqual(json.loads(body)["items"],GOOD["items"])
        self.assertEqual(len(self.calls),1)
    def test_cross_origin_and_rebinding_rejected(self):
        for headers in ({"Origin":"https://example.com"},{"Host":"evil.example"},{"X-Financial-Review":"0"},{"Sec-Fetch-Site":"cross-site"}):
            self.assertEqual(self.req("POST","/api/review",sample_payload(),headers)[0],403)
        self.assertEqual(self.calls,[])
    def test_no_consent_bad_payload_and_wrong_mime(self):
        p=sample_payload();p["consent"]=False
        self.assertEqual(self.req("POST","/api/review",p)[0],400)
        self.assertEqual(self.req("POST","/api/review","{\"consent\":true,\"consent\":false}")[0],400)
        self.assertEqual(self.req("POST","/api/review",sample_payload(),{"Content-Type":"text/plain"})[0],415)
        self.assertEqual(self.calls,[])
    def test_oversized_and_disabled(self):
        self.assertEqual(self.req("POST","/api/review","x"*33000)[0],413)
        self.server.api_key=None
        self.assertEqual(self.req("POST","/api/review",sample_payload())[0],503)
        self.assertEqual(self.calls,[])
    def test_request_limit(self):
        self.assertEqual(self.req("POST","/api/review",sample_payload())[0],200)
        self.assertEqual(self.req("POST","/api/review",sample_payload())[0],200)
        self.assertEqual(self.req("POST","/api/review",sample_payload())[0],429)
        self.assertEqual(len(self.calls),2)
    def test_provider_failure_no_unverified_content(self):
        self.server.opener=lambda *_a,**_k:io.BytesIO(json.dumps(response({"items":[{"fact_id":"invented","action_id":"monitor"}]})).encode())
        st,body,_=self.req("POST","/api/review",sample_payload())
        self.assertEqual(st,502);self.assertNotIn(b"invented",body)
