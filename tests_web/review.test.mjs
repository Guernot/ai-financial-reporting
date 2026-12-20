import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {DEMO_CSV} from '../web/demo-data.js';
import {parseCSV,loadRows,buildReport} from '../web/engine.js';
import {reviewPayload,reviewCatalog,validateReview,executiveSummary} from '../web/review.js';
const data=loadRows(parseCSV(DEMO_CSV),{name:'Private filename.csv',hash:'private-hash',synthetic:true});
const r=buildReport(data);
test('explicit consent and bounded redacted aggregate request',()=>{
  assert.throws(()=>reviewPayload(r,false),/consent/);
  const payload=reviewPayload(r,true),s=JSON.stringify(payload);
  for(const value of ['Private filename','private-hash','consumer','services','enterprise','source','rows'])assert.ok(!s.includes(value),value);
  assert.equal(payload.drivers.length,6);assert.equal(payload.ytd_actual.revenue,'682416000');
  assert.equal(payload.material_flag_count,4);assert.equal(payload.consent,true);
});
test('browser payload contract matches server for all 72 period, scope and reference combinations',()=>{
  const vals=[];
  for(let cutoff=1;cutoff<=6;cutoff++)for(const unit of ['TOTAL',...data.units])for(const reference of ['budget','forecast','prior_year']){
    const report=buildReport(data,{cutoff,unit,reference}); vals.push({payload:reviewPayload(report,true),catalog:reviewCatalog(report).map(f=>({id:f.id,allowed_actions:f.allowed_actions}))});
  }
  const ans=execFileSync('python3',['-c','import json,sys; from finance_reporting.review_service import validate_request,evidence_catalog; vals=json.load(sys.stdin); result=[[{"id":f["id"],"allowed_actions":f["allowed_actions"]} for f in evidence_catalog(validate_request(item["payload"]))] for item in vals]; print(json.dumps(result))'],{input:JSON.stringify(vals),encoding:'utf8'});
  assert.deepEqual(JSON.parse(ans),vals.map(v=>v.catalog));
});
test('review resolves provider IDs against local evidence and restores actual unit labels',()=>{
  const out=validateReview({mode:'openai_structured_plan',model:'mock-model',items:[{fact_id:'driver_01',action_id:'revenue_review'},{fact_id:'fy_operating_profit',action_id:'forecast_review'}]},r);
  assert.equal(out.items.length,2);assert.match(out.items[0].statement,/Consumer revenue contributes −EUR 461,280.00/);assert.match(out.items[1].statement,/3,286,109.00/);assert.match(out.items[0].follow_up,/Reconcile volume/);
});
test('browser rejects malicious provider text and unknown, duplicate or incompatible selections',()=>{
  const ok={mode:'openai_structured_plan',model:'mock-model',items:[{fact_id:'ytd_operating_profit',action_id:'margin_review'}]};
  const cases=[{...ok,extra:'fake'}, {...ok,model:'<script>'},{...ok,mode:'offline_rules'}, {...ok,items:[]}, {...ok,items:[{fact_id:'fake',action_id:'monitor'}]}, {...ok,items:[{fact_id:'ytd_operating_profit',action_id:'revenue_review'}]}, {...ok,items:[{...ok.items[0],statement:'fake'}]}, {...ok,items:[ok.items[0],ok.items[0]]}];
  for(const v of cases)assert.throws(()=>validateReview(v,r));
});
test('executive summary always displays four verified anchors',()=>{
  const s=executiveSummary(r);assert.equal(s.length,4);assert.match(s[0],/6,824,160.00/);assert.match(s[1],/1,329,084.00/);assert.match(s[2],/19.48%/);assert.match(s[3],/3,286,109.00/);
});
