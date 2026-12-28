/** 每個工作階段最新回合的快取。訊息尾端列與面板共用，資料一律來自伺服器端。 */
export type FileChange={path:string,additions:number|null,deletions:number|null,status:string|null}
export type CheckRun={exit:number|null,output:string,command:string}
export type Verification=CheckRun&{kind:"test"|"typecheck"|"lint"|"build",state:"pass"|"fail"|"unknown",segment:string,history:CheckRun[]}
export type Turn={userMessageId:string|null,messageIds:string[],finalMessageId:string,agent:string|null,completed:boolean,planText:string,files:FileChange[],checks:Verification[],urls:string[]}
export type Command={command:string,exit:number|null,state:"pass"|"fail"|"unknown"}
export type Digest={messageIds:string[],finalMessageId:string,agent:string|null,completed:boolean,ms:number|null,tools:{read:number,search:number,web:number,other:number},fileCount:number,files:FileChange[],commandCount:number,failed:number,commands:Command[],checks:Overview["checks"]}
export type TurnState={phase:"busy"|"loading"|"ready"|"error",turn:Turn|null,error:string}
export type Overview={files:FileChange[],urls:string[],checks:{kind:Verification["kind"],state:Verification["state"]}[]}
const NONE:Overview={files:[],urls:[],checks:[]}
type Total={data:Overview,at:number,loading:boolean}
type Entry={messages:number,stamp:string,loading:boolean,ready:boolean,turn:Turn|null,error:string,gen:number,retries:number}

export function createTurns(env:{Server:ServerService,Sessions:SessionsService,redraw:()=>void}){
 const {Server,Sessions,redraw}=env
 const entries=new Map<string,Entry>()
 // 整個工作階段的概覽；執行中每 6 秒更新一次。
 const totals=new Map<string,Total>()
 // 每則回覆的重點，用訊息 id 找；對話又開始執行時先沿用。
 const digests=new Map<string,Map<string,Digest>>()
 const keep=(s:Session,out:any)=>{if(Array.isArray(out.digests))digests.set(s.serverId+"|"+s.id,new Map(out.digests.flatMap((d:Digest)=>d.messageIds.map(id=>[id,d] as const))))}
 function session(id:string){const routed=Sessions.Routed();return routed?.id===id?routed:Sessions.Get(id)}
 const working=(s:Session)=>s.busy||(!!s.status&&s.status!=="idle"&&s.status!=="error")

 async function load(s:Session,entry:Entry){
  const gen=++entry.gen
  try{
   const r=await Server.RpcAsync("agent-parity","turnLatest",{sessionID:s.id},{server:s.serverId,directory:s.directory,timeout:20})
   const out=r.ok?(r.json?.output??r.json?.data??r.json):undefined
   if(gen!==entry.gen)return
   if(!out)throw Error("伺服器端外掛沒有回應。請確認代理工具箱的伺服器端已啟用。")
   if(!out.ok)throw Error(out.reason||"無法讀取回合資料。")
   entry.error=""
   totals.set(s.serverId+"|"+s.id,{data:out.overview||NONE,at:Date.now(),loading:false})
   // 伺服器還認為在執行中時不採用；回合剛結束時狀態可能晚一步，延後再讀幾次。
   if(out.busy){
    entry.turn=null;entry.ready=false
    if(entry.retries++<5){task.delay(1,()=>{if(gen===entry.gen)task.spawn(()=>load(s,entry))});return}
   }else{entry.turn=out.turn;entry.ready=true;keep(s,out)}
  }catch(e){
   if(gen!==entry.gen)return
   entry.turn=null;entry.ready=false;entry.error=e instanceof Error?e.message:String(e)
  }
  entry.loading=false
  redraw()
 }
 /** 可在 render 中呼叫：需要時排入讀取，回傳目前可用的資料。 */
 function get(sessionId:string):TurnState{
  const s=session(sessionId)
  if(!s)return {phase:"loading",turn:null,error:""}
  if(working(s))return {phase:"busy",turn:null,error:""}
  const key=s.serverId+"|"+s.id,stamp=s.messagesVersion+"|"+s.version
  let entry=entries.get(key)
  if(!entry){entry={messages:-1,stamp:"",loading:false,ready:false,turn:null,error:"",gen:0,retries:0};entries.set(key,entry)}
  if(entry.stamp!==stamp){
   // 訊息變了，舊資料不可再顯示；只有其他欄位變動時先沿用。
   if(entry.messages!==s.messagesVersion){entry.turn=null;entry.ready=false;entry.error=""}
   entry.messages=s.messagesVersion;entry.stamp=stamp;entry.loading=true;entry.retries=0
   const current=entry
   task.defer(()=>task.spawn(()=>load(s,current)))
  }
  return {phase:entry.ready?"ready":entry.error&&!entry.loading?"error":"loading",turn:entry.turn,error:entry.error}
 }
 async function refresh(s:Session,total:Total){
  try{
   const r=await Server.RpcAsync("agent-parity","turnLatest",{sessionID:s.id},{server:s.serverId,directory:s.directory,timeout:20})
   const out=r.ok?(r.json?.output??r.json?.data??r.json):undefined
   if(out?.ok)total.data=out.overview||NONE
  }catch{/* 讀不到就沿用上一次的清單，下一輪再試。 */}
  total.at=Date.now();total.loading=false
  redraw()
  task.delay(6,redraw)
 }
 /** 可在 render 中呼叫：這個工作階段到目前為止的概覽。 */
 function overview(sessionId:string):Overview{
  const s=session(sessionId)
  if(!s)return NONE
  const key=s.serverId+"|"+s.id
  let total=totals.get(key)
  if(!working(s)){get(sessionId);return total?.data||NONE}
  if(!total){total={data:NONE,at:0,loading:false};totals.set(key,total)}
  if(!total.loading&&Date.now()-total.at>=5500){
   total.loading=true
   const current=total
   task.defer(()=>task.spawn(()=>refresh(s,current)))
  }
  return total.data
 }
 function digest(sessionId:string,messageId:string){const s=session(sessionId);return s&&digests.get(s.serverId+"|"+s.id)?.get(messageId)}
 function invalidate(sessionId:string){
  const s=session(sessionId)
  if(s){entries.delete(s.serverId+"|"+s.id);redraw()}
 }
 Sessions.Changed.Connect(s=>{if(entries.has(s.serverId+"|"+s.id))redraw()})
 return {get,overview,digest,invalidate,session}
}
export type Turns=ReturnType<typeof createTurns>
