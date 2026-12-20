// Synthetic order-to-revenue and forecast-version model. All money in integer cents.
import {forecastAt,weighted,STAGES,tableCSV} from './crm-engine.js?v=20261220-plan1';
import {percent} from './engine.js';
export const SCENARIOS=['weighted','commit','best_case'];
const match=(r,f)=>['owner','region','segment'].every(k=>!f[k]||r[k]===f[k]);
const sum=(rs,fn)=>rs.reduce((a,r)=>a+fn(r),0n);
const fail=m=>{throw new Error(m);};
export function addMonths(month,n){const [y,m]=month.split('-').map(Number);return new Date(Date.UTC(y,m-1+n,1)).toISOString().slice(0,7);}
export function completedMonth(date){const month=date.slice(0,7),next=addMonths(month,1)+'-01';return (+new Date(next+'T00:00:00Z')-+new Date(date+'T00:00:00Z'))===86400000?month:addMonths(month,-1);}
const maxMonth=(a,b)=>a>b?a:b;
const idNumber=id=>Number(id.match(/\d+$/)?.[0]??0);
// Exact allocation: residual cents are assigned to the earliest months; quarterly bills
// represent three months of scheduled service. Billing is modeled, not invoice evidence.
export function serviceSchedule(amount,start,term=12,billingEvery=3){
 if(typeof amount!=='bigint'||amount<0n||!Number.isInteger(term)||term<1||term>36||!Number.isInteger(billingEvery)||billingEvery<1||billingEvery>36||!/^20\d{2}-(0[1-9]|1[0-2])$/.test(start))fail('Invalid contract schedule.');
 const base=amount/BigInt(term),remainder=amount%BigInt(term);
 const rows=Array.from({length:term},(_,i)=>({month:addMonths(start,i),revenue:base+(BigInt(i)<remainder?1n:0n),billing:0n}));
 for(let i=0;i<term;i+=billingEvery)rows[i].billing=sum(rows.slice(i,i+billingEvery),r=>r.revenue);
 if(sum(rows,r=>r.revenue)!==amount||sum(rows,r=>r.billing)!==amount)fail('Contract allocation did not reconcile.');
 return rows;
}
export function createPlanningModel(crm,register,versions,historical=[]){
 if(!crm.synthetic)fail('Planning module requires the independent synthetic CRM; imported CRM needs verified contract and accounting records.');
 const first=crm.snapshots.get(crm.dates[0]),ids=new Set(),contracts=new Set();
 for(const r of register){
  const opp=first.get(r.opportunityId);
  if(ids.has(r.opportunityId)||contracts.has(r.contractId)||!opp||opp.type!=='renewal'||r.amount<=0n||r.currency!==crm.currency||!r.due.startsWith(crm.year+'-')||!match(opp,r)||opp.account!==r.account)fail('Invalid opening renewal register.');
  ids.add(r.opportunityId);contracts.add(r.contractId);
 }
 if([...first.values()].some(r=>r.type==='renewal'&&!ids.has(r.id)))fail('Missing opening renewal contract.');
 for(const date of crm.dates)for(const r of crm.snapshots.get(date).values())if(r.type==='renewal'&&!ids.has(r.id))fail('Unlinked renewal opportunity.');
 if(!versions.length||new Set(versions.map(v=>v.id)).size!==versions.length||versions.some(v=>!crm.snapshots.has(v.date)))fail('Invalid version calendar.');
 const opening=register.map(r=>({...r,id:r.contractId,kind:'Opening contract',signedDate:'2025-01-01',start:addMonths(r.due,-12),term:12,billingEvery:3,schedule:serviceSchedule(r.amount,addMonths(r.due,-12),12,3)}));
 const priorProjects=historical.map(r=>{
  if(r.currency!==crm.currency||r.amount<=0n||r.start>=crm.year+'-01'||addMonths(r.start,r.term-1)>=crm.year+'-01'||!crm.dimensions.some(d=>match(d,r)))fail('Invalid prior-year project.');
  return {...r,schedule:serviceSchedule(r.amount,r.start,r.term,r.billingEvery)};
 });
 const months=Array.from({length:12},(_,i)=>crm.year+'-'+String(i+1).padStart(2,'0'));
 return {crm,register,versions,opening,priorProjects,months,byOpp:new Map(register.map(r=>[r.opportunityId,r]))};
}
export function scenarioContribution(row,scenario){
 if(!SCENARIOS.includes(scenario))fail('Unknown forecast scenario.');
 if(row.category==='omitted'||row.category==='closed')return 0n;
 if(scenario==='weighted')return weighted(row);
 return row.category==='commit'||scenario==='best_case'&&row.category==='upside'?row.amount:0n;
}
function contractFor(row,model,projected,scenario){
 const close=projected?row.expected:row.actual,renewal=model.byOpp.get(row.id),term=renewal?12:[6,12,12,24][idNumber(row.id)%4];
 // Service starts no earlier than next month after closure or contractual renewal date.
 // This deliberate simplified month model has no prorating or real accounting postings.
 const start=maxMonth(addMonths(close.slice(0,7),1),renewal?.due??'0000-00');
 const amount=projected?scenarioContribution(row,scenario):row.amount;
 const billingEvery=idNumber(row.id)%3===0?1:3;
 return {...row,id:(projected?'PROJ-':'ORDER-')+row.id,opportunityId:row.id,kind:projected?'Pipeline scenario':'Signed order',signedDate:projected?'':close,amount,start,term,billingEvery,schedule:serviceSchedule(amount,start,term,billingEvery)};
}
const periodValue=(r,month,key)=>r.schedule.find(s=>s.month===month)?.[key]??0n;
export function renewalCohort(model,date,range,filters={}){
 const snap=model.crm.snapshots.get(date),from=range.from.slice(0,7),to=range.to.slice(0,7),cutoff=completedMonth(date);
 if(!snap)fail('Unknown renewal snapshot.');
 const rows=model.register.filter(r=>match(r,filters)&&r.due>=from&&r.due<=to).map(r=>{
  const o=snap.get(r.opportunityId);if(!o)fail('Missing renewal snapshot record.');
  const won=o.stage==='closed_won',lost=o.stage==='closed_lost';
  const renewed=won?o.amount:0n,retained=won?(renewed<r.amount?renewed:r.amount):0n;
  const contraction=won&&renewed<r.amount?r.amount-renewed:0n,expansion=won&&renewed>r.amount?renewed-r.amount:0n;
  return {...r,stage:o.stage,category:o.category,expected:o.expected,probability:o.probability,renewed,retained,contraction,expansion,churn:lost?r.amount:0n,pending:!won&&!lost?r.amount:0n,status:won?'Renewed':lost?'Lost':r.due<=cutoff?'Overdue renewal':'Open renewal',won,lost};
 });
 const baseline=sum(rows,r=>r.amount),retained=sum(rows,r=>r.retained),contraction=sum(rows,r=>r.contraction),churn=sum(rows,r=>r.churn),pending=sum(rows,r=>r.pending),expansion=sum(rows,r=>r.expansion),renewed=sum(rows,r=>r.renewed),resolved=baseline-pending;
 if(baseline!==retained+contraction+churn+pending||renewed!==retained+expansion)fail('Renewal register did not reconcile.');
 return {rows,baseline,retained,contraction,churn,pending,expansion,renewed,resolved,grr:percent(retained,resolved),netRenewalRatio:percent(renewed,resolved),cohortRealised:percent(retained,baseline),overdue:sum(rows.filter(r=>r.status==='Overdue renewal'),r=>r.pending),won:rows.filter(r=>r.won).length,lost:rows.filter(r=>r.lost).length};
}
export function planningReport(model,versionId,range,filters={},scenario='weighted'){
 const version=model.versions.find(v=>v.id===versionId);if(!version||!SCENARIOS.includes(scenario))fail('Unknown planning version or scenario.');
 const {crm,months}=model,date=version.date,cutoff=completedMonth(date),snapshot=crm.snapshots.get(date);
 const scope=[...snapshot.values()].filter(r=>match(r,filters));
 const opening=model.opening.filter(r=>match(r,filters)),priorProjects=model.priorProjects.filter(r=>match(r,filters));
 const signed=scope.filter(r=>r.stage==='closed_won').map(r=>contractFor(r,model,false,scenario));
 const active=scope.filter(r=>!r.stage.startsWith('closed_')&&r.category!=='omitted'&&r.expected>=date);
 const projected=active.map(r=>contractFor(r,model,true,scenario)).filter(r=>r.amount>0n);
 const book=forecastAt(crm,date,range,filters);
 const rows=months.map(month=>{
  const completed=month<=cutoff;
  const openingRev=sum(opening,r=>periodValue(r,month,'revenue'));
  const signedRev=sum(signed,r=>periodValue(r,month,'revenue'));
  const pipelineRev=completed?0n:sum(projected,r=>periodValue(r,month,'revenue'));
  const actual=completed?openingRev+signedRev:0n,secured=completed?0n:openingRev+signedRev;
  const billing=sum([...opening,...signed],r=>periodValue(r,month,'billing'));
  const bookingTarget=sum([...crm.targets.values()].filter(r=>r.period===month&&match(r,filters)),r=>r.amount);
  // Fixed operating-plan illustration; independent of snapshots and current deal outcomes.
  const plan=openingRev+(bookingTarget*40n+50n)/100n;
  const priorYear=sum([...opening,...priorProjects],r=>periodValue(r,addMonths(month,-12),'revenue'));
  const booked=sum(signed.filter(r=>r.signedDate.startsWith(month)),r=>r.amount);
  const pipelineBookings=sum(projected.filter(r=>r.expected.startsWith(month)),r=>r.amount);
  return {month,completed,actual,secured,pipeline:pipelineRev,outlook:actual+secured+pipelineRev,plan,priorYear,bookingTarget,booked,pipelineBookings,modelledBilling:completed?billing:0n,futureBilling:completed?0n:billing};
 });
 const selected=rows.filter(r=>r.month>=range.from.slice(0,7)&&r.month<=range.to.slice(0,7));
 const fields=['actual','secured','pipeline','outlook','plan','priorYear','bookingTarget','booked','pipelineBookings','modelledBilling','futureBilling'];
 const totals=Object.fromEntries(fields.map(k=>[k,sum(selected,r=>r[k])]));
 if(totals.actual+totals.secured+totals.pipeline!==totals.outlook||totals.booked!==book.booked||totals.bookingTarget!==book.quota||totals.booked+totals.pipelineBookings!==({weighted:book.weightedOutlook,commit:book.commitOutlook,best_case:book.bestCase})[scenario])fail('Planning and CRM totals did not reconcile.');
 const renewals=renewalCohort(model,date,range,filters);
 const orders=signed.filter(r=>r.signedDate>=range.from&&r.signedDate<=range.to);
 return {version,cutoff,range,filters,scenario,rows:selected,totals:{...totals,variance:totals.outlook-totals.plan,yoy:totals.outlook-totals.priorYear,attainment:percent(totals.outlook,totals.plan),bookingOutlook:totals.booked+totals.pipelineBookings},renewals,bookings:book,orders,opening,priorProjects,signed,projected};
}
export function compareVersions(model,previous,current,range,filters={},scenario='weighted'){
 const before=planningReport(model,previous,range,filters,scenario),after=planningReport(model,current,range,filters,scenario);
 if(before.version.date>=after.version.date)fail('Choose an earlier comparison version.');
 const movement=['actual','secured','pipeline'].map(k=>({key:k,before:before.totals[k],after:after.totals[k],delta:after.totals[k]-before.totals[k]}));
 const delta=sum(movement,r=>r.delta);if(before.totals.outlook+delta!==after.totals.outlook||before.totals.plan!==after.totals.plan||before.totals.priorYear!==after.totals.priorYear)fail('Planning version bridge not reconciled.');
 return {before:before.version,after:after.version,beforeOutlook:before.totals.outlook,afterOutlook:after.totals.outlook,movement,delta,bookingDelta:after.totals.bookingOutlook-before.totals.bookingOutlook};
}
// Observed snapshot changes, not an inferred path through intermediate stages.
export function stageTransitions(crm,previous,current,filters={}){
 if(previous>=current||!crm.snapshots.has(previous)||!crm.snapshots.has(current))fail('Invalid stage transition dates.');
 const a=crm.snapshots.get(previous),b=crm.snapshots.get(current),matrix=STAGES.map(from=>({from,counts:Object.fromEntries(STAGES.map(to=>[to,0]))}));
 let newCount=0,transfersIn=0,transfersOut=0;
 for(const r of b.values()){
  const p=a.get(r.id);if(!match(r,filters)){if(p&&match(p,filters))transfersOut++;continue;}
  if(!p){newCount++;continue;}if(!match(p,filters)){transfersIn++;continue;}
  matrix.find(x=>x.from===p.stage).counts[r.stage]++;
 }
 return {matrix,newCount,transfersIn,transfersOut,previous,current};
}
export function dealTypePerformance(report){
 return ['new_business','renewal','expansion'].map(type=>{
  const closed=report.closed.filter(r=>r.type===type),won=closed.filter(r=>r.stage==='closed_won'),lost=closed.filter(r=>r.stage==='closed_lost');
  const cycle=won.length?won.reduce((a,r)=>a+(Date.parse(r.actual+'T00:00:00Z')-Date.parse(r.created+'T00:00:00Z'))/86400000,0)/won.length:null;
  return {type,won:won.length,lost:lost.length,booked:sum(won,r=>r.amount),winRate:percent(BigInt(won.length),BigInt(closed.length)),cycleDays:cycle};
 });
}
export const exportPlanning=(report,comparison)=>JSON.stringify({synthetic:true,units:'integer minor currency units',measurement:'modelled_contract_schedules_not_ledger',report,comparison},(_,v)=>typeof v==='bigint'?String(v):v,2)+'\n';

export function exportMonthlyPlanning(report){
 const fields=['actual','secured','pipeline','outlook','plan','priorYear','booked','bookingTarget','pipelineBookings','modelledBilling','futureBilling'];
 return tableCSV(['version','snapshot_date','closed_through','scenario','region','segment','owner','currency','month',...fields.map(k=>k+'_minor')],report.rows.map(r=>[report.version.id,report.version.date,report.cutoff,report.scenario,report.filters.region,report.filters.segment,report.filters.owner,'EUR',r.month,...fields.map(k=>r[k])]),{protect:true});
}
