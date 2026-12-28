// app 端：整個程序只執行一份，負責到點送出與計時提示。沒有待辦時不掛任何計時器。
import plugin from "@opencode/plugin"
import {decide,isMmd} from "./core"
import type {Later,Timer} from "./core"

export default plugin.defineApp((ctx)=>{
 const Store=ctx.GetService("Store"),Server=ctx.GetService("Server"),P=ctx.GetService("Process")
 const Toast=ctx.GetService("Toast"),Notes=ctx.GetService("Notifications")
 const later=Store.Value<Later[]>("later",[]),timer=Store.Value<Timer|null>("timer",null)
 let handle:number|null=null,lastCheck=0,running=false,again=false,disposed=false

 const patch=(id:string,change:Partial<Later>)=>later.Set(later.Get().map(x=>x.id===id?{...x,...change}:x))
 function tell(title:string,body:string,sessionId?:string){
  Toast.Info(title,body)
  Notes.Notify({title,body,sessionId})
 }
 async function send(id:string){
  const item=later.Get().find(x=>x.id===id)
  if(!item||item.status!=="wait")return
  // 先記下「傳送中」再送：連點、重啟都不會送第二次。
  patch(id,{status:"sending",now:false,note:""})
  const fail=(note:string)=>{patch(id,{status:"failed",note});tell("稍後送出失敗",item.title+"："+note,item.sessionId)}
  try{
   const path="/api/session/"+Server.EncodeUri(item.sessionId),options={server:item.server,timeout:15}
   const found=await Server.RequestAsync("GET",path,undefined,options)
   if(!found.ok)return fail(found.status===404?"對話已刪除":"無法讀取對話（"+found.status+"）")
   // delivery=queue 由原生訊息佇列等對話閒置；固定的訊息 id 讓重送不會重複。不帶代理與模型，沿用對話目前設定。
   const sent=await Server.RequestAsync("POST",path+"/prompt",{id:item.id,text:item.text,delivery:"queue"},options)
   if(!sent.ok)return fail("伺服器拒絕（"+sent.status+"）")
   patch(id,{status:"sent",note:"已交給原生佇列"})
   tell("已送出排定訊息",item.title,item.sessionId)
  }catch(e){fail("傳送中斷，可能已送出，請先到對話確認")}
 }
 async function mmdRunning():Promise<boolean|null>{
  try{
   const r=await P.RunAsync({program:"tasklist",args:["/FO","CSV","/NH"],timeout:10,encoding:"utf8"})
   return r.ok?isMmd(r.stdout):null
  }catch{return null}
 }
 function timerDue(){
  const t=timer.Get()
  if(!t||t.done||Date.now()<t.end)return
  timer.Set({...t,done:true})
  const title=t.phase==="work"?"專注時間結束":"休息時間結束"
  Toast.Info(title)
  Notes.Notify({id:"handy-tools.timer",title,body:t.phase==="work"?"休息一下。":"可以開始下一輪。"})
 }
 async function tick(startup=false){
  if(disposed)return
  if(running){again=true;return}
  running=true
  try{
   do{
    again=false
    timerDue()
    const waiting=later.Get().filter(x=>x.status==="wait")
    let mmd:boolean|null=null
    if(waiting.some(x=>x.cond==="mmd"&&!x.now)&&Date.now()-lastCheck>=30000){lastCheck=Date.now();mmd=await mmdRunning()}
    for(const item of later.Get()){
     const what=decide(item,Date.now(),mmd,startup)
     if(what==="seen")patch(item.id,{seen:true})
     else if(what==="miss"){patch(item.id,{status:"missed",note:"OpenCode 未執行或電腦休眠時錯過，未自動補送"});tell("排定訊息已錯過",item.title,item.sessionId)}
     else if(what==="send")await send(item.id)
    }
    startup=false
   }while(again)
  }finally{running=false;plan()}
 }
 function plan(){
  if(handle!==null){clearTimeout(handle);handle=null}
  if(disposed)return
  const now=Date.now(),delays:number[]=[]
  for(const x of later.Get()){
   if(x.status!=="wait")continue
   delays.push(x.now?0:x.cond==="time"?(x.due||0)-now:lastCheck+30000-now)
  }
  const t=timer.Get()
  if(t&&!t.done)delays.push(t.end-now)
  // 最長 30 秒醒一次，讓休眠後能及時發現錯過。
  if(delays.length)handle=setTimeout(()=>{handle=null;tick()},Math.max(0,Math.min(30000,...delays)))
 }
 // 上次在傳送途中結束：不能確定有沒有送到，交給使用者決定。
 for(const x of later.Get())if(x.status==="sending")patch(x.id,{status:"failed",note:"傳送中斷，可能已送出，請先到對話確認"})
 later.Changed.Connect(()=>{if(!running)tick();else again=true})
 timer.Changed.Connect(()=>{if(!running)plan()})
 ctx.Disposing.Connect(()=>{disposed=true;if(handle!==null)clearTimeout(handle)})
 tick(true)
})
