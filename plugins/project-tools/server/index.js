/** 專案工具伺服器端：所有工作都由使用者觸發，同時只跑一項，可取消、有逾時。 */
import {Fail,assertRoot} from "./common.js"
import * as snap from "./snapshot.js"
import * as scan from "./scan.js"
import * as sys from "./system.js"

const HEAVY=new Set(["snapshotCreate","snapshotCompare","snapshotRestore","todos","secrets","space","duplicates"])
const MINUTE=60000
// 同一個引擎內的所有專案共用一個工作位置。
const shared=globalThis[Symbol.for("project-tools.job")]??={job:null}

export const kinds=(overrides={})=>{
 const store=()=>overrides.store||snap.storeDir()
 return {
  snapshotList:(root)=>snap.list(store(),root),
  snapshotCreate:(root,a,o)=>snap.create(store(),root,a.name,o).then(m=>({ok:true,id:m.id,files:m.files.length,skipped:m.skipped})),
  snapshotCompare:(root,a,o)=>snap.compare(store(),root,a.id,o),
  snapshotRestore:(root,a,o)=>snap.restore(store(),root,a.id,{...o,token:a.token,path:a.path}),
  snapshotDelete:(root,a)=>snap.remove(store(),root,a.id),
  scripts:root=>sys.scripts(root),
  prepareRun:(root,a)=>sys.prepare(root,a),
  killRun:(root,a)=>sys.killRun(root,a.token),
  ports:(root,a,o)=>sys.ports(o.signal),
  todos:(root,a,o)=>scan.todos(root,o),
  secrets:(root,a,o)=>scan.secrets(root,o),
  space:(root,a,o)=>scan.space(root,o),
  dependencies:root=>sys.dependencies(root),
  dependenciesUpdates:(root,a,o)=>sys.checkDependencies(root,"updates",{...o,fetch:overrides.fetch}),
  dependenciesAudit:(root,a,o)=>sys.checkDependencies(root,"audit",{...o,fetch:overrides.fetch}),
  environment:(root,a,o)=>sys.environment(root,o.signal),
  health:(root,a,o)=>scan.health(root,o),
  duplicates:(root,a,o)=>scan.duplicates(root,o),
  web:(root,a,o)=>sys.checkWeb(a.url,o),
 }
}

export function createJobs(directory,{mmd=sys.mmdRunning,idle=20000,overrides}={}){
 const table=kinds(overrides),done=new Map()
 function finish(job,result,error){
  job.result=result;job.error=error;job.done=true
  clearInterval(job.watch);clearTimeout(job.limit)
  if(shared.job===job)shared.job=null
  done.set(job.id,job)
  for(const key of [...done.keys()].slice(0,-5))done.delete(key)
  job.wake()
 }
 return {
  async start({kind,args={},confirmed}){
   // 停止腳本不能被其他工作擋住。
   if(kind==="killRun"){
    try{return {ok:true,result:await table.killRun(null,args)}}catch(error){return {ok:false,reason:error.message}}
   }
   if(!Object.hasOwn(table,kind))return {ok:false,reason:"不支援的工作。"}
   if(shared.job)return {ok:false,reason:"另一項工作正在進行，請等它完成或取消。",busy:true}
   const controller=new AbortController()
   const job={id:crypto.randomUUID(),progress:{label:"準備中",done:0},done:false,seen:Date.now(),controller}
   job.finished=new Promise(resolve=>{job.wake=resolve})
   shared.job=job
   try{
    if(HEAVY.has(kind)&&!confirmed){
     const running=await mmd()
     if(running.length){shared.job=null;return {ok:false,mmd:running}}
    }
   }catch{}
   // 畫面不再詢問進度（視窗關閉、外掛重新載入）就取消。
   job.watch=setInterval(()=>{if(Date.now()-job.seen>idle)controller.abort(new Fail("畫面已關閉，工作取消。"))},Math.min(idle,2000))
   job.limit=setTimeout(()=>controller.abort(new Fail("超過時間上限，已停止。")),(/^snapshot/.test(kind)?15:5)*MINUTE)
   job.run=(async()=>{
    try{
     const root=await assertRoot(directory)
     const result=await table[kind](root,args,{signal:controller.signal,progress:p=>{job.progress=p}})
     finish(job,result)
    }catch(error){
     const reason=controller.signal.aborted&&!(error instanceof Fail)?controller.signal.reason?.message||"已取消。":error instanceof Fail?error.message:"執行失敗："+error.message
     finish(job,undefined,reason)
    }
   })()
   return {ok:true,id:job.id}
  },
  async status({id},wait=600){
   const job=shared.job?.id===id?shared.job:done.get(id)
   if(!job)return {ok:false,reason:"找不到這項工作。"}
   job.seen=Date.now()
   if(!job.done){
    let timer
    await Promise.race([job.finished,new Promise(r=>{timer=setTimeout(r,wait)})])
    clearTimeout(timer)
   }
   return job.done?{ok:true,done:true,result:job.result,error:job.error}:{ok:true,done:false,progress:job.progress}
  },
  cancel({id}){
   if(shared.job?.id===id)shared.job.controller.abort(new Fail("已取消。"))
   return {ok:true}
  },
  async dispose(){const job=shared.job;if(job){job.controller.abort(new Fail("外掛停用。"));await job.run}},
 }
}

const object=(properties,required)=>({type:"object",properties,required,additionalProperties:false})
const id={type:"string",maxLength:80},output={type:"object",additionalProperties:true}
export const rpc={id:"project-tools",events:{},methods:{
 start:{input:object({kind:id,args:{type:"object",additionalProperties:true},confirmed:{type:"boolean"}},["kind"]),output},
 status:{input:object({id},["id"]),output},
 cancel:{input:object({id},["id"]),output},
}}

export default {
 id:"project-tools",
 async setup(ctx){
  const jobs=createJobs(ctx.location.directory)
  // 引擎不接受值為 undefined 的欄位，回傳前轉成純 JSON。
  const plain=method=>async input=>JSON.parse(JSON.stringify(await jobs[method](input)))
  const registration=await ctx.rpc.register(rpc,{start:plain("start"),status:plain("status"),cancel:plain("cancel")})
  return async()=>{await jobs.dispose();await registration.dispose()}
 }
}
