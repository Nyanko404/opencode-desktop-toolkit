/** 唯讀掃描：待辦、金鑰、空間、重複檔案、健檢。 */
import {readFile,readdir,mkdtemp,rm} from "node:fs/promises"
import {existsSync} from "node:fs"
import {join} from "node:path"
import {tmpdir} from "node:os"
import {walk,isCredential,sha256File,which,exec} from "./common.js"

const TEXT_LIMIT=2*1024*1024
const MAX_HITS=2000
async function*textFiles(root,{signal,progress=()=>{},onSkip}){
 let done=0
 for await(const f of walk(root,{signal,onSkip})){
  progress({label:"掃描檔案",done:++done})
  if(f.size>TEXT_LIMIT)continue
  let data
  try{data=await readFile(f.full)}catch{continue}
  if(data.subarray(0,8000).includes(0))continue
  yield {...f,lines:data.toString("utf8").split(/\r?\n/)}
 }
}

export async function todos(root,options={}){
 const groups=[]
 let count=0,truncated=false
 for await(const f of textFiles(root,options)){
  const items=[]
  for(let i=0;i<f.lines.length&&!truncated;i++){
   const found=/\b(TODO|FIXME|HACK)\b/.exec(f.lines[i])
   if(!found)continue
   items.push({line:i+1,kind:found[1],text:f.lines[i].slice(found.index,found.index+160)})
   if(++count>=MAX_HITS)truncated=true
  }
  if(items.length)groups.push({path:f.rel,items})
  if(truncated)break
 }
 return {groups,count,truncated}
}

