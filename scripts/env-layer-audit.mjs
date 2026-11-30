// 全シーンの ZIP に遠景（environment）の層が入っているかを調べる（2026-11-30 本人「遠景も入れるようにルール化」）。
// 使い方: wrangler で物件一覧を _log/envaudit_scenes.json に書き出してから node scripts/env-layer-audit.mjs。noenv が 0 でなければ add_environment で戻す。
import { S3Client, GetObjectCommand, HeadObjectCommand } from '@aws-sdk/client-s3';
import fs from 'fs'; import zlib from 'zlib';
const s3=new S3Client({region:'auto',endpoint:process.env.R2_ENDPOINT,credentials:{accessKeyId:process.env.R2_ACCESS_KEY_ID,secretAccessKey:process.env.R2_SECRET_ACCESS_KEY}});
const B='locahun3d-assets';
const rows=JSON.parse(fs.readFileSync(process.argv[2]||'_log/envaudit_scenes.json','utf8'));
const key=u=>{const m=/\/api\/r2\/(.+)$/.exec((u||'').split('?')[0]);return m?decodeURIComponent(m[1]):null;};
async function range(k,a,b){const r=await s3.send(new GetObjectCommand({Bucket:B,Key:k,Range:`bytes=${a}-${b}`}));return Buffer.from(await r.Body.transformToByteArray());}
async function inspect(k){
  const h=await s3.send(new HeadObjectCommand({Bucket:B,Key:k}));const size=h.ContentLength;const lm=h.LastModified;
  const tail=await range(k,Math.max(0,size-65557),size-1);
  let e=tail.lastIndexOf(Buffer.from([0x50,0x4b,0x05,0x06]));if(e<0)return{err:'noEOCD'};
  let cdSize=tail.readUInt32LE(e+12),cdOff=tail.readUInt32LE(e+16);
  if(cdOff===0xffffffff){const z=tail.lastIndexOf(Buffer.from([0x50,0x4b,0x06,0x06]));cdSize=Number(tail.readBigUInt64LE(z+40));cdOff=Number(tail.readBigUInt64LE(z+48));}
  const cd=await range(k,cdOff,cdOff+cdSize-1);const files=[];let p=0,pj=null;
  while(p<cd.length&&cd.readUInt32LE(p)===0x02014b50){const m=cd.readUInt16LE(p+10),cs=cd.readUInt32LE(p+20),nl=cd.readUInt16LE(p+28),xl=cd.readUInt16LE(p+30),cl=cd.readUInt16LE(p+32);let lo=cd.readUInt32LE(p+42);const n=cd.slice(p+46,p+46+nl).toString();
    if(lo===0xffffffff){/*zip64 extra*/const x=cd.slice(p+46+nl,p+46+nl+xl);for(let q=0;q<x.length;){const id=x.readUInt16LE(q),sz=x.readUInt16LE(q+2);if(id===1){let o=q+4;if(cd.readUInt32LE(p+24)===0xffffffff)o+=8;if(cs===0xffffffff)o+=8;lo=Number(x.readBigUInt64LE(o));}q+=4+sz;}}
    files.push(n);if(n==='project.json')pj={m,cs,lo};p+=46+nl+xl+cl;}
  let layers=null;
  if(pj){const lh=await range(k,pj.lo,pj.lo+29);const off=pj.lo+30+lh.readUInt16LE(26)+lh.readUInt16LE(28);let b=await range(k,off,off+pj.cs-1);if(pj.m===8)b=zlib.inflateRawSync(b);const j=JSON.parse(b.toString());layers=(j.layers||[]).filter(l=>l.type==='splat').map(l=>l.name||l.file||l.src||'');}
  return{size,lm,files:files.filter(f=>/\.(rad|ply|spz|splat|ksplat)$/i.test(f)),layers};
}
const out=[];
for(const r of rows){const k=key(r.url);if(!k){out.push({...r,err:'notR2'});continue;}
  try{const x=await inspect(k);const env=(x.files||[]).some(f=>/environment/i.test(f))||(x.layers||[]).some(n=>/environment|env_/i.test(n));out.push({...r,env,lm:x.lm,files:x.files,layers:x.layers,err:x.err});}catch(e){out.push({...r,err:String(e.message||e).slice(0,80)});}}
fs.writeFileSync(process.argv[3]||'_log/envaudit_result.json',JSON.stringify(out,null,1));
console.log('done',out.length,'noenv',out.filter(x=>x.env===false).length,'err',out.filter(x=>x.err).length);
