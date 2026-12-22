import test from 'node:test';
import assert from 'node:assert/strict';
import {demoData} from '../web/crm-demo.js';
import {loadCRM,weighted} from '../web/crm-engine.js';
import {buildEpisodes,trainingAt,fitLogistic,predict,copilotReport,walkForward,eligible,addDays,meetingFacts,meetingMarkdown,exportRiskCSV,exportCopilot} from '../web/copilot-engine.js';
import {salesPayload,validateSalesResponse} from '../web/copilot-review.js';
const demo=demoData(),crm=loadCRM(demo.snapshots,demo.targets,{synthetic:true}),d30=buildEpisodes(crm,30),date=crm.dates.at(-1),prev=crm.dates.at(-2),r=copilotReport(d30,date,prev),sum=(rows,fn)=>rows.reduce((s,x)=>s+fn(x),0n);
test('only synthetic history and 30/60/90-day horizons',()=>{assert.throws(()=>buildEpisodes({...crm,synthetic:false},30));assert.throws(()=>buildEpisodes(crm,45));for(const h of [30,60,90])assert.equal(buildEpisodes(crm,h).horizon,h);});
test('label is the first observed post-deadline outcome, actual win inside window',()=>{
 for(const [d,rows] of d30.episodes)for(const e of rows){assert.ok(eligible(e.row,d,e.end));assert.equal(e.end,addDays(d,30));assert.equal(e.observed,crm.dates.find(x=>x>=e.end)??null);if(e.observed){const later=crm.snapshots.get(e.observed).get(e.id);assert.equal(e.y,+(later.stage==='closed_won'&&later.actual>d&&later.actual<=e.end));}else assert.equal(e.y,null);}
});
test('current model uses unique mature opportunity IDs excluding candidate IDs',()=>{
 const exclude=new Set(d30.episodes.get(date).map(e=>e.id)),train=trainingAt(d30,date,exclude);assert.equal(new Set(train.map(e=>e.id)).size,train.length);assert.ok(train.every(e=>e.observed<=date&&!exclude.has(e.id)));assert.deepEqual(fitLogistic(train),r.model);assert.ok(r.model.ready);
});
test('all walk-forward folds know outcomes only at scoring/evaluation cutoffs',()=>{
 const b=walkForward(d30,date);assert.equal(new Set(b.rows.map(x=>x.id)).size,b.rows.length);assert.ok(b.rows.every(x=>x.trainThrough<=x.date&&x.observed>=x.deadline&&x.observed<=date));
 for(const f of b.folds){const ids=new Set(d30.episodes.get(f.date).map(x=>x.id)),tr=trainingAt(d30,f.date,ids);assert.equal(tr.length,f.trainN);assert.ok(tr.every(x=>!ids.has(x.id)&&x.observed<=f.date));}
});
test('point-in-time report invariant to removal of all future captures',()=>{
 const d='2026-09-30',p='2026-09-23',cut=loadCRM([demo.snapshots[0],...demo.snapshots.slice(1).filter(x=>x[0]<=d)],demo.targets,{synthetic:true});for(const h of [30,60,90])assert.deepEqual(copilotReport(buildEpisodes(cut,h),d,p),copilotReport(buildEpisodes(crm,h),d,p));
});
test('early, single-class and tiny training samples fail closed',()=>{
 const first=copilotReport(d30,crm.dates[0]);assert.equal(first.model.ready,false);assert.equal(first.totals.modelValue,null);assert.equal(first.evaluation.stats.n,0);assert.ok(first.rows.every(x=>x.modelBps===null));assert.equal(predict(fitLogistic([]),[]),null);
});
test('current exposure reconciles and ineligible rows have no model estimate',()=>{
 const scored=r.rows.filter(x=>x.eligible);assert.equal(scored.length,r.totals.eligibleN);assert.equal(sum(scored,x=>x.amount),r.totals.gross);assert.equal(sum(scored,weighted),r.totals.crmValue);assert.equal(sum(scored,x=>x.modelAmount),r.totals.modelValue);assert.equal(r.totals.delta,r.totals.modelValue-r.totals.crmValue);assert.ok(scored.every(x=>x.modelBps>=0&&x.modelBps<=10000));assert.ok(r.rows.filter(x=>!x.eligible).every(x=>x.modelBps===null&&x.modelAmount===null));
});
test('movement reconciles original exposure and counts, not current amounts',()=>{
 const m=r.move;assert.equal(sum(m.buckets,b=>b.amount),m.baselineAmount);assert.equal(m.buckets.reduce((s,b)=>s+b.count,0),m.baselineCount);assert.equal(m.moves.filter(x=>x.days>0).length,m.pushCount);assert.ok(m.moves.every(x=>x.previous!==x.current));
 assert.throws(()=>copilotReport(d30,prev,date),/earlier/);
});
test('scope filters affect reports but not training',()=>{
 const f=copilotReport(d30,date,prev,{region:'North'});assert.deepEqual(f.model,r.model);assert.ok(f.rows.every(x=>x.region==='North'));assert.ok(f.evaluation.rows.every(x=>x.region==='North'));assert.ok(f.totals.gross<=r.totals.gross);
 const none=copilotReport(d30,date,prev,{owner:'No such owner'});assert.equal(none.rows.length,0);assert.equal(none.totals.modelValue,0n);assert.equal(none.evaluation.stats.crmBrier,null);
});
test('Brier independently recomputed, band and seller denominators reconcile',()=>{
 const s=r.evaluation.stats,rows=r.evaluation.rows;assert.equal(s.n,rows.length);const b=key=>rows.reduce((a,x)=>a+(x[key]/10000-x.outcome)**2,0)/s.n;assert.equal(s.crmBrier,b('crmBps'));assert.equal(s.modelBrier,b('modelBps'));assert.equal(s.priorBrier,b('priorBps'));assert.equal(r.evaluation.calibration.reduce((a,x)=>a+x.n,0),s.n);assert.equal(r.evaluation.reps.reduce((a,x)=>a+x.n,0),s.n);assert.ok(r.evaluation.reps.every(x=>x.sufficient===(x.n>=8)));
});
test('all horizons produce independent deterministic reports',()=>{for(const h of [30,60,90]){const d=buildEpisodes(crm,h),a=copilotReport(d,date,prev),b=copilotReport(d,date,prev);assert.deepEqual(a,b);assert.equal(a.end,addDays(date,h));assert.ok(a.evaluation.rows.every(x=>x.deadline===addDays(x.date,h)));}});
test('meeting and exports are evidence-linked and lossless',()=>{assert.equal(meetingFacts(r).length,5);assert.match(meetingMarkdown(r),/Synthetic portfolio/);assert.match(exportRiskCSV(r),/"model_probability_bps"/);assert.equal(JSON.parse(exportCopilot(r)).totals.gross,String(r.totals.gross));const [row]=r.rows;assert.match(exportRiskCSV({...r,rows:[{...row,account:'=1+1'}]}),/"'=1\+1"/);});
test('AI payload is consent-gated, synthetic aggregates only, response allowlisted',()=>{
 assert.throws(()=>salesPayload(r),/consent/);assert.throws(()=>salesPayload({...r,synthetic:false},true));const p=salesPayload(r,true),str=JSON.stringify(p);assert.ok(!/Fictional account|Sales rep|SYN-|owner|weights|prompt/.test(str));assert.equal(p.gross_minor,String(r.totals.gross));
 const valid={mode:'openai_structured_sales_plan',model:'mock-model',items:[{fact_id:'risk',action_id:'review_closing'}]};assert.equal(validateSalesResponse(valid,r).items[0].statement,meetingFacts(r)[2].statement);assert.throws(()=>validateSalesResponse({...valid,items:[{fact_id:'risk',action_id:'review_model'}]},r));assert.throws(()=>validateSalesResponse({...valid,items:[...valid.items,...valid.items]},r));assert.throws(()=>validateSalesResponse({...valid,text:'invented'},r));
});
