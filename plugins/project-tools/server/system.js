/** 本機系統相關：MMD、連接埠、環境版本、腳本、相依套件、本機網頁檢查。 */
import {readFile,readdir} from "node:fs/promises"
import {existsSync} from "node:fs"
import {join,dirname} from "node:path"
import {fileURLToPath} from "node:url"
import {randomUUID} from "node:crypto"
import http from "node:http"
import https from "node:https"
import {Fail,which,exec} from "./common.js"

const system32=name=>join(process.env.SystemRoot||"C:\\Windows","System32",name)

export async function processNames(signal){
 const r=await exec(system32("tasklist.exe"),["/fo","csv","/nh"],{signal})
 if(!r.ok)throw new Fail("無法讀取程序清單。")
 return r.stdout.split(/\r?\n/).map(l=>/^"([^"]*)","(\d+)"/.exec(l)).filter(Boolean).map(m=>({name:m[1],pid:Number(m[2])}))
}
/** 只看程序名稱。 */
export async function mmdRunning(signal){
 return [...new Set((await processNames(signal)).map(p=>p.name).filter(n=>/^(mikumikudance|mmd)/i.test(n)))]
}

export function parseNetstat(text){
 const rows=[]
 for(const line of text.split(/\r?\n/)){
  const m=/^\s*TCP\s+(\S+):(\d+)\s+(?:0\.0\.0\.0|\[::\]):0\s+\S+\s+(\d+)/.exec(line)
  if(m)rows.push({address:m[1],port:Number(m[2]),pid:Number(m[3])})
 }
 return rows
}
export async function ports(signal){
 const netstat=system32("netstat.exe"),rows=[]
 for(const proto of ["TCP","TCPv6"]){
  const r=await exec(netstat,["-ano","-p",proto],{signal})
  if(!r.ok)throw new Fail("無法讀取連接埠。")
  rows.push(...parseNetstat(r.stdout))
 }
 const names=new Map((await processNames(signal)).map(p=>[p.pid,p.name]))
 const seen=new Map()
 for(const row of rows){
  const key=row.port+"/"+row.pid
  if(!seen.has(key))seen.set(key,{port:row.port,pid:row.pid,name:names.get(row.pid)||"（不明）",addresses:[]})
  seen.get(key).addresses.push(row.address)
 }
 return {ports:[...seen.values()].sort((a,b)=>a.port-b.port)}
}

/** npm 以 node 執行 npm-cli.js，避免經過 npm.cmd 與 shell。 */
function tools(root){
 const node=which("node",root)
 const cli=node&&join(dirname(node),"node_modules","npm","bin","npm-cli.js")
 return {node,npm:cli&&existsSync(cli)?cli:null}
}
export async function environment(root,signal){
 const {node,npm}=tools(root)
 const probe=async(name,program,args)=>{
  if(!program)return {name,version:null}
  const r=await exec(program,args,{signal,timeout:10000})
  return {name,version:r.ok?(r.stdout.trim()||r.stderr.trim()).split(/\r?\n/).slice(0,4).join("；")||null:null}
 }
 const items=[]
 for(const spec of [["Node.js",node,["--version"]],["npm",npm&&node,[npm,"--version"]],["Python",which("python",root),["--version"]],
  ["Git",which("git",root),["--version"]],["GitHub CLI",which("gh",root),["--version"]],
  ["GPU 與驅動（NVIDIA）",which("nvidia-smi",root),["--query-gpu=name,driver_version","--format=csv,noheader"]]]){
  signal?.throwIfAborted()
  items.push(await probe(...spec))
 }
 return {items}
}

