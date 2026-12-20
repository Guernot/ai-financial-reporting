import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, mkdtempSync, writeFileSync, rmSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DEMO_CSV} from '../web/demo-data.js';
import {parseCSV,loadRows,buildReport,minorUnits,percent,decimalRatio,compare,exportCSV,exportJSON,statements,exactAmount} from '../web/engine.js';
import {unzipEntries,crc32} from '../web/xlsx.js';
const records=parseCSV(DEMO_CSV);
const data=loadRows(records,{synthetic:true});
const py=JSON.parse(readFileSync('examples/demo_output/report.json','utf8'));
const plain=o=>JSON.parse(JSON.stringify(o,(_,v)=>typeof v==='bigint'?Number(v):v));
const fixture=readFileSync('data/demo_financials.csv','utf8');
test('embedded and downloadable demo exactly match original CSV',()=>{assert.equal(DEMO_CSV,fixture);assert.equal(readFileSync('web/demo-financials.csv','utf8'),fixture);assert.equal(data.rows,378);assert.equal(data.cutoff,6);assert.equal(data.units.length,3);});
test('consolidated default view matches generated Python report exactly',()=>{
 const r=buildReport(data);assert.deepEqual(plain(r.scope),py.segments[0]);assert.deepEqual(plain(r.segments),py.segments.slice(1));assert.equal(r.profit_bridge.sum_minor,-32931600n);assert.equal(r.material_variances.length,4);
 assert.deepEqual(plain(r.profit_bridge.drivers.map(({reference_minor,...d})=>({...d,budget_minor:reference_minor}))),py.profit_bridge.drivers);
 assert.deepEqual(plain(r.material_variances.map(({reason,...d})=>d)),py.material_variances.map(({reason,...d})=>d));
});
test('exact Python parity across every available period, activity and comparator',()=>{
 const d=mkdtempSync(join(tmpdir(),'financial-parity-'));
 try{
 for(let cutoff=1;cutoff<=6;cutoff++){
  const filtered=records.filter((row,i)=>i===0||row[2]!=='actual'||Number(row[0].slice(-2))<=cutoff);
  const path=join(d,'filtered.csv');writeFileSync(path,filtered.map(r=>r.join(',')).join('\n'));
  const reference=JSON.parse(execFileSync('python3',['-c','import sys,json; from decimal import Decimal; from pathlib import Path; from finance_reporting.data import load_dataset; from finance_reporting.analysis import build_report; print(json.dumps(build_report(load_dataset(Path(sys.argv[1]),sys.argv[2]),2500000,Decimal(5))))',path,'2026-'+String(cutoff).padStart(2,'0')],{encoding:'utf8'}));
  for(const unit of ['TOTAL',...data.units])for(const baseline of ['budget','forecast','prior_year']){
    const r=buildReport(data,{cutoff,unit,reference:baseline});assert.deepEqual(plain(r.scope),reference.segments.find(s=>s.unit===unit));assert.equal(r.profit_bridge.sum_minor,r.profit_bridge.expected_minor);
    assert.equal(r.monthly.filter(m=>m.actual!==null).length,cutoff);
  }
 }
 }finally{rmSync(d,{recursive:true,force:true});}
});
test('strict CSV quoting, CRLF, BOM and semicolon decimal support',()=>{assert.deepEqual(parseCSV('\uFEFF"a","b"\r\n"x,y","z""w"\r\n'),[['a','b'],['x,y','z"w']]);assert.deepEqual(parseCSV('period;business_unit;scenario;account;currency;amount\n2026-01;x;actual;revenue;EUR;3,50')[1],['2026-01','x','actual','revenue','EUR','3.50']);});
test('reject malformed CSV',()=>{for(const x of ['"open','a"b,c','"a"x,b'])assert.throws(()=>parseCSV(x));});
test('reject duplicate records',()=>assert.throws(()=>loadRows([...records,records[1]]),/duplicate/));
test('reject incomplete grid',()=>assert.throws(()=>loadRows(records.slice(0,-1)),/Missing/));
test('reject mixed currency',()=>{const x=records.map(r=>[...r]);x[1][4]='USD';assert.throws(()=>loadRows(x),/one currency/);});
test('reject mixed reporting year',()=>{const x=records.map(r=>[...r]);x[1][0]='2025-01';assert.throws(()=>loadRows(x),/years/);});
test('reject invalid amount/period/unit/scenario/columns',()=>{for(const [i,v] of [[0,'2026-13'],[1,'=cmd'],[2,'plan'],[3,'tax'],[4,'eur'],[5,'1.234'],[5,'-3'],[5,'1e5']]){const x=records.map(r=>[...r]);x[1][i]=v;assert.throws(()=>loadRows(x));}assert.throws(()=>loadRows([['x']]),/header/);});
test('reject selection beyond latest actual and invalid scenarios/threshold',()=>{assert.throws(()=>buildReport(data,{cutoff:7}),/closed month/);assert.throws(()=>buildReport(data,{reference:'unknown'}),/comparison/);assert.throws(()=>buildReport(data,{absolute:'-1'}));assert.throws(()=>buildReport(data,{relative:'NaN'}));});
test('month selection replaces future actuals with supplied forecast',()=>{const jan=buildReport(data,{cutoff:1});assert.equal(jan.monthly[1].actual,null);const expected=data.units.reduce((sum,u)=>sum+data.values.get('2|'+u+'|forecast|revenue'),0n);assert.equal(jan.monthly[1].latest_estimate.revenue,expected);});
test('zero denominators and exact financial rounding',()=>{assert.equal(percent(1n,0n),null);assert.equal(decimalRatio(1005n,1000n),'1.01');assert.equal(decimalRatio(-1005n,1000n),'-1.01');assert.equal(decimalRatio(-1n,999999n),'0.00');assert.equal(exactAmount(-9007199254740999n),'-90071992547409.99');assert.equal(compare({revenue:0n,operating_profit:0n},{revenue:0n,operating_profit:0n},'operating_margin').delta_pp,null);assert.equal(minorUnits('9999999999.99'),999999999999n);});
test('materiality filters and favorable expense direction',()=>{assert.equal(buildReport(data,{absolute:'9999999999'}).material_variances.length,0);assert.equal(buildReport(data,{relative:'9999999999'}).material_variances.length,0);assert.equal(buildReport(data,{absolute:'0',relative:'0'}).material_variances.length,9);assert.equal(buildReport(data).material_variances.find(f=>f.account==='cogs').direction,'favorable');});
test('zero budget baseline flagged by absolute threshold only',()=>{const x=records.map(r=>[...r]);for(const r of x)if(r[1]==='consumer'&&r[2]==='budget'&&r[3]==='revenue')r[5]='0';const r=buildReport(loadRows(x),{absolute:'1',relative:'999999'});const f=r.material_variances.find(v=>v.unit==='consumer'&&v.account==='revenue');assert.equal(f.variance_pct,null);assert.equal(f.reason,'zero baseline');});
test('exports use scope and exact decimal amounts; facts remain deterministic',()=>{const r=buildReport(data,{cutoff:3,unit:'consumer',reference:'forecast'});const csv=exportCSV(r);assert.equal(csv.trim().split('\n').length,11);assert.match(csv,/2026-03,consumer,forecast,YTD,revenue/);const json=JSON.parse(exportJSON(r));assert.equal(json.scope.ytd.actual.revenue,r.scope.ytd.actual.revenue.toString());assert.equal(json.reference,'forecast');assert.equal(json.commentary_mode,'offline_rules');assert.equal(json.management_review.length,statements(r).length);});
test('XLSX ZIP directory and CRC validate real Excel template',async()=>{const bytes=readFileSync('web/demo-financials.xlsx');const zip=await unzipEntries(bytes);assert.ok(zip.has('xl/workbook.xml'));assert.ok(zip.has('xl/worksheets/sheet1.xml'));const sheet=await zip.text('xl/worksheets/sheet1.xml');assert.match(sheet,/financial|period/);assert.match(sheet,/2026-01/);assert.equal(crc32(new TextEncoder().encode('123456789')),0xcbf43926);});
test('reject invalid and oversized ZIP files',async()=>{await assert.rejects(unzipEntries(new Uint8Array(20)));await assert.rejects(unzipEntries(new Uint8Array(9*1024*1024)));});
test('XLSX corrupt payload does not silently pass integrity',async()=>{const bytes=new Uint8Array(readFileSync('web/demo-financials.xlsx'));const view=new DataView(bytes.buffer);const start=30+view.getUint16(26,true)+view.getUint16(28,true);bytes[start]^=0xff;const archive=await unzipEntries(bytes);await assert.rejects(archive.read(archive.names[0]));});
