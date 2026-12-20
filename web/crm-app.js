import {formatMoney,formatPercent,percent,MAX_BYTES} from './engine.js';
import {STAGES,LABEL,periods,loadCRM,forecastAt,forecastBridge,exportDeals,exportForecast} from './crm-engine.js?v=20261220-plan1';
import {demoData} from './crm-demo.js?v=20261220-plan1';
const $=id=>document.getElementById(id);
const el=(tag,cls='',text)=>{const node=document.createElement(tag);if(cls)node.className=cls;if(text!==undefined)node.textContent=text;return node;};
const replace=(id,...children)=>$(id).replaceChildren(...children);
const option=(value,title)=>{const x=el('option','',title);x.value=value;return x;};
let data,report,bridge,activeDemo,operation=0,page=0;
const PAGE_SIZE=25;
const money=(v,sign=false)=>formatMoney(v,data.currency,sign);
const pct=v=>formatPercent(v);
const abs=n=>n<0n?-n:n;
const ratio=(n,d)=>d>0n?Math.max(0,Math.min(100,Number(n*10000n/d)/100)):0;
const sum=(a,fn)=>a.reduce((s,r)=>s+fn(r),0n);
const fmtDate=s=>s;
function setSelect(id,items,value){replace(id,...items.map(([v,l])=>option(v,l)));if(items.some(([v])=>v===value))$(id).value=value;}
function table(cols,rows){
 const t=el('table'),th=el('thead'),tr=el('tr');cols.forEach(c=>tr.append(el('th','',c)));th.append(tr);t.append(th);
 const body=el('tbody');for(const row of rows){const r=el('tr');for(const v of row){const td=el('td');if(v instanceof Node)td.append(v);else td.textContent=String(v??'');r.append(td);}body.append(r);}
 if(!rows.length){const tr=el('tr'),td=el('td','flag-note','No opportunities in this selection.');td.colSpan=cols.length;tr.append(td);body.append(tr);}
 t.append(body);return t;
}
function pill(v){return el('span','deal-pill '+v,LABEL(v));}
function track(v,max,cls=''){const outer=el('div','crm-track'),bar=el('span',cls);bar.style.width=ratio(v,max)+'%';outer.append(bar);return outer;}
function msg(message,error=false){const x=$('import-message');x.hidden=false;x.className='message'+(error?' error':'');x.textContent=message;}
function filterOptions(key){return [['','All '+({owner:'sales reps',region:'regions',segment:'segments'}[key])],...[...new Set(data.dimensions.map(d=>d[key]))].sort().map(x=>[x,x])];}
function refreshBaseline(reset=false){
 const date=$('snapshot').value, earlier=data.dates.filter(d=>d<date);
 const candidate=reset?earlier.at(-1):$('baseline').value;
 setSelect('baseline',earlier.length?earlier.map(x=>[x,x]):[['','No previous snapshot']],earlier.includes(candidate)?candidate:earlier.at(-1));
 $('baseline').disabled=earlier.length===0;
}
function install(d,synthetic){
 data=d;activeDemo=synthetic;const date=d.dates.at(-1);setSelect('snapshot',d.dates.map(x=>[x,x]),date);refreshBaseline(true);
 const quarter=Math.floor((Number(date.slice(5,7))-1)/3)+1;setSelect('horizon',periods(d.year).map(x=>[x.id,x.label]),'Q'+quarter);
 for(const k of ['region','segment','owner'])setSelect(k,filterOptions(k),'');
 setSelect('deal-stage',[['','All stages'],...STAGES.map(s=>[s,LABEL(s)])],'');$('deal-search').value='';
 $('source-label').textContent=synthetic?'Synthetic CRM':'Imported CRM snapshots';
 $('source-detail').textContent=d.dates.length+' snapshots · '+d.snapshots.get(date).size+' opportunities in latest snapshot';
 $('data-badge').textContent=synthetic?'Synthetic dataset':'Imported · unverified';$('data-badge').className='data-badge '+(synthetic?'demo':'');
 $('fatal').hidden=true;render();
}
function render(){
 try{
  const date=$('snapshot').value,range=periods(data.year).find(r=>r.id===$('horizon').value);
  const filters=Object.fromEntries(['region','segment','owner'].map(k=>[k,$(k).value]));
  report=forecastAt(data,date,range,filters);
  const previous=$('baseline').value;
  bridge=previous?forecastBridge(data,previous,date,range,filters):null;
  $('context').textContent=range.label+' · As of '+fmtDate(date)+' · '+([filters.region,filters.segment,filters.owner].filter(Boolean).join(' / ')||'All regions, segments and reps')+' · '+data.currency;
  const kpis=[
   ['Booked sales',money(report.booked),pct(report.attainment)+' of target'],
   ['Booking target',money(report.quota),'Remaining gap '+money(report.remainingGap)],
   ['Eligible open pipeline',money(report.pipeline),report.eligibleCount+' opportunities'],
   ['Weighted outlook',money(report.weightedOutlook),pct(report.forecastAttainment)+' of target'],
   ['Pipeline coverage',report.coverage===null?'N/A':(Number(report.coverage)/100).toFixed(2)+'×','Eligible open / remaining gap'],
   ['Win rate',pct(report.winRate),report.wonCount+' won / '+report.lostCount+' lost']
  ];
  replace('kpis',...kpis.map(([label,value,detail])=>{const a=el('article','kpi crm-kpi');a.append(el('div','kpi-label',label),el('div','kpi-value',value),el('div','kpi-detail',detail));return a;}));
  const scenarios=[['Booked',report.booked,'Closed won'],['Commit outlook',report.commitOutlook,'Booked + eligible Commit'],['Weighted outlook',report.weightedOutlook,'Booked + probability-weighted pipeline'],['Best case',report.bestCase,'Booked + eligible Commit + Upside']];
  replace('scenarios',...scenarios.map(([label,value,detail])=>{const a=el('article','scenario-card'),bar=el('div','scenario-track'),fill=el('span');fill.style.width=ratio(value,report.quota)+'%';bar.append(fill);a.append(el('strong','',label),el('div','scenario-value',money(value)),bar,el('p','subtle',pct(percent(value,report.quota))+' of target'),el('p','subtle',detail));return a;}));
  // Stage chart is a point-in-time distribution, not a historical conversion funnel.
  const stages=report.stageRows.filter(r=>!r.stage.startsWith('closed_')),max=stages.reduce((m,r)=>r.amount>m?r.amount:m,1n);
  replace('stages',...stages.map(r=>{const a=el('div','stage-row'),label=el('span','',LABEL(r.stage));label.append(el('small','',r.count+' deals'));a.append(label,track(r.amount,max),el('span','',money(r.amount)));return a;}));
  const history=data.dates.filter(d=>d<=date).map(d=>forecastAt(data,d,range,filters)),hmax=history.reduce((m,r)=>r.weightedOutlook>m?r.weightedOutlook:m,1n);
  replace('history',...history.map(r=>{const a=el('div','history-row');a.append(el('span','',r.date),track(r.weightedOutlook,hmax),el('span','',money(r.weightedOutlook)));return a;}));
  if(bridge){
   $('bridge-check').textContent='✓ Reconciled';
   const header=el('div','movement-header');
   for(const [label,value,sign] of [['Previous · '+bridge.previous,bridge.before,false],['Net movement',bridge.total,true],['Current · '+date,bridge.after,false]]){const x=el('div');x.append(el('span','subtle',label),el('strong',sign&&value<0n?'negative':'',money(value,sign)));header.append(x);}
   const m=bridge.changes.reduce((max,r)=>abs(r.delta)>max?abs(r.delta):max,1n);
   replace('bridge',header,...bridge.changes.map(r=>{const a=el('div','bridge-row-crm');a.append(el('span','',r.reason+' · '+r.count),track(abs(r.delta),m,r.delta<0n?'negative-bar':'positive-bar'),el('span',r.delta<0n?'negative':'positive',money(r.delta,true)));return a;}));
  }else{$('bridge-check').textContent='First snapshot';replace('bridge',el('p','subtle','No earlier snapshot available.'));}
  replace('categories',table(['Category','Deals','Scheduled','Eligible'],report.categories.map(r=>[pill(r.category),r.count,money(r.amount),money(r.eligible)])));
  replace('reps',table(['Sales rep','Booked','Target','Weighted outlook'],report.ownerRows.map(r=>[r.owner,money(r.booked),money(r.target),money(r.weighted)])));
  const risks=[...report.risks].sort((a,b)=>a.amount>b.amount?-1:a.amount<b.amount?1:a.id.localeCompare(b.id));
  $('risk-count').textContent=risks.length+' flagged of '+report.open.length+' open';
  replace('risks',table(['Opportunity','Owner','Stage','Amount','Review flags'],risks.slice(0,30).map(r=>[r.id+' · '+r.account,r.owner,pill(r.stage),money(r.amount),el('span','flag-text',r.reasons.join(' • '))])),...(risks.length>30?[el('p','subtle','Top 30 by amount; all flags included in export.')]:[]));
  page=0;renderDeals();
  replace('provenance',el('p','',data.synthetic?'Fictional data generated independently for this portfolio.':'Imported records · not independently verified.'),el('p','','Forecast is a deterministic commercial planning scenario, not an accounting revenue forecast or a trained prediction model. Actual bookings are distinct from recognised P&L revenue.'));
  $('fatal').hidden=true;$('report').hidden=false;
 }catch(e){$('fatal').hidden=false;$('fatal').textContent='Unable to build forecast: '+e.message;$('report').hidden=true;}
}
function renderDeals(){
 if(!report)return;
 const q=$('deal-search').value.trim().toLowerCase(),s=$('deal-stage').value;
 const rows=[...report.open,...report.closed].filter(r=>(!s||r.stage===s)&&(!q||[r.id,r.account,r.owner].some(v=>v.toLowerCase().includes(q)))).sort((a,b)=>a.amount>b.amount?-1:a.amount<b.amount?1:a.id.localeCompare(b.id));
 const max=Math.max(1,Math.ceil(rows.length/PAGE_SIZE));page=Math.min(page,max-1);
 $('deal-count').textContent=rows.length+' matching opportunities · sorted by amount';
 replace('deals',table(['Opportunity / Account','Rep','Stage','Category','Type','Probability','Amount','Close date','Forecast status'],rows.slice(page*PAGE_SIZE,(page+1)*PAGE_SIZE).map(r=>[r.id+' · '+r.account,r.owner,pill(r.stage),pill(r.category),LABEL(r.type),r.probability+'%',money(r.amount),r.actual||r.expected,r.actual?'Closed':r.eligible?'Eligible':el('span','flag-text','Excluded')])));
 $('page-info').textContent='Page '+(page+1)+' / '+max;$('prev-page').disabled=page===0;$('next-page').disabled=page>=max-1;
}
function download(name,content,mime){const blob=new Blob([content],{type:mime}),url=URL.createObjectURL(blob),a=el('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
const demo=demoData();
$('reset-demo').addEventListener('click',()=>{operation++;install(loadCRM(demo.snapshots,demo.targets,{synthetic:true}),true);$('snap-file').value='';$('target-file').value='';msg('Synthetic demo restored.');});
$('import-data').addEventListener('click',async()=>{
 const token=++operation;try{
  const s=$('snap-file').files[0],t=$('target-file').files[0];
  if(!s||!t)throw new Error('Choose both CSV files first.');
  if(s.size>MAX_BYTES||t.size>MAX_BYTES)throw new Error('Each file must be 8 MiB or smaller.');
  const [ss,tt]=await Promise.all([s.arrayBuffer(),t.arrayBuffer()]);
  const decoder=new TextDecoder('utf-8',{fatal:true}),d=loadCRM(decoder.decode(ss),decoder.decode(tt));
  if(token!==operation)return;install(d,false);msg('Both datasets validated and imported locally.');
 }catch(e){if(token===operation)msg('Import rejected. Previous report preserved. '+e.message,true);}
});
$('snapshot').addEventListener('change',()=>{refreshBaseline(true);render();});
for(const id of ['baseline','horizon','region','segment','owner'])$(id).addEventListener('change',render);
$('clear-filters').addEventListener('click',()=>{for(const k of ['region','segment','owner'])$(k).value='';render();});
for(const id of ['deal-search','deal-stage'])$(id).addEventListener('input',()=>{page=0;renderDeals();});
$('prev-page').addEventListener('click',()=>{page=Math.max(0,page-1);renderDeals();});
$('next-page').addEventListener('click',()=>{page++;renderDeals();});
$('demo-snap').addEventListener('click',()=>download('synthetic-opportunity-snapshots.csv',demo.snapshotCSV,'text/csv;charset=utf-8'));
$('demo-target').addEventListener('click',()=>download('synthetic-booking-targets.csv',demo.targetCSV,'text/csv;charset=utf-8'));
$('export-deals').addEventListener('click',()=>report&&download('crm-'+report.date+'-deals.csv',exportDeals(report),'text/csv;charset=utf-8'));
$('export-report').addEventListener('click',()=>report&&download('crm-'+report.date+'-forecast.json',exportForecast(report,bridge,data.currency,data.synthetic),'application/json'));
install(loadCRM(demo.snapshots,demo.targets,{synthetic:true}),true);