/** 可執行項目與確切指令。 */
export async function scripts(root){
 const {node,npm}=tools(root),items=[],notes=[]
 const add=(id,label,detail,program,args,missing)=>{
  const shown=[program,...args].map(a=>/\s/.test(a)?'"'+a+'"':a).join(" ")
  items.push({id,label,detail,program,args,command:program?shown:"",missing:program?"":missing})
 }
 try{
  const pkg=JSON.parse(await readFile(join(root,"package.json"),"utf8"))
  const all=pkg.scripts||{}
  for(const [name,text] of Object.entries(all)){
   if(name.startsWith("-")){notes.push("略過名稱以「-」開頭的腳本："+name);continue}
   // npm 會連同 pre／post 腳本一起執行，一併顯示。
   const detail=["pre"+name,name,"post"+name].filter(n=>Object.hasOwn(all,n)).map(n=>n===name?String(text):n+"："+all[n]).sort((a,b)=>Number(!a.startsWith("pre"+name))-Number(!b.startsWith("pre"+name))).join("\n")
   add("npm:"+name,"npm run "+name,detail,npm?node:null,npm?[npm,"run",name]:[],"找不到 Node.js 或 npm")
  }
 }catch(error){if(error.code!=="ENOENT")notes.push("package.json 無法解析。")}
 const python=which("python",root),powershell=system32("WindowsPowerShell\\v1.0\\powershell.exe")
 for(const entry of await readdir(root,{withFileTypes:true})){
  if(!entry.isFile())continue
  if(/^(main|app|manage|run)\.py$/i.test(entry.name))add("py:"+entry.name,"python "+entry.name,entry.name,python,["./"+entry.name],"找不到 Python")
  else if(/\.ps1$/i.test(entry.name))add("ps:"+entry.name,entry.name,entry.name,powershell,["-NoProfile","-File","./"+entry.name])
  else if(/\.(bat|cmd)$/i.test(entry.name))notes.push("不支援批次檔（需要經過 shell）："+entry.name)
 }
 return {items,notes}
}
/** 使用者按下執行時重新讀一次；與畫面上顯示的不同就拒絕。 */
export async function prepare(root,{id,command,detail}){
 const item=(await scripts(root)).items.find(i=>i.id===id)
 if(!item||item.command!==command||item.detail!==detail)throw new Fail("腳本內容已經變動，請重新整理後再確認。")
 if(!item.program)throw new Fail(item.missing)
 const {node}=tools(root)
 if(!node)throw new Fail("啟動器需要 Node.js，但找不到。")
 const token="ptools-run-"+randomUUID()
 return {token,program:node,args:[fileURLToPath(new URL("./run.js",import.meta.url)),token,item.program,...item.args],label:item.label}
}
/** 只停帶有本外掛辨識碼的啟動器及其子程序。 */
export async function killRun(root,token){
 if(!/^ptools-run-[0-9a-f-]{36}$/.test(String(token)))throw new Fail("辨識碼不合法。")
 const r=await exec(system32("WindowsPowerShell\\v1.0\\powershell.exe"),["-NoProfile","-NonInteractive","-Command",
  "Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | ForEach-Object { '{0} {1}' -f $_.ProcessId,$_.CommandLine }"],{timeout:20000})
 if(!r.ok)throw new Fail("無法查詢程序。")
 const pids=r.stdout.split(/\r?\n/).filter(l=>l.includes(token)&&l.includes("run.js")).map(l=>l.split(" ")[0])
 let killed=0
 for(const pid of pids)if((await exec(system32("taskkill.exe"),["/T","/F","/PID",pid])).ok)killed++
 return {killed}
}

const NAME=/^(@[a-z0-9~-][a-z0-9._~-]*\/)?[a-z0-9~-][a-z0-9._~-]*$/i
export async function dependencies(root){
 const items=[],notes=[]
 try{
  const pkg=JSON.parse(await readFile(join(root,"package.json"),"utf8"))
  for(const [group,list] of [["dependencies",pkg.dependencies],["devDependencies",pkg.devDependencies]])
   for(const [name,spec] of Object.entries(list||{})){
    const valid=NAME.test(name)
    let version=null
    if(valid)try{version=JSON.parse(await readFile(join(root,"node_modules",name,"package.json"),"utf8")).version}catch{}
    const registry=valid&&/^[\s\d^~<>=|.*xv-]*[\w.+-]*$/i.test(String(spec))&&!/[:/]/.test(String(spec))
    const exact=version||(/^\d+\.\d+\.\d+([-+][\w.-]+)?$/.test(spec)?spec:null)
    items.push({ecosystem:"npm",name,spec:String(spec),version:exact,group,registry})
   }
 }catch(error){if(error.code!=="ENOENT")notes.push("package.json 無法解析。")}
 try{
  for(const line of (await readFile(join(root,"requirements.txt"),"utf8")).split(/\r?\n/)){
   const text=line.split("#")[0].trim()
   if(!text||text.startsWith("-"))continue
   const m=/^([A-Za-z0-9][A-Za-z0-9._-]*)(\[[^\]]*\])?\s*(.*)$/.exec(text)
   if(!m||/[@:/]/.test(m[3])){notes.push("未解析的 requirements 行："+m?.[1]);continue}
   const exact=/^==\s*([\w.+!-]+)$/.exec(m[3])
   items.push({ecosystem:"PyPI",name:m[1],spec:m[3]||"（未指定）",version:exact?exact[1]:null,group:"requirements.txt",registry:true})
  }
 }catch(error){if(error.code!=="ENOENT")notes.push("requirements.txt 無法讀取。")}
 return {items,notes}
}
/** mode：updates 查最新版本；audit 查已知漏洞。只有使用者按下才呼叫。 */
export async function checkDependencies(root,mode,{signal,progress=()=>{},fetch=globalThis.fetch}={}){
 const {items}=await dependencies(root)
 const get=async(url,options={})=>{
  const r=await fetch(url,{...options,redirect:"error",signal:AbortSignal.any([AbortSignal.timeout(10000),...(signal?[signal]:[])])})
  if(!r.ok)throw Error("HTTP "+r.status)
  return r.json()
 }
 const results=[],unchecked=[]
 const list=items.filter(i=>i.registry&&(mode==="updates"||i.version))
 for(const i of items)if(!list.includes(i))unchecked.push(i.name+(i.registry?"（沒有確切版本）":"（非登錄站來源，不送出）"))
 let done=0
 if(mode==="audit"){
  const npm=list.filter(i=>i.ecosystem==="npm")
  if(npm.length)try{
   const body={}
   for(const i of npm)(body[i.name]??=[]).push(i.version)
   const found=await get("https://registry.npmjs.org/-/npm/v1/security/advisories/bulk",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)})
   for(const i of npm)results.push({name:i.name,version:i.version,issues:(found[i.name]||[]).map(a=>[a.severity,a.title,a.url].filter(Boolean).join("｜"))})
  }catch(error){signal?.throwIfAborted();unchecked.push("npm 安全性查詢失敗："+error.message)}
 }
 const queue=list.filter(i=>mode==="updates"||i.ecosystem==="PyPI")
 const one=async i=>{
  try{
   if(mode==="updates"){
    const latest=i.ecosystem==="npm"?(await get("https://registry.npmjs.org/"+i.name.replace("/","%2F")+"/latest")).version
     :(await get("https://pypi.org/pypi/"+encodeURIComponent(i.name)+"/json")).info.version
    results.push({name:i.name,version:i.version,spec:i.spec,latest,outdated:!!i.version&&i.version!==latest})
   }else{
    const data=await get("https://pypi.org/pypi/"+encodeURIComponent(i.name)+"/"+encodeURIComponent(i.version)+"/json")
    results.push({name:i.name,version:i.version,issues:(data.vulnerabilities||[]).map(v=>[v.id,v.summary].filter(Boolean).join("｜"))})
   }
  }catch(error){signal?.throwIfAborted();unchecked.push(i.name+"（"+error.message+"）")}
  progress({label:"查詢套件登錄站",done:++done,total:queue.length})
 }
 let next=0
 await Promise.all(Array.from({length:4},async()=>{while(next<queue.length){signal?.throwIfAborted();await one(queue[next++])}}))
 results.sort((a,b)=>a.name.localeCompare(b.name))
 return {mode,results,unchecked}
}

