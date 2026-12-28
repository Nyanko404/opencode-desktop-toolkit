import test from "node:test"
import assert from "node:assert/strict"
import {spawn,execFileSync} from "node:child_process"
import {symlinkSync,existsSync,readFileSync,readdirSync} from "node:fs"
import {join} from "node:path"
import http from "node:http"
import * as scan from "../../plugins/project-tools/server/scan.js"
import * as sys from "../../plugins/project-tools/server/system.js"
import {createJobs} from "../../plugins/project-tools/server/index.js"
import {which,walk} from "../../plugins/project-tools/server/common.js"
import {fixture} from "./fixture.mjs"

const fakeKey="sk-"+"Ab12".repeat(8),fakeToken="ghp_"+"Cd34".repeat(8)
const alive=pid=>{try{process.kill(pid,0);return true}catch{return false}}
const until=async(check,ms=10000)=>{const end=Date.now()+ms;while(!check()){if(Date.now()>end)throw Error("等待逾時");await new Promise(r=>setTimeout(r,100))}}
async function finish(jobs,kind,args){
 const started=await jobs.start({kind,args})
 assert.ok(started.ok,JSON.stringify(started))
 for(;;){const s=await jobs.status({id:started.id});if(s.done){if(s.error)throw Error(s.error);return s.result}}
}
function listen(t,handler){
 const server=http.createServer(handler)
 t.after(()=>{server.closeAllConnections();server.close()})
 return new Promise(r=>server.listen(0,"127.0.0.1",()=>r(server.address().port)))
}

test("金鑰掃描：只回傳位置與類型，不讀憑證檔，判斷 gitignore",async t=>{
 const f=fixture(t,{"src/a.js":"ok\nconst k='"+fakeKey+"'\n","b.yml":"token: '"+fakeToken+"'\n",".env":"KEY="+fakeKey,"auth.json":fakeKey,"sub/service.json":fakeKey,".gitignore":".env\nservice.json\n"})
 const out=await scan.secrets(f.root,{})
 const text=JSON.stringify(out)
 assert.ok(!text.includes(fakeKey)&&!text.includes(fakeToken)&&!text.includes("Ab12")&&!text.includes("Cd34"),"不得含任何內容")
 assert.deepEqual(out.hits.map(h=>h.path+":"+h.line).sort(),["b.yml:1","src/a.js:2"])
 assert.deepEqual(Object.keys(out.hits[0]).sort(),["line","path","type"])
 const found=Object.fromEntries(out.credentials.map(c=>[c.path,c.ignored]))
 if(which("git",f.root))assert.deepEqual(found,{".env":true,"auth.json":false,"sub/service.json":true})
 else assert.deepEqual(Object.values(found),[null,null,null])
 assert.ok(!f.has(".git"),"不在專案建立儲存庫")
})

test("待辦、空間、重複、健檢；惡意檔名與 junction",async t=>{
 const f=fixture(t,{"-n.js":"// TODO 一\n// FIXME 二\nTODOS 不算","a & calc.py":"# HACK","node_modules/x.js":"// TODO 不掃","d1":"same content","sub/d2":"same content","d3":"Same content","bin.dat":"TODO\0",".env":"TODO=1"})
 const outside=join(f.temp,"outside");f.write("secret.txt","TODO outside",outside)
 symlinkSync(outside,join(f.root,"j"),"junction")
 const todo=await scan.todos(f.root,{})
 assert.equal(todo.count,3);assert.deepEqual(todo.groups.map(g=>g.path).sort(),["-n.js","a & calc.py"])
 const space=await scan.space(f.root,{})
 assert.ok(space.files.some(x=>x.path==="node_modules/x.js"));assert.ok(!JSON.stringify(space).includes("secret.txt"))
 const dup=await scan.duplicates(f.root,{})
 assert.deepEqual(dup.groups.map(g=>g.paths.sort()),[["d1","sub/d2"]])
 const health=await scan.health(f.root,{})
 assert.equal(health.items.filter(i=>i.ok).length,0);assert.match(health.suggestion,/README/)
 f.write("README.md","r");f.write("AGENTS.md","a");f.write(".gitignore","x");f.write("package.json",JSON.stringify({scripts:{test:"node --test",lint:"eslint .",typecheck:"tsc"}}))
 assert.equal((await scan.health(f.root,{})).suggestion,"")
 const aborted=AbortSignal.abort()
 for(const run of [scan.todos,scan.secrets,scan.space,scan.duplicates])await assert.rejects(run(f.root,{signal:aborted}),/abort/i)
})

