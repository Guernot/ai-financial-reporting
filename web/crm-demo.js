// Entirely invented synthetic CRM history. No real CRM export, names or aggregate data.
import {SNAPSHOT_COLUMNS,TARGET_COLUMNS,tableCSV} from './crm-engine.js';
export function demoData(){
 let seed=20497;const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
 const rand=(a,b)=>a+Math.floor(random()*(b-a+1));const choice=a=>a[rand(0,a.length-1)];
 const iso=d=>new Date(Date.UTC(2026,0,1+d)).toISOString().slice(0,10);
 const idx=d=>Math.round((Date.parse(d+'T00:00:00Z')-Date.UTC(2026,0,1))/86400000);
 const team=Array.from({length:12},(_,i)=>({owner:'Sales rep '+String(i+1).padStart(2,'0'),region:['North','Central','South'][Math.floor(i/4)],segment:['Analytics','Advisory','Platforms'][i%3]}));
 const stage=['prospecting','qualification','discovery','proposal','negotiation','contracting'];const probs=[10,25,40,60,80,90];
 const entities=new Map(),snapshots=[],targets=[];let counter=0;
 const category=(n,p)=>n>=4?(p>=75?'commit':'upside'):n>=2?'upside':'pipeline';
 function newDeal(created,asOf){
  const i=++counter,n=rand(0,5),prob=probs[n],date=iso(Math.min(364,Math.max(created+2,asOf+rand(-22,145))));
  const t=choice(team);
  const r={id:'SYN-'+String(i).padStart(4,'0'),account:'Fictional account '+String(rand(1,75)).padStart(3,'0'),...t,type:choice(['new_business','renewal','expansion']),stage:stage[n],category:category(n,prob),probability:prob,amount:rand(12,220)*1000,currency:'EUR',expected:date,created:iso(created),activity:iso(rand(created,asOf)),actual:''};
  entities.set(r.id,r);return r;
 }
 const asOf=[127,134,141,148,155,162,169,176]; // eight Fridays in May–June
 for(let j=0;j<72;j++){
  const created=rand(0,80),r=newDeal(created,asOf[0]);
  const close=rand(created+1,asOf[0]-1),isWon=random()<.62;
  Object.assign(r,{stage:isWon?'closed_won':'closed_lost',probability:isWon?100:0,category:'closed',expected:iso(close),actual:iso(close),activity:iso(close)});
 }
 for(let j=0;j<95;j++)newDeal(rand(0,asOf[0]),asOf[0]);
 for(let k=0;k<asOf.length;k++){
  const cutoff=asOf[k];
  if(k){
   for(let j=0;j<rand(6,10);j++)newDeal(rand(asOf[k-1]+1,cutoff),cutoff);
   for(const r of entities.values())if(!r.actual&&idx(r.created)<=asOf[k-1]){
    const n=stage.indexOf(r.stage);
    if(idx(r.expected)<=cutoff&&random()<.25){
      const win=random()<(.2+.12*n),d=iso(rand(asOf[k-1]+1,cutoff));Object.assign(r,{stage:win?'closed_won':'closed_lost',category:'closed',probability:win?100:0,actual:d,activity:d});continue;
    }
    if(random()<.20){
      const nn=Math.min(5,n+1);r.stage=stage[nn];r.probability=probs[nn];r.category=category(nn,r.probability);r.activity=iso(cutoff);
    }else if(random()<.11){r.activity=iso(cutoff);r.amount=Math.max(1000,r.amount+rand(-8,10)*1000);}
    if(idx(r.expected)<cutoff&&random()<.18){r.expected=iso(Math.min(364,cutoff+rand(8,65)));r.activity=iso(cutoff);}
    if(random()<.025)r.category='omitted';
    if(random()<.035&&n===2)r.category='commit'; // intentional quality exception
   }
  }
  for(const r of entities.values())snapshots.push([iso(cutoff),r.id,r.account,r.owner,r.region,r.segment,r.type,r.stage,r.category,String(r.probability),String(r.amount),r.currency,r.expected,r.created,r.activity,r.actual]);
 }
 for(const t of team)for(let m=1;m<=12;m++)targets.push(['2026-'+String(m).padStart(2,'0'),t.owner,t.region,t.segment,'EUR',String(rand(75,180)*1000)]);
 return {snapshots:[SNAPSHOT_COLUMNS,...snapshots],targets:[TARGET_COLUMNS,...targets],snapshotCSV:tableCSV(SNAPSHOT_COLUMNS,snapshots),targetCSV:tableCSV(TARGET_COLUMNS,targets)};
}
