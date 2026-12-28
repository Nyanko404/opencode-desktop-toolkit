/** 命名快照：建立、比較、還原、刪除。存放在專案外，每份都有標記檔。 */
import {lstat,mkdir,readFile,writeFile,readdir,rename,rm,rmdir,realpath,unlink} from "node:fs/promises"
import {existsSync} from "node:fs"
import {join,dirname,sep} from "node:path"
import {homedir} from "node:os"
import {randomBytes} from "node:crypto"
import {Fail,walk,safeTarget,sha256,sha256File} from "./common.js"

export const LIMITS={file:20*1024*1024,total:500*1024*1024}
const MARKER="opencode-project-tools-snapshot"
const MANIFEST="snapshot.json"
const ID=/^\d{14}-[0-9a-f]{8}$/
export const storeDir=()=>join(process.env.LOCALAPPDATA||join(homedir(),".local","share"),"OpenCode-Snapshots")
const projectDir=(store,root)=>join(store,sha256(root.toLowerCase()).slice(0,16))
const mb=n=>(n/1048576).toFixed(1)+" MB"

const tooLarge=limit=>"超過單檔 "+(limit/1048576>=1?Math.round(limit/1048576)+" MB":limit+" B")
// 建立快照時或現在被略過的位置。大檔之下的路徑也算（原本的資料夾可能被換成大檔）。
const under=(rel,list)=>list.find(s=>{const a=s.rel.toLowerCase(),b=rel.toLowerCase();return b===a||((s.isDir||s.large)&&b.startsWith(a+"/"))})

/** 目前專案的檔案與雜湊。大檔略過不讀取；納入的總量超過上限就拒絕。 */
export async function scan(root,{signal,progress=()=>{},limits=LIMITS}={}){
 const files=new Map(),dirs=[],skipped=[]
 let total=0
 for await(const f of walk(root,{signal,onSkip:(rel,reason,isDir)=>skipped.push({rel,reason,isDir}),onDir:rel=>dirs.push(rel)})){
  if(f.size>limits.file){skipped.push({rel:f.rel,reason:tooLarge(limits.file),isDir:false,large:true,size:f.size});continue}
  total+=f.size
  if(total>limits.total)throw new Fail("納入快照的檔案總量超過 "+mb(limits.total)+" 上限，無法建立快照。")
  files.set(f.rel,{size:f.size,full:f.full})
  progress({label:"列出檔案",done:files.size})
 }
 let done=0
 for(const [,f] of files){
  f.sha256=await sha256File(f.full,signal)
  progress({label:"計算雜湊",done:++done,total:files.size})
 }
 return {files,dirs,skipped,bytes:total}
}

export async function create(store,root,name,{signal,progress=()=>{},limits=LIMITS,auto=false}={}){
 name=String(name||"").trim().slice(0,80)
 if(!name)throw new Fail("請輸入快照名稱。")
 if((store.toLowerCase()+sep).startsWith(root.toLowerCase()+sep))throw new Fail("快照存放位置在專案資料夾內，無法建立。")
 const current=await scan(root,{signal,progress,limits})
 const stamp=new Date().toISOString().replace(/\D/g,"").slice(0,14),id=stamp+"-"+randomBytes(4).toString("hex")
 const home=projectDir(store,root),temp=join(home,id+".partial")
 await mkdir(join(temp,"files"),{recursive:true})
 try{
  const files=[]
  for(const [rel,f] of current.files){
   signal?.throwIfAborted()
   const data=await readFile(await safeTarget(root,rel))
   if(sha256(data)!==f.sha256)throw new Fail("建立快照期間檔案有變動："+rel)
   const to=join(temp,"files",rel)
   await mkdir(dirname(to),{recursive:true});await writeFile(to,data)
   if(await sha256File(to)!==f.sha256)throw new Fail("快照寫入後雜湊不符："+rel)
   files.push({path:rel,size:data.length,sha256:f.sha256})
   progress({label:"複製檔案",done:files.length,total:current.files.size})
  }
  const manifest={marker:MARKER,version:1,id,name,auto,created:Date.now(),root,bytes:current.bytes,files,dirs:current.dirs,skipped:current.skipped}
  await writeFile(join(temp,MANIFEST),JSON.stringify(manifest))
  await rename(temp,join(home,id))
  return manifest
 }catch(error){
  await rm(temp,{recursive:true,force:true})
  throw error
 }
}