test("同時只跑一項、取消、畫面消失後停止、MMD 先詢問",async t=>{
 const f=fixture(t,{"a.txt":"a"})
 const port=await listen(t,()=>{})  // 永不回應
 const url="http://127.0.0.1:"+port+"/"
 const jobs=createJobs(f.root,{mmd:async()=>["MikuMikuDance.exe"],idle:600,overrides:{store:f.store}})
 const other=createJobs(f.root,{mmd:async()=>[]})
 const first=await jobs.start({kind:"web",args:{url}})
 const second=await other.start({kind:"todos"})
 assert.equal(second.busy,true,"跨專案也只跑一項")
 assert.equal((await jobs.status({id:first.id},50)).done,false)
 jobs.cancel({id:first.id})
 const done=await jobs.status({id:first.id})
 assert.equal(done.done,true);assert.equal(done.error,"已取消。")
 // 沒有再詢問進度就自動取消。
 const lost=await jobs.start({kind:"web",args:{url}})
 await new Promise(r=>setTimeout(r,2000))
 assert.match((await jobs.status({id:lost.id})).error,/畫面已關閉/)
 assert.deepEqual(await jobs.start({kind:"todos"}),{ok:false,mmd:["MikuMikuDance.exe"]})
 assert.ok((await jobs.start({kind:"snapshotCreate",args:{name:"x"}})).mmd);assert.ok(!existsSync(f.store))
 assert.ok((await jobs.start({kind:"todos",confirmed:true})).ok)
 await jobs.dispose()
 assert.equal((await jobs.start({kind:"constructor"})).ok,false)
 assert.equal((await finish(other,"todos",{})).count,0)
})

test("腳本：確切指令、內容變動拒絕、停止後沒有殘留子程序",async t=>{
 const f=fixture(t,{"tree.js":"const cp=require('child_process'),fs=require('fs');const hold=['-e','setTimeout(()=>{},60000)'];const a=cp.spawn(process.execPath,hold,{stdio:'ignore'});const b=cp.spawn(process.execPath,hold,{stdio:'ignore',detached:true,windowsHide:true});fs.writeFileSync('pids.json',JSON.stringify([process.pid,a.pid,b.pid]));setTimeout(()=>{},60000)",
  "package.json":JSON.stringify({scripts:{postserve:"echo after",preserve:"echo before",serve:"node tree.js","-bad":"x","a&b":"node -v"}}),"-x.ps1":"1","run.bat":"x","main.py":"print(1)"})
 const {items,notes}=await sys.scripts(f.root)
 assert.ok(!items.some(i=>i.id==="npm:-bad"));assert.ok(notes.some(n=>n.includes("-bad")));assert.ok(notes.some(n=>n.includes("run.bat")))
 assert.deepEqual(items.find(i=>i.id==="ps:-x.ps1").args.slice(-1),["./-x.ps1"])
 const item=items.find(i=>i.id==="npm:serve")
 assert.deepEqual(item.args.slice(1),["run","serve"]);assert.equal(item.detail,"preserve：echo before\nnode tree.js\npostserve：echo after");assert.match(item.program,/node\.exe$/i)
 await assert.rejects(sys.prepare(f.root,{id:item.id,command:item.command,detail:"舊內容"}),/變動/)
 const plan=await sys.prepare(f.root,item)
 const child=spawn(plan.program,plan.args,{cwd:f.root,stdio:"ignore",windowsHide:true})
 t.after(()=>child.kill())
 await until(()=>f.has("pids.json")&&f.read("pids.json").endsWith("]"),30000)
 const pids=JSON.parse(f.read("pids.json"))
 t.after(()=>{for(const pid of pids)if(alive(pid))process.kill(pid)})
 assert.ok(pids.every(alive))
 assert.equal((await sys.killRun(f.root,plan.token)).killed,1)
 await until(()=>!pids.some(alive)&&!alive(child.pid))
 await assert.rejects(sys.killRun(f.root,"node"),/不合法/)
})

test("不從專案資料夾找執行檔",t=>{
 const f=fixture(t,{"git.exe":"x","bin/git.exe":"x"})
 assert.equal(which("git",f.root,{PATH:[".",f.root,join(f.root,"bin")].join(";")}),null)
})

