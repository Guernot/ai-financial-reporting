// Temporal sales forecasting: independently trained, regularised logistic model on synthetic snapshots.
// All monetary calculations use integer minor units; model probabilities are rounded to basis points.
import {weighted,tableCSV} from './crm-engine.js?v=20261220-plan1';
import {formatMoney} from './engine.js';
export const HORIZONS=[30,60,90];
const MIN_TRAIN=30,MIN_CLASS=5,MIN_REP=8,ITERATIONS=350,L2=.035,LR=.22;
const open=r=>!r.stage.startsWith('closed_'),match=(r,f)=>['owner','region','segment'].every(k=>!f[k]||r[k]===f[k]);
const sum=(rows,fn)=>rows.reduce((a,r)=>a+fn(r),0n),abs=n=>n<0n?-n:n;
const dayMs=86400000;
export const days=(a,b)=>Math.round((Date.parse(a+'T00:00:00Z')-Date.parse(b+'T00:00:00Z'))/dayMs);
export const addDays=(date,n)=>new Date(Date.parse(date+'T00:00:00Z')+n*dayMs).toISOString().slice(0,10);
const clip=(x,max=1)=>Math.min(max,Math.max(0,x));
export const eligible=(r,date,end)=>open(r)&&r.category!=='omitted'&&r.expected>=date&&r.expected<=end;
export const FEATURE_NAMES=['CRM probability','Qualification','Proposal','Negotiation','Commit','Upside','Renewal','Expansion','Days until expected close / horizon','Opportunity age / 180','Inactivity / 60','Observed date pushes / 4','Observed cumulative delay / 90'];
function features(row,date,horizon,history){return [row.probability/100,+(row.stage==='qualification'),+(row.stage==='proposal'),+(row.stage==='negotiation'),+(row.category==='commit'),+(row.category==='upside'),+(row.type==='renewal'),+(row.type==='expansion'),clip(days(row.expected,date)/horizon),clip(days(date,row.created)/180),clip(days(date,row.activity)/60),clip(history.pushes/4),clip(history.delayDays/90)];}
// A history state is computed exclusively from snapshots through the corresponding date.
export function observedHistory(crm){
 const histories=new Map(),running=new Map();
 for(const date of crm.dates){const at=new Map();for(const row of crm.snapshots.get(date).values()){
  const prev=running.get(row.id);let pushes=prev?.pushes??0,delayDays=prev?.delayDays??0;
  if(prev&&prev.open&&open(row)&&row.expected>prev.expected){pushes++;delayDays+=days(row.expected,prev.expected);}
  const h={pushes,delayDays,expected:row.expected,open:open(row)};running.set(row.id,h);at.set(row.id,h);
 }histories.set(date,at);}return histories;
}
export function buildEpisodes(crm,horizon){
 if(!crm.synthetic||!HORIZONS.includes(horizon))throw Error('Synthetic CRM and a supported horizon are required.');
 const histories=observedHistory(crm),episodes=new Map();
 for(const date of crm.dates){const end=addDays(date,horizon),observed=crm.dates.find(d=>d>=end),follow=observed?crm.snapshots.get(observed):null;
  episodes.set(date,[...crm.snapshots.get(date).values()].filter(r=>eligible(r,date,end)).map(row=>{
   const later=follow?.get(row.id);if(follow&&!later)throw Error('Incomplete outcome snapshot.');
   const y=observed?+(later.stage==='closed_won'&&later.actual>date&&later.actual<=end):null;
   return {id:row.id,date,end,observed:observed??null,y,row,x:features(row,date,horizon,histories.get(date).get(row.id))};
  }));}return {crm,horizon,histories,episodes};
}
// Latest matured episode per opportunity; exclude every ID being predicted in this fold.
export function trainingAt(dataset,date,exclude=new Set()){
 const unique=new Map();for(const [origin,rows] of dataset.episodes){if(origin>=date)break;for(const e of rows)if(e.observed&&e.observed<=date&&!exclude.has(e.id))unique.set(e.id,e);}
 return [...unique.values()];
}
const sigmoid=z=>1/(1+Math.exp(-Math.max(-35,Math.min(35,z))));
const dot=(w,x)=>w.slice(1).reduce((s,v,i)=>s+v*x[i],w[0]);
export function fitLogistic(train){
 const n=train.length,positives=train.filter(x=>x.y===1).length,negatives=n-positives;
 if(n<MIN_TRAIN||positives<MIN_CLASS||negatives<MIN_CLASS)return {ready:false,n,positives,negatives,reason:'Need ≥30 distinct matured opportunities, including ≥5 wins and ≥5 non-wins.'};
 if(train.some(e=>!Array.isArray(e.x)||e.x.length!==FEATURE_NAMES.length||e.x.some(v=>!Number.isFinite(v))||![0,1].includes(e.y)))throw Error('Invalid model training data.');
 const prior=positives/n,w=[Math.log(prior/(1-prior)),...FEATURE_NAMES.map(()=>0)];
 for(let iter=0;iter<ITERATIONS;iter++){
  const grad=Array(w.length).fill(0);
  for(const e of train){const d=sigmoid(dot(w,e.x))-e.y;grad[0]+=d;for(let j=1;j<w.length;j++)grad[j]+=d*e.x[j-1];}
  for(let j=0;j<w.length;j++)w[j]-=LR*(grad[j]/n+(j?L2*w[j]:0));
 }
 return {ready:true,n,positives,negatives,prior,w,trainingThrough:train.reduce((a,e)=>e.observed>a?e.observed:a,''),regularization:L2,iterations:ITERATIONS};
}
export const predict=(model,x)=>model.ready?Math.round(10000*sigmoid(dot(model.w,x))):null;
const bpsValue=(amount,bps)=>(amount*BigInt(bps)+5000n)/10000n;
function evalRow(e,m){return {id:e.id,date:e.date,deadline:e.end,observed:e.observed,owner:e.row.owner,region:e.row.region,segment:e.row.segment,category:e.row.category,stage:e.row.stage,amount:e.row.amount,crmBps:e.row.probability*100,modelBps:predict(m,e.x),priorBps:Math.round(m.prior*10000),outcome:e.y,trainN:m.n,trainThrough:m.trainingThrough};}
// Walk-forward validation: each scored opportunity appears at most once in evaluation;
// the fold model excludes all IDs of its candidate cohort, not only scored test IDs.
export function walkForward(dataset,asOf){
 const seen=new Set(),rows=[],folds=[];
 for(const [date,cohort] of dataset.episodes){if(date>=asOf)break;const candidates=cohort.filter(e=>e.observed&&e.observed<=asOf&&!seen.has(e.id));if(!candidates.length)continue;
  const model=fitLogistic(trainingAt(dataset,date,new Set(cohort.map(e=>e.id))));if(!model.ready)continue;
  for(const e of candidates){rows.push(evalRow(e,model));seen.add(e.id);}folds.push({date,observed:candidates[0].observed,trainN:model.n,evaluated:candidates.length,trainingThrough:model.trainingThrough});
 }return {rows,folds};
}
export function evaluationStats(rows){
 const n=rows.length;if(!n)return {n:0,wins:0,rate:null,crmMean:null,modelMean:null,priorMean:null,crmBrier:null,modelBrier:null,priorBrier:null,crmBias:null,modelBias:null,commitN:0,commitRate:null,crmValue:0n,modelValue:0n,realisedValue:0n};
 const mean=fn=>rows.reduce((s,r)=>s+fn(r),0)/n,wins=rows.filter(r=>r.outcome===1).length,rate=wins/n;
 const crmMean=mean(r=>r.crmBps/10000),modelMean=mean(r=>r.modelBps/10000),priorMean=mean(r=>r.priorBps/10000);
 const commit=rows.filter(r=>r.category==='commit');
 return {n,wins,rate,crmMean,modelMean,priorMean,crmBrier:mean(r=>(r.crmBps/10000-r.outcome)**2),modelBrier:mean(r=>(r.modelBps/10000-r.outcome)**2),priorBrier:mean(r=>(r.priorBps/10000-r.outcome)**2),crmBias:crmMean-rate,modelBias:modelMean-rate,commitN:commit.length,commitRate:commit.length?commit.filter(r=>r.outcome===1).length/commit.length:null,crmValue:sum(rows,r=>bpsValue(r.amount,r.crmBps)),modelValue:sum(rows,r=>bpsValue(r.amount,r.modelBps)),realisedValue:sum(rows,r=>r.outcome?r.amount:0n)};
}
export function calibration(rows){return Array.from({length:5},(_,i)=>{const subset=rows.filter(r=>r.modelBps>=i*2000&&(i===4?r.modelBps<=10000:r.modelBps<(i+1)*2000)),stats=evaluationStats(subset);return {label:`${i*20}–${(i+1)*20}%`,n:stats.n,predicted:stats.modelMean,observed:stats.rate};});}
export function repReliability(rows){return [...new Set(rows.map(r=>r.owner))].sort().map(owner=>{const s=evaluationStats(rows.filter(r=>r.owner===owner));return {owner,...s,sufficient:s.n>=MIN_REP};});}
export function scheduleMovement(crm,previous,date,end,filters={}){
 if(previous>=date||!crm.snapshots.has(previous)||!crm.snapshots.has(date))throw Error('Select an earlier comparison capture.');
 const prev=crm.snapshots.get(previous),curr=crm.snapshots.get(date),cohort=[...prev.values()].filter(r=>match(r,filters)&&eligible(r,previous,end));
 const reasons=['Still due','Closed won','Closed lost','Pushed beyond horizon','Overdue','Omitted','Scope transfer'];
 const buckets=reasons.map(reason=>({reason,count:0,amount:0n}));
 for(const a of cohort){const b=curr.get(a.id);if(!b)throw Error('Missing later snapshot row.');
  const reason=!match(b,filters)?'Scope transfer':b.stage==='closed_won'?'Closed won':b.stage==='closed_lost'?'Closed lost':b.expected>end?'Pushed beyond horizon':b.category==='omitted'?'Omitted':b.expected<date?'Overdue':'Still due';
  const x=buckets.find(v=>v.reason===reason);x.count++;x.amount+=a.amount;
 }
 const baselineAmount=sum(cohort,r=>r.amount);if(sum(buckets,r=>r.amount)!==baselineAmount||buckets.reduce((a,r)=>a+r.count,0)!==cohort.length)throw Error('Baseline exposure did not reconcile.');
 const moves=[];for(const b of curr.values()){const a=prev.get(b.id);if(!a||!open(a)||!open(b)||!match(a,filters)||!match(b,filters)||a.expected===b.expected||a.expected>end&&b.expected>end)continue;moves.push({id:b.id,account:b.account,owner:b.owner,previous:a.expected,current:b.expected,days:days(b.expected,a.expected),amount:b.amount,pushedOut:a.expected<=end&&b.expected>end});}
 const baselineIds=new Set(cohort.map(r=>r.id)),entrants=[...curr.values()].filter(r=>match(r,filters)&&eligible(r,date,end)&&!baselineIds.has(r.id));
 return {previous,date,end,baselineCount:cohort.length,baselineAmount,buckets,moves:moves.sort((a,b)=>b.days-a.days||a.id.localeCompare(b.id)),pushCount:moves.filter(r=>r.days>0).length,pullCount:moves.filter(r=>r.days<0).length,pushedValue:sum(moves.filter(r=>r.days>0),r=>r.amount),entrants:entrants.length,entrantAmount:sum(entrants,r=>r.amount)};
}
function riskRow(row,date,end,history,model,x,move,baseline){
 const isEligible=eligible(row,date,end),p=isEligible?predict(model,x):null,crmAmount=isEligible?weighted(row):0n,modelAmount=p===null?null:bpsValue(row.amount,p),gap=p===null?null:crmAmount-modelAmount;
 const flags=[];if(row.expected<date)flags.push('Overdue close');if(row.category==='omitted')flags.push('Omitted');if(move?.pushedOut)flags.push('Pushed beyond horizon');else if(row.expected>end)flags.push('Outside horizon');
 if(move?.days>0)flags.push('Date pushed +'+move.days+'d');if(history.pushes>0)flags.push(history.pushes+' observed push(es)');
 if(days(date,row.activity)>21)flags.push('Inactive >21d');if(row.category==='commit'&&row.stage!=='negotiation')flags.push('Commit before negotiation');
 if(row.category==='commit'&&row.probability<75)flags.push('Commit probability <75%');if(p!==null&&p<5000)flags.push('Model probability <50%');if(p!==null&&row.probability*100-p>=2000)flags.push('CRM ≥20pp above model');
 if(row.type==='renewal'&&row.expected>=date&&days(row.expected,date)<=30&&!['proposal','negotiation'].includes(row.stage))flags.push('Near-term renewal; early stage');
 const high=flags.some(s=>s==='Overdue close'||s==='Pushed beyond horizon'||s==='CRM ≥20pp above model'||s==='Commit before negotiation'||s==='Commit probability <75%'||row.category==='commit'&&s==='Model probability <50%');
 const priority=high?'High':flags.length?'Review':'Monitor';
 const followUp=row.category==='omitted'?'Confirm whether this deal belongs in the forecast.':row.expected<date||move?.pushedOut?'Confirm next milestone and revised close date.':row.category==='commit'&&(p!==null&&p<5000||row.stage!=='negotiation'||row.probability<75)?'Request customer commitment or validate forecast category.':days(date,row.activity)>21?'Confirm latest customer contact and blocker.':move?.days>0?'Confirm why the expected date changed and next milestone.':p!==null&&row.probability*100-p>=2000?'Validate customer evidence behind submitted probability.':row.type==='renewal'?'Confirm renewal owner, decision date and outstanding risks.':'Confirm next step and close-date evidence.';
 const contributions=p===null?[]:FEATURE_NAMES.map((name,i)=>({name,value:x[i],logOdds:model.w[i+1]*x[i]})).sort((a,b)=>Math.abs(b.logOdds)-Math.abs(a.logOdds)).slice(0,5);
 return {...row,inactivity:days(date,row.activity),historyPushes:history.pushes,historyDelayDays:history.delayDays,previousExpected:baseline?.expected??null,moveDays:move?.days??null,eligible:isEligible,modelBps:p,crmAmount,modelAmount,gap,priority,flags,followUp,contributions};
}
export function copilotReport(dataset,date,previous=null,filters={}){
 const {crm,horizon,histories,episodes}=dataset;if(!crm.snapshots.has(date))throw Error('Unknown snapshot.');
 const end=addDays(date,horizon),current=crm.snapshots.get(date),allEligible=episodes.get(date),model=fitLogistic(trainingAt(dataset,date,new Set(allEligible.map(e=>e.id))));
 const cohort=allEligible.filter(e=>match(e.row,filters)),move=previous?scheduleMovement(crm,previous,date,end,filters):null,moves=new Map(move?.moves.map(r=>[r.id,r])??[]),prev=previous?crm.snapshots.get(previous):null;
 const rows=[...current.values()].filter(r=>open(r)&&match(r,filters)&&(r.expected<=end||moves.get(r.id)?.pushedOut)).map(r=>riskRow(r,date,end,histories.get(date).get(r.id),model,features(r,date,horizon,histories.get(date).get(r.id)),moves.get(r.id),prev?.get(r.id)));
 const predicted=rows.filter(r=>r.eligible),gross=sum(predicted,r=>r.amount),crmValue=sum(predicted,r=>r.crmAmount),modelValue=model.ready?sum(predicted,r=>r.modelAmount):null;
 if(predicted.length!==cohort.length||crmValue!==sum(cohort,e=>weighted(e.row)))throw Error('Prediction cohort mismatch.');
 const priorityOrder={High:0,Review:1,Monitor:2};rows.sort((a,b)=>priorityOrder[a.priority]-priorityOrder[b.priority]||(abs(b.gap??0n)>abs(a.gap??0n)?1:abs(b.gap??0n)<abs(a.gap??0n)?-1:0)||(b.amount>a.amount?1:b.amount<a.amount?-1:0)||a.id.localeCompare(b.id));
 const evaluation=walkForward(dataset,date),evaluated=evaluation.rows.filter(r=>match(r,filters)),stats=evaluationStats(evaluated);
 const totals={eligibleN:predicted.length,gross,crmValue,modelValue,delta:modelValue===null?null:modelValue-crmValue,commitN:predicted.filter(r=>r.category==='commit').length,commitAmount:sum(predicted.filter(r=>r.category==='commit'),r=>r.amount),highN:rows.filter(r=>r.priority==='High').length,highAmount:sum(rows.filter(r=>r.priority==='High'),r=>r.amount),overdueN:rows.filter(r=>r.expected<date).length,overdueAmount:sum(rows.filter(r=>r.expected<date),r=>r.amount),excludedN:rows.filter(r=>!r.eligible).length};
 return {synthetic:true,currency:crm.currency,date,end,horizon,previous,filters,model,totals,rows,move,evaluation:{stats,rows:evaluated,folds:evaluation.folds,calibration:calibration(evaluated),reps:repReliability(evaluated)}};
}
export function meetingFacts(report){
 const {totals:t,evaluation:{stats:s},move:m}=report,c=report.currency,money=(n,sign=false)=>formatMoney(n,c,sign),prob=x=>x===null?'N/A':(x*100).toFixed(1)+'%';
 const facts=[{id:'exposure',statement:`${t.eligibleN} eligible open deals due through ${report.end}; ${money(t.gross)} gross, ${money(t.crmValue)} CRM-weighted exposure.`,question:'Check the due cohort and confirm customer milestones.'},{id:'model',statement:t.modelValue===null?'Insufficient matured training history; model forecast unavailable.':`Estimated open bookings ${money(t.modelValue)}, ${money(t.delta,true)} versus CRM-weighted exposure.`,question:'Review large differences between seller probabilities and the learned estimate.'},{id:'risk',statement:`${t.highN} high-priority records (${money(t.highAmount)} scheduled value), including ${t.overdueN} past-due rows.`,question:'Confirm blockers, ownership and revised next steps.'},{id:'slippage',statement:m?`${m.pushCount} observed date pushes and ${m.pullCount} pulls; ${money(m.buckets.find(x=>x.reason==='Pushed beyond horizon').amount)} of baseline exposure pushed beyond horizon.`:'No earlier snapshot selected.',question:'Review date changes and customer decision evidence.'},{id:'quality',statement:s.n?`Walk-forward sample: ${s.n} distinct opportunities, ${prob(s.rate)} won within horizon; CRM Brier ${s.crmBrier.toFixed(3)}, model Brier ${s.modelBrier.toFixed(3)}.`:'No matured out-of-sample prediction available yet.',question:'Review score reliability and sample size before using model output.'}];
 return facts;
}
export function meetingMarkdown(report){const f=meetingFacts(report);return `# Forecast review – ${report.date}\n\nSynthetic portfolio · horizon ${report.horizon} days · through ${report.end}\n\nScope: ${Object.values(report.filters).filter(Boolean).join(' / ')||'All'}\n\n## Management summary\n\n${f.map(x=>`- ${x.statement}\n  - Question: ${x.question}`).join('\n')}\n\n## Priority actions (top 10)\n\n${report.rows.filter(r=>r.priority!=='Monitor').slice(0,10).map(r=>`- ${r.id} / ${r.owner}: ${r.flags.join('; ')}. ${r.followUp}`).join('\n')||'- None in scope.'}\n\nStatistical illustration only; no causal claims or live CRM integration.\n`;}
export function exportRiskCSV(report){return tableCSV(['snapshot_date','horizon_end','id','account','owner','stage','category','expected_close','amount_minor','crm_probability_pct','model_probability_bps','eligible','model_value_minor','priority','observed_flags','review_question'],report.rows.map(r=>[report.date,report.end,r.id,r.account,r.owner,r.stage,r.category,r.expected,r.amount,r.probability,r.modelBps??'',r.eligible,r.modelAmount??'',r.priority,r.flags.join('; '),r.followUp]),{protect:true});}
export const exportCopilot=report=>JSON.stringify(report,(_,v)=>typeof v==='bigint'?String(v):v,2)+'\n';