export function localUrl(text){
 let url
 try{url=new URL(String(text).trim())}catch{throw new Fail("網址格式不正確，例如 http://localhost:3000/")}
 if(!["http:","https:"].includes(url.protocol)||!["localhost","127.0.0.1"].includes(url.hostname)||url.username||url.password)
  throw new Fail("只允許 http(s)://localhost 或 127.0.0.1。")
 url.hash=""
 return url
}
// 用 node:http 直接連線：不套用代理伺服器，也不自動跟隨轉址。
function request(url,signal,timeout){
 return new Promise((done,fail)=>{
  const req=(url.protocol==="https:"?https:http).get(url,{signal:AbortSignal.any([AbortSignal.timeout(timeout),...(signal?[signal]:[])]),agent:false},res=>{
   const chunks=[]
   let size=0
   const finish=()=>done({status:res.statusCode,headers:res.headers,body:Buffer.concat(chunks).toString("utf8")})
   res.on("data",chunk=>{chunks.push(chunk);size+=chunk.length;if(size>1024*1024){finish();res.destroy()}})
   res.on("end",finish);res.on("error",fail)
  })
  req.on("error",fail)
 })
}
export async function checkWeb(address,{signal,progress=()=>{},maxPages=30,budget=20000}={}){
 const start=localUrl(address),queue=[{url:start.href,from:""}],seen=new Set([start.href]),broken=[],pages=[]
 const end=Date.now()+budget
 let external=0,first
 while(queue.length&&pages.length<maxPages&&Date.now()<end){
  signal?.throwIfAborted()
  const {url,from}=queue.shift()
  let res
  try{res=await request(new URL(url),signal,Math.max(1,Math.min(5000,end-Date.now())))}
  catch(error){signal?.throwIfAborted();broken.push({url,status:error.name==="AbortError"||error.name==="TimeoutError"?"逾時":error.code||error.message,from});pages.push(url);continue}
  pages.push(url)
  progress({label:"檢查頁面",done:pages.length,total:maxPages})
  const html=/html/i.test(res.headers["content-type"]||"")
  const follow=(link)=>{
   let next
   try{next=new URL(link,url)}catch{return}
   if(!/^https?:$/.test(next.protocol))return
   next.hash=""
   if(next.origin!==start.origin){external++;return}
   if(!seen.has(next.href)){seen.add(next.href);queue.push({url:next.href,from:url})}
  }
  if(!first){
   const headers={}
   for(const name of ["content-type","cache-control","content-security-policy","x-frame-options","x-content-type-options","server","location"])if(res.headers[name])headers[name]=String(res.headers[name]).slice(0,300)
   first={url,status:res.status,title:html?(/<title[^>]*>([^<]*)/i.exec(res.body)?.[1]||"").trim().slice(0,200):"",headers}
  }
  if(res.status>=300&&res.status<400&&res.headers.location)follow(res.headers.location)
  else if(res.status>=400)broken.push({url,status:res.status,from})
  else if(html)for(const m of res.body.matchAll(/\b(?:href|src)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)){
   const link=(m[1]??m[2]).replace(/&amp;/g,"&").trim()
   if(link&&!link.startsWith("#"))follow(link)
  }
 }
 return {first:first||null,checked:pages.length,broken,external,truncated:queue.length>0}
}
