// Pure, deterministic financial calculations. All money is integer minor units.
export const ACCOUNTS = ['revenue','cogs','opex'];
export const SCENARIOS = ['actual','budget','forecast','prior_year'];
export const METRICS = [...ACCOUNTS,'operating_profit','operating_margin'];
export const COLUMNS = ['period','business_unit','scenario','account','currency','amount'];
export const LABELS = {revenue:'Revenue',cogs:'Cost of goods sold',opex:'Operating expenses',operating_profit:'Operating profit',operating_margin:'Operating margin',actual:'Actual',budget:'Budget',forecast:'Forecast',prior_year:'Prior year',latest_estimate:'Latest estimate'};
export const MAX_ROWS = 100000, MAX_BYTES = 8 * 1024 * 1024;
const COSTS = new Set(['cogs','opex']);
const abs = x => x < 0n ? -x : x;
const key = (m,u,s,a) => `${m}|${u}|${s}|${a}`;
export function unitLabel(u) { return u === 'TOTAL' ? 'Consolidated' : u.replaceAll('_',' ').replace(/\b\w/g,s=>s.toUpperCase()); }
function fail(m) { throw new Error(m); }
export function parseCSV(source) {
  if(typeof source !== 'string') fail('Expected UTF-8 CSV text.');
  source = source.replace(/^\uFEFF/,'');
  if(source.length > MAX_BYTES) fail('CSV is too large (8 MiB maximum).');
  const header=source.split(/\r?\n/,1)[0];
  const delimiter = header.includes(';')&&!header.includes(',')?';':',';
  const rows=[];let row=[], value='', quoted=false, closed=false;
  const pushCell=()=>{row.push(value);value='';closed=false;};
  const pushRow=()=>{pushCell();if(row.length!==1||row[0].trim()!=='')rows.push(row);row=[];if(rows.length>MAX_ROWS+1)fail('Too many rows.');};
  for(let i=0;i<source.length;i++){
    const c=source[i];
    if(quoted){if(c==='"'){if(source[i+1]==='"'){value+='"';i++;}else{quoted=false;closed=true;}}else value+=c;continue;}
    if(c===delimiter){pushCell();continue;}
    if(c==='\n'||c==='\r'){if(c==='\r'&&source[i+1]==='\n')i++;pushRow();continue;}
    if(closed)fail(`CSV malformed after a quoted field (row ${rows.length+1}).`);
    if(c==='"'){if(value!=='')fail(`Unexpected quote (row ${rows.length+1}).`);quoted=true;continue;}
    value+=c;
  }
  if(quoted)fail('Unclosed CSV quote.');
  if(row.length||value||closed)pushRow();
  if(delimiter===';') for(let i=1;i<rows.length;i++) if(rows[i].length===6&&/^\d{1,10},\d{1,2}$/.test(rows[i][5].trim()))rows[i][5]=rows[i][5].trim().replace(',','.');
  return rows;
}
export function minorUnits(value, {threshold=false}={}) {
  const s=String(value).trim();
  if(!(threshold?/^[0-9]{1,12}(?:\.[0-9]{1,2})?$/:/^[0-9]{1,10}(?:\.[0-9]{1,2})?$/).test(s))fail('Expected a non-negative amount with at most two decimals.');
  const [whole,fraction='']=s.split('.'); const result=BigInt(whole)*100n+BigInt(fraction.padEnd(2,'0'));
  if(threshold&&result>10000000000000n)fail('Threshold exceeds the allowed limit.');
  return result;
}
export function loadRows(rows,{name='Imported dataset',synthetic=false,hash=null}={}) {
  if(!Array.isArray(rows)||!rows.length||rows[0].length!==6||rows[0].some((v,i)=>String(v).trim()!==COLUMNS[i]))fail('Expected header: '+COLUMNS.join(', '));
  if(rows.length>MAX_ROWS+1)fail('Too many records.');
  const values=new Map(),units=new Set(),currencies=new Set();let year=null,cutoff=0;
  for(let i=1;i<rows.length;i++){
    if(rows[i].length!==6)fail(`Row ${i+1}: expected exactly six columns.`);
    const [period,unit,scenario,account,currency,amount]=rows[i].map(v=>String(v??'').trim());
    const match=/^(20\d{2})-(0[1-9]|1[0-2])$/.exec(period);
    if(!match)fail(`Row ${i+1}: period must be YYYY-MM (2000–2099). Use text cells in Excel.`);
    const y=Number(match[1]),month=Number(match[2]);
    if(year===null)year=y;if(year!==y)fail(`Row ${i+1}: mixed reporting years.`);
    if(!/^[a-z][a-z0-9_]{0,39}$/.test(unit))fail(`Row ${i+1}: invalid business_unit.`);
    if(!SCENARIOS.includes(scenario)||!ACCOUNTS.includes(account))fail(`Row ${i+1}: unsupported scenario/account.`);
    if(!/^[A-Z]{3}$/.test(currency))fail(`Row ${i+1}: invalid currency code.`);
    let cents;try{cents=minorUnits(amount);}catch(e){fail(`Row ${i+1}: ${e.message}`);}
    const k=key(month,unit,scenario,account);if(values.has(k))fail(`Row ${i+1}: duplicate record (${period}, ${unit}, ${scenario}, ${account}).`);
    values.set(k,cents);units.add(unit);currencies.add(currency);if(scenario==='actual')cutoff=Math.max(cutoff,month);
  }
  if(!values.size||!cutoff)fail('No actuals found. At least one closed month is required.');
  if(currencies.size!==1)fail('Exactly one currency required; no FX conversion.');
  const ordered=[...units].sort();let missing=0,first=[];
  for(const u of ordered)for(const s of SCENARIOS)for(let m=1;m<=(s==='actual'?cutoff:12);m++)for(const a of ACCOUNTS)if(!values.has(key(m,u,s,a))){missing++;if(first.length<3)first.push(`${year}-${String(m).padStart(2,'0')} / ${u} / ${s} / ${a}`);}
  if(missing)fail(`Missing ${missing} required records. Examples: ${first.join('; ')}.`);
  return {name,synthetic,hash,year,cutoff,currency:[...currencies][0],units:ordered,values,rows:values.size};
}
// Exact rational rounding to two decimal places (half away from zero).
export function decimalRatio(n,d){
  if(d===0n)return null;
  const neg=(n<0n)!==(d<0n),nn=abs(n)*100n,dd=abs(d);let q=nn/dd;
  if((nn%dd)*2n>=dd)q++;
  const result=`${q/100n}.${String(q%100n).padStart(2,'0')}`;
  return neg&&q!==0n?`-${result}`:result;
}
export const percent=(n,d)=>decimalRatio(n*100n,d);
const direction=(delta,metric)=>{const d=COSTS.has(metric)?-delta:delta;return d>0n?'favorable':d<0n?'unfavorable':'neutral';};
export function statement(data,units,start,end,scenario,cutoff){
  const out={revenue:0n,cogs:0n,opex:0n};
  for(const u of units)for(let m=start;m<=end;m++)for(const a of ACCOUNTS){const s=scenario==='latest_estimate'?(m<=cutoff?'actual':'forecast'):scenario;const v=data.values.get(key(m,u,s,a));if(v===undefined)fail('Internal: missing validated record.');out[a]+=v;}
  out.operating_profit=out.revenue-out.cogs-out.opex;out.operating_margin=percent(out.operating_profit,out.revenue);return out;
}
export function compare(actual,baseline,metric){
  if(metric==='operating_margin'){
    if(actual.revenue===0n||baseline.revenue===0n)return {delta_pp:null,direction:'not_applicable'};
    const n=actual.operating_profit*baseline.revenue-baseline.operating_profit*actual.revenue;
    return {delta_pp:percent(n,actual.revenue*baseline.revenue),direction:direction(n,metric)};
  }
  const delta=actual[metric]-baseline[metric];return {delta_minor:delta,delta_pct:percent(delta,abs(baseline[metric])),direction:direction(delta,metric)};
}
function segment(data,unit,cutoff){
  const units=unit==='TOTAL'?data.units:[unit];
  const ytd=Object.fromEntries(SCENARIOS.map(s=>[s,statement(data,units,1,cutoff,s,cutoff)]));
  const full_year=Object.fromEntries(['budget','forecast','prior_year','latest_estimate'].map(s=>[s,statement(data,units,1,12,s,cutoff)]));
  const variances=(a,b)=>Object.fromEntries(METRICS.map(m=>[m,compare(a,b,m)]));
  return {unit,ytd,full_year,ytd_variances:Object.fromEntries(SCENARIOS.slice(1).map(s=>[`vs_${s}`,variances(ytd.actual,ytd[s])])),full_year_variances:Object.fromEntries(SCENARIOS.slice(1).map(s=>[`vs_${s}`,variances(full_year.latest_estimate,full_year[s])]))};
}
export function buildReport(data,{cutoff=data.cutoff,unit='TOTAL',reference='budget',absolute='25000',relative='5'}={}){
  if(!Number.isInteger(cutoff)||cutoff<1||cutoff>data.cutoff)fail('Select a closed month present in the data.');
  if(unit!=='TOTAL'&&!data.units.includes(unit))fail('Unknown business unit.');
  if(!SCENARIOS.slice(1).includes(reference))fail('Unknown comparison scenario.');
  const absoluteMinor=minorUnits(absolute,{threshold:true}),relativeHundredths=minorUnits(relative,{threshold:true});
  const units=unit==='TOTAL'?data.units:[unit],scope=segment(data,unit,cutoff),segments=units.map(u=>segment(data,u,cutoff));
  const drivers=[],flags=[];
  for(const seg of segments)for(const a of ACCOUNTS){const actual=seg.ytd.actual[a],baseline=seg.ytd[reference][a],delta=actual-baseline,impact=COSTS.has(a)?-delta:delta;
    drivers.push({id:`driver_${seg.unit}_${a}`,unit:seg.unit,account:a,actual_minor:actual,reference_minor:baseline,profit_impact_minor:impact});
    if(delta!==0n&&abs(delta)>=absoluteMinor&&(baseline===0n||abs(delta)*10000n>=abs(baseline)*relativeHundredths))flags.push({id:`flag_${seg.unit}_${a}`,unit:seg.unit,account:a,variance_minor:delta,variance_pct:percent(delta,abs(baseline)),direction:direction(delta,a),reason:baseline===0n?'zero baseline':'absolute and relative thresholds met'});
  }
  const order=k=>(a,b)=>abs(a[k])>abs(b[k])?-1:abs(a[k])<abs(b[k])?1:a.id<b.id?-1:a.id>b.id?1:0;
  drivers.sort(order('profit_impact_minor'));flags.sort(order('variance_minor'));
  const expected=scope.ytd_variances[`vs_${reference}`].operating_profit.delta_minor,sum=drivers.reduce((s,r)=>s+r.profit_impact_minor,0n);
  if(expected!==sum)fail('Internal: profit bridge did not reconcile.');
  const monthly=Array.from({length:12},(_,i)=>{const m=i+1;return {period:`${data.year}-${String(m).padStart(2,'0')}`,actual:m<=cutoff?statement(data,units,m,m,'actual',cutoff):null,reference:statement(data,units,m,m,reference,cutoff),latest_estimate:statement(data,units,m,m,'latest_estimate',cutoff)};});
  return {schema_version:'web-1',as_of:`${data.year}-${String(cutoff).padStart(2,'0')}`,currency:data.currency,synthetic:data.synthetic,source:{name:data.name,sha256:data.hash,input_rows:data.rows,latest_actual:`${data.year}-${String(data.cutoff).padStart(2,'0')}`},unit,reference,units,thresholds:{absolute_minor:absoluteMinor,relative_percent:decimalRatio(relativeHundredths,100n)},scope,segments,monthly,profit_bridge:{expected_minor:expected,sum_minor:sum,drivers},material_variances:flags,commentary_mode:'offline_rules'};
}
export function exactAmount(v){const n=abs(v);return `${v<0n?'-':''}${n/100n}.${String(n%100n).padStart(2,'0')}`;}
export function formatMoney(v,currency,withSign=false){const n=abs(v),whole=(n/100n).toLocaleString('en-US');return `${v<0n?'−':withSign&&v>0n?'+':''}${currency} ${whole}.${String(n%100n).padStart(2,'0')}`;}
export function formatPercent(p,suffix='%',signed=false){return p===null?'N/A':`${signed&&Number(p)>0?'+':''}${p}${suffix}`;}
export function statements(report){const {scope,reference,currency}=report,ref=LABELS[reference];const fy=scope.full_year;const facts=[
  {id:'ytd_operating_profit',text:`YTD operating profit: ${formatMoney(scope.ytd.actual.operating_profit,currency)} vs ${formatMoney(scope.ytd[reference].operating_profit,currency)} ${ref}; variance ${formatMoney(scope.ytd_variances[`vs_${reference}`].operating_profit.delta_minor,currency,true)}.`,follow:'Review gross margin and operating expense movements.'},
  {id:'ytd_revenue',text:`YTD revenue: ${formatMoney(scope.ytd.actual.revenue,currency)} vs ${formatMoney(scope.ytd[reference].revenue,currency)} ${ref}; variance ${formatMoney(scope.ytd_variances[`vs_${reference}`].revenue.delta_minor,currency,true)}.`,follow:'Reconcile volume, pricing and mix using sales detail.'},
  {id:'fy_operating_profit',text:`Full-year operating profit estimate: ${formatMoney(fy.latest_estimate.operating_profit,currency)} vs ${formatMoney(fy[reference].operating_profit,currency)} ${ref}.`,follow:'Validate remaining-month forecast assumptions.'}];
  for(const d of report.profit_bridge.drivers.filter(d=>d.profit_impact_minor!==0n).slice(0,2))facts.push({id:d.id,text:`${unitLabel(d.unit)} ${LABELS[d.account].toLowerCase()} contributes ${formatMoney(d.profit_impact_minor,currency,true)} to YTD operating-profit variance.`,follow:d.account==='revenue'?'Reconcile volume, pricing and mix using sales detail.':'Reconcile spend, timing and cost classifications.'});return facts;
}
export function exportJSON(report){return JSON.stringify({...report,management_review:statements(report),money_unit:'integer minor units (1/100 of currency), serialized as strings'},(_,v)=>typeof v==='bigint'?v.toString():v,2)+'\n';}
export function exportCSV(report){
  const rows=[['as_of','scope','reference','period','metric','subject','reference_value','variance','variance_pct_or_pp','direction','currency']];
  for(const [period,stat,variances,a] of [['YTD',report.scope.ytd,report.scope.ytd_variances,'actual'],['FY',report.scope.full_year,report.scope.full_year_variances,'latest_estimate']])for(const m of METRICS){const d=variances[`vs_${report.reference}`][m]; rows.push([report.as_of,report.unit,report.reference,period,m,m==='operating_margin'?stat[a][m]??'':exactAmount(stat[a][m]),m==='operating_margin'?stat[report.reference][m]??'':exactAmount(stat[report.reference][m]),m==='operating_margin'?d.delta_pp??'':exactAmount(d.delta_minor),m==='operating_margin'?d.delta_pp??'':d.delta_pct??'',d.direction,report.currency]);}
  return rows.map(r=>r.join(',')).join('\n')+'\n';
}
