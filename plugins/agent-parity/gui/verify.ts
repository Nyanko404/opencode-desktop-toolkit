import {frame} from "./skin"
/** 改完自動驗證：「成果」面板裡的設定與狀態，以及訊息尾端的狀態列。判定一律來自伺服器端。 */
type State={status:"running"|"fixing"|"passed"|"failed"|"stopped"|"waiting",round:number,command:string,exit:number|null,output:string,reason:string,messageId:string}
type Candidate={id:string,command:string,detail:string,file:string,selected:boolean}
export type VerifyView={ok:boolean,enabled:boolean,rounds:number,stale:string[],candidates:Candidate[],state:State|null}
type Entry={stamp:string,data:VerifyView|null,loading:boolean,gen:number,open:boolean,output:boolean,error:string,picked:Set<string>|null}

export function verifyLabel(state:State|null,rounds=3):{text:string,color:string,active:boolean}|null{
 if(!state||state.status==="waiting")return null
 const round="（第 "+state.round+"／"+rounds+" 輪）"
 if(state.status==="running")return {text:"驗證中"+round,color:"text-weak",active:true}
 if(state.status==="fixing")return {text:"驗證中"+round+"：未通過，代理修正中",color:"status-warning",active:true}
 if(state.status==="passed")return {text:"驗證通過",color:"status-success",active:false}
 if(state.status==="failed")return {text:"驗證未通過（仍未通過）"+(state.reason?"："+state.reason:""),color:"status-danger",active:false}
 return {text:"驗證已停止"+(state.reason?"："+state.reason:""),color:"status-warning",active:false}
}

