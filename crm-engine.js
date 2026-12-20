// Revenue operations engine: bookings (not recognised revenue), exact minor units.
import {parseCSV,minorUnits,percent} from './engine.js';
export const STAGES=['discovery','qualification','proposal','negotiation','closed_won','closed_lost'];
export const CATEGORIES=['pipeline','upside','commit','omitted','closed'];
export const TYPES=['new_business','renewal','expansion'];
export const SNAPSHOT_COLUMNS=['snapshot_date','opportunity_id','account','owner','region','segment','deal_type','stage','forecast_category','probability_pct','amount','currency','expected_close_date','created_date','last_activity_date','actual_close_date'];
export const TARGET_COLUMNS=['month','owner','region','segment','currency','target'];
export const LABEL=value=>value.replaceAll('_',' ').replace(/\b\w/g,c=>c.toUpperCase());
const fail=message=>{throw new Error(message);};
const day=value=>{
  if(!/^20\d\d-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(value))fail('Invalid ISO date.');
  const d=new Date(value+'T00:00:00Z');
  if(!Number.isFinite(+d)||d.toISOString().slice(0,10)!==value)fail('Invalid calendar date.');
  return d;
};
const month=value=>{if(!/^20\d\d-(0[1-9]|1[0-2])$/.test(value))fail('Expected YYYY-MM month.');return value;};
const daysBetween=(a,b)=>Math.round((+day(a)-+day(b))/86400000);
const clean=value=>String(value??'').trim();
const safeText=(value,max=120)=>{if(!value||value.length>max||/[\u0000-\u001f\u007f]/.test(value))fail('Missing or invalid text field.');return value;};
const dimensionKey=(owner,region,segment)=>JSON.stringify([owner,region,segment]);
const sum=(rows,fn)=>rows.reduce((a,row)=>a+fn(row),0n);
const closed=row=>row.stage==='closed_won'||row.stage==='closed_lost';
const within=(date,from,to)=>date>=from&&date<=to;
export const weighted=row=>(row.amount*BigInt(row.probability)+50n)/100n;
const csvCell=(v,protect=false)=>{let s=String(v??'');if(protect&&/^[=+\-@\t\r]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"';};
export function tableCSV(header,rows,{protect=false}={}){
 return [header,...rows].map(r=>r.map(v=>csvCell(v,protect)).join(',')).join('\n')+'\n';
}
function readTable(source,columns,max){
 const rows=Array.isArray(source)?source:parseCSV(source);
 if(!rows.length||rows[0].length!==columns.length||rows[0].some((v,i)=>clean(v)!==columns[i]))fail('Expected header: '+columns.join(', '));
 if(rows.length>max+1)fail('Dataset exceeds the supported row limit.');
 return rows.slice(1).map((r,i)=>{if(r.length!==columns.length)fail('Row '+(i+2)+': incorrect column count.');return r.map(clean);});
}
export function loadCRM(snapshotSource,targetSource,{synthetic=false}={}){
 const snapshots=new Map(), targets=new Map(), dimensions=new Map(), currencies=new Set();let year=null;
 for(const [i,r] of readTable(snapshotSource,SNAPSHOT_COLUMNS,50000).entries()){
  try{
   const [date,id,account,owner,region,segment,type,rawStage,category,probabilityRaw,amountRaw,currency,expected,created,activity,actual]=r;
   // Preserve old V4 imports while canonicalising to the shorter pipeline.
   const stage=rawStage==='prospecting'?'discovery':rawStage==='contracting'?'negotiation':rawStage;
   day(date);day(expected);day(created);day(activity);
   if(year===null)year=date.slice(0,4);
   if(date.slice(0,4)!==year||expected.slice(0,4)!==year)fail('Snapshot and expected closing must be in one planning year.');
   if(!/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(id))fail('Invalid opportunity ID.');
   [account,owner,region,segment].forEach(v=>safeText(v));
   if(!TYPES.includes(type)||!STAGES.includes(stage)||!CATEGORIES.includes(category))fail('Unknown stage, forecast category or deal type.');
   if(!/^(?:0|[1-9][0-9]?|100)$/.test(probabilityRaw))fail('Probability must be an integer from 0 to 100.');
   const probability=Number(probabilityRaw), amount=minorUnits(amountRaw);
   if(amount<=0n)fail('Opportunity amount must be positive.');
   if(!/^[A-Z]{3}$/.test(currency))fail('Invalid currency.');
   if(created>date||activity>date||activity<created||expected<created)fail('Inconsistent activity or creation date.');
   const row={date,id,account,owner,region,segment,type,stage,category,probability,amount,currency,expected,created,activity,actual};
   if(closed(row)){
    day(actual);
    if(actual<created||actual>date||actual.slice(0,4)!==year||category!=='closed'||probability!==(stage==='closed_won'?100:0))fail('Closed deal requires valid actual close date, closed category and matching probability.');
   }else if(actual||category==='closed'||probability<1||probability>99)fail('Open deal must have no actual close, an open category and probability 1–99.');
   const snap=snapshots.get(date)??new Map();if(snap.has(id))fail('Duplicate opportunity ID in a snapshot.');
   snap.set(id,row);snapshots.set(date,snap);currencies.add(currency);
   dimensions.set(dimensionKey(owner,region,segment),{owner,region,segment});
  }catch(e){fail('Snapshot row '+(i+2)+': '+e.message);}
 }
 if(!snapshots.size)fail('At least one nonempty snapshot required.');
 const dates=[...snapshots.keys()].sort();
 for(let i=1;i<dates.length;i++){
  const prev=snapshots.get(dates[i-1]), curr=snapshots.get(dates[i]);
  for(const [id,p] of prev){
   const c=curr.get(id);if(!c)fail('Incomplete snapshot: previous opportunity missing (retain lost and won records).');
   if(p.created!==c.created)fail('Opportunity creation date changed.');
   if(closed(p)&&(p.stage!==c.stage||p.actual!==c.actual||p.amount!==c.amount||p.currency!==c.currency||p.owner!==c.owner||p.region!==c.region||p.segment!==c.segment))fail('Closed opportunity changed; restatements require a separately reconciled dataset.');
  }
  for(const [id,c] of curr)if(!prev.has(id)&&(c.created<=dates[i-1]||closed(c)&&c.actual<=dates[i-1]))fail('New opportunity predates the preceding snapshot; complete historical snapshots are required.');
 }
 for(const [i,r] of readTable(targetSource,TARGET_COLUMNS,20000).entries()){
  try{
   const [period,owner,region,segment,currency,targetRaw]=r;month(period);
   if(!period.startsWith(year+'-'))fail('Target year must match snapshot year.');
   [owner,region,segment].forEach(v=>safeText(v));
   if(!/^[A-Z]{3}$/.test(currency))fail('Invalid currency.');
   currencies.add(currency);
   const dim=dimensionKey(owner,region,segment), key=JSON.stringify([period,dim]);
   if(targets.has(key))fail('Duplicate monthly target at owner/region/segment grain.');
   const amount=minorUnits(targetRaw); targets.set(key,{period,owner,region,segment,currency,amount});dimensions.set(dim,{owner,region,segment});
  }catch(e){fail('Target row '+(i+2)+': '+e.message);}
 }
 if(currencies.size!==1)fail('Exactly one currency required; no currency conversion.');
 for(const [dim] of dimensions)for(let m=1;m<=12;m++){
  const period=year+'-'+String(m).padStart(2,'0');
  if(!targets.has(JSON.stringify([period,dim])))fail('Missing monthly target for at least one owner/region/segment combination.');
 }
 return {snapshots,dates,targets,year,currency:[...currencies][0],dimensions:[...dimensions.values()],synthetic:synthetic===true};
}
export function periods(year){
 const end=m=>year+'-'+String(m).padStart(2,'0')+'-'+String(new Date(Date.UTC(Number(year),m,0)).getUTCDate()).padStart(2,'0');
 const start=m=>year+'-'+String(m).padStart(2,'0')+'-01';
 const out=[{id:'FY',label:'Full year '+year,from:start(1),to:end(12)}];
 for(let q=1;q<=4;q++)out.push({id:'Q'+q,label:'Q'+q+' '+year,from:start((q-1)*3+1),to:end(q*3)});
 for(let m=1;m<=12;m++)out.push({id:'M'+String(m).padStart(2,'0'),label:new Date(Date.UTC(Number(year),m-1,1)).toLocaleString('en',{month:'long',year:'numeric',timeZone:'UTC'}),from:start(m),to:end(m)});
 return out;
}
const scopeMatch=(row,filters)=>['owner','region','segment'].every(key=>!filters[key]||row[key]===filters[key]);
const eligible=(r,date,range)=>!closed(r)&&r.category!=='omitted'&&r.expected>=date&&within(r.expected,range.from,range.to);
const scopedAmount=(r,date,range,filters)=>{
 if(!r||!scopeMatch(r,filters))return 0n;
 return r.stage==='closed_won'&&within(r.actual,range.from,range.to)?r.amount:eligible(r,date,range)?weighted(r):0n;
};
const formatCoverage=(n,d)=>d<=0n?null:percent(n,d);
export function forecastAt(data,date,range,filters={}){
 if(!data.snapshots.has(date))fail('Unknown snapshot.');
 const all=[...data.snapshots.get(date).values()].filter(r=>scopeMatch(r,filters));
 const won=all.filter(r=>r.stage==='closed_won'&&within(r.actual,range.from,range.to));
 const lost=all.filter(r=>r.stage==='closed_lost'&&within(r.actual,range.from,range.to));
 const open=all.filter(r=>!closed(r)&&within(r.expected,range.from,range.to));
 const active=open.filter(r=>eligible(r,date,range));
 const booked=sum(won,r=>r.amount), quota=sum([...data.targets.values()].filter(r=>scopeMatch(r,filters)&&r.period>=range.from.slice(0,7)&&r.period<=range.to.slice(0,7)),r=>r.amount);
 const pipeline=sum(active,r=>r.amount), weightedPipeline=sum(active,weighted), committed=sum(active.filter(r=>r.category==='commit'),r=>r.amount), upside=sum(active.filter(r=>r.category==='upside'),r=>r.amount);
 const gap=quota-booked, weightedOutlook=booked+weightedPipeline;
 const stageRows=STAGES.map(stage=>{const rows=(stage==='closed_won'?won:stage==='closed_lost'?lost:open).filter(r=>r.stage===stage);return {stage,count:rows.length,amount:sum(rows,r=>r.amount),weighted:sum(rows.filter(r=>eligible(r,date,range)),weighted)};});
 const categories=CATEGORIES.filter(c=>c!=='closed').map(category=>{const rows=open.filter(r=>r.category===category);return {category,count:rows.length,amount:sum(rows,r=>r.amount),eligible:sum(rows.filter(r=>eligible(r,date,range)),r=>r.amount)};});
 const riskRows=open.map(r=>{
  const reasons=[];
  if(r.expected<date)reasons.push('Past-due close date');
  if(daysBetween(date,r.activity)>21)reasons.push('No activity >21 days');
  if(r.category==='commit'&&r.probability<75)reasons.push('Commit probability <75%');
  if(r.category==='commit'&&STAGES.indexOf(r.stage)<STAGES.indexOf('negotiation'))reasons.push('Commit before negotiation');
  if(r.type==='renewal'&&r.expected>=date&&daysBetween(r.expected,date)<=30&&STAGES.indexOf(r.stage)<STAGES.indexOf('proposal'))reasons.push('Renewal due ≤30 days; early stage');
  if(r.category==='omitted')reasons.push('Omitted from forecast');
  return {...r,reasons,eligible:eligible(r,date,range)};
 });
 const risks=riskRows.filter(r=>r.reasons.length);
 const ownerRows=[...new Set(data.dimensions.filter(d=>scopeMatch(d,filters)).map(d=>d.owner))].sort().map(owner=>{
  const o={...filters,owner};
  const w=won.filter(r=>r.owner===owner), p=active.filter(r=>r.owner===owner);
  const target=sum([...data.targets.values()].filter(r=>scopeMatch(r,o)&&r.period>=range.from.slice(0,7)&&r.period<=range.to.slice(0,7)),r=>r.amount);
  return {owner,booked:sum(w,r=>r.amount),target,pipeline:sum(p,r=>r.amount),weighted:sum(w,r=>r.amount)+sum(p,weighted)};
 });
 return {date,range,filters,booked,quota,pipeline,weightedPipeline,weightedOutlook,committed,upside,commitOutlook:booked+committed,bestCase:booked+committed+upside,
  attainment:percent(booked,quota),forecastAttainment:percent(weightedOutlook,quota),remainingGap:gap>0n?gap:0n,coverage:formatCoverage(pipeline,gap),
  wonCount:won.length,lostCount:lost.length,winRate:percent(BigInt(won.length),BigInt(won.length+lost.length)),
  stageRows,categories,ownerRows,risks,open:riskRows,closed:[...won,...lost],eligibleCount:active.length,overdue:sum(open.filter(r=>r.expected<date),r=>r.amount)};
}
export function forecastBridge(data,previous,current,range,filters={}){
 if(previous>=current||!data.snapshots.has(previous)||!data.snapshots.has(current))fail('Select two chronological snapshots.');
 const p=data.snapshots.get(previous),c=data.snapshots.get(current), buckets=new Map();
 for(const id of new Set([...p.keys(),...c.keys()])){
  const a=p.get(id),b=c.get(id),before=scopedAmount(a,previous,range,filters),after=scopedAmount(b,current,range,filters),delta=after-before;
  if(delta===0n)continue;
  let reason='Value / probability change';
  if(!a)reason='New opportunities';
  else if(!scopeMatch(a,filters)||!scopeMatch(b,filters))reason='Scope transfer';
  else if(b.stage==='closed_won'&&a.stage!=='closed_won')reason='Closed won';
  else if(b.stage==='closed_lost'&&a.stage!=='closed_lost')reason='Closed lost';
  else if(within(a.expected,range.from,range.to)!==within(b.expected,range.from,range.to))reason='Closing period movement';
  else if((a.expected<previous)!==(b.expected<current)||(a.category==='omitted')!==(b.category==='omitted'))reason='Eligibility change';
  const entry=buckets.get(reason)??{reason,delta:0n,count:0};entry.delta+=delta;entry.count++;buckets.set(reason,entry);
 }
 const before=forecastAt(data,previous,range,filters).weightedOutlook,after=forecastAt(data,current,range,filters).weightedOutlook,changes=[...buckets.values()].sort((a,b)=>a.reason.localeCompare(b.reason));
 const total=sum(changes,r=>r.delta);
 if(before+total!==after)fail('Forecast bridge is not reconciled.');
 return {previous,current,before,after,changes,total};
}
export function exportDeals(report){
 const header=['snapshot_date','opportunity_id','account','owner','region','segment','deal_type','stage','forecast_category','probability_pct','amount_minor','currency','expected_close_date','actual_close_date','eligible','review_flags'];
 return tableCSV(header,[...report.open,...report.closed].map(r=>[report.date,r.id,r.account,r.owner,r.region,r.segment,r.type,r.stage,r.category,r.probability,r.amount,r.currency,r.expected,r.actual,!!r.eligible,(r.reasons??[]).join('; ')]),{protect:true});
}
export function exportForecast(report,bridge,currency,synthetic){
 return JSON.stringify({currency,synthetic,measurement:'bookings_not_recognised_revenue',...report,bridge},(_,v)=>typeof v==='bigint'?v.toString():v,2)+'\n';
}
