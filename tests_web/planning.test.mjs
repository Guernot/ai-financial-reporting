import test from 'node:test';
import assert from 'node:assert/strict';
import {demoData} from '../web/crm-demo.js';
import {loadCRM,STAGES,periods} from '../web/crm-engine.js';
import {addMonths,completedMonth,serviceSchedule,createPlanningModel,planningReport,compareVersions,renewalCohort,scenarioContribution,stageTransitions,dealTypePerformance,exportPlanning,exportMonthlyPlanning,SCENARIOS} from '../web/planning-engine.js';
const demo=demoData(),crm=loadCRM(demo.snapshots,demo.targets,{synthetic:true}),model=createPlanningModel(crm,demo.renewals,demo.versions,demo.historical),all=periods(crm.year),fy=all[0],sum=(rows,fn)=>rows.reduce((a,r)=>a+fn(r),0n);
test('six canonical stages and deterministic opening contract register',()=>{
 assert.deepEqual(STAGES,['discovery','qualification','proposal','negotiation','closed_won','closed_lost']);
 assert.equal(demo.renewals.length,60);assert.equal(demo.historical.length,36);assert.equal(crm.dates.length,22);assert.equal(demo.versions.length,10);
 assert.deepEqual(demoData().renewals,demo.renewals);assert.deepEqual(demoData().historical,demo.historical);
 const first=crm.snapshots.get(crm.dates[0]);assert.equal([...first.values()].filter(r=>r.type==='renewal').length,60);
 for(const r of demo.renewals)assert.ok(first.has(r.opportunityId));
});
test('legacy stages map to discovery and negotiation with unchanged amounts',()=>{
 const x=demo.snapshots.map(r=>[...r]);for(const r of x.slice(1)){if(r[7]==='discovery')r[7]='prospecting';if(r[7]==='negotiation')r[7]='contracting';}
 const d=loadCRM(x,demo.targets,{synthetic:true});assert.deepEqual(d.snapshots,crm.snapshots);
});
test('allocation reconciles revenue and invoices across fiscal years, including residual cents',()=>{
 const s=serviceSchedule(100n,'2026-11',6,3);assert.deepEqual(s.map(r=>r.revenue),[17n,17n,17n,17n,16n,16n]);assert.deepEqual(s.map(r=>r.billing),[51n,0n,0n,49n,0n,0n]);assert.equal(s.at(-1).month,'2027-04');
 assert.throws(()=>serviceSchedule(-1n,'2026-01'),/Invalid/);assert.throws(()=>serviceSchedule(100n,'2026-13'),/Invalid/);
});
test('closed-month cutoffs reflect calendar month ends, not future actuals',()=>{
 assert.equal(completedMonth('2026-06-19'),'2026-05');assert.equal(completedMonth('2026-06-30'),'2026-06');assert.equal(completedMonth('2024-02-29'),'2024-02');assert.equal(addMonths('2026-01',-1),'2025-12');
 for(const id of ['FC3-F1','FC3-F2','FC3-F3','FC6-F1','FC6-F2','FC6-F3','FC9-F1','FC9-F2','FC9-F3','LE']){
  const r=planningReport(model,id,fy),date=r.version.date;assert.ok(r.signed.every(o=>o.actual<=date));assert.ok(r.projected.every(o=>o.expected>=date&&o.created<=date&&o.category!=='omitted'));assert.ok(r.rows.every(m=>m.completed?m.secured===0n&&m.pipeline===0n:m.actual===0n));
 }
});
test('old version unchanged even if future snapshot data is removed',()=>{
 const v=demo.versions.find(x=>x.id==='FC3-F3');const cut=loadCRM([demo.snapshots[0],...demo.snapshots.slice(1).filter(r=>r[0]<=v.date)],demo.targets,{synthetic:true});const m=createPlanningModel(cut,demo.renewals,demo.versions.filter(x=>x.date<=v.date),demo.historical);
 assert.deepEqual(planningReport(m,v.id,fy),planningReport(model,v.id,fy));
});
test('revenue, booking outlook, plan, billing and renewal reconciliation across versions / periods / filters / scenarios',()=>{
 const filters=[{},{region:'North'},{owner:'Sales rep 03'},{segment:'Analytics'}];
 for(const v of demo.versions)for(const range of all)for(const f of filters)for(const scenario of SCENARIOS){
  const r=planningReport(model,v.id,range,f,scenario),t=r.totals;
  assert.equal(t.outlook,t.actual+t.secured+t.pipeline);assert.equal(t.outlook,sum(r.rows,m=>m.outlook));assert.equal(t.booked,sum(r.orders,o=>o.amount));assert.equal(t.bookingOutlook,t.booked+t.pipelineBookings);
  const c=r.renewals;assert.equal(c.baseline,c.retained+c.contraction+c.churn+c.pending);assert.equal(c.renewed,c.retained+c.expansion);assert.ok(c.rows.every(x=>x.due>=range.from.slice(0,7)&&x.due<=range.to.slice(0,7)));
  assert.ok([...r.opening,...r.signed,...r.projected,...r.priorProjects].every(o=>sum(o.schedule,m=>m.revenue)===o.amount&&sum(o.schedule,m=>m.billing)===o.amount));
 }
});
test('frozen OP and PY are independent of version and forecast scenario, bridges reconcile',()=>{
 for(const f of [{},{region:'North'}])for(const scenario of SCENARIOS){
  const first=planningReport(model,demo.versions[0].id,fy,f,scenario);
  for(let i=1;i<demo.versions.length;i++){const v=demo.versions[i];const r=planningReport(model,v.id,fy,f,scenario),b=compareVersions(model,demo.versions[i-1].id,v.id,fy,f,scenario);assert.equal(first.totals.plan,r.totals.plan);assert.equal(first.totals.priorYear,r.totals.priorYear);assert.equal(b.beforeOutlook+b.delta,b.afterOutlook);assert.equal(sum(b.movement,m=>m.delta),b.delta);}
 }
 assert.throws(()=>compareVersions(model,'LE','FC3-F3',fy),/earlier/);
});
test('renewal cohort independent of expected-close-date movement and exact retention components',()=>{
 const r=renewalCohort(model,'2026-06-30',fy);assert.equal(r.rows.length,60);assert.equal(r.resolved+r.pending,r.baseline);assert.ok(r.rows.some(x=>x.due!==x.expected.slice(0,7)));assert.ok(r.rows.every(x=>!(x.won&&x.lost)));
 assert.ok(r.rows.some(x=>x.status==='Renewed'));assert.ok(r.rows.some(x=>x.status==='Lost'));assert.ok(r.rows.some(x=>x.status==='Open renewal'||x.status==='Overdue renewal'));
 const empty=renewalCohort(model,'2026-06-30',fy,{region:'Does not exist'});assert.equal(empty.grr,null);assert.equal(empty.netRenewalRatio,null);
});
test('model refuses imported datasets and invalid / incomplete renewal linkage',()=>{
 assert.throws(()=>createPlanningModel({...crm,synthetic:false},demo.renewals,demo.versions),/requires the independent synthetic/);
 assert.throws(()=>createPlanningModel(crm,demo.renewals.slice(1),demo.versions),/Missing opening/);
 assert.throws(()=>createPlanningModel(crm,[...demo.renewals,demo.renewals[0]],demo.versions),/Invalid opening/);
});
test('booking scenarios use category and probability correctly',()=>{
 const r={amount:10000n,probability:65,category:'upside'};assert.equal(scenarioContribution(r,'weighted'),6500n);assert.equal(scenarioContribution(r,'commit'),0n);assert.equal(scenarioContribution(r,'best_case'),10000n);assert.throws(()=>scenarioContribution(r,'unknown'),/Unknown/);
});
test('observed stage counts and deal-type performance reconcile to the CRM scope',()=>{
 const a='2026-03-31',b='2026-06-30',f={region:'North'},tr=stageTransitions(crm,a,b,f);const scoped=[...crm.snapshots.get(b).values()].filter(x=>x.region==='North');assert.equal(tr.matrix.reduce((n,r)=>n+Object.values(r.counts).reduce((x,y)=>x+y,0),0)+tr.newCount+tr.transfersIn,scoped.length);
 const r=planningReport(model,'FC6-F3',fy,f);const stats=dealTypePerformance(r.bookings);assert.equal(sum(stats,x=>x.booked),r.bookings.booked);assert.equal(stats.reduce((n,x)=>n+x.won,0),r.bookings.wonCount);
});
test('export is explicit about simulated accounting and preserves minor units',()=>{
 const r=planningReport(model,'FC6-F3',fy),b=compareVersions(model,'FC3-F3','FC6-F3',fy),x=JSON.parse(exportPlanning(r,b));assert.equal(x.synthetic,true);assert.equal(x.measurement,'modelled_contract_schedules_not_ledger');assert.equal(x.report.totals.outlook,String(r.totals.outlook));assert.equal(x.comparison.delta,String(b.delta));
});

test('monthly export contains exact reporting scope and 12 FY rows',()=>{
 const r=planningReport(model,'FC6-F3',fy,{region:'North'}),csv=exportMonthlyPlanning(r);assert.match(csv,/"outlook_minor"/);assert.match(csv,/"FC6-F3","2026-06-30","2026-06","weighted","North"/);assert.equal(csv.trim().split('\n').length,13);
});
