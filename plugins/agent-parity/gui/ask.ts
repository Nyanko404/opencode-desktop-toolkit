/** 在程式碼旁留言後，直接叫 AI 修改。內建的留言框不能替換，所以接在按下「留言」之後。 */
import ui from "@opencode/ui"
import {frame,look} from "./skin"

const WAIT=3
type Pending={session:Session,items:DraftComment[],left:number,sending:boolean,turn:number}
export const place=(c:{file:string,startLine:number,stopLine:number})=>c.file.split(/[\\/]/).pop()+" 第 "+c.startLine+(c.stopLine>c.startLine?"–"+c.stopLine:"")+" 行"

export function registerAsk(ctx:WindowContext,kit:any){
 const Comments=ctx.GetService("Comments"),Sessions=ctx.GetService("Sessions"),Server=ctx.GetService("Server"),Composer=ctx.GetService("Composer"),T=ctx.GetService("Toast"),Store=ctx.GetService("Store")
 const direct=Store.Value<boolean>("askDirect",true)
 let session="",since=0,known=new Set<string>(),pending:Pending|null=null
 const key=(s:Session|null)=>s?(s.serverId||"")+"|"+s.id:""
 const stop=()=>{if(pending){pending=null;slot.Refresh()}}

 function sync(){
  const s=Sessions.Routed(),now=key(s),all=s?Comments.List():[]
  // 切換對話時，原本就有的留言只記下來，不會送出；晚一點才載入的也一樣。
  if(now!==session){session=now;since=Date.now();known=new Set(all.map(c=>c.id));stop();return}
  const fresh=all.filter(c=>!known.has(c.id));known=new Set(all.map(c=>c.id))
  if(pending&&!pending.sending){
   pending.items=pending.items.map(c=>all.find(x=>x.id===c.id)).filter((c):c is DraftComment=>!!c&&!!c.comment.trim())
   if(!pending.items.length)stop()
   else slot.Refresh()
  }
  // 一次冒出好幾則是還原草稿，不是剛按下留言。
  if(!s||!direct.Get()||fresh.length!==1||!fresh[0].comment.trim()||Date.now()-since<1500||pending?.sending)return
  if(Composer.Agent()?.toLowerCase()==="plan"){T.Info("留言已加入輸入框","計畫模式不會改檔案，切回一般模式後再送出。");return}
  pending={session:s,items:[...(pending?.items||[]),fresh[0]],left:WAIT,sending:false,turn:(pending?.turn||0)+1}
  slot.Refresh();tick(pending)
 }
 function tick(p:Pending){task.delay(1,()=>{
  if(pending!==p||p.sending)return
  if(--p.left<=0)task.spawn(()=>send(p));else{slot.Refresh();tick(p)}
 })}
 async function send(p:Pending){
  if(p.sending||pending!==p)return
  p.sending=true;slot.Refresh()
  const items=p.items.map(({file,startLine,stopLine,comment,side})=>({file,startLine,stopLine,comment,...(side?{side}:{})}))
  try{
   const r=await Server.RpcAsync("agent-parity","askEdit",{sessionID:p.session.id,items},{server:p.session.serverId,directory:p.session.directory,timeout:30})
   const out=r.ok?(r.json?.output??r.json?.data??r.json):undefined
   if(!out)throw Error("伺服器端外掛沒有回應，請先看對話是否已收到。留言還在輸入框。")
   if(!out.ok)throw Error((out.reason||"送出失敗")+" 留言還在輸入框。")
   // 已送出的留言從輸入框拿掉，免得下次又送一次。
   if(key(Sessions.Routed())===key(p.session))for(const c of p.items)Comments.Remove(c.id)
   T.Success(out.queued?"已排入，等目前回覆結束就修改":"已叫 AI 修改")
  }catch(e){T.Error("沒有送出",e instanceof Error?e.message:String(e))}
  finally{if(pending===p)stop()}
 }

 const slot=ctx.AddSlot({id:"ask-edit",at:"composer.before",order:5,render:(v,p)=>{
  const now=pending
  if(!now||p.sessionId!==now.session.id)return null
  const l=look(),last=now.items[now.items.length-1]
  return frame({key:"ask",direction:"row",w:"full",align:"center",gap:10,px:12,py:9,my:4,radius:12,fill:l.card,border:l.line,borderWidth:1,enter:"fade slide-up"},[
   ui.icon("edit" as IconName,{size:16,color:l.blue}),
   ui.frame({grow:1,w:1,gap:1},[
    ui.text(now.sending?"正在送給 AI…":now.left+" 秒後叫 AI 修改 "+(now.items.length>1?now.items.length+" 處":place(last)),{size:13,weight:"medium",color:l.text,truncate:true}),
    ui.text(last.comment,{size:12,color:l.weak,truncate:true})]),
   !now.sending&&ui.button({key:"keep",text:"先留著",size:"small",variant:"ghost",help:"留言會留在輸入框，不會送出",onPress:v.Handler(stop)}),
   !now.sending&&ui.button({key:"now",text:"立即修改",size:"small",variant:"primary",onPress:v.Handler(()=>{task.spawn(()=>send(now))})})])
 }})
 Comments.Changed.Connect(sync);Sessions.RoutedChanged.Connect(sync);sync()
 return {section:(v:View)=>[kit.heading("程式碼留言"),
  kit.line([ui.switch({checked:direct.Get(),label:"留言後直接叫 AI 修改",onChange:v.Handler((e:any)=>{direct.Set(e.checked??!direct.Get());if(!direct.Get())stop()})}),ui.text("留言後直接叫 AI 修改",{size:12,grow:1,w:1})]),
  kit.note("在檔案或變更裡按「留言」後倒數 "+WAIT+" 秒送給 AI，期間可以取消。關閉後，留言只會放進輸入框，和原本一樣。")]}
}