const SECRETS=[
 ["私密金鑰",/-----BEGIN [A-Z ]*PRIVATE KEY-----/],
 ["API 金鑰（sk-）",/\bsk-[A-Za-z0-9_-]{16,}/],
 ["GitHub token",/\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})/],
 ["GitLab token",/\bglpat-[A-Za-z0-9_-]{16,}/],
 ["AWS 存取金鑰",/\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/],
 ["Google API 金鑰",/\bAIza[0-9A-Za-z_-]{30,}/],
 ["Slack token",/\bxox[abprs]-[A-Za-z0-9-]{10,}/],
 ["JWT",/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/],
 ["網址內含密碼",/\b[a-z][a-z0-9+.-]*:\/\/[^\s/:@"']+:[^\s/@"']+@/i],
 ["密碼或 token 指定值",/(?:password|passwd|secret|token|api[_-]?key|access[_-]?key|密碼|金鑰)["']?\s*[:=]\s*["'][^"'\s$<{]{8,}["']/i],
]

/** 用暫存的空儲存庫判斷 .gitignore，不在專案裡建立任何東西。 */
async function ignored(root,paths,signal){
 const git=which("git",root)
 if(!git||!paths.length)return null
 const temp=await mkdtemp(join(tmpdir(),"ptools-ignore-"))
 try{
  if(!(await exec(git,["init","-q",temp],{signal})).ok)return null
  const r=await exec(git,["--git-dir="+join(temp,".git"),"--work-tree="+root,"-c","core.excludesFile=","-c","core.quotepath=false","-C",root,"check-ignore","--no-index","-z","--stdin"],{signal,input:paths.join("\0")+"\0"})
  if(!r.ok&&r.code!==1)return null
  return new Set(r.stdout.split("\0").filter(Boolean))
 }finally{await rm(temp,{recursive:true,force:true})}
}

/** 只回報檔案、行號、類型；不回傳任何內容。憑證檔只看檔名，不開啟。 */
export async function secrets(root,options={}){
 const hits=[],credential=[]
 let truncated=false
 const onSkip=(rel,reason,isDir)=>{if(!isDir&&isCredential(rel.split("/").pop()))credential.push(rel)}
 for await(const f of textFiles(root,{...options,onSkip})){
  for(let i=0;i<f.lines.length&&!truncated;i++){
   const found=SECRETS.find(([,p])=>p.test(f.lines[i]))
   if(found){hits.push({path:f.rel,line:i+1,type:found[0]});truncated=hits.length>=MAX_HITS}
  }
  if(truncated)break
 }
 const set=await ignored(root,credential,options.signal)
 return {hits,truncated,credentials:credential.map(path=>({path,ignored:set?set.has(path):null}))}
}

export async function space(root,{signal,progress=()=>{}}={}){
 const files=[],sizes=new Map()
 let total=0,count=0
 for await(const f of walk(root,{signal,all:true})){
  total+=f.size;progress({label:"統計大小",done:++count})
  files.push({path:f.rel,size:f.size})
  if(files.length>2000){files.sort((a,b)=>b.size-a.size);files.length=30}
  const parts=f.rel.split("/")
  for(let i=1;i<parts.length;i++){const d=parts.slice(0,i).join("/");sizes.set(d,(sizes.get(d)||0)+f.size)}
 }
 const top=list=>list.sort((a,b)=>b.size-a.size).slice(0,30)
 return {total,count,files:top(files),folders:top([...sizes].map(([path,size])=>({path,size})))}
}

export async function duplicates(root,{signal,progress=()=>{}}={}){
 const bySize=new Map()
 let listed=0
 for await(const f of walk(root,{signal})){
  progress({label:"列出檔案",done:++listed})
  if(!f.size)continue
  if(!bySize.has(f.size))bySize.set(f.size,[])
  bySize.get(f.size).push(f)
 }
 const candidates=[...bySize.values()].filter(g=>g.length>1),total=candidates.reduce((n,g)=>n+g.length,0)
 const groups=[]
 let done=0
 for(const same of candidates){
  const byHash=new Map()
  for(const f of same){
   signal?.throwIfAborted()
   let hash
   try{hash=await sha256File(f.full,signal)}catch(error){signal?.throwIfAborted();continue}
   progress({label:"比對內容",done:++done,total})
   if(!byHash.has(hash))byHash.set(hash,[])
   byHash.get(hash).push(f.rel)
  }
  for(const paths of byHash.values())if(paths.length>1)groups.push({size:same[0].size,paths})
 }
 groups.sort((a,b)=>b.size*(b.paths.length-1)-a.size*(a.paths.length-1))
 return {groups:groups.slice(0,200),total:groups.length,wasted:groups.reduce((n,g)=>n+g.size*(g.paths.length-1),0)}
}

export async function health(root,{signal}={}){
 const names=await readdir(root)
 const has=pattern=>names.some(n=>pattern.test(n))
 let pkg={}
 try{pkg=JSON.parse(await readFile(join(root,"package.json"),"utf8"))}catch{}
 const scripts=pkg.scripts||{},deps={...pkg.dependencies,...pkg.devDependencies}
 let pyproject=""
 try{pyproject=await readFile(join(root,"pyproject.toml"),"utf8")}catch{}
 let testFile=has(/^(tests?|__tests__|spec)$/i)
 if(!testFile){
  let seen=0
  for await(const f of walk(root,{signal})){
   if(/(^|\/)(test_[^/]+\.py|[^/]+_test\.(py|go)|[^/]+\.(test|spec)\.[cm]?[jt]sx?)$/i.test(f.rel)){testFile=true;break}
   if(++seen>5000)break
  }
 }
 const items=[
  ["readme","README",has(/^readme(\..*)?$/i),"新增 README，寫明用途、安裝與執行方式"],
  ["test","測試",testFile||(!!scripts.test&&!/no test specified/.test(scripts.test)),"建立測試，並提供一個執行測試的指令"],
  ["lint","Lint",has(/^(eslint\.config\..*|\.eslintrc.*|biome\.jsonc?|ruff\.toml|\.ruff\.toml|\.flake8)$/i)||!!scripts.lint||!!deps.eslint||/\[tool\.(ruff|flake8)/.test(pyproject),"設定 lint 工具並加入 lint 指令"],
  ["types","型別檢查",has(/^(tsconfig.*\.json|jsconfig\.json|mypy\.ini|pyrightconfig\.json)$/i)||!!scripts.typecheck||/\[tool\.(mypy|pyright)/.test(pyproject),"加入型別檢查（例如 tsc 或 mypy）"],
  ["gitignore",".gitignore",existsSync(join(root,".gitignore")),"新增 .gitignore，排除相依套件、建置輸出與 .env"],
  ["agents","AGENTS.md",existsSync(join(root,"AGENTS.md")),"新增 AGENTS.md，寫明專案慣例、測試指令與注意事項"],
 ].map(([id,title,ok,advice])=>({id,title,ok:!!ok,advice}))
 const missing=items.filter(i=>!i.ok)
 return {items,suggestion:missing.length?"請協助補齊這個專案缺少的項目（先說明做法，再動手）：\n"+missing.map(i=>"- "+i.advice).join("\n"):""}
}
