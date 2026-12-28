/** 對話左側的訊息刻度：一格是一則提問，滑過去看預覽，點一下跳過去。 */
import ui from "@opencode/ui"
import {frame,look} from "./skin"
import type {Mark} from "./core"

export type Stop={id:string,ids:string[],ask:string,answer:string}
const STEP=10,WIDE=36,CARD=316,LEFT=252,SIDEBAR=234,COLUMN=720
/** 預覽只要文字，去掉 Markdown 記號。 */
export const plain=(text:string)=>text.replace(/```[^\n]*\n?/g,"").replace(/!?\[([^\]]*)\]\([^)]*\)/g,"$1").replace(/^\s{0,3}(#{1,6}|>|\|)\s*/gm,"").replace(/^\s*[-*+]\s+/gm,"• ").replace(/\*\*|__|`/g,"").replace(/\n\s*\n+/g,"\n").trim()
/** 每則提問連同它的回覆合成一格。 */
export function stops(turns:TurnSummary[]):Stop[]{
 const out:Stop[]=[]
 for(const t of turns){
  if(t.role==="user"){out.push({id:t.messageId,ids:[t.messageId],ask:t.text,answer:""});continue}
  const last=out[out.length-1]
  if(!last)continue
  last.ids.push(t.messageId)
  if(t.text)last.answer=t.text
 }
 return out
}
/** 離滑鼠越近的刻度越長。 */
export const reach=(distance:number)=>[28,20,14,10][distance]||7

