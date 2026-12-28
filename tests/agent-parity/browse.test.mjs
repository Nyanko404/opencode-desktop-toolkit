import test from "node:test"
import assert from "node:assert/strict"
import http from "node:http"
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from "node:fs"
import {tmpdir} from "node:os"
import {join} from "node:path"
import {readFileSync} from "node:fs"
import {stripTypeScriptTypes} from "node:module"
import {previewService} from "../../plugins/agent-parity/server/preview.js"
const {htmlPath,destination}=new Function(stripTypeScriptTypes(readFileSync(new URL("../../plugins/agent-parity/gui/browse.ts",import.meta.url),"utf8")).replace(/^import .*$/gm,"").replace(/^export /gm,"")+"\nreturn {htmlPath,destination}")()

test("連結與網址列判斷",()=>{
 assert.equal(htmlPath("file:///C:/a%20b/x.html#t"),"C:/a b/x.html");assert.equal(htmlPath("x.html","sub"),"sub/x.html");assert.equal(htmlPath("D:\\w\\x.htm","sub"),"D:\\w\\x.htm")
 for(const no of ["https://a.com/x.html","a.md","\\\\srv\\s\\x.html","javascript:x.html"])assert.equal(htmlPath(no),null,no)
 assert.deepEqual(destination("localhost:3000/a"),{url:"http://localhost:3000/a"});assert.deepEqual(destination(":5173"),{url:"http://localhost:5173"})
 assert.deepEqual(destination("example.com"),{url:"https://example.com"});assert.deepEqual(destination("example.com/a.html"),{url:"https://example.com/a.html"})
 assert.deepEqual(destination("dist/index.html"),{file:"dist/index.html"});assert.deepEqual(destination("C:\\a\\b.html"),{file:"C:\\a\\b.html"});assert.match(destination("矩陣 乘法").url,/google.*search/)
})
const get=(url,headers={},method="GET")=>new Promise((ok,no)=>{const u=new URL(url);const q=http.request({host:u.hostname,port:u.port,path:url.slice(u.origin.length),method,headers},r=>{let b="";r.on("data",d=>b+=d);r.on("end",()=>ok({code:r.statusCode,body:b,headers:r.headers}))});q.on("error",no);q.end()})
test("本機預覽服務：能開網頁，讀不到不該讀的",async()=>{
 const base=mkdtempSync(join(tmpdir(),"ap-web-")),w=join(base,"proj"),s=previewService(w,join(base,"home"))
 try{
  for(const d of ["site/data",".git","node_modules/x","home"])mkdirSync(join(w,d),{recursive:true})
  for(const [f,t] of [["site/中文 頁.html","<h1>hi</h1>"],["site/data/d.json","{}"],["a.css","b{}"],["secret.json","{}"],[".env","K=1"],[".git/config","x"],["key.pem","x"],["node_modules/x/i.html","x"]])writeFileSync(join(w,f),t)
  writeFileSync(join(base,"out.html"),"out");writeFileSync(join(base,"near.css"),"c")
  const r=await s.open("site/中文 頁.html");assert.ok(r.ok);assert.equal((await get(r.url)).body,"<h1>hi</h1>")
  const root=r.url.slice(0,r.url.indexOf("/site/")+1)
  assert.equal((await get(root+"site/data/d.json")).code,200);assert.equal((await get(root+"a.css")).code,200)
  for(const no of ["secret.json",".env",".git/config","key.pem","../out.html","%2e%2e/out.html","site/..%5c..%5cout.html","site/%2e%2e/%2e%2e/out.html"])assert.equal((await get(root+no)).code,404,no)
  assert.equal((await get(r.url,{host:"evil.test"})).code,403);assert.equal((await get(r.url,{},"POST")).code,405)
  assert.equal((await get(r.url.replace(/\/[0-9a-f]{32}\//,"/"+"0".repeat(32)+"/"))).code,404)
  const part=await get(r.url,{range:"bytes=1-3"});assert.equal(part.code,206);assert.equal(part.body,"h1>")
  const out=await s.open(join(base,"out.html"));assert.equal((await get(out.url)).body,"out")
  assert.ok(!(await s.open("a.css")).ok);assert.ok(!(await s.open("none.html")).ok);assert.ok(!(await s.open("\\\\srv\\x.html")).ok)
  assert.deepEqual((await s.list()).files.map(f=>f.path),["site/中文 頁.html"])
  assert.equal((await get((await s.page("<p>頁</p>")).url)).body,"<p>頁</p>")
 }finally{s.dispose();rmSync(base,{recursive:true,force:true})}
})
