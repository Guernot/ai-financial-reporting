import {DEMO_CSV} from './demo-data.js';
import {MAX_BYTES,METRICS,LABELS,parseCSV,loadRows,buildReport,unitLabel,formatMoney,formatPercent,exactAmount,statements,exportCSV,exportJSON} from './engine.js';
import {readXLSX} from './xlsx.js';
import {reviewPayload,validateReview,executiveSummary} from './review.js';
const $=id=>document.getElementById(id);
const el=(tag,cls='',content)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(content!==undefined)e.textContent=content;return e;};
const replace=(id,...nodes)=>$(id).replaceChildren(...nodes);
const monthNames=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
let dataset=null,report=null,thresholds={absolute:'25000',relative:'5'},operation=0;
let aiConfig=null,aiResult=null,aiAbort=null,aiSequence=0;
const localMode=location.origin.startsWith('http://127.0.0.1:')&&document.querySelector('meta[name="financial-ai-local"]')?.content==='enabled';
const colors={favorable:'positive',unfavorable:'negative',neutral:'neutral',not_applicable:'neutral'};
const refLabel=r=>LABELS[r.reference];
const asOfLabel=p=>monthNames[Number(p.slice(-2))-1]+' '+p.slice(0,4);
const money=(v,sign=false)=>formatMoney(v,report.currency,sign);
const pct=(v,suffix='%',sign=false)=>formatPercent(v,suffix,sign);
const mag=v=>v<0n?-v:v;
const metric=(s,m)=>m==='operating_margin'?pct(s[m]):money(s[m]);
const delta=(v,m)=>m==='operating_margin'?pct(v.delta_pp,' pp',true):money(v.delta_minor,true);
const relative=(v,m)=>m==='operating_margin'?pct(v.delta_pp,' pp',true):pct(v.delta_pct,'%',true);
const displayDelta=(d,m)=>el('span',colors[d.direction],delta(d,m));
function makeTable(headers,rows){
  const t=el('table'),thead=el('thead'),h=el('tr'),tbody=el('tbody');
  for(const head of headers){const th=el('th','',head);th.scope='col';h.append(th);}thead.append(h);
  for(const row of rows){const tr=el('tr',row.total?'total-row':'');for(const v of row.cells??row){const td=el('td');if(v instanceof Node)td.append(v);else td.textContent=v;tr.append(td);}tbody.append(tr);}
  t.append(thead,tbody);return t;
}
function chooseOptions(id,items,selected){
  replace(id,...items.map(([v,label])=>{const e=el('option','',label);e.value=v;e.selected=v===selected;return e;}));
}
async function hash(bytes){if(!crypto.subtle)return null;const h=await crypto.subtle.digest('SHA-256',bytes);return [...new Uint8Array(h)].map(x=>x.toString(16).padStart(2,'0')).join('');}
function feedback(message,error=false){const e=$('import-status');e.hidden=false;e.className='message'+(error?' error':'');e.textContent=message;}
function busy(state){for(const id of ['file','reset-demo'])$(id).disabled=state;}
function setDataset(data){
  dataset=data;thresholds={absolute:'25000',relative:'5'};
  $('absolute').value=thresholds.absolute;$('relative').value=thresholds.relative;$('threshold-error').hidden=true;
  $('threshold-currency').textContent=data.currency;$('source-name').textContent=data.name;
  $('source-detail').textContent=`${data.rows.toLocaleString('en-US')} records · ${data.units.length} business units`;
  chooseOptions('period',Array.from({length:data.cutoff},(_,i)=>[String(i+1),monthNames[i]+' '+data.year]),String(data.cutoff));
  chooseOptions('unit',[['TOTAL','Consolidated'],...data.units.map(u=>[u,unitLabel(u)])],'TOTAL');
  $('reference').value='budget';render();
}
async function demo(){
  const id=++operation;busy(true);
  try{const bytes=new TextEncoder().encode(DEMO_CSV);const data=loadRows(parseCSV(DEMO_CSV),{name:'Demo financials',synthetic:true,hash:await hash(bytes)});
    if(id!==operation)return;setDataset(data);$('import-status').hidden=true;$('file').value='';
  }catch(e){if(id===operation){$('fatal').hidden=false;$('fatal').textContent=e.message;}}
  finally{if(id===operation)busy(false);}
}
async function importFile(file){
  if(!file)return;const id=++operation;busy(true);
  try{
    if(file.size>MAX_BYTES)throw new Error('File is too large. Maximum 8 MiB.');
    if(!/\.(csv|xlsx)$/i.test(file.name))throw new Error('Choose a CSV or .xlsx file. Legacy .xls and .xlsm are not supported.');
    const bytes=await file.arrayBuffer();
    const rows=/\.xlsx$/i.test(file.name)?await readXLSX(bytes):parseCSV(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
    const data=loadRows(rows,{name:file.name,synthetic:false,hash:await hash(bytes)});
    if(id!==operation)return;setDataset(data);feedback(`Validated ${data.rows.toLocaleString('en-US')} records. Latest actuals: ${asOfLabel(data.year+'-'+String(data.cutoff).padStart(2,'0'))}.`);
  }catch(e){if(id===operation)feedback(`Import rejected: ${e.message}${dataset?' Current report unchanged.':''}`,true);}
  finally{if(id===operation){busy(false);$('file').value='';}}
}
function getReport(next=thresholds){return buildReport(dataset,{cutoff:Number($('period').value),unit:$('unit').value,reference:$('reference').value,...next});}
function render(){
  if(!dataset)return;
  try{invalidateAI();report=getReport();draw();$('fatal').hidden=true;$('report').hidden=false;}
  catch(e){$('fatal').textContent=e.message;$('fatal').hidden=false;$('report').hidden=true;}
}
function kpi(title,value,diff,direction,unit){
  const n=el('article','kpi');n.append(el('div','metric-name',title),el('div','metric-value',value),el('div','metric-delta '+colors[direction],diff),el('div','metric-unit',unit));return n;
}
function draw(){
  const r=report,s=r.scope,ref=r.reference,label=refLabel(r),yv=s.ytd_variances['vs_'+ref],fv=s.full_year_variances['vs_'+ref];
  $('report-context').textContent='Financial performance · FP&A';
  $('report-scope').textContent=`${asOfLabel(r.as_of)} close · ${unitLabel(r.unit)} · ${r.currency} · vs ${label}`;
  $('data-badge').textContent=r.synthetic?'Synthetic dataset':'Imported dataset';$('data-badge').className='data-badge'+(r.synthetic?' demo':'');
  replace('kpis',
    kpi('YTD revenue',money(s.ytd.actual.revenue),relative(yv.revenue,'revenue'),yv.revenue.direction,'vs '+label),
    kpi('YTD operating profit',money(s.ytd.actual.operating_profit),relative(yv.operating_profit,'operating_profit'),yv.operating_profit.direction,'vs '+label),
    kpi('YTD operating margin',pct(s.ytd.actual.operating_margin),relative(yv.operating_margin,'operating_margin'),yv.operating_margin.direction,'vs '+label),
    kpi('FY estimated operating profit',money(s.full_year.latest_estimate.operating_profit),relative(fv.operating_profit,'operating_profit'),fv.operating_profit.direction,'vs '+label)
  );
  $('chart-subtitle').textContent=`January–${monthNames[Number(r.as_of.slice(-2))-1]} · ${r.currency} · selected activity`;$('chart-reference').textContent=label;
  const chart=el('div','chart-columns'),labels=el('div','month-labels'),axis=el('div','chart-axis'),data=r.monthly.filter(m=>m.actual);
  chart.style.gridTemplateColumns=labels.style.gridTemplateColumns=`repeat(${data.length},minmax(0,1fr))`;
  const max=data.reduce((a,m)=>[m.actual.revenue,m.reference.revenue].reduce((x,y)=>x>y?x:y,a),0n)||1n;
  data.forEach((m,i)=>{
    const group=el('div','group');
    for(const [kind,val,series] of [['actual',m.actual.revenue,'Actual'],['ref',m.reference.revenue,label]]){
      const bar=el('div','bar '+kind);bar.style.setProperty('--height',Number(val*10000n/max)/100+'%');bar.title=`${monthNames[i]} ${series}: ${money(val)}`;bar.setAttribute('aria-label',bar.title);bar.setAttribute('role','img');group.append(bar);
    }
    chart.append(group);labels.append(el('span','',monthNames[i]));
  });
  const compact=new Intl.NumberFormat('en-US',{notation:'compact',maximumFractionDigits:1});
  for(const fraction of [100n,75n,50n,25n,0n]){const value=max*fraction/100n;const tick=el('span','',compact.format(Number(value)/100));tick.title=money(value);axis.append(tick);}
  replace('monthly-chart',axis,chart,labels);
  replace('monthly-table',makeTable(['Month','Actual',label],data.map((m,i)=>[monthNames[i],money(m.actual.revenue),money(m.reference.revenue)])));
  $('pnl-subtitle').textContent=`Actual vs ${label}`;
  replace('pnl',makeTable(['Metric','Actual',label,'Variance','% / pp'],METRICS.map(m=>({total:m==='operating_profit',cells:[LABELS[m],metric(s.ytd.actual,m),metric(s.ytd[ref],m),displayDelta(yv[m],m),el('span',colors[yv[m].direction],relative(yv[m],m))]}))));
  $('bridge-subtitle').textContent=`YTD contribution vs ${label} · ${r.currency}`;
  const maxImpact=r.profit_bridge.drivers.reduce((a,d)=>a>mag(d.profit_impact_minor)?a:mag(d.profit_impact_minor),0n)||1n;
  const rows=r.profit_bridge.drivers.map(d=>{const row=el('div','bridge-row'),track=el('div','bridge-track'),val=d.profit_impact_minor;
    const bar=el('span','bridge-bar '+(val>=0n?'pos':'neg'));bar.style.setProperty('--width',Number(mag(val)*5000n/maxImpact)/100+'%');track.append(bar);
    row.append(el('span','bridge-label',`${unitLabel(d.unit)} · ${d.account.toUpperCase()}`),track,el('span','bridge-value '+(val<0n?'negative':val>0n?'positive':'neutral'),money(val,true)));return row;});replace('bridge',...rows);
  replace('bridge-total',el('span','','Total profit variance'),el('span',colors[yv.operating_profit.direction],money(r.profit_bridge.sum_minor,true)));
  $('reconciled').textContent='✓ Reconciled';
  const unitRows=r.unit==='TOTAL'?[s,...r.segments]:[s];
  replace('units-table',makeTable(['Business unit','Actual revenue',label+' revenue','Actual profit',label+' profit','Profit variance'],unitRows.map(seg=>({total:seg.unit==='TOTAL',cells:[unitLabel(seg.unit),money(seg.ytd.actual.revenue),money(seg.ytd[ref].revenue),money(seg.ytd.actual.operating_profit),money(seg.ytd[ref].operating_profit),displayDelta(seg.ytd_variances['vs_'+ref].operating_profit,'operating_profit')]}))));
  replace('forecast',makeTable(['Metric','Latest estimate',label,'Variance','% / pp'],METRICS.map(m=>({total:m==='operating_profit',cells:[LABELS[m],metric(s.full_year.latest_estimate,m),metric(s.full_year[ref],m),displayDelta(fv[m],m),el('span',colors[fv[m].direction],relative(fv[m],m))]}))));
  $('flag-subtitle').textContent=`Absolute ≥ ${money(r.thresholds.absolute_minor)} and relative ≥ ${r.thresholds.relative_percent}%; zero baseline: absolute only.`;
  $('flag-count').textContent=`${r.material_variances.length} flags`;
  replace('flags',r.material_variances.length?makeTable(['Business unit','Account','Variance','Relative','Direction'],r.material_variances.map(f=>[unitLabel(f.unit),LABELS[f.account],el('span',colors[f.direction],money(f.variance_minor,true)),pct(f.variance_pct,'%',true),el('span',colors[f.direction],f.direction)])):el('p','flag-note','No variances meet the selected materiality thresholds.'));
  drawReview();
  replace('provenance',el('p','',`Source: ${r.source.name} · ${r.source.input_rows} validated rows · Latest actuals: ${r.source.latest_actual} · Reporting period: ${r.as_of} · ${r.synthetic?'Fictional inputs.':'Imported data; not independently verified.'}`),el('p','',`SHA-256: ${r.source.sha256??'Unavailable'}`),el('p','','Simplified operating P&L. No accounting, FX or audit assurance. Forecast provided in input; review mode shown above.'));
}
function reviewMessage(text,error=false){const e=$('ai-status');e.className='message'+(error?' error':'');e.textContent=text;e.hidden=false;}
function invalidateAI(){
  aiSequence++;aiAbort?.abort();aiAbort=null;aiResult=null;
  $('ai-consent').checked=false;$('ai-status').hidden=true;$('ai-generate').disabled=true;$('ai-generate').textContent='Generate AI review';
}
function syncAI(){
  const enabled=!!aiConfig?.enabled;
  $('ai-controls').hidden=!enabled;$('ai-unavailable').hidden=enabled;
  if(localMode&&!enabled)$('ai-unavailable-text').textContent='Local server is in offline mode. Start it with --enable-ai, an API key and a supported model.';
  if(enabled&&report){
    $('ai-description').textContent=`Model: ${aiConfig.model}. The provider receives only current-scope aggregate facts and anonymous unit numbers; the provider input contains no source file, filename or business-unit names. The API key stays on the local server and is used for authentication. The service requests store: false, not a guarantee of zero retention.`;
    const p=reviewPayload(report,true);delete p.consent;$('ai-preview').textContent=JSON.stringify(p,null,2);
  }
  $('ai-generate').disabled=!enabled||!report||!$('ai-consent').checked||!!aiAbort;
}
function drawReview(){
  if(!report)return;
  replace('review-summary',...executiveSummary(report).map(text=>el('li','',text)));
  const active=aiResult!==null;
  $('review-mode').textContent=active?'AI-assisted · '+aiResult.model:'Offline rules';
  $('review-mode').className=active?'check-tag':'offline-tag';
  $('review-title').textContent=active?'Review priorities · selected by OpenAI':'Review priorities · offline rules';
  const items=active?aiResult.items.map(f=>({id:f.fact_id,text:f.statement,follow:f.follow_up})):statements(report);
  replace('commentary',...items.map((f,i)=>{const a=el('div','fact');a.append(el('div','evidence',`Priority ${i+1} · ${f.id}`),el('p','',f.text),el('p','follow','Follow-up: '+f.follow));return a;}));
  syncAI();
}
async function initAI(){
  if(!localMode)return;
  try{
    const res=await fetch('/api/status',{cache:'no-store',credentials:'same-origin'});
    if(!res.ok)throw new Error('Unavailable');
    const cfg=await res.json();
    if(cfg.enabled===true&&typeof cfg.model==='string'&&/^[A-Za-z0-9_.:-]{1,100}$/.test(cfg.model))aiConfig=cfg;
  }catch{aiConfig=null;}
  syncAI();
}
async function generateAI(){
  if(!localMode||!aiConfig?.enabled||!report||!$('ai-consent').checked||aiAbort)return;
  const snapshot=report,id=++aiSequence,controller=new AbortController();aiAbort=controller;
  const payload=reviewPayload(snapshot,true);
  $('ai-consent').checked=false;$('ai-generate').textContent='Generating…';syncAI();
  reviewMessage('Requesting a structured review. The calculated report remains unchanged.');
  try{
    const res=await fetch('/api/review',{method:'POST',headers:{'Content-Type':'application/json','X-Financial-Review':'1'},body:JSON.stringify(payload),signal:controller.signal,cache:'no-store',credentials:'same-origin'});
    const body=await res.json();
    if(!res.ok)throw new Error(typeof body.error==='string'?body.error:'AI request failed.');
    const verified=validateReview(body,snapshot);
    if(aiSequence!==id||report!==snapshot)return;
    aiResult=verified;drawReview();reviewMessage('AI review validated. All displayed figures come from the deterministic report.');
  }catch(e){if(aiSequence===id&&report===snapshot){reviewMessage('AI review not applied: '+e.message,true);}}
  finally{if(aiSequence===id){aiAbort=null;$('ai-generate').textContent='Generate AI review';syncAI();}}
}
function reportJSON(r){
  const output=JSON.parse(exportJSON(r));output.executive_summary=executiveSummary(r);
  if(aiResult){output.commentary_mode=aiResult.mode;output.review_model=aiResult.model;output.management_review=aiResult.items;}
  return JSON.stringify(output,null,2)+'\n';
}
const escapeHTML=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function reportHTML(r){
  const sections=[
    ['YTD operating statement','pnl'],['Monthly revenue','monthly-table'],['Business-unit performance','units-table'],['Full-year latest estimate','forecast'],['Material variances','flags'],['Executive summary','review-summary'],['Review priorities','commentary']
  ];
  // All inserted HTML comes from elements constructed with textContent, not input HTML.
  const content=sections.map(([name,id])=>`<section><h2>${escapeHTML(name)}</h2>${id==='review-summary'?'<ul>'+$(id).innerHTML+'</ul>':$(id).innerHTML}</section>`).join('');
  const bridge=makeTable(['Business unit','Account','Profit impact'],r.profit_bridge.drivers.map(d=>[unitLabel(d.unit),LABELS[d.account],money(d.profit_impact_minor,true)]));
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Management report ${escapeHTML(r.as_of)}</title><style>body{font:14px/1.5 system-ui;color:#163047;margin:30px auto;padding:0 18px;max-width:1100px;background:#f4f7f9}section{background:white;padding:16px;margin:15px 0;border:1px solid #dce5eb;border-radius:8px;overflow:auto}table{width:100%;border-collapse:collapse;font-size:12px}td,th{padding:9px;border-bottom:1px solid #dce5eb;text-align:left}th{background:#eef4f6}.positive{color:#126b58}.negative{color:#b83c4a}.fact{border-left:3px solid #087e8b;padding:8px 12px;margin:10px 0;background:#f5f8fa}.evidence,.follow,footer{color:#617386;font-size:12px;overflow-wrap:anywhere}h1{margin-bottom:5px}.notice{font-weight:bold}h2{font-size:17px}@media print{section{break-inside:avoid}body{background:white;margin:0}}</style></head><body><h1>Management report</h1><p>${escapeHTML(r.as_of)} · ${escapeHTML(unitLabel(r.unit))} · ${escapeHTML(r.currency)} · vs ${escapeHTML(refLabel(r))}</p><p class="notice">${r.synthetic?'SYNTHETIC DEMO — fictional inputs':'IMPORTED DATA — not independently verified'}</p><p>Review mode: ${escapeHTML(aiResult?'AI-assisted · '+aiResult.model:'Offline rules')}. All numbers are computed from source inputs.</p><p>Materiality: ${escapeHTML(money(r.thresholds.absolute_minor))} and ${escapeHTML(r.thresholds.relative_percent)}%. Zero baseline: absolute only.</p>${content}<section><h2>Operating profit bridge</h2>${bridge.outerHTML}<p>Exact reconciliation: ${escapeHTML(money(r.profit_bridge.sum_minor,true))}</p></section><footer>${$('provenance').innerHTML}</footer></body></html>`;
}
function download(content,ext,mime){
  if(!report||$('report').hidden)return;const blob=new Blob([content],{type:mime}),url=URL.createObjectURL(blob),a=el('a');a.href=url;a.download=`financial-report-${report.as_of}-${report.unit}-vs-${report.reference}.${ext}`;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
$('file').addEventListener('change',e=>importFile(e.target.files[0]));
$('reset-demo').addEventListener('click',demo);
for(const id of ['period','unit','reference'])$(id).addEventListener('change',render);
$('apply-threshold').addEventListener('click',()=>{
  if(!dataset)return;const next={absolute:$('absolute').value.trim(),relative:$('relative').value.trim()};
  try{getReport(next);thresholds=next;$('threshold-error').hidden=true;render();}
  catch(e){$('threshold-error').textContent=e.message+' Previous thresholds remain active.';$('threshold-error').hidden=false;}
});
$('export-csv').addEventListener('click',()=>report&&download(exportCSV(report),'csv','text/csv;charset=utf-8'));
$('export-json').addEventListener('click',()=>report&&download(reportJSON(report),'json','application/json'));
$('export-html').addEventListener('click',()=>report&&download(reportHTML(report),'html','text/html;charset=utf-8'));
$('ai-consent').addEventListener('change',syncAI);
$('ai-generate').addEventListener('click',generateAI);
initAI();
demo();