export function registerVerify(env:{ctx:WindowContext,ui:any,redraw:()=>void,changed:{Version():number},kit:any}){
 const {ctx,ui,redraw,changed,kit}=env
 const {heading,note,button,line}=kit
 const Server=ctx.GetService("Server"),Sessions=ctx.GetService("Sessions"),D=ctx.GetService("Dialog"),T=ctx.GetService("Toast")
 const entries=new Map<string,Entry>()
 const session=(id:string)=>{const routed=Sessions.Routed();return routed?.id===id?routed:Sessions.Get(id)}

 async function request(s:Session,entry:Entry,method:string,input:object){
  const gen=++entry.gen
  entry.loading=true
  try{
   const r=await Server.RpcAsync("agent-parity",method,input,{server:s.serverId,directory:s.directory,timeout:20})
   const out=r.ok?(r.json?.output??r.json?.data??r.json):undefined
   if(gen!==entry.gen)return
   if(out?.ok&&Array.isArray(out.candidates)){entry.data=out;entry.error=""}
   else if(out&&!out.ok)entry.error=out.reason||"操作失敗"
  }catch(e){
   if(gen!==entry.gen)return
   entry.error=e instanceof Error?e.message:String(e)
  }
  entry.loading=false
  if(entry.data?.state&&verifyLabel(entry.data.state)?.active)task.delay(1.5,()=>{if(gen===entry.gen)task.spawn(()=>request(s,entry,"verifyGet",{sessionID:s.id}))})
  redraw()
 }
 /** 可在 render 中呼叫：訊息有變動時重新讀取。 */
 function get(sessionId:string){
  const s=session(sessionId)
  if(!s)return null
  const key=s.serverId+"|"+s.id,stamp=s.messagesVersion+"|"+s.version+"|"+s.busy
  let entry=entries.get(key)
  if(!entry){entry={stamp:"",data:null,loading:false,gen:0,open:false,output:false,error:"",picked:null};entries.set(key,entry)}
  if(entry.stamp!==stamp){
   entry.stamp=stamp
   const current=entry
   task.defer(()=>task.spawn(()=>request(s,current,"verifyGet",{sessionID:s.id})))
  }
  return {s,entry}
 }
 Sessions.Changed.Connect(s=>{if(entries.has(s.serverId+"|"+s.id))redraw()})

 const stopButton=(v:View,s:Session,entry:Entry)=>button(v,"停止驗證",()=>request(s,entry,"verifyStop",{sessionID:s.id}),false,"neutral")

 async function enable(s:Session,entry:Entry,chosen:Candidate[]){
  const ok=await D.ConfirmAsync({title:"啟用自動驗證？",
   body:"回合改過檔後，代理工具箱會在這個資料夾直接執行下列指令，不再逐次詢問：\n"+s.directory+"\n\n"+chosen.map(c=>c.command+"\n"+c.detail).join("\n\n"),
   confirmLabel:"確認啟用",cancelLabel:"取消"})
  if(!ok)return
  await request(s,entry,"verifySave",{enabled:true,confirm:true,commands:chosen.map(c=>({command:c.command,detail:c.detail}))})
  if(entry.error)T.Error("未啟用",entry.error);else entry.picked=null
  redraw()
 }

 /** 「成果」面板裡的驗證區塊；讀不到時回傳空陣列。 */
 function section(v:View,sessionId:string):any[]{
  const found=get(sessionId)
  if(!found?.entry.data)return []
  const {s,entry}=found,data=entry.data!
  if(!data.candidates.length&&!data.enabled&&!data.state)return []
  const label=verifyLabel(data.state,data.rounds),state=data.state
  const picked=entry.picked??new Set(data.candidates.filter(c=>c.selected).map(c=>c.id))
  const chosen=data.candidates.filter(c=>picked.has(c.id))
  return [
   heading("自動驗證"),
   !!label&&ui.text(label.text,{size:13,weight:"medium",color:label.color,wrap:true}),
   !!label&&!!state?.command&&ui.text(state.command+(state.exit===null?"":"　結束碼 "+state.exit),{size:12,wrap:true,color:"text-weak"}),
   !!label&&line([
    label.active&&stopButton(v,s,entry),
    !!state?.output&&button(v,entry.output?"收合驗證輸出":"顯示驗證輸出",()=>{entry.output=!entry.output;redraw()})
   ]),
   !!label&&entry.output&&!!state?.output&&ui.code({content:state.output,wrap:true,w:"full"}),
   !!data.stale.length&&ui.text("指令內容已變動，需要重新確認："+data.stale.join("、"),{size:12,wrap:true,color:"status-warning"}),
   !!entry.error&&ui.text(entry.error,{size:12,wrap:true,color:"status-warning"}),
   line([ui.text(data.enabled?"已啟用（僅本專案）":"未啟用（預設）",{size:12,color:"text-weak"}),
    button(v,entry.open?"收合驗證設定":"驗證設定",()=>{entry.open=!entry.open;redraw()}),
    data.enabled&&button(v,"停用自動驗證",()=>request(s,entry,"verifySave",{enabled:false}))]),
   ...(entry.open?[
    note("勾選要在改完後執行的指令，確認後才會啟用。失敗時會把輸出送回對話請代理修正，最多 "+data.rounds+" 輪。"),
    ...(data.candidates.length?data.candidates.map(c=>frame({key:"candidate:"+c.id,w:"full",gap:2},[
     line([ui.switch({checked:picked.has(c.id),label:"執行 "+c.command,onChange:v.Handler((event:any)=>{
       const next=new Set(picked)
       if(event.checked??!picked.has(c.id))next.add(c.id);else next.delete(c.id)
       entry.picked=next;redraw()
      })}),ui.text(c.command,{size:13,wrap:true,grow:1,w:1})]),
     ui.text(c.detail,{size:11,wrap:true,color:"text-weak"})
    ])):[note("這個資料夾沒有偵測到可用的驗證指令。")]),
    !!data.candidates.length&&button(v,"確認指令並啟用",()=>enable(s,entry,chosen),!chosen.length||entry.loading,"primary")
   ]:[]),
   ui.divider()
  ]
 }

 ctx.AddSlot({id:"verify-row",at:"session.message.footer",order:42,render:(v,p)=>{
  changed.Version()
  if(!p.completed)return null
  const found=get(p.sessionId),data=found?.entry.data,label=data&&verifyLabel(data.state,data.rounds)
  if(!found||!label||data!.state!.messageId!==p.messageId)return null
  return line([ui.text(label.text,{size:12,color:label.color}),label.active&&stopButton(v,found.s,found.entry)])
 }})
 return {section}
}
