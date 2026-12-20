// Evidence-only review contract shared with the local Python service.
// All financial text is rendered from the current validated browser report.
import {ACCOUNTS,LABELS,formatMoney,formatPercent,unitLabel} from './engine.js';
export const REVIEW_ACTIONS=Object.freeze({
  revenue_review:'Reconcile volume, pricing and mix using sales detail.',
  cost_review:'Reconcile spend, timing and cost classifications.',
  margin_review:'Review gross margin and operating expense movements.',
  forecast_review:'Validate remaining-month forecast assumptions.',
  monitor:'Monitor the next reporting period and confirm the baseline.'
});
const actions=(...items)=>[...new Set([...items,'monitor'])];
const amounts=s=>Object.fromEntries(ACCOUNTS.map(a=>[a,s[a].toString()]));
const topDrivers=r=>r.profit_bridge.drivers.filter(d=>d.profit_impact_minor!==0n).slice(0,6);
export function reviewPayload(r,consent=false){
  if(consent!==true)throw new Error('Explicit consent required before preparing transmission.');
  const ref=r.reference,s=r.scope,drivers=topDrivers(r);
  return {schema_version:1,consent:true,as_of:r.as_of,currency:r.currency,reference:ref,synthetic:r.synthetic,
    scope_type:r.unit==='TOTAL'?'consolidated':'unit',
    ytd_actual:amounts(s.ytd.actual),ytd_reference:amounts(s.ytd[ref]),
    fy_latest:amounts(s.full_year.latest_estimate),fy_reference:amounts(s.full_year[ref]),
    drivers:drivers.map(d=>({unit_index:r.units.indexOf(d.unit)+1,account:d.account,actual_minor:d.actual_minor.toString(),reference_minor:d.reference_minor.toString()})),
    other_impact_minor:(r.profit_bridge.expected_minor-drivers.reduce((sum,d)=>sum+d.profit_impact_minor,0n)).toString(),
    material_flag_count:r.material_variances.length};
}
const driverId=i=>'driver_'+String(i+1).padStart(2,'0');
export function reviewCatalog(r){
  const ref=r.reference,s=r.scope,c=r.currency,label=LABELS[ref],y=s.ytd_variances['vs_'+ref],fy=s.full_year_variances['vs_'+ref];
  const fact=(id,text,allowed_actions)=>({id,text,allowed_actions});
  const money=(v,sign=false)=>formatMoney(v,c,sign);
  const pct=(v,suffix='%',sign=false)=>formatPercent(v,suffix,sign);
  const facts=[];
  for(const [metric,action] of [['operating_profit','margin_review'],['revenue','revenue_review'],['cogs','cost_review'],['opex','cost_review']]){
    const a=s.ytd.actual[metric],b=s.ytd[ref][metric],d=y[metric];
    facts.push(fact('ytd_'+metric,`YTD ${LABELS[metric].toLowerCase()}: ${money(a)} actual vs ${money(b)} ${label}; variance ${money(d.delta_minor,true)} (${pct(d.delta_pct,'%',true)}) [${d.direction}].`,actions(action)));
  }
  facts.push(fact('ytd_operating_margin',`YTD operating margin: ${pct(s.ytd.actual.operating_margin)} vs ${pct(s.ytd[ref].operating_margin)} ${label}; variance ${pct(y.operating_margin.delta_pp,' pp',true)}.`,actions('margin_review')));
  for(const metric of ['operating_profit','revenue']){
    const a=s.full_year.latest_estimate[metric],b=s.full_year[ref][metric],d=fy[metric];
    facts.push(fact('fy_'+metric,`Full-year latest estimate ${LABELS[metric].toLowerCase()}: ${money(a)} vs ${money(b)} ${label}; variance ${money(d.delta_minor,true)} (${pct(d.delta_pct,'%',true)}).`,actions('forecast_review')));
  }
  facts.push(fact('material_flags',`${r.material_variances.length} material unit/account variance flags in the selected scope using the configured thresholds.`,actions('monitor')));
  topDrivers(r).forEach((d,i)=>facts.push(fact(driverId(i),`${unitLabel(d.unit)} ${LABELS[d.account].toLowerCase()} contributes ${money(d.profit_impact_minor,true)} to YTD operating-profit variance vs ${label} (actual ${money(d.actual_minor)}; reference ${money(d.reference_minor)}).`,actions(d.account==='revenue'?'revenue_review':'cost_review'))));
  return facts;
}
export function validateReview(response,r){
  if(!response||typeof response!=='object'||Array.isArray(response)||Object.keys(response).sort().join(',')!=='items,mode,model'||response.mode!=='openai_structured_plan'||typeof response.model!=='string'||!/^[A-Za-z0-9_.:-]{1,100}$/.test(response.model)||!Array.isArray(response.items)||response.items.length<1||response.items.length>5)throw new Error('Invalid AI review response.');
  const catalog=new Map(reviewCatalog(r).map(f=>[f.id,f])),seen=new Set();
  const items=response.items.map(i=>{
    if(!i||typeof i!=='object'||Array.isArray(i)||Object.keys(i).sort().join(',')!=='action_id,fact_id')throw new Error('Invalid AI review item.');
    const fact=catalog.get(i.fact_id);if(!fact||seen.has(i.fact_id)||!fact.allowed_actions.includes(i.action_id)||!Object.hasOwn(REVIEW_ACTIONS,i.action_id))throw new Error('Unrecognized or duplicate AI-selected evidence/action.');
    seen.add(i.fact_id);return {fact_id:i.fact_id,statement:fact.text,action_id:i.action_id,follow_up:REVIEW_ACTIONS[i.action_id]};
  });
  return {mode:response.mode,model:response.model,items};
}
export function executiveSummary(r){
  const catalog=new Map(reviewCatalog(r).map(f=>[f.id,f.text]));
  return ['ytd_revenue','ytd_operating_profit','ytd_operating_margin','fy_operating_profit'].map(id=>catalog.get(id));
}