test("連接埠解析",async()=>{
 const rows=sys.parseNetstat("  TCP    0.0.0.0:3000   0.0.0.0:0   LISTENING   12\r\n  TCP    [::]:3000   [::]:0   LISTENING   12\r\n  TCP    127.0.0.1:5000  127.0.0.1:6000  ESTABLISHED 9\r\n")
 assert.deepEqual(rows.map(r=>[r.port,r.pid]),[[3000,12],[3000,12]])
})

test("網頁檢查：只連本機、不跟隨外部、找失效連結",async t=>{
 let outsideHits=0
 const outside=await listen(t,(q,r)=>{outsideHits++;r.end()})
 const port=await listen(t,(q,r)=>{
  if(q.url==="/"){r.writeHead(200,{"content-type":"text/html","x-frame-options":"DENY"});r.end(`<title> 首頁 </title><a href="/ok">a</a><a href="missing">b</a><a href="/go">c</a><a href="http://127.0.0.1:${outside}/x">d</a><img src="//example.invalid/i.png"><a href="#x">e</a><a href="mailto:a@b">f</a>`)}
  else if(q.url==="/ok")r.end("ok")
  else if(q.url==="/go"){r.writeHead(302,{location:"http://127.0.0.1:"+outside+"/y"});r.end()}
  else{r.writeHead(404);r.end()}
 })
 const out=await sys.checkWeb("http://127.0.0.1:"+port+"/")
 assert.equal(out.first.status,200);assert.equal(out.first.title,"首頁");assert.equal(out.first.headers["x-frame-options"],"DENY")
 assert.deepEqual(out.broken.map(b=>[new URL(b.url).pathname,b.status]),[["/missing",404]])
 assert.equal(out.external,3);assert.equal(outsideHits,0)
 assert.equal((await sys.checkWeb("http://127.0.0.1:"+port+"/",{maxPages:1})).truncated,true)
 for(const bad of ["http://example.com/","http://127.0.0.1.evil.test/","http://localhost@example.com/","file:///c:/x","http://192.168.0.1/","x"])assert.throws(()=>sys.localUrl(bad),Error,bad)
})

test("相依套件：列出不連網，查詢用假回應",async t=>{
 const f=fixture(t,{"package.json":JSON.stringify({dependencies:{"left-pad":"^1.0.0","@scope/x":"2.0.0",local:"file:../x","../evil":"1.0.0"}}),
  "node_modules/left-pad/package.json":'{"version":"1.1.0"}',"requirements.txt":"requests==2.0.0 # c\n-r other.txt\nflask>=2\n"})
 const listed=await sys.dependencies(f.root)
 assert.equal(listed.items.find(i=>i.name==="left-pad").version,"1.1.0")
 const urls=[],bodies=[]
 const fetch=async(url,options)=>{urls.push(url);if(options.body)bodies.push(JSON.parse(options.body))
  return {ok:true,json:async()=>url.includes("advisories")?{"left-pad":[{severity:"high",title:"壞"}]}:url.includes("pypi")?{info:{version:"9.0.0"},vulnerabilities:[{id:"PYSEC-1"}]}:{version:"3.0.0"}}}
 const up=await sys.checkDependencies(f.root,"updates",{fetch})
 assert.equal(up.results.find(r=>r.name==="left-pad").outdated,true)
 assert.ok(urls.includes("https://registry.npmjs.org/@scope%2Fx/latest"))
 assert.ok(urls.every(u=>/^https:\/\/(registry\.npmjs\.org|pypi\.org)\//.test(u))&&!urls.some(u=>u.includes("evil")||u.includes("local")))
 assert.ok(up.unchecked.some(u=>u.startsWith("local")))
 const audit=await sys.checkDependencies(f.root,"audit",{fetch})
 assert.deepEqual(bodies[0],{"left-pad":["1.1.0"],"@scope/x":["2.0.0"]})
 assert.equal(audit.results.find(r=>r.name==="left-pad").issues.length,1);assert.equal(audit.results.find(r=>r.name==="requests").issues.length,1)
 assert.ok(audit.unchecked.some(u=>u.startsWith("flask")))
})

test("環境檢查與連接埠（本機唯讀）",async t=>{
 const f=fixture(t)
 const env=await sys.environment(f.root)
 assert.ok(env.items.find(i=>i.name==="Node.js").version.startsWith("v"))
 assert.ok(env.items.find(i=>i.name==="npm").version)
 const port=await listen(t,()=>{})
 assert.ok((await sys.ports()).ports.some(p=>p.port===port&&p.pid===process.pid&&/node/i.test(p.name)))
})
