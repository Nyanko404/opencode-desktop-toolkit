/** 首頁「你不在的時候」：離開後才完成、失敗或等待處理的對話。看過就消失，沒有就整塊不顯示。 */
import type {Turns,Turn} from "./turn"
import {frame} from "./skin"

export type Away={since:number,seen:Record<string,number>}
export type AwayItem={key:string,kind:"wait"|"fail"|"done",session:Session}
const keyOf=(s:Session)=>s.serverId+"|"+s.id
const RANK={wait:0,fail:1,done:2}
/** 等待處理的一律列出；失敗與完成只列離開後才更新的。剛離開 2 秒內的收尾更新不算。 */
export function awayItems(sessions:Session[],state:Away):AwayItem[]{
 return sessions.flatMap((s):AwayItem[]=>{
  const key=keyOf(s),status=s.status||(s.busy?"busy":"idle")
  if(status==="waiting-permission"||status==="waiting-question")return [{key,kind:"wait",session:s}]
  if(s.parentId||s.busy||status==="busy"||!s.updated||s.messages===0)return []
  if(s.updated<=(state.seen[key]??state.since)+2000)return []
  return [{key,kind:status==="error"?"fail":"done",session:s}]
 }).sort((a,b)=>RANK[a.kind]-RANK[b.kind]||(b.session.updated||0)-(a.session.updated||0))
}
export function awayText(item:AwayItem,turn:Turn|null):string{
 const s=item.session
 if(item.kind==="wait")return s.status==="waiting-question"?"等你回答問題":"等你核准"
 if(item.kind==="fail")return s.lastErrorStatus===402||s.lastErrorStatus===429?"失敗：額度不足或請求太頻繁":"失敗"+(s.lastErrorStatus?"（HTTP "+s.lastErrorStatus+"）":"")
 if(!turn)return "完成"
 const fail=turn.checks.filter(c=>c.state==="fail").length,pass=turn.checks.filter(c=>c.state==="pass").length
 const parts=[turn.files.length&&"改了 "+turn.files.length+" 個檔案",fail?fail+" 項驗證失敗":pass&&"驗證通過"].filter(Boolean)
 return "完成"+(parts.length?"："+parts.join("，"):"")
}
export function ago(ms:number){
 const m=Math.floor(ms/60000)
 return m<1?"剛剛":m<60?m+" 分鐘前":m<1440?Math.floor(m/60)+" 小時前":Math.floor(m/1440)+" 天前"
}

export function registerAway(env:{ctx:WindowContext,ui:any,turns:Turns,redraw:()=>void,changed:{Version():number}}){
 const {ctx,ui,turns,redraw,changed}=env
 const Sessions=ctx.GetService("Sessions"),Tabs=ctx.GetService("Tabs"),App=ctx.GetService("App")
 const store=ctx.GetService("Store").Value<Away>("away",{since:0,seen:{}})
 if(!store.Get().since)store.Set({since:Date.now(),seen:{}})
 let looking=true,current=Sessions.Routed()||undefined
 // 只留最近 200 筆，避免一直變大。
 function see(list:Session[]){
  if(!list.length)return
  const state=store.Get(),seen={...state.seen},now=Date.now()
  for(const s of list)seen[keyOf(s)]=now
  store.Set({...state,seen:Object.fromEntries(Object.entries(seen).sort((a,b)=>b[1]-a[1]).slice(0,200))})
  redraw()
 }
 Sessions.RoutedChanged.Connect(s=>{see([current,s].filter(Boolean) as Session[]);current=s||undefined})
 // 正看著的對話在眼前跑完，算看過。
 Sessions.Changed.Connect(s=>{if(looking&&!s.busy&&current&&keyOf(current)===keyOf(s))see([s]);else redraw()})
 const focus=(on:boolean)=>{if(looking===on)return;if(current)see([current]);looking=on}
 ctx.FocusChanged.Connect(focus)
 App.VisibilityChanged.Connect(visible=>{if(!visible)focus(false)})

 const icons={wait:["warning","status-warning"],fail:["circle-exclamation","status-danger"],done:["circle-check","status-success"]} as const
 ctx.AddSlot({id:"away",at:"new-session.composer.after",order:20,render:v=>{
  changed.Version()
  const items=awayItems(Sessions.List(),store.Get())
  if(!items.length)return null
  const open=(x:AwayItem)=>{see([x.session]);Tabs.Open({server:x.session.serverId,sessionId:x.session.id,directory:x.session.directory,focus:true})}
  const clearable=items.filter(x=>x.kind!=="wait")
  return frame({key:"away",w:"full",gap:2,pt:20},[
   frame({direction:"row",w:"full",h:28,align:"center",justify:"between",px:8},[
    ui.text("你不在的時候",{size:13,weight:"semibold"}),
    !!clearable.length&&ui.button({key:"away-clear",text:"全部標為已看",size:"small",variant:"ghost-muted",onPress:v.Handler(()=>see(clearable.map(x=>x.session)))})]),
   ...items.slice(0,3).map(x=>{
    const s=x.session,[icon,color]=icons[x.kind],title=s.title||"未命名",text=awayText(x,x.kind==="done"?turns.get(s.id).turn:null)
    return frame({key:"away:"+x.key,direction:"row",w:"full",align:"center",gap:12,px:8,py:8,radius:8,role:"button",focusable:true,label:title+"："+text,cursor:"pointer",hover:"surface-hover",onPress:v.Handler(()=>open(x))},[
     ui.icon(icon,{size:18,color}),
     frame({grow:1,w:1,gap:2},[ui.text(title,{size:13,truncate:true}),ui.text(text,{size:12,color:"text-weak",truncate:true})]),
     !!s.updated&&ui.text(ago(Date.now()-s.updated),{size:12,color:"text-weak"}),
     ui.icon("chevron-right",{size:14,color:"text-weak"})])
   }),
   items.length>3&&frame({px:8,py:4},[ui.text("還有 "+(items.length-3)+" 項，處理完上面的會接著出現",{size:12,color:"text-weak"})])])
 }})
}
