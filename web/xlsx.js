// Narrow, local-only OOXML importer: reads literal cells from a financials sheet.
// Does not evaluate formulas, follow external relationships, or render workbook HTML.
import {MAX_BYTES,MAX_ROWS} from './engine.js';
const MAX_EXPANDED=32*1024*1024, MAX_ENTRY=16*1024*1024;
const decoder=new TextDecoder('utf-8',{fatal:true});
const fail=m=>{throw new Error('Excel: '+m);};
const checksumTable=Uint32Array.from({length:256},(_,i)=>{let c=i;for(let k=0;k<8;k++)c=(c&1)?(0xedb88320^(c>>>1)):(c>>>1);return c>>>0;});
export function crc32(bytes){let c=0xffffffff;for(const b of bytes)c=checksumTable[(c^b)&255]^(c>>>8);return (c^0xffffffff)>>>0;}
export async function unzipEntries(buffer){
  const bytes=buffer instanceof Uint8Array?buffer:new Uint8Array(buffer);
  if(bytes.length>MAX_BYTES||bytes.length<22)fail('invalid or oversized XLSX (8 MiB maximum).');
  const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const u16=p=>v.getUint16(p,true),u32=p=>v.getUint32(p,true);
  let end=-1;for(let p=bytes.length-22;p>=Math.max(0,bytes.length-65557);p--)if(u32(p)===0x06054b50&&p+22+u16(p+20)===bytes.length){end=p;break;}
  if(end<0)fail('ZIP directory not found. Use a valid .xlsx workbook.');
  const count=u16(end+10),directorySize=u32(end+12),directoryOffset=u32(end+16);
  if(u16(end+4)!==0||u16(end+6)!==0||u16(end+8)!==count||count>500||count===65535||directoryOffset+directorySize!==end)fail('unsupported ZIP layout.');
  const entries=new Map();let p=directoryOffset,total=0;
  for(let i=0;i<count;i++){
    if(p+46>end||u32(p)!==0x02014b50)fail('invalid ZIP directory entry.');
    const flags=u16(p+8),method=u16(p+10),crc=u32(p+16),compressed=u32(p+20),size=u32(p+24),n=u16(p+28),extra=u16(p+30),comment=u16(p+32),local=u32(p+42);
    if(p+46+n+extra+comment>end||flags&1||u16(p+34)!==0||![0,8].includes(method)||size>MAX_ENTRY||compressed>MAX_BYTES)fail('unsupported or oversized ZIP entry.');
    const name=decoder.decode(bytes.subarray(p+46,p+46+n));
    if(!/^[A-Za-z0-9_./\[\] -]+$/.test(name)||name.startsWith('/')||name.split('/').includes('..')||entries.has(name))fail('invalid or duplicate ZIP path.');
    if(local+30>directoryOffset||u32(local)!==0x04034b50||u16(local+8)!==method||u16(local+6)!==flags)fail('invalid ZIP local header.');
    const start=local+30+u16(local+26)+u16(local+28);
    if(start+compressed>directoryOffset||decoder.decode(bytes.subarray(local+30,local+30+u16(local+26)))!==name)fail('invalid ZIP payload.');
    total+=size;if(total>MAX_EXPANDED)fail('expanded workbook exceeds 32 MiB limit.');
    entries.set(name,{method,crc,compressed,size,start});p+=46+n+extra+comment;
  }
  if(p!==end)fail('malformed ZIP directory.');
  const read=async name=>{
    const e=entries.get(name);if(!e)fail('missing '+name);
    const raw=bytes.subarray(e.start,e.start+e.compressed);let result;
    if(e.method===0)result=raw;
    else{
      if(typeof DecompressionStream==='undefined')fail('this browser cannot decompress XLSX. Export CSV instead.');
      const reader=new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
      const chunks=[];let size=0;
      try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>e.size||size>MAX_ENTRY){await reader.cancel();fail('expanded ZIP entry exceeds its declared size.');}chunks.push(value);}}
      finally{reader.releaseLock();}
      result=new Uint8Array(size);let offset=0;for(const c of chunks){result.set(c,offset);offset+=c.length;}
    }
    if(result.length!==e.size||crc32(result)!==e.crc)fail('ZIP integrity check failed for '+name+'.');
    return result;
  };
  return {names:[...entries.keys()],has:name=>entries.has(name),read,text:async name=>decoder.decode(await read(name))};
}
function parseXML(source){
  if(/<!DOCTYPE|<!ENTITY/i.test(source))fail('DTD and entity declarations are forbidden.');
  if(typeof DOMParser==='undefined')fail('XML parser unavailable in this browser.');
  const doc=new DOMParser().parseFromString(source,'application/xml');if(doc.getElementsByTagNameNS('*','parsererror').length)fail('malformed workbook XML.');
  return doc;
}
const nodes=(doc,name)=>Array.from(doc.getElementsByTagNameNS('*',name));
const children=(e,name)=>Array.from(e.children).filter(x=>x.localName===name);
const child=(e,name)=>children(e,name)[0];
const textRuns=e=>!e?'':Array.from(e.children).filter(x=>x.localName==='t'||x.localName==='r').map(x=>x.localName==='t'?x.textContent:child(x,'t')?.textContent??'').join('');
function cellValue(c,shared){
  if(child(c,'f'))fail('formulas are not accepted. Paste values before importing.');
  const kind=c.getAttribute('t')??'n';const raw=child(c,'v')?.textContent??'';
  if(kind==='inlineStr')return textRuns(child(c,'is'));
  if(kind==='s'){
    if(!/^\d+$/.test(raw)||Number(raw)>=shared.length)fail('invalid shared-string cell.');
    return shared[Number(raw)];
  }
  if(kind==='str'||kind==='n')return raw;
  if(raw==='')return '';
  fail('unsupported cell type '+kind+'. Use text or numbers.');
}
export async function readXLSX(buffer) {
  const zip=await unzipEntries(buffer);
  if(zip.has('xl/vbaProject.bin'))fail('macro-enabled workbooks are not supported.');
  const wb=parseXML(await zip.text('xl/workbook.xml')),rel=parseXML(await zip.text('xl/_rels/workbook.xml.rels'));
  const sheets=nodes(wb,'sheet');const sheet=sheets.find(s=>s.getAttribute('name')?.toLowerCase()==='financials')??sheets.find(s=>!s.getAttribute('state')||s.getAttribute('state')==='visible');
  if(!sheet||['hidden','veryHidden'].includes(sheet.getAttribute('state')))fail('no visible financials worksheet.');
  const rid=Array.from(sheet.attributes).find(a=>a.localName==='id'&&a.namespaceURI)?.value;
  const relation=nodes(rel,'Relationship').find(r=>r.getAttribute('Id')===rid);
  if(!relation||relation.getAttribute('TargetMode')==='External'||!relation.getAttribute('Type')?.endsWith('/worksheet'))fail('invalid worksheet relationship.');
  let path=relation.getAttribute('Target')??'';path=path.startsWith('/')?path.slice(1):'xl/'+path;
  if(!/^xl\/worksheets\/[A-Za-z0-9_.-]+\.xml$/.test(path))fail('unsupported worksheet path.');
  const shared=zip.has('xl/sharedStrings.xml')?nodes(parseXML(await zip.text('xl/sharedStrings.xml')),'si').map(textRuns):[];
  const doc=parseXML(await zip.text(path));const rows=[];
  for(const r of nodes(doc,'row')){
    const row=Array(6).fill(''),seen=new Set();let hasValue=false;
    for(const c of children(r,'c')){
      const ref=/^([A-Z]+)([1-9]\d*)$/.exec(c.getAttribute('r')??'');if(!ref)fail('invalid cell reference.');
      if(seen.has(ref[1]))fail('duplicate cell in worksheet row.');seen.add(ref[1]);
      const v=cellValue(c,shared);let col=0;for(const a of ref[1])col=col*26+a.charCodeAt(0)-64;
      if(col>6){if(v!=='')fail('unexpected non-empty column outside A–F.');continue;}
      row[col-1]=v;if(v!=='')hasValue=true;
    }
    if(hasValue)rows.push(row);if(rows.length>MAX_ROWS+1)fail('too many records.');
  }
  return rows;
}
