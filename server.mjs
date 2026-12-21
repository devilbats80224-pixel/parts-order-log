import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { fresh,save } from './public/model.mjs';
const assets={'/':['index.html','text/html; charset=utf-8'],'/app.mjs':['app.mjs','text/javascript; charset=utf-8'],'/sharing.mjs':['sharing.mjs','text/javascript; charset=utf-8'],'/model.mjs':['model.mjs','text/javascript; charset=utf-8'],'/style.css':['style.css','text/css; charset=utf-8']};
for(const name of ['material-import.mjs','material-ui.mjs','xlsx-reader.mjs','vendor/fflate.mjs'])assets['/'+name]=[name,'text/javascript; charset=utf-8'];
const reply=(res,status,body)=>{res.writeHead(status,{'content-type':'application/json; charset=utf-8'});res.end(JSON.stringify(body));};
export function app(path){
 if(path!==':memory:')mkdirSync(dirname(path),{recursive:true,mode:0o700});
 const db=new DatabaseSync(path);
 db.exec('PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS ledger (id INTEGER PRIMARY KEY CHECK(id=1), state TEXT NOT NULL)');
 db.prepare('INSERT OR IGNORE INTO ledger VALUES(1, ?)').run(JSON.stringify(fresh()));
 const state=()=>JSON.parse(db.prepare('SELECT state FROM ledger WHERE id=1').get().state);
 const write=db.prepare('UPDATE ledger SET state=? WHERE id=1');
 const server=createServer(async (req,res)=>{
  res.setHeader('Cache-Control','no-store');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Content-Security-Policy',"default-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self'");
  const url=new URL(req.url,'http://localhost');
  if(url.pathname==='/api/state'){
   if(req.method==='GET')return reply(res,200,state());
   if(req.method!=='POST')return reply(res,405,{error:'不支援這個操作。'});
   if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']??'')||
      (req.headers.origin&&!['http://'+req.headers.host].includes(req.headers.origin))||
      req.headers['sec-fetch-site']==='cross-site')return reply(res,403,{error:'請從本機網頁操作。'});
   let body='';
   try{
    for await(const chunk of req){body+=chunk;if(Buffer.byteLength(body)>96000)return reply(res,413,{error:'這次儲存的資料太多。'});}
    const action=JSON.parse(body);
    if(!action||typeof action!=='object')throw Error('請求資料格式不正確。');
    db.exec('BEGIN IMMEDIATE');
    try{
     const s=state();
     if(action.type==='part'&&action.id&&action.baseRevision!==s.revision)throw Error('另一個人已更新資料，請重新載入再編輯。');
     save(s,action);write.run(JSON.stringify(s));db.exec('COMMIT');
     return reply(res,200,s);
    }catch(error){db.exec('ROLLBACK');throw error;}
   }catch(e){return reply(res,422,{error:e instanceof SyntaxError?'資料格式不正確。':(e.code?'儲存失敗，請稍後再試。':e.message)});}
  }
  const file=Object.hasOwn(assets,url.pathname)?assets[url.pathname]:null;
  if(req.method!=='GET'||!file)return reply(res,404,{error:'找不到此頁。'});
  try {res.writeHead(200,{'content-type':file[1]});res.end(await readFile(new URL('./public/'+file[0],import.meta.url)));}
  catch {res.end();}
 });
 server.once('close',()=>db.close());return server;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const port=Number(process.env.PORT??4300);
 app(process.env.PARTS_DB??'data/orders.sqlite').listen(port,'127.0.0.1',()=>console.log('料件訂單：http://127.0.0.1:'+port));
}
