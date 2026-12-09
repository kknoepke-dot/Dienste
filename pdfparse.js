/* Dienstplan-PDF lesen – ohne Bibliothek, offline. */
async function inflate(bytes){
  const ds=new DecompressionStream('deflate');
  const w=ds.writable.getWriter();
  w.write(bytes).catch(()=>{});w.close().catch(()=>{});
  const r=ds.readable.getReader();const parts=[];
  try{for(;;){const {done,value}=await r.read();if(done)break;parts.push(value)}}catch(e){/* Ende ohne Prüfsumme: Gelesenes behalten */}
  let n=0;parts.forEach(p=>n+=p.length);const out=new Uint8Array(n);let o=0;parts.forEach(p=>{out.set(p,o);o+=p.length});
  return out;
}
const latin=b=>{let s='';for(let i=0;i<b.length;i+=8192)s+=String.fromCharCode.apply(null,b.subarray(i,i+8192));return s};
const cp1252=new TextDecoder('windows-1252');
function pdfStr(raw){
  const bytes=[];
  for(let i=0;i<raw.length;i++){
    let c=raw[i];
    if(c==='\\'){
      const n=raw[++i];
      if(n>='0'&&n<='7'){let o=n;while(o.length<3&&raw[i+1]>='0'&&raw[i+1]<='7')o+=raw[++i];bytes.push(parseInt(o,8)&255)}
      else bytes.push(({n:10,r:13,t:9,b:8,f:12})[n]??n.charCodeAt(0));
    }else bytes.push(c.charCodeAt(0)&255);
  }
  return cp1252.decode(new Uint8Array(bytes));
}
async function pdfItems(buf){
  const u=new Uint8Array(buf);const src=latin(u);const pages=[];
  const re=/stream\r?\n/g;let m;
  while((m=re.exec(src))){
    const head=src.slice(Math.max(0,m.index-300),m.index);
    if(!/FlateDecode/.test(head.slice(head.lastIndexOf('<<'))))continue;
    const lm=/\/Length (\d+)(?! \d+ R)/.exec(head.slice(head.lastIndexOf('<<')));
    let end=src.indexOf('endstream',m.index+m[0].length);
    let len=lm?Number(lm[1]):end-(m.index+m[0].length);
    const data=u.subarray(m.index+m[0].length,m.index+m[0].length+len);
    const txt=latin(await inflate(data));
    const items=[];
    const tr=/([-\d.]+) ([-\d.]+) ([-\d.]+) ([-\d.]+) ([-\d.]+) ([-\d.]+) Tm\s*(\[(?:\\.|[^\]\\])*\]\s*TJ|\((?:\\.|[^)\\])*\)\s*Tj)/g;let t;
    while((t=tr.exec(txt))){
      const x=Number(t[5]),y=Number(t[6]);let s='';
      const op=t[7];
      if(op.endsWith('Tj')){s=pdfStr(op.slice(op.indexOf('(')+1,op.lastIndexOf(')')))}
      else{
        const pr=/\(((?:\\.|[^)\\])*)\)|(-?[\d.]+)/g;let p;
        const body=op.slice(1,op.lastIndexOf(']'));
        while((p=pr.exec(body))){if(p[1]!==undefined)s+=pdfStr(p[1]);else if(Number(p[2])<-150)s+=' '}
      }
      s=s.trim();if(s)items.push({x,y,s});
    }
    if(items.length)pages.push(items);
    re.lastIndex=end>0?end:re.lastIndex;
  }
  return pages;
}
const COLS=['datum','plan','ist','linie','kurs','anfang','startort','ende','endort','beschreibung'];
const HEAD=['Datum','Plan','Ist','Linie','Kurs','Anfang','Ort','Ende','Ort','Beschreibung'];
async function parseDienstplanPdf(buf){
  const pages=await pdfItems(buf);
  let monat=null,jahr=null;const tage=[];
  let cur=null; // gilt über Seitenwechsel hinweg
  const MONS=['januar','februar','märz','april','mai','juni','juli','august','september','oktober','november','dezember'];
  for(const items of pages){
    for(const it of items){const h=/Dienstplan\s+(\S+)\s+(\d{4})/i.exec(it.s);if(h&&monat==null){const i=MONS.indexOf(h[1].toLowerCase());if(i>=0){monat=i;jahr=Number(h[2])}}}
    // Spaltenköpfe finden
    const hy=items.find(i=>i.s==='Datum');if(!hy)continue;
    const heads=[];let k=0;
    items.filter(i=>Math.abs(i.y-hy.y)<1).sort((a,b)=>a.x-b.x).forEach(i=>{if(i.s===HEAD[k]){heads.push(i.x);k++}});
    if(heads.length<10)continue;
    const col=x=>{let c=-1;for(let j=0;j<heads.length;j++)if(x>=heads[j]-3)c=j;return c};
    const rows=new Map();
    items.filter(i=>i.y<hy.y-1).forEach(i=>{const key=Math.round(i.y*2)/2;let r=[...rows.keys()].find(y=>Math.abs(y-key)<1.5);if(r===undefined){r=key;rows.set(r,{})}const c=col(i.x);if(c>=0){const o=rows.get(r);o[COLS[c]]=o[COLS[c]]?o[COLS[c]]+' '+i.s:i.s}});
    const sorted=[...rows.entries()].sort((a,b)=>b[0]-a[0]).map(e=>e[1]);
    for(const r of sorted){
      const dm=r.datum&&/^(\d{1,2})\./.exec(r.datum);
      if(dm){
        cur=null;
        if(!r.plan&&!r.ist&&!r.anfang)continue;
        cur={tag:Number(dm[1]),plan:r.plan||'',ist:r.ist||'',anfang:r.anfang||'',startort:r.startort||'',ende:r.ende||'',endort:r.endort||'',fahrten:[],ablauf:[]};
        tage.push(cur);
      }else if(cur&&r.linie&&r.kurs){
        const f={linie:r.linie,kurs:r.kurs,anfang:r.anfang||'',startort:r.startort||'',ende:r.ende||'',endort:r.endort||''};
        cur.fahrten.push(f);cur.ablauf.push(f);
      }else if(cur&&r.anfang&&r.ende){
        const art=String(r.beschreibung||'').split(';')[0].trim()||'Sonstiges';
        cur.ablauf.push({art,anfang:r.anfang,startort:r.startort||'',ende:r.ende,endort:r.endort||''});
      }
    }
  }
  return {monat,jahr,tage};
}
if(typeof module!=='undefined')module.exports={parseDienstplanPdf};
