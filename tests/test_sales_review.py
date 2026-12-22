import copy
import http.client
import io
import json
import threading
import unittest

from finance_reporting.narrative import NarrativeError
from finance_reporting.sales_review import validate_sales, sales_catalog, generate_sales_review
from finance_reporting.web_server import ReviewServer

def payload():
    return {"schema_version":1,"synthetic":True,"consent":True,"snapshot_date":"2026-12-18","horizon":30,"currency":"EUR",
            "eligible_n":53,"gross_minor":"633100000","crm_minor":"424475000","model_minor":"318208260",
            "high_n":48,"high_minor":"553800000","overdue_n":11,"overdue_minor":"123700000","excluded_n":18,
            "movement":{"push_n":6,"pull_n":0,"baseline_minor":"609200000","pushed_out_minor":"0"},
            "evaluation":{"n":236,"wins":75,"crm_brier_bps":3853,"model_brier_bps":2505}}

GOOD={"items":[{"fact_id":"risk","action_id":"review_closing"},{"fact_id":"quality","action_id":"review_model"}]}
def provider_response(plan):
    return io.BytesIO(json.dumps({"status":"completed","output":[{"type":"message","content":[{"type":"output_text","text":json.dumps(plan)}]}]}).encode())

class SalesReviewTests(unittest.TestCase):
    def test_numeric_evidence(self):
        v=validate_sales(payload())
        self.assertEqual(v["end"],"2027-01-17")
        self.assertEqual(v["model"],318208260)
        self.assertEqual(len(sales_catalog(v)),5)
    def test_no_unconsented_or_identifying_data(self):
        for key,val in [("consent",False),("synthetic",False),("owner","private"),("raw_rows",[]),("prompt","private"),("horizon",45),("snapshot_date","2026-02-31")]:
            p=payload();p[key]=val
            with self.assertRaises(NarrativeError): validate_sales(p)
        p=payload();p["movement"]["customer"]="private"
        with self.assertRaises(NarrativeError): validate_sales(p)
    def test_consistency_and_type_checks(self):
        for key,val in [("gross_minor","10"),("model_minor","9999999999999"),("high_n",1),("overdue_n",19),("eligible_n",True),("crm_minor",100),("schema_version",True)]:
            p=payload();p[key]=val
            with self.assertRaises(NarrativeError):validate_sales(p)
        p=payload();p["evaluation"]["wins"]=237
        with self.assertRaises(NarrativeError):validate_sales(p)
        p=payload();p["evaluation"]["crm_brier_bps"]=-1
        with self.assertRaises(NarrativeError):validate_sales(p)
    def test_no_prediction_or_mature_evaluation_supported(self):
        p=payload();p["model_minor"]=None;p["movement"]=None;p["evaluation"]={"n":0,"wins":0,"crm_brier_bps":None,"model_brier_bps":None}
        f=sales_catalog(validate_sales(p))
        self.assertIn("unavailable",f[1]["statement"])
        self.assertIn("No matured",f[-1]["statement"])
    def test_provider_plan_only(self):
        requests=[]
        def opener(req,timeout):
            requests.append(json.loads(req.data));return provider_response(GOOD)
        result=generate_sales_review(payload(),"mock-model","fake-key",opener)
        self.assertEqual(result["items"],GOOD["items"])
        self.assertEqual(result["mode"],"openai_structured_sales_plan")
        s=json.dumps(requests[0])
        self.assertNotIn("Fictional account",s);self.assertNotIn("Sales rep",s);self.assertNotIn("fake-key",s)
    def test_reject_invalid_provider_outputs(self):
        for p in [{"items":[{"fact_id":"risk","action_id":"review_model"}]},{"items":[{"fact_id":"invented","action_id":"monitor"}]},{"items":[GOOD["items"][0],GOOD["items"][0]]},{"items":[{"fact_id":"risk","action_id":"review_closing","text":"invented"}]}]:
            with self.assertRaises(NarrativeError):generate_sales_review(payload(),"mock-model","fake-key",lambda *_args,**_kw:provider_response(p))
    def test_local_endpoint_and_shared_rate_limit(self):
        calls=[]
        def opener(req,timeout):
            calls.append(req);return provider_response(GOOD)
        with ReviewServer(0,"mock-model","fake-key",1,opener) as server:
            thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start()
            def post(p,origin=None):
                con=http.client.HTTPConnection("127.0.0.1",server.server_port)
                try:
                    con.request("POST","/api/sales-review",json.dumps(p),{"Content-Type":"application/json","X-Financial-Review":"1","Origin":origin or server.origin})
                    res=con.getresponse();return res.status,json.loads(res.read())
                finally:con.close()
            try:
                self.assertEqual(post(payload(),"https://example.invalid")[0],403)
                p=payload();p["consent"]=False;self.assertEqual(post(p)[0],400)
                self.assertEqual(len(calls),0)
                status,response=post(payload());self.assertEqual(status,200);self.assertEqual(response["items"],GOOD["items"])
                self.assertEqual(post(payload())[0],429);self.assertEqual(len(calls),1)
                for path in ("/copilot.html","/copilot-app.js?v=20261220-copilot1","/copilot-review.js?v=20261220-copilot1","/copilot-engine.js?v=20261220-copilot1","/copilot.css?v=20261220-copilot1"):
                    con=http.client.HTTPConnection("127.0.0.1",server.server_port)
                    con.request("GET",path);res=con.getresponse();self.assertEqual(res.status,200);data=res.read();con.close()
                    if path=="/copilot.html":self.assertIn(b"financial-ai-local",data);self.assertNotIn(b"connect-src 'none'",data)
            finally:server.shutdown();thread.join()