async function open(store,root,id){
 if(!ID.test(String(id)))throw new Fail("快照代號不合法。")
 const dir=join(projectDir(store,root),id)
 let manifest
 try{
  if((await lstat(dir)).isSymbolicLink())throw 0
  if((await realpath(dir)).toLowerCase()!==join(await realpath(dirname(dir)),id).toLowerCase())throw 0
  manifest=JSON.parse(await readFile(join(dir,MANIFEST),"utf8"))
 }catch{throw new Fail("找不到這份快照，或它不是本外掛建立的。")}
 if(manifest.marker!==MARKER||manifest.id!==id)throw new Fail("缺少本外掛的標記檔，拒絕處理。")
 return {dir,manifest}
}

export async function list(store,root){
 const snapshots=[]
 let allBytes=0
 for(const project of await readdir(store).catch(()=>[])){
  for(const id of await readdir(join(store,project)).catch(()=>[])){
   if(!ID.test(id))continue
   try{
    const m=JSON.parse(await readFile(join(store,project,id,MANIFEST),"utf8"))
    if(m.marker!==MARKER)continue
    allBytes+=m.bytes
    if(join(store,project)===projectDir(store,root))snapshots.push({id,name:m.name,auto:m.auto,created:m.created,files:m.files.length,bytes:m.bytes,skipped:m.skipped.length,large:m.skipped.filter(s=>s.large).length})
   }catch{}
  }
 }
 snapshots.sort((a,b)=>b.created-a.created||b.id.localeCompare(a.id))
 return {snapshots,projectBytes:snapshots.reduce((n,s)=>n+s.bytes,0),allBytes,store}
}

export async function remove(store,root,id){
 const {dir}=await open(store,root,id)
 await rm(dir,{recursive:true})
 return {ok:true}
}

function diff(manifest,current){
 const saved=new Map(manifest.files.map(f=>[f.path,f]))
 // 建立快照時被略過的位置，現在出現的檔案不能當成「新增」而刪掉。
 const changes=[],blocked=[]
 for(const [path,f] of saved){
  const now=current.files.get(path)
  if(!now){
   const skip=under(path,current.skipped)
   if(skip)blocked.push({path,reason:skip.reason})
   else changes.push({path,kind:"deleted",saved:f.sha256,now:null})
  }else if(now.sha256!==f.sha256)changes.push({path,kind:"modified",saved:f.sha256,now:now.sha256})
 }
 for(const [path,f] of current.files)if(!saved.has(path)&&!under(path,manifest.skipped))changes.push({path,kind:"added",saved:null,now:f.sha256})
 changes.sort((a,b)=>a.path.localeCompare(b.path));blocked.sort((a,b)=>a.path.localeCompare(b.path))
 return {changes,blocked,token:sha256(JSON.stringify([manifest.id,changes,blocked]))}
}

export async function compare(store,root,id,options={}){
 const {manifest}=await open(store,root,id)
 const current=await scan(root,options)
 const result=diff(manifest,current)
 return {id,name:manifest.name,...result,skipped:current.skipped}
}

/** 移除因刪檔而變空、且快照裡沒有的上層資料夾。 */
async function prune(root,rel,keep){
 const parts=rel.split("/").slice(0,-1)
 while(parts.length&&!keep.has(parts.join("/").toLowerCase())){
  try{await rmdir(await safeTarget(root,parts.join("/")))}catch{return}
  parts.pop()
 }
}
async function hashAt(root,rel){
 const target=await safeTarget(root,rel)
 try{
  const info=await lstat(target)
  return info.isFile()?await sha256File(target):"dir"
 }catch(error){if(error.code==="ENOENT"||error.code==="ENOTDIR")return null;throw error}
}
async function put(root,rel,source,expected){
 const target=await safeTarget(root,rel)
 await mkdir(dirname(target),{recursive:true})
 const temp=target+".ptools-"+randomBytes(4).toString("hex")
 try{
  await writeFile(temp,await readFile(source),{flag:"wx"})
  await rename(temp,target)
 }finally{if(existsSync(temp))await unlink(temp)}
 if(await sha256File(target)!==expected)throw new Fail("寫入後雜湊不符："+rel)
}

