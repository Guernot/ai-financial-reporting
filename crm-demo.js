// Independently generated synthetic CRM history and renewal register. No real CRM data.
import {SNAPSHOT_COLUMNS,TARGET_COLUMNS,tableCSV} from './crm-engine.js?v=20261220-plan1';
export const CYCLE_VERSIONS=Object.freeze([
 {id:'FC3-F1',cycle:'FC3+9',submission:'F1',date:'2026-03-17'},
 {id:'FC3-F2',cycle:'FC3+9',submission:'F2',date:'2026-03-24'},
 {id:'FC3-F3',cycle:'FC3+9',submission:'F3',date:'2026-03-31'},
 {id:'FC6-F1',cycle:'FC6+6',submission:'F1',date:'2026-06-12'},
 {id:'FC6-F2',cycle:'FC6+6',submission:'F2',date:'2026-06-19'},
 {id:'FC6-F3',cycle:'FC6+6',submission:'F3',date:'2026-06-30'},
 {id:'FC9-F1',cycle:'FC9+3',submission:'F1',date:'2026-09-16'},
 {id:'FC9-F2',cycle:'FC9+3',submission:'F2',date:'2026-09-23'},
 {id:'FC9-F3',cycle:'FC9+3',submission:'F3',date:'2026-09-30'},
 {id:'LE',cycle:'Latest estimate',submission:'',date:'2026-12-18'}
]);
export function demoData(){
 let seed=20497;const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
 const rand=(a,b)=>a+Math.floor(random()*(b-a+1));const choice=a=>a[rand(0,a.length-1)];
 const iso=d=>new Date(Date.UTC(2026,0,1+d)).toISOString().slice(0,10);
 const idx=d=>Math.round((Date.parse(d+'T00:00:00Z')-Date.UTC(2026,0,1))/86400000);
 const team=Array.from({length:12},(_,i)=>({owner:'Sales rep '+String(i+1).padStart(2,'0'),region:['North','Central','South'][Math.floor(i/4)],segment:['Analytics','Advisory','Platforms'][i%3]}));
 const stage=['discovery','qualification','proposal','negotiation'],probs=[20,40,65,85];
 const entities=new Map(),snapshots=[],targets=[],renewals=[],historical=[];let counter=0;
 const category=(n,p)=>n===3&&p>=75?'commit':n>=2?'upside':'pipeline';
 function newDeal(created,asOf,type=choice(['new_business','expansion'])){
  const i=++counter,n=rand(0,stage.length-1),prob=probs[n],date=iso(Math.min(364,Math.max(created+1,asOf+rand(-22,145))));
  const t=choice(team);
  const r={id:'SYN-'+String(i).padStart(4,'0'),account:'Fictional account '+String(rand(1,75)).padStart(3,'0'),...t,type,stage:stage[n],category:category(n,prob),probability:prob,amount:rand(12,220)*1000,currency:'EUR',expected:date,created:iso(created),activity:iso(rand(created,asOf)),actual:''};
  entities.set(r.id,r);return r;
 }
 const asOf=[...new Set([...CYCLE_VERSIONS.map(v=>v.date),'2026-04-17','2026-05-08','2026-05-15','2026-05-22','2026-05-29','2026-06-05','2026-06-26','2026-07-17','2026-08-14','2026-10-16','2026-11-13','2026-12-04'].map(idx))].sort((a,b)=>a-b);
 function close(r,close,won){Object.assign(r,{stage:won?'closed_won':'closed_lost',probability:won?100:0,category:'closed',actual:iso(close),activity:iso(close)});}
 // Opening renewal register: each prior contract is fixed at the beginning of the planning year.
 // One opportunity per contract; due month is independent of later expected-close changes.
 for(let j=0;j<60;j++){
  const m=j%12+1, due=`2026-${String(m).padStart(2,'0')}`;
  const r=newDeal(-rand(12,85),asOf[0],'renewal');
  const baseline=rand(60,210)*1000;
  r.amount=Math.round(baseline*rand(80,122)/100/1000)*1000;
  const dueDay=idx(due+'-01');r.expected=iso(Math.max(idx(r.created)+1,dueDay-rand(0,15)));
  // The CRM import contract constrains expected/actual closes to the planning year.
  if(r.expected<'2026-01-01')r.expected='2026-01-01';
  renewals.push({contractId:'OPEN-'+String(j+1).padStart(3,'0'),opportunityId:r.id,account:r.account,owner:r.owner,region:r.region,segment:r.segment,due,amount:BigInt(baseline)*100n,currency:'EUR'});
  if(idx(r.expected)<asOf[0]&&random()<.75){const d=rand(Math.max(0,idx(r.expected)-8),Math.min(asOf[0],idx(r.expected)+16));close(r,d,random()<.83);}
 }
 for(let j=0;j<55;j++){
  const created=rand(0,asOf[0]-2),r=newDeal(created,asOf[0]);
  const d=rand(created+1,asOf[0]-1);r.expected=iso(d);close(r,d,random()<.62);
 }
 for(let j=0;j<95;j++)newDeal(rand(0,asOf[0]),asOf[0]);
 for(let k=0;k<asOf.length;k++){
  const cutoff=asOf[k];
  if(k){
   const count=rand(6,10)+Math.floor((cutoff-asOf[k-1])/7);
   for(let j=0;j<count;j++)newDeal(rand(asOf[k-1]+1,cutoff),cutoff);
   for(const r of entities.values())if(!r.actual&&idx(r.created)<=asOf[k-1]){
    const n=stage.indexOf(r.stage);
    if(idx(r.expected)<=cutoff&&random()<(r.type==='renewal'?.70:.48)){
      const win=random()<(r.type==='renewal'?.76:.25+.17*n);close(r,rand(asOf[k-1]+1,cutoff),win);continue;
    }
    if(random()<.26){const nn=Math.min(stage.length-1,n+1);r.stage=stage[nn];r.probability=probs[nn];r.category=category(nn,r.probability);r.activity=iso(cutoff);}
    else if(random()<.14){r.activity=iso(cutoff);r.amount=Math.max(1000,r.amount+rand(-8,10)*1000);}
    if(idx(r.expected)<cutoff&&random()<.30){r.expected=iso(Math.min(364,cutoff+rand(8,65)));r.activity=iso(cutoff);}
    if(random()<.025)r.category='omitted';
    if(random()<.035&&n===1)r.category='commit'; // intentional hygiene exception
   }
  }
  for(const r of entities.values())snapshots.push([iso(cutoff),r.id,r.account,r.owner,r.region,r.segment,r.type,r.stage,r.category,String(r.probability),String(r.amount),r.currency,r.expected,r.created,r.activity,r.actual]);
 }
 for(const t of team)for(let m=1;m<=12;m++)targets.push(['2026-'+String(m).padStart(2,'0'),t.owner,t.region,t.segment,'EUR',String(rand(95,200)*1000)]);
 // Prior-year-only expired project contracts (not part of the renewal cohort).
 for(let j=0;j<36;j++){const t=team[j%team.length],m=rand(1,7),term=rand(3,13-m);historical.push({id:'PY-'+String(j+1).padStart(3,'0'),account:'Fictional prior-year account '+String(j+1).padStart(2,'0'),...t,currency:'EUR',kind:'Prior-year completed project',amount:BigInt(rand(40,150)*1000)*100n,start:'2025-'+String(m).padStart(2,'0'),term,billingEvery:3});}
 return {snapshots:[SNAPSHOT_COLUMNS,...snapshots],targets:[TARGET_COLUMNS,...targets],renewals,historical,versions:CYCLE_VERSIONS,snapshotCSV:tableCSV(SNAPSHOT_COLUMNS,snapshots),targetCSV:tableCSV(TARGET_COLUMNS,targets)};
}