export function registerRail(env:{ctx:WindowContext,marks:StoreValue<Mark[]>,newId:(prefix:string)=>string}){
 const {ctx,marks,newId}=env
 const App=ctx.GetService("App"),Timeline=ctx.GetService("Timeline"),Layout=ctx.GetService("Layout"),Sessions=ctx.GetService("Sessions"),Store=ctx.GetService("Store"),T=ctx.GetService("Toast")
 const shown=Store.Value<boolean>("rail",true)
 let list:Stop[]=[],signature="",hover="",scroll=0,leaving=0,queued=false
 const current=()=>{const r=App.Route();return r.kind==="session"?r.sessionId||Sessions.Routed()?.id||"":""}
 const marked=(session:string,stop:Stop)=>marks.Get().find(m=>m.sessionId===session&&stop.ids.includes(m.messageId))
 const enter=(id:string)=>{leaving++;if(hover!==id){hover=id;slot.Refresh()}}
 // 移到卡片上時不要馬上收掉。
 const leave=()=>{const turn=++leaving;task.delay(.18,()=>{if(turn===leaving&&hover){hover="";slot.Refresh()}})}
 // 回覆逐字輸出時會一直通知；提問沒增減就不重畫。
 function sync(){
  const session=current()
  list=session&&shown.Get()?stops(Timeline.Turns(session)):[]
  const next=session+"|"+list.map(s=>s.id).join()
  if(next===signature&&!hover)return
  if(!next.startsWith(signature.split("|")[0]+"|")){hover="";scroll=0}
  signature=next;slot.Refresh()
 }
 const later=()=>{if(queued)return;queued=true;task.delay(.1,()=>{queued=false;sync()})}
 function toggle(session:string,stop:Stop){
  const old=marked(session,stop)
  if(old){marks.Set(marks.Get().filter(m=>m.id!==old.id));return}
  const s=Sessions.Get(session)
  marks.Set([{id:newId("m"),server:s?.serverId||"local",sessionId:session,messageId:stop.id,title:s?.title||"未命名對話",note:plain(stop.ask).replace(/\s+/g," ").slice(0,80),at:Date.now()},...marks.Get()])
 }
 function jump(session:string,stop:Stop){
  if(!Timeline.ScrollToMessage(session,stop.id,{highlight:true})){T.Info("無法跳到這則訊息");return}
  // 跳過去後刻度與卡片都收回原狀（短、灰色），滑鼠還停在上面也一樣；再移動才會重新展開。
  const turn=++leaving
  task.delay(.35,()=>{if(turn===leaving&&hover){hover="";slot.Refresh()}})
 }

 const slot=ctx.AddSlot({id:"message-rail",at:"window.overlay",render:(v,p)=>{
  const session=current(),w=p.width||0,h=p.height||0
  if(!session||!shown.Get()||list.length<2||h<420)return null
  // 外掛查不到側邊欄是否收起，以展開時的位置計算（實測側邊欄 234、對話欄 720）。
  const side=Layout.RegionOpen(session)?Layout.SideWidth():0,column=SIDEBAR+(w-SIDEBAR-side-COLUMN)/2
  if(Layout.Narrow()||column<LEFT+WIDE+6)return null
  const l=look(),full=list.length*STEP,height=Math.min(full,Math.round(h*.6/STEP)*STEP),top=Math.round((h-height)/2)
  const at=list.findIndex(s=>s.id===hover),stop=list[at]
  const ticks=list.map((s,i)=>{
   const near=at<0?9:Math.abs(i-at),saved=!!marked(session,s)
   const width=at<0?(saved?14:7):reach(near)
   return ui.frame({key:"tick:"+s.id,w:WIDE,h:STEP,shrink:false,direction:"row",align:"center",role:"button",focusable:true,label:"跳到："+plain(s.ask).slice(0,60),cursor:"pointer",
    onHover:v.Handler(e=>e.entered?enter(s.id):leave()),onPress:v.Handler(()=>jump(session,s))},[
    ui.frame({key:"bar",w:width,h:2,radius:1,fill:near===0?l.text:saved?l.warn:near<3?l.weak:l.idle,layout:true})])
  })
  const rail=ui.frame({key:"ticks",w:WIDE,h:height,role:"group",label:"訊息刻度",focusGroup:true,...(full>height?{scrollY:true,stickBottom:true,onScroll:v.Handler(e=>{scroll=e.y||0})}:{})},ticks)
  const layer=(children:UiNode[])=>ui.frame({key:"rail:"+session,pin:{left:LEFT,top},w:WIDE,h:height,enter:"fade slide-right",exit:"fade"},children)
  if(!stop)return layer([rail])
  const saved=marked(session,stop),middle=top+at*STEP-(full>height?Math.max(0,Math.min(full-height,Math.abs(scroll))):0)
  const answer=plain(stop.answer)
  const card=frame({key:"rail-card",pin:{left:WIDE,top:Math.round(Math.max(56,Math.min(h-170,middle-20)))-top},w:CARD,pad:12,gap:6,radius:12,fill:l.card,border:l.line,borderWidth:1,shadow:"floating",direction:"row",align:"start",
   layout:true,enter:"fade slide-right spring:0.22:0.2",exit:"fade",onHover:v.Handler(e=>e.entered?enter(stop.id):leave())},[
   ui.frame({key:"rail-open",grow:1,w:1,gap:6,cursor:"pointer",role:"button",label:"跳到這則訊息",onPress:v.Handler(()=>jump(session,stop))},[
    ui.text(plain(stop.ask)||"（只有附件）",{size:13,weight:"semibold",color:l.text,wrap:true,maxLines:2}),
    ui.text(answer||"還沒有回覆",{size:12,color:l.weak,wrap:true,maxLines:3})]),
   ui.iconButton({key:"rail-mark",icon:saved?"bookmark-on":"bookmark",label:saved?"移除書籤":"加入書籤",size:"small",variant:"ghost",onPress:v.Handler(()=>toggle(session,stop))})])
  return layer([rail,card])
 }})
 Timeline.Changed.Connect(later)
 Sessions.RoutedChanged.Connect(sync)
 App.RouteChanged.Connect(sync)
 marks.Changed.Connect(()=>slot.Refresh())
 shown.Changed.Connect(()=>{hover="";sync();slot.Refresh()})
 ctx.AddCommand({id:"message-rail",title:"顯示或隱藏訊息刻度",group:"實用工具",run:()=>shown.Set(!shown.Get())})
 sync()
}
