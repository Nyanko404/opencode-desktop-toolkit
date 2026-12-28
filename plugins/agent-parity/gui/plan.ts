/** 計畫審閱：訊息尾端列、「計畫」面板、留言與送出。 */
import type {Turns,Turn} from "./turn"
import {frame} from "./skin"

export type Comment={quote:string,text:string}
export type Review={sessionId:string,messageId:string,items:Record<string,Comment>,sent:boolean}
export type Mode="revise"|"execute"

/**
 * 把 Markdown 計畫拆成步驟：最外層的編號清單；沒有編號時用項目清單。
 * 巢狀內容與程式區塊跟著所屬步驟。解析不出來回傳空陣列。
 */
export function parsePlan(text:string):string[]{
 const lines=String(text).replace(/\r\n?/g,"\n").split("\n")
 const ITEM=/^([ \t]*)([-*+]|\d{1,3}[.)])[ \t]+(.*)$/
 const indentOf=(line:string)=>/^[ \t]*/.exec(line)![0].replace(/\t/g,"    ").length
 let fence=""
 // 每一行是否在程式區塊內（不含開頭那一行）。
 const inside=lines.map(line=>{
  const mark=/^\s*(```|~~~)/.exec(line)?.[1]
  if(fence){if(mark===fence)fence="";return true}
  if(mark)fence=mark
  return false
 })
 const items=lines.map((line,i)=>inside[i]?null:ITEM.exec(line))
 // 編號清單在最外層才以它為步驟；只出現在子層時仍以外層項目清單為準。
 const outer=Math.min(...items.filter(Boolean).map(m=>indentOf(m![0])))
 const numbered=items.some(m=>m&&/\d/.test(m[2])&&indentOf(m[0])===outer)
 const wanted=(m:RegExpExecArray|null)=>!!m&&(!numbered||/\d/.test(m[2]))
 const levels=items.filter(wanted).map(m=>indentOf(m![0]))
 const top=Math.min(...levels)
 if(!levels.length||top>=4)return []
 const steps:string[]=[]
 let body:string[]|null=null,gap=false
 const close=()=>{if(body){const step=body.join("\n").replace(/\s+$/,"");if(step)steps.push(step)}body=null}
 for(let i=0;i<lines.length;i++){
  const line=lines[i],m=items[i]
  if(wanted(m)&&indentOf(line)===top){close();body=[m![3]];gap=false;continue}
  if(!body)continue
  if(inside[i]){body.push(line);continue}
  if(!line.trim()){body.push("");gap=true;continue}
  // 縮排的是巢狀內容；緊接著（沒有空行）的非標題文字視為同一步驟的續行。
  if(indentOf(line)>top||!gap&&!/^\s*#{1,6}\s/.test(line)){body.push(line);gap=false;continue}
  close()
 }
 close()
 return steps
}

const quote=(text:string)=>(text.length>600?text.slice(0,600)+"…":text).split("\n").map(l=>"> "+l).join("\n")
/** 依步驟順序列出留言；整體留言放最後。 */
export function commentLines(items:Record<string,Comment>){
 const keys=Object.keys(items).sort((a,b)=>(a==="all"?1e9:Number(a))-(b==="all"?1e9:Number(b)))
 return keys.map(k=>k==="all"?"【整體留言】\n"+items[k].text:"【步驟 "+k+"】\n"+quote(items[k].quote)+"\n留言："+items[k].text).join("\n\n")
}
export function planMessage(mode:Mode,items:Record<string,Comment>,executePrompt:string){
 const notes=commentLines(items)
 if(mode==="revise")return "請依照下列審閱留言修改計畫。先不要實作，回覆完整的新版計畫。\n\n"+notes
 return notes?executePrompt+"\n\n執行時一併納入下列審閱留言（與原計畫衝突時以留言為準）。\n\n"+notes:executePrompt
}
export const reviewKey=(sessionId:string,messageId:string)=>sessionId+"|"+messageId
/** 可審閱的計畫：計畫代理產生、且已完成的最新一則回覆。 */
export const isPlanTurn=(turn:Turn|null):turn is Turn=>!!turn&&turn.agent?.toLowerCase()==="plan"&&turn.completed&&!!turn.planText.trim()

export function registerPlan(env:{ctx:WindowContext,ui:any,turns:Turns,redraw:()=>void,changed:{Version():number},kit:any,previousAgent:()=>string|undefined,executePrompt:string}){
 const {ctx,ui,turns,redraw,changed,kit,previousAgent,executePrompt}=env
 const {page,heading,note,empty,button,line}=kit
 const Store=ctx.GetService("Store"),T=ctx.GetService("Toast"),C=ctx.GetService("Composer"),D=ctx.GetService("Dialog")
 const Server=ctx.GetService("Server"),Sessions=ctx.GetService("Sessions"),Layout=ctx.GetService("Layout")
 const reviews=Store.Value<Record<string,Review>>("planComments",{})
 const sending=new Set<string>()
 const editor=ctx.CreateEditor()
 let editing="" // "sessionId|messageId|步驟"

 const review=(sessionId:string,messageId:string):Review=>reviews.Get()[reviewKey(sessionId,messageId)]||{sessionId,messageId,items:{},sent:false}
 function save(next:Review){
  const all={...reviews.Get()},key=reviewKey(next.sessionId,next.messageId)
  delete all[key]
  if(Object.keys(next.items).length)all[key]=next
  for(const old of Object.keys(all).slice(0,-30))delete all[old]
  reviews.Set(all);redraw()
 }
 function setComment(sessionId:string,messageId:string,step:string,comment:Comment|null){
  const current=review(sessionId,messageId),items={...current.items}
  if(comment)items[step]=comment
  else delete items[step]
  save({...current,items,sent:false})
 }

 async function send(sessionId:string,mode:Mode){
  // 旗標在任何 await 之前設定，連點只會進來一次。
  if(sending.has(sessionId))return
  const s=turns.session(sessionId),state=turns.get(sessionId),turn=state.turn
  if(!s||state.phase==="busy"){T.Info("對話正在進行中","請等回覆完成再送出。");return}
  if(!isPlanTurn(turn)){T.Info("目前沒有可送出的計畫","請稍候資料更新，或確認計畫是否已是最新版本。");return}
  if(editing.startsWith(reviewKey(sessionId,turn.finalMessageId)+"|")){T.Info("有尚未儲存的留言","請先儲存或取消，再送出。");return}
  const current=review(sessionId,turn.finalMessageId)
  if(current.sent){T.Info("這份計畫的留言已經送出過");return}
  if(mode==="revise"&&!Object.keys(current.items).length){T.Info("還沒有留言");return}
  sending.add(sessionId);redraw()
  const previous=mode==="execute"?previousAgent():"plan"
  try{
   const r=await Server.RpcAsync("agent-parity","planSend",
    {sessionID:sessionId,messageID:turn.finalMessageId,mode,text:planMessage(mode,current.items,executePrompt),...(previous?{agent:previous}:{})},
    {server:s.serverId,directory:s.directory,timeout:60})
   const out=r.ok?(r.json?.output??r.json?.data??r.json):undefined
   if(!out)throw Error("伺服器端外掛沒有回應，請先查看對話是否已收到。留言已保留。")
   if(!out.ok)throw Error(out.reason||"送出失敗")
   if(Object.keys(current.items).length)save({...current,sent:true})
   // 只切換輸入框的代理，不動草稿；畫面換到別的工作階段就不碰。
   if(Sessions.Routed()?.id===sessionId&&!(previous&&C.SetAgent(previous)))C.SetAgent(out.agent)
   T.Success(mode==="revise"?"已送回修改":"已開始執行計畫")
   turns.invalidate(sessionId)
  }catch(e){
   T.Error("未送出",e instanceof Error?e.message:String(e))
  }finally{sending.delete(sessionId);redraw()}
 }
 function openPanel(){if(Sessions.Routed())Layout.OpenPanel("plan");else T.Info("請先開啟一個工作階段")}

 ctx.AddSlot({id:"plan-row",at:"session.message.footer",order:40,render:(v,p)=>{
  changed.Version()
  if(!p.completed)return null
  const turn=turns.get(p.sessionId).turn
  if(!isPlanTurn(turn)||!turn.messageIds.includes(p.messageId))return null
  const current=review(p.sessionId,turn.finalMessageId),count=current.sent?0:Object.keys(current.items).length
  return line([
   button(v,"執行計畫",()=>send(p.sessionId,"execute"),sending.has(p.sessionId)||current.sent,"primary"),
   button(v,count?count+" 則留言":"審閱計畫",openPanel)
  ])
 }})

 function comment(v:View,sessionId:string,messageId:string,step:string,text:string){
  const id=reviewKey(sessionId,messageId)+"|"+step,existing=review(sessionId,messageId).items[step]
  if(editing===id)return frame({w:"full",gap:4},[
   ui.field({editor,multiline:true,w:"full",h:72,label:step==="all"?"整體留言":"步驟 "+step+" 的留言",placeholder:"想修改或補充什麼"}),
   line([button(v,"儲存留言",()=>{
     const value=editor.Text().trim()
     editing=""
     setComment(sessionId,messageId,step,value?{quote:text,text:value}:null)
    },false,"neutral",undefined),
    button(v,"取消",()=>{editing="";redraw()})])
  ])
  const begin=()=>{editing=id;editor.SetText(existing?.text||"");redraw()}
  if(!existing)return line([button(v,step==="all"?"新增整體留言":"新增留言",begin)])
  return frame({w:"full",gap:4},[
   ui.text("留言："+existing.text,{size:13,wrap:true,color:"text-interactive"}),
   line([button(v,"編輯留言",begin),button(v,"刪除留言",()=>setComment(sessionId,messageId,step,null))])
  ])
 }
 /** 舊版計畫的留言只供查看，不會套用到新版。 */
 function previousVersions(v:View,sessionId:string,currentId:string|undefined){
  const old=Object.values(reviews.Get()).filter(r=>r.sessionId===sessionId&&r.messageId!==currentId)
  return old.map(r=>frame({key:"old:"+r.messageId,w:"full",gap:4,pad:8,radius:8,fill:"surface-1"},[
   ui.text("上一版的留言"+(r.sent?"（已送出）":"（未送出，不會自動套用）"),{size:12,weight:"medium",color:"text-weak"}),
   ui.text(commentLines(r.items),{size:12,wrap:true,color:"text-weak"}),
   line([button(v,"移除舊留言",async()=>{
    if(await D.ConfirmAsync({title:"移除上一版的留言？",body:commentLines(r.items).slice(0,200),confirmLabel:"移除",cancelLabel:"取消",destructive:true}))save({...r,items:{}})
   })])
  ]))
 }

 ctx.AddPanel({id:"plan",title:"計畫",icon:"checklist",width:420,description:"審閱最新計畫、留言後送回或執行",render:(v,p)=>{
  changed.Version()
  if(!p.sessionId)return empty("計畫","請先開啟一個工作階段。")
  const state=turns.get(p.sessionId),turn=state.turn
  if(!isPlanTurn(turn)){
   const why=state.phase==="busy"?"回覆進行中，完成後顯示。":state.phase==="loading"?"讀取中…":state.phase==="error"?state.error:"最新的回覆不是已完成的計畫。用計畫模式請代理擬定計畫後，會顯示在這裡。"
   return page([heading("計畫"),note(why),state.phase==="error"&&button(v,"重試",()=>turns.invalidate(p.sessionId)),...previousVersions(v,p.sessionId,undefined)])
  }
  const id=turn.finalMessageId,current=review(p.sessionId,id),count=Object.keys(current.items).length,busy=sending.has(p.sessionId)
  const steps=parsePlan(turn.planText)
  return page([
   heading("計畫"),
   current.sent&&note("這些留言已送出。"),
   !steps.length&&note("解析不出步驟，以下是整份計畫，可新增整體留言。"),
   !steps.length&&ui.markdown({source:turn.planText,w:"full"}),
   ...steps.map((step,i)=>frame({key:"step:"+(i+1),w:"full",gap:4,pad:8,radius:8,fill:"surface-1"},[
    ui.text((i+1)+". "+step,{size:13,wrap:true}),
    comment(v,p.sessionId,id,String(i+1),step)
   ])),
   frame({key:"step:all",w:"full",gap:4},[comment(v,p.sessionId,id,"all","")]),
   ui.divider(),
   line([button(v,"送回修改",()=>send(p.sessionId,"revise"),busy||current.sent||!count,"neutral"),
    button(v,"執行計畫",()=>send(p.sessionId,"execute"),busy||current.sent,"primary")]),
   busy&&line([ui.loader(),ui.text("送出中…")]),
   note(count&&!current.sent?"「執行計畫」會切回原本的代理，並把 "+count+" 則留言一併送出。輸入框的草稿不會變動。":"「執行計畫」會切回原本的代理並直接送出。輸入框的草稿不會變動。"),
   !!steps.length&&ui.divider(),
   !!steps.length&&heading("計畫全文"),
   !!steps.length&&ui.markdown({source:turn.planText,w:"full"}),
   ...previousVersions(v,p.sessionId,id)
  ])
 }})
 ctx.AddCommand({id:"open-plan",title:"審閱最新計畫",group:"代理工具箱",slash:{name:"plan-review"},run:openPanel})
}