/**
 * 還原整份或單一檔案。token 來自 compare，代表使用者確認時看到的狀態。
 * fail(change,index)、beforeBackup() 僅供測試模擬中途失敗與變動。
 */
export async function restore(store,root,id,{token,path,signal,progress=()=>{},limits=LIMITS,fail,beforeBackup}={}){
 const {dir,manifest}=await open(store,root,id)
 const current=await scan(root,{signal,progress,limits})
 const state=diff(manifest,current)
 if(state.token!==token)throw new Fail("確認之後檔案又有變動，請重新比較後再還原。")
 const changes=path?state.changes.filter(c=>c.path===path):state.changes
 const blocked=path?state.blocked.filter(c=>c.path===path):state.blocked
 if(blocked.length){
  const listed=blocked.slice(0,5).map(b=>b.path+"（"+b.reason+"）").join("、")+(blocked.length>5?" 等 "+blocked.length+" 個":"")
  throw new Fail(path?"無法還原這個檔案："+listed+"。它目前被略過、沒有辦法備份，所以不會動它。"
   :"無法全部還原，下列檔案目前被略過、沒有辦法備份："+listed+"。沒有修改任何檔案；其他檔案仍可用「還原此檔」逐一還原。")
 }
 if(!changes.length)throw new Fail("沒有需要還原的變更。")
 for(const c of changes){
  await safeTarget(root,c.path)
  if(c.saved&&await sha256File(join(dir,"files",c.path))!==c.saved)throw new Fail("快照內容已損毀，拒絕還原："+c.path)
 }
 await beforeBackup?.()
 const backup=await create(store,root,"還原前自動備份（"+manifest.name+"）",{signal,progress,limits,auto:true})
 const backupFiles=new Map(backup.files.map(f=>[f.path,f.sha256]))
 const backupDir=join(projectDir(store,root),backup.id,"files")
 // 要變更的每個檔案都必須完整在備份裡（或確定目前不存在），否則一個都不動。
 for(const c of changes){
  const skip=under(c.path,backup.skipped)
  if(skip||(backupFiles.get(c.path)??null)!==c.now)throw new Fail("沒有完整備份"+(skip?"（"+skip.reason+"）":"（備份期間檔案有變動）")+"，沒有修改任何檔案："+c.path)
 }
 const keep=new Set(manifest.dirs.map(d=>d.toLowerCase())),oldDirs=new Set(current.dirs.map(d=>d.toLowerCase()))
 // 先刪後寫，處理檔案與資料夾互換、只改大小寫的情況。
 const ordered=[...changes.filter(c=>!c.saved),...changes.filter(c=>c.saved)]
 const applied=[]
 try{
  for(const [index,c] of ordered.entries()){
   signal?.throwIfAborted()
   await fail?.(c,index)
   let now=await hashAt(root,c.path)
   // 該放檔案的位置是空資料夾時先移除（非空會失敗並中止）。
   if(now==="dir"&&c.now===null){await rmdir(await safeTarget(root,c.path));now=null}
   // 只改大小寫時，舊名稱已在刪除階段移除。
   if(now!==c.now)throw new Fail("套用期間檔案又有變動："+c.path)
   applied.push(c)
   if(c.saved)await put(root,c.path,join(dir,"files",c.path),c.saved)
   else{await unlink(await safeTarget(root,c.path));await prune(root,c.path,keep)}
   progress({label:"還原檔案",done:index+1,total:ordered.length})
  }
 }catch(error){
  const failed=[]
  for(const c of applied.reverse()){
   try{
    const now=await hashAt(root,c.path)
    if(now===c.now)continue
    if(now!==null&&now!==c.saved)throw new Fail("內容已被其他程式修改")
    if(c.now)await put(root,c.path,join(backupDir,c.path),c.now)
    else if(now!==null){await unlink(await safeTarget(root,c.path));await prune(root,c.path,oldDirs)}
   }catch(e){failed.push(c.path+"（"+e.message+"）")}
  }
  const why=signal?.aborted?"已取消":error.message
  throw new Fail("還原失敗："+why+"。"+(failed.length?"下列檔案無法復原，請從快照「"+backup.name+"」取回："+failed.join("、"):"已復原成還原前的狀態。"))
 }
 return {ok:true,restored:changes.length,backup:backup.id}
}
