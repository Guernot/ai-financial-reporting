import test from 'node:test';
import assert from 'node:assert/strict';
import {SNAPSHOT_COLUMNS,TARGET_COLUMNS,loadCRM,periods,forecastAt,forecastBridge,weighted,exportDeals,exportForecast} from '../web/crm-engine.js';
import {demoData} from '../web/crm-demo.js';
const D1='2026-06-05',D2='2026-06-12';
function row(date,id,stage,category,probability,amount,expected,actual='',created='2026-05-01',activity='2026-06-01'){
 return [date,id,'Synthetic account','Rep 1','North','Analytics','new_business',stage,category,String(probability),String(amount),'EUR',expected,created,activity,actual];
}
function fixture(){
 const previous=[
 row(D1,'C','closed_won','closed',100,100,'2026-06-02','2026-06-02'),
 row(D1,'A','negotiation','commit',80,200,'2026-06-20'),
 row(D1,'B','proposal','upside',60,100,'2026-06-21'),
 row(D1,'D','proposal','upside',50,100,'2026-06-01'),
 row(D1,'E','discovery','pipeline',40,150,'2026-07-21'),
 row(D1,'F','proposal','omitted',60,100,'2026-06-28'),
 row(D1,'G','closed_lost','closed',0,100,'2026-06-03','2026-06-03')
 ];
 const next=previous.map(r=>[D2,...r.slice(1)]);
 const byId=id=>next.find(x=>x[1]===id);
 Object.assign(byId('A'),{7:'closed_won',8:'closed',9:'100',15:'2026-06-08'});
 Object.assign(byId('B'),{7:'closed_lost',8:'closed',9:'0',15:'2026-06-09'});
 byId('D')[12]='2026-06-28';byId('E')[12]='2026-06-29';
 next.push(row(D2,'H','proposal','upside',50,120,'2026-06-30','','2026-06-07','2026-06-07'));
 return {snapshots:[SNAPSHOT_COLUMNS,...previous,...next],targets:[TARGET_COLUMNS,...Array.from({length:12},(_,i)=>['2026-'+String(i+1).padStart(2,'0'),'Rep 1','North','Analytics','EUR','200'])]};
}
const load=()=>{const f=fixture();return loadCRM(f.snapshots,f.targets);};
const range=d=>periods(d.year).find(x=>x.id==='Q2');
test('bookings and forecast scenarios are distinct and exclude overdue or omitted deals',()=>{
 const d=load(),r=forecastAt(d,D1,range(d));
 assert.equal(r.booked,10000n);assert.equal(r.quota,60000n);assert.equal(r.pipeline,30000n);assert.equal(r.weightedPipeline,22000n);
 assert.equal(r.weightedOutlook,32000n);assert.equal(r.commitOutlook,30000n);assert.equal(r.bestCase,40000n);
 assert.equal(r.overdue,10000n);assert.equal(r.winRate,'50.00');assert.equal(r.coverage,'60.00');
});
test('movement bridge reconciles and classifies each changed opportunity once',()=>{
 const d=load(),b=forecastBridge(d,D1,D2,range(d));assert.equal(b.before,32000n);assert.equal(b.after,47000n);assert.equal(b.total,15000n);
 assert.deepEqual(Object.fromEntries(b.changes.map(x=>[x.reason,x.delta])),{'Closed lost':-6000n,'Closed won':4000n,'Closing period movement':6000n,'Eligibility change':5000n,'New opportunities':6000n});
 assert.equal(b.changes.reduce((a,r)=>a+r.count,0),5);
});
test('scope filters include plan and produce N/A for zero denominator',()=>{
 const d=load(),r=forecastAt(d,D2,range(d),{region:'South'});assert.equal(r.booked,0n);assert.equal(r.quota,0n);assert.equal(r.coverage,null);assert.equal(r.winRate,null);
});
test('risk flags explicitly identify stale, overdue and omitted rows',()=>{
 const d=load(),r=forecastAt(d,D1,range(d));assert.ok(r.risks.find(x=>x.id==='D').reasons.includes('Past-due close date'));assert.ok(r.risks.find(x=>x.id==='F').reasons.includes('Omitted from forecast'));
});
test('weighted amounts use exact integer-cent rounding',()=>{assert.equal(weighted({amount:101n,probability:50}),51n);});
test('invalid dates and snapshot future leakage fail closed',()=>{
 const f=fixture();f.snapshots[1][15]='2026-06-31';assert.throws(()=>loadCRM(f.snapshots,f.targets),/calendar date/);
 const g=fixture();g.snapshots[1][15]='2026-06-06';assert.throws(()=>loadCRM(g.snapshots,g.targets),/Closed deal/);
});
test('duplicate rows, missing target months and mixed currency rejected',()=>{
 const f=fixture();f.snapshots.push([...f.snapshots[1]]);assert.throws(()=>loadCRM(f.snapshots,f.targets),/Duplicate opportunity/);
 const g=fixture();g.targets.pop();assert.throws(()=>loadCRM(g.snapshots,g.targets),/Missing monthly target/);
 const h=fixture();h.targets[1][4]='USD';assert.throws(()=>loadCRM(h.snapshots,h.targets),/Exactly one currency/);
});
test('incomplete snapshot, changed closed amount and predated new opportunity rejected',()=>{
 const f=fixture();f.snapshots.splice(8,1);assert.throws(()=>loadCRM(f.snapshots,f.targets),/Incomplete snapshot/);
 const g=fixture();g.snapshots[8][10]='200';assert.throws(()=>loadCRM(g.snapshots,g.targets),/Closed opportunity changed/);
 const h=fixture();h.snapshots.at(-1)[13]='2026-05-01';assert.throws(()=>loadCRM(h.snapshots,h.targets),/predates/);
});
test('open terminal category or invalid probability rejected',()=>{
 const f=fixture();f.snapshots[2][8]='closed';assert.throws(()=>loadCRM(f.snapshots,f.targets),/Open deal/);
 const g=fixture();g.snapshots[2][9]='100';assert.throws(()=>loadCRM(g.snapshots,g.targets),/Open deal/);
});
test('exports preserve scope, bookings attribution, currency and safe text',()=>{
 const f=fixture();f.snapshots.forEach((r,i)=>{if(i)r[2]='=formula'});const d=loadCRM(f.snapshots,f.targets),r=forecastAt(d,D2,range(d)),b=forecastBridge(d,D1,D2,range(d));
 const csv=exportDeals(r);assert.match(csv,/"'=formula"/);assert.match(csv,/"currency"/);
 const json=JSON.parse(exportForecast(r,b,d.currency,false));assert.equal(json.booked,'30000');assert.equal(json.bridge.total,'15000');assert.equal(json.synthetic,false);assert.equal(json.measurement,'bookings_not_recognised_revenue');
});
test('synthetic demo is independently generated, reloadable and every scope bridge reconciles',()=>{
 const a=demoData(),b=demoData();assert.equal(a.snapshotCSV,b.snapshotCSV);
 const d=loadCRM(a.snapshotCSV,a.targetCSV,{synthetic:true});assert.equal(d.dates.length,22);assert.equal(d.synthetic,true);
 for(let i=1;i<d.dates.length;i++)for(const r of periods(d.year))for(const scope of [{},{region:'North'},{segment:'Analytics'},{owner:'Sales rep 01'}]){
  const e=forecastBridge(d,d.dates[i-1],d.dates[i],r,scope);assert.equal(e.before+e.total,e.after);
 }
});
