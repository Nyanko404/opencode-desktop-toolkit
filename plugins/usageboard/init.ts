import plugin from "@opencode/plugin"
import ui from "@opencode/ui"
import {follow,frame,look} from "./skin"
type Account={label:string,name?:string,active:boolean,used:string,amount?:string,shared?:string,reset?:string}
type ApiTotals={total:number,count:number,reported:number,missing:number,input:number,output:number,reasoning:number,read:number,write:number}
type CacheDay=[string,number,number,number,number]
type Stats={outDays?:[string,number,number][],cacheModels:{id:string,label:string,days:CacheDay[]}[],cacheAll:CacheDay[],asOf:string,year:number,api:[string,ApiTotals][],apiTotal:number,unknown:number,other:number,inferred:number,missing:number,models:[string,number][],active:string,byAccount:Record<string,number>,total:number,peak:number,duration:number,durationMs:number,completedTurns:number,best:number,run:number,today:number,month:number,providers:[string,number][],dates:string[],series:number[][]}
// 尚無完整一輪與不足一秒的回覆分開顯示。
function longestTask(d:Stats){
 if(!d.completedTurns)return "尚無紀錄"
 if(d.durationMs<1000)return "不到 1 秒"
 const sec=d.duration
 const part=(n:number)=>(n<10?"0":"")+String(n)
 if(sec>=3600)return Math.floor(sec/3600)+":"+part(Math.floor(sec/60)%60)+":"+part(sec%60)
 return sec<60?sec+" 秒":Math.floor(sec/60)+" 分 "+sec%60+" 秒"
}
// 所有 Token 數共用：滿一萬寫「萬」，滿一億寫「億」。四捨五入後滿一億也進位。
const compact=(n:number)=>n>=99995000?Math.round(n/1e7)/10+" 億":n>=1e4?Math.round(n/1000)/10+" 萬":String(n)
// Copilot 只回報已用量；畫面一律換算成剩餘，和 Claude、GPT 的額度一致。
const tenth=(n:number)=>Math.max(0,Math.round(n*10)/10)
function copilotLeft(a:{used:string,amount?:string}){
 const used=a.used.endsWith("%")?parseFloat(a.used):NaN,known=Number.isFinite(used),left=known?tenth(100-used):0
 const total=a.amount?.match(/^([\d.]+)\s*\/\s*([\d.]+)$/)
 return {known,left,low:known&&left<15,text:known?left+"%":a.used,rest:total?tenth(+total[2]-+total[1])+" / "+total[2]:a.amount||""}
}
// 指令與工具目錄類的分項；其餘（含未知 id）一律歸「對話」。
const instructionBuckets=["baseline","cm_catalog","codemode","mcp","skills","agents_global","agents_local"]
type Split={used:number,limit:number,split:boolean,instr:number,chat:number}
type Context={state:"exact"|"estimate"|"empty",used:number,limit:number,split:boolean,instr:number,chat:number}
const PYTHON="__PYTHON__"
const PLUGIN="__USAGEBOARD__"
const cardTitles:Record<string,string>={status:"執行狀態",speed:"輸出速度",context:"脈絡",pulse:"今日用量",quota:"額度",activity:"Token 活動",tokens:"每日輸入與輸出",cache:"快取命中率",models:"模型使用占比",pace:"模型輸出速度",tools:"工具使用",system:"系統資源",copilot:"Copilot 帳號",api:"API 用量",services:"服務狀態"}
const insightIds=["pulse","pace","tools"],statIds=["tokens","models","activity","cache","api"]
const apiNames:Record<string,string>={"amd-radeon":"Radeon Cloud","radeon-cloud":"Radeon Cloud","zro":"Moonmath","uedu":"Uedu_Code","cloudflare-workers-ai":"Cloudflare Workers AI","google":"Google","nvidia":"NVIDIA","groq":"Groq"}
const span=(ms:number)=>ms<1000?Math.round(ms)+" 毫秒":ms<60000?Math.round(ms/100)/10+" 秒":Math.floor(ms/60000)+" 分 "+Math.round(ms%60000/1000)+" 秒"
const heatRamp=()=>look().heat
const cardIds=Object.keys(cardTitles)
// 卡片底色與文字色由目前主題算出，並保證至少 4.5:1（見 skin.ts）。
const ink=look
type Ink=ReturnType<typeof ink>
// 串流片段只取長度估算 Token，不保存文字。中日韓字約一字一個，其餘約四字元一個。
const estimateTokens=(t:string)=>{const wide=(t.match(/[\u2E80-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF\uFF00-\uFFEF]/g)||[]).length;return wide+(t.length-wide)/4}
const clock=(ms:number)=>{const d=new Date(ms);return [d.getHours(),d.getMinutes(),d.getSeconds()].map(n=>(n<10?"0":"")+n).join(":")}
const gib=(n:number)=>(Math.round(n/1073741824*10)/10).toFixed(1)
// 格式不符時回傳 undefined，讓呼叫端退回估算。
function splitContext(raw:any):Split|undefined{
 const d=raw?.data??raw
 const used=d?.window?.measured,limit=d?.window?.limit
 if(!(Number.isFinite(used)&&used>=0&&Number.isFinite(limit)&&limit>0&&Array.isArray(d.buckets)))return
 let instr=0,chat=0
 for(const b of d.buckets){
  if(typeof b?.id!=="string"||!Number.isFinite(b.tokens)||b.tokens<0)return
  if(instructionBuckets.includes(b.id))instr+=b.tokens
  else chat+=b.tokens
 }
 // 分項是引擎估算值，一律按比例換算到實測值；分項全為 0 時不分類。
 const total=instr+chat
 if(!total)return {used,limit,split:false,instr:0,chat:0}
 instr=Math.round(instr*used/total)
 return {used,limit,split:true,instr,chat:used-instr}
}
// 秒數四捨五入，避免剛收到的整點倒數少一格。
function countdown(ms:number){
 const s=Math.round(ms/1000)
 if(s<=0)return ""
 return s>=86400?Math.floor(s/86400)+" 天後":s>=3600?Math.floor(s/3600)+" 小時後":s>=60?Math.floor(s/60)+" 分鐘後":"不到 1 分鐘後"
}
const percentText=(c:{used:number,limit:number})=>100*c.used/c.limit<1?"<1%":Math.floor(100*c.used/c.limit)+"%"
const summary=(c:Context)=>c.state==="empty"?"尚無對話用量":(c.limit?percentText(c)+" 已用":compact(c.used)+" Token，未提供上限")+(c.state==="estimate"?"（估算）":"")
export default plugin.defineWindow(raw=>{
 const ctx=follow(raw)
 const D=ctx.GetService("Dialog"),P=ctx.GetService("Process")
 const sessions=ctx.GetService("Sessions"),server=ctx.GetService("Server"),popover=ctx.GetService("Popover")
 const layout=ctx.GetService("Layout"),tabs=ctx.GetService("Tabs"),models=ctx.GetService("Models")
 const composer=ctx.GetService("Composer"),toast=ctx.GetService("Toast")
 const app=ctx.GetService("App"),store=ctx.GetService("Store")
 let data:Stats|undefined,mode=0,status="讀取中",quota=["查詢中","查詢中","查詢中"]
 // 監控面板沿用最後一次成功的結果；讀取失敗時標示過期，不清成空白。
 let kept:{data:Stats,at:number}|undefined,statsFailed=false
 let keptQuota:{quota:string[],resetAt:number[][],at:number}|undefined,quotaFailed=false
 // 有登入的服務才顯示。記住上次結果，重開時不會先閃一下；從沒查成功過又失敗時照樣顯示，才看得到錯誤。
 const names=["Claude","GPT"],signed=store.Value<Record<string,boolean>>("signedIn",{})
 const sign=(next:Record<string,boolean>)=>{const old=signed.Get();if(Object.keys(next).some(k=>old[k]!==next[k]))signed.Set({...old,...next})}
 const cliOn=(name:string)=>signed.Get()[name]??quotaFailed
 const copilotOn=()=>accounts.length>0||(signed.Get().Copilot??accountsFailed)
 const apiOn=()=>!!data?.api.length
 // 省電模式：最近一次取樣看到 MMD 程序。
 let saver=false
 const prefs=store.Value<{order:string[],hidden:string[],animate:boolean}>("monitor",{order:[],hidden:["status","speed","context","services"],animate:true})
 const motion=(reduced:boolean)=>!reduced&&!app.ReducedMotion()&&!saver&&prefs.Get().animate
 const enter=(on:boolean)=>on?"fade slide-up spring:0.18:0":undefined
 let accounts:Account[]=[],gitState='查詢中'
 let keptAccounts:{rows:Account[],at:number}|undefined,accountsFailed=false
 let insight:{data:any,at:number}|undefined,insightFailed=false,insightBusy=false,nextInsight=0
 // 各額度視窗的重設時刻（毫秒），由 ttl 加上收到當下的時間算出。
 let resetAt:number[][]=[]
 let splitModels=false,apiMode=false,cacheMode=false
 let cacheModel="",cacheRange=30
 const checked=["—","—","—"]
 const busy=[false,false,false]
 let queryGeneration=0
 // 不定時輪詢：有新回覆才重新統計；視窗縮小時全部暫停，打開再補讀過期的部分。
 const maxAge=[1800000,1800000,1800000],readAt=[0,0,0]
 let windowVisible=true,focused=true
 function catchUp(){if(windowVisible)maxAge.forEach((age,i)=>{if(Date.now()-readAt[i]>=age)task.spawn(()=>read(i))})}
 function request(i:number){if(windowVisible)task.spawn(()=>read(i));else readAt[i]=0}
 async function read(i:number){
  if(busy[i])return
  busy[i]=true;readAt[i]=Date.now()
  try{
   const r=await P.RunAsync({program:PYTHON,cwd:"__WORKDIR__",args:["-I",PLUGIN+"metrics.py",i===2?"--copilot":i?"--quota":"--stats"],timeout:25})
   if(!r.ok)throw Error()
   const result=JSON.parse(r.stdout);checked[i]=result.checked
   if(i===2){accounts=result.value;gitState='無連線';keptAccounts={rows:result.value,at:Date.now()};accountsFailed=false;sign({Copilot:accounts.length>0})}
   else if(i){
    quota=result.value
    sign(Object.fromEntries(names.map((name,k)=>[name,result.login?.[k]!==false])))
    resetAt=(result.ttl as number[][]).map(times=>times.map(seconds=>seconds>0?Date.now()+seconds*1000:0))
    keptQuota={quota:[...quota],resetAt,at:Date.now()};quotaFailed=false
    const rev=++queryGeneration
    // 視窗到期時先移除舊值，幾秒後自動重查。
    for(const [idx,times] of (result.ttl as number[][]).entries()){
     times.forEach((seconds,j)=>{
      if(seconds>0)task.delay(seconds,()=>{
       if(rev!==queryGeneration)return
       const parts=quota[idx].split(" / ")
       parts[j]="—";quota[idx]=parts.join(" / ")
       task.delay(5,()=>{if(rev===queryGeneration)request(1)})
      })
     })
    }
   }
   else {data=result.value;kept={data:result.value,at:Date.now()};statsFailed=false;for(const a of accounts)a.active=a.label===data?.active}
  }catch{
   checked[i]='失敗'
   if(i===2){accounts=[];gitState="未取得";accountsFailed=true}
   else if(i){queryGeneration++;quota=["未取得","未取得"];resetAt=[];quotaFailed=true}
   else {status="無法讀取";data=undefined;statsFailed=true}
  }finally{busy[i]=false}
 }
 function refresh(){task.spawn(()=>read(0));task.spawn(()=>read(1));task.spawn(()=>read(2))}
 // 查額度會啟動 Claude 與 Codex 命令列，等開啟完成後再做，不和 OpenCode 搶資源。
 task.spawn(()=>read(0));task.spawn(()=>read(2));task.delay(3,()=>request(1));readAt[1]=Date.now()
 server.OnEvent("credential.").Connect(()=>{task.delay(0.4,()=>{request(0);request(2)})})
 // 只看有沒有過期或跨日，不會每次都查。
 let day=new Date(Date.now()).toDateString()
 setInterval(()=>{const now=new Date(Date.now()).toDateString();if(now!==day){day=now;readAt[0]=0};catchUp()},300000)
 // 回合結束才重新統計，連續結束的合併成一次。
 let pending=false
 const running=new Set<string>()
 sessions.Changed.Connect(s=>{
  const k=s.serverId+"|"+s.id
  if(s.busy){running.add(k);return}
  if(!running.delete(k))return
  nextInsight=Math.min(nextInsight,Date.now()+(saver?300000:2000))
  if(pending)return
  pending=true
  task.delay(2,()=>{pending=false;request(0)})
 })
 function show(){apiMode=false;cacheMode=false;task.spawn(()=>read(0));D.Open("activity")}
 function toggle(){
  D.Open("copilots")
  task.spawn(()=>read(2))
 }
 ctx.AddDialog({id:"copilots",size:"medium",radius:18,render:v=>frame({w:"full",gap:7,pad:18},[
  frame({direction:"row",w:"full",align:"center",justify:"between"},[ui.text("GitHub Copilot   ·   "+checked[2],{weight:"semibold",size:18}),ui.button({icon:"close",variant:"ghost-muted",label:"關閉",onPress:v.Handler(()=>D.Close())})]),
  frame({direction:"row",w:"full",px:10,justify:"between"},[ui.text("帳號與本機 Token",{size:12,color:"text-weak"}),ui.text("聊天剩餘 / 總額度",{color:"text-weak",size:12})]),
  !accounts.length&&frame({w:"full",direction:"row",gap:8,align:"center",px:10},[
   ui.text(gitState==="查詢中"?"正在查詢帳號…":gitState==="未取得"?"無法取得帳號資料":"尚未登入任何 GitHub Copilot 帳號",{size:13,color:"text-weak",wrap:true,grow:1,w:1}),
   gitState==="未取得"&&ui.button({icon:"refresh",text:"重試",size:"small",variant:"neutral",loading:busy[2],onPress:v.Handler(()=>task.spawn(()=>read(2)))})]),
  ...accounts.map((a,i)=>frame({direction:"row",w:"full",align:"center",justify:"between",gap:18,radius:10,pad:10,fill:a.active?look().done:look().card},[
   frame({gap:4,grow:1,w:1,shrink:true,clip:true},[ui.text((i+1)+"    "+(a.name||a.label),{weight:"semibold",size:14,wrap:true}),ui.text((a.active?"使用中    ":"")+(a.shared?"共用 "+a.shared+"    ":"")+compact(data?.byAccount[a.label]||0)+" Token",{size:12,color:"text-weak"})]),
   frame({w:115,align:"end",gap:4},[ui.text(copilotLeft(a).rest||"—",{size:14,weight:"medium"}),ui.text(copilotLeft(a).text,{size:12,color:copilotLeft(a).low?"status-warning":"text-weak"})])])),
  frame({w:"full",direction:"row",align:"center",justify:"between",pt:4},[ui.text(accounts[0]?.reset?"重設日期  "+accounts[0].reset:"共用帳號的額度相同",{size:12,color:"text-weak"}),
  ui.button({text:"管理供應商",icon:"settings-gear",variant:"ghost-muted",onPress:v.Handler(()=>{D.Close();layout.OpenSettings("providers")})})])
 ])})
 // 端點成功的脈絡結果依對話分開存，舊回應只會寫回自己的對話。
 const contexts=new Map<string,Split>(),requests=new Map<string,number>()
 const loadingContext=new Set<string>(),failedContext=new Set<string>()
 const keyOf=(s:Session)=>s.serverId+"\n"+s.id
 async function loadContext(s:Session){
  const k=keyOf(s),n=(requests.get(k)||0)+1
  requests.set(k,n);loadingContext.add(k)
  let next:Split|undefined,failed=true
  try{
   const r=await server.RequestAsync("GET","/api/experimental/session/"+server.EncodeUri(s.id)+"/context/usage",undefined,{server:s.serverId,directory:s.directory,timeout:8})
   if(r.ok){next=splitContext(r.json);failed=false}
  }catch{}
  if(requests.get(k)!==n)return
  loadingContext.delete(k)
  if(failed)failedContext.add(k)
  else failedContext.delete(k)
  if(next)contexts.set(k,next)
  else contexts.delete(k)
 }
 function loadRouted(){const s=sessions.Routed();if(s)task.spawn(()=>loadContext(s))}
 function context(s:Session|null|undefined):Context{
  const none:Context={state:"empty",used:0,limit:0,split:false,instr:0,chat:0}
  if(!s)return none
  const exact=contexts.get(keyOf(s))
  if(exact)return exact.used>0?{state:"exact",...exact}:none
  const u=s.usage,m=composer.Model()
  const provider=s.usageProviderId||m?.providerId,id=s.usageModelId||m?.modelId
  const used=u?u.input+u.output+u.reasoning+u.cacheRead+u.cacheWrite:0
  if(!used)return none
  return {...none,state:"estimate",used,limit:(provider&&id?models.Get(provider,id)?.contextLimit:0)||0}
 }
 loadRouted()
 sessions.RoutedChanged.Connect(s=>{if(s)task.spawn(()=>loadContext(s))})
 // 只在回合由執行中轉為結束時重讀脈絡。
 // 值是看到它開始執行的時刻，供「本回合耗時」使用。
 const working=new Map<string,number>(),lastTurn=new Map<string,number>(),finished=new Map<string,{title:string,until:number}>()
 sessions.Changed.Connect(s=>{
  const k=keyOf(s)
  if(s.busy){if(!working.has(k))working.set(k,Date.now());return}
  const started=working.get(k)
  if(started===undefined)return
  working.delete(k)
  lastTurn.set(k,Math.round((Date.now()-started)/1000))
  // 面板開著時才記下完成提示。
  if(timer!==null)finished.set(k,{title:s.title||"未命名",until:Date.now()+6000})
  const routed=sessions.Routed()
  // 非目前對話的舊結果直接丟掉，切回去時再讀。
  if(routed&&keyOf(routed)===keyOf(s))task.spawn(()=>loadContext(s))
  else contexts.delete(keyOf(s))
 })
 function openUsage(toggling:boolean){
  if(!toggling||!popover.IsOpen("usage"))loadRouted()
  const spec={id:"usage",anchorKey:"usage-ring",triggerKey:"usage-ring",side:"top" as const,align:"end" as const}
  if(toggling)popover.Toggle(spec)
  else popover.Open(spec)
 }
 ctx.AddSlot({id:"usage-ring",at:"composer.toolbar",order:1,render:(v,p)=>{
  const c=context(p.sessionId?sessions.Get(p.sessionId,p.server):null)
  const name="脈絡用量："+summary(c),high=!!c.limit&&c.state!=="empty"&&100*c.used/c.limit>=85
  const ring=frame({key:"usage-ring",direction:"row",align:"center",gap:6,role:"button",focusable:true,label:name,cursor:"pointer",px:6,py:4,radius:6,hover:"surface-hover",onPress:v.Handler(()=>openUsage(true))},[
   ui.progressCircle({percentage:c.limit?Math.min(100,100*c.used/c.limit):0,size:20,strokeWidth:2.5,progress:high?"status-warning":"icon-weak"}),
   // 平常只留圓圈，快滿了才顯示數字。
   high&&ui.text(percentText(c),{size:13,weight:"medium",tabular:true,color:"status-warning"})])
  // 滑過去直接顯示完整卡片；點開浮窗時不重疊。
  return frame({key:"usage-end",direction:"row",grow:1000,justify:"end",align:"center"},[ui.tooltip({side:"top",align:"end",gap:8,disabled:popover.IsOpen("usage")},[ring,frame({w:300,pad:10},[contextBlock(v.dark,c)])])])
 }})
 function contextBlock(dark:boolean,c=context(sessions.Routed())){
  const base=Math.max(c.limit,c.used),known=c.state!=="empty"
  const tone=look().parts
  const segment=(n:number,fill:ui.Color)=>frame({w:`${base?100*n/base:0}%`,h:8,fill})
  const item=(name:string,n:number,fill:ui.Color)=>frame({direction:"row",w:"full",align:"center",gap:8},[
   frame({w:9,h:9,radius:5,fill}),ui.text(name,{size:13,grow:1,w:1}),ui.text(compact(n),{size:13,weight:"semibold",tabular:true})])
  return frame({w:"full",gap:8},[
   ui.text("上下文用量"+(c.state==="estimate"?"（估算）":""),{size:13,color:"text-weak"}),
   !known?ui.text("尚無對話用量",{size:13,color:"text-weak"}):frame({direction:"row",w:"full",justify:"between",align:"center"},[
    ui.text(c.limit?percentText(c)+" 已用":compact(c.used)+" Token",{size:15,weight:"semibold"}),
    ui.text(c.limit?compact(c.used)+" / "+compact(c.limit)+" Token":"未提供上限",{size:13,color:"text-weak"})]),
   known&&!!c.limit&&frame({direction:"row",w:"full",h:8,radius:4,clip:true,fill:tone.free},c.split?[segment(c.instr,tone.instr),segment(c.chat,tone.chat)]:[segment(c.used,tone.chat)]),
   ...(c.split?[item("指令與工具",c.instr,tone.instr),item("對話",c.chat,tone.chat),item("剩餘",Math.max(0,c.limit-c.used),tone.free)]:[])])
 }
 function warning(){return frame({direction:"row",align:"center",gap:3},[ui.icon("warning",{size:12,color:"status-warning"}),ui.text("偏低",{size:11,color:"status-warning"})])}
 function quotaCell(i:number,j:number,title:string){
  const part=quota[i].split(" / ")[j]||"",left=parseFloat(part.replace("約 ","")),at=resetAt[i]?.[j]||0
  const known=!busy[1]&&Number.isFinite(left),low=known&&left<15
  const value=busy[1]?"查詢中…":known?part:at&&Date.now()>=at?"已重設":"無法取得"
  return frame({grow:1,w:1,gap:1},[
   ui.text(title,{size:11,color:"text-weak"}),
   ui.text(value,{size:13,weight:"medium",color:low?"status-warning":undefined}),
   low&&warning(),
   known&&at>Date.now()&&ui.text(countdown(at-Date.now()),{size:11,color:"text-weak"})])
 }
 function copilotBlock(v:View){
  const a=accounts.find(x=>x.active),q=a&&copilotLeft(a)
  const low=!!q?.low
  const value=!a?(busy[2]?"查詢中…":accounts.length?"未選擇帳號":"無法取得"):a.used==="不限量"?"不限量":!q!.known?"無法取得":"本月剩餘 "+q!.text+(q!.rest?"（"+q!.rest+"）":"")
  return frame({w:"full",gap:2,px:8,py:6,radius:8,role:"button",focusable:true,label:"GitHub Copilot 帳號詳情",cursor:"pointer",hover:"surface-hover",onPress:v.Handler(()=>{popover.Close();toggle()})},[
   frame({direction:"row",w:"full",justify:"between",align:"center"},[ui.text("Copilot",{size:13,weight:"medium"}),ui.icon("chevron-right",{size:14})]),
   ui.text(value,{size:13,wrap:true,color:low?"status-warning":undefined}),
   low&&warning(),
   !!a?.reset&&ui.text("重設日期  "+a.reset,{size:11,color:"text-weak"})])
 }
 // 浮窗自己畫底色、邊框與陰影，才不會融進背景。
 const surface=(_dark:boolean)=>({fill:look().card,border:look().line,borderWidth:1,radius:12,shadow:"floating"} as const)
 const divider=(_dark:boolean)=>frame({w:"full",h:1,fill:look().track})
 ctx.AddPopover({id:"usage",title:"用量",width:320,render:v=>frame({w:"full",gap:10,pad:14,...surface(v.dark),enter:enter(motion(v.reducedMotion))},[
  contextBlock(v.dark),
  divider(v.dark),
  ...(names.some(cliOn)?[ui.text("剩餘額度",{weight:"semibold"}),
  ...names.map((name,i)=>cliOn(name)&&frame({direction:"row",w:"full",align:"start",gap:8},[
   ui.text(name,{size:13,w:56}),quotaCell(i,0,"5 小時"),quotaCell(i,1,"每週")])),
  divider(v.dark)]:[]),
  ...(copilotOn()?[copilotBlock(v),divider(v.dark)]:[]),
  frame({direction:"row",w:"full",align:"center",justify:"between",gap:6},[
   ui.text("更新  "+checked[1],{size:11,color:"text-weak",wrap:true,grow:1,w:1}),
   ui.button({icon:"refresh",label:"重新整理",size:"small",variant:"ghost-muted",loading:busy.some(Boolean),onPress:v.Handler(()=>{refresh();loadRouted()})})]),
  ui.button({text:"全部 Token 統計",icon:"dot-grid",variant:"ghost-muted",onPress:v.Handler(()=>{popover.Close();show()})}),
  ui.button({text:"開啟監控",icon:"monitor",variant:"ghost-muted",onPress:v.Handler(()=>{popover.Close();openMonitor()})})])})
 // 子工作階段也可能在等，依伺服器與 id 去除重複。
 function waiting(){
  const seen=new Map<string,Session>()
  for(const s of sessions.List())if(s.status==="waiting-permission"||s.status==="waiting-question")seen.set(keyOf(s),s)
  return [...seen.values()]
 }
 const openSession=(s:{serverId:string,id:string,directory:string})=>tabs.Open({server:s.serverId,sessionId:s.id,directory:s.directory,focus:true})
 ctx.AddPopover({id:"waiting",title:"等你處理",width:280,render:v=>{
  const list=waiting()
  return frame({w:"full",gap:2,pad:8,...surface(v.dark)},list.length?list.map(s=>
   frame({w:"full",gap:2,pad:6,radius:6,role:"button",focusable:true,cursor:"pointer",hover:"surface-hover",onPress:v.Handler(()=>{popover.Close();openSession(s)})},[
    ui.text(s.title||"未命名",{size:13,wrap:true}),ui.text(s.status==="waiting-permission"?"等你核准":"等你回答",{size:11,color:"status-warning"})])):[ui.text("目前沒有等你處理的工作階段",{size:12,color:"text-weak",wrap:true,pad:6})])
 }})
 // 側欄常駐的 CLI 剩餘、Copilot 目前帳號與全部 Token（沿用 1.5.0 的內容與點擊行為）。
 // 和上面兩列一樣顯示「剩餘」與長條；帳號放在提示裡。
 function currentCopilot(v:View){
  const i=accounts.findIndex(a=>a.active),a=accounts[i],q=a?copilotLeft(a):undefined
  const known=!!q?.known,left=q?.left||0,low=!!q?.low,rest=q?.rest,color=low?"status-warning":undefined
  return frame({key:"copilot-current",w:"full",h:32,direction:"row",align:"center",gap:12,radius:6,hover:"surface-hover",role:"button",focusable:true,label:"GitHub Copilot 目前帳號",help:a?"帳號 "+(i+1)+" · 剩餘 "+q!.text+(rest?"（"+rest+"）":""):"GitHub Copilot 帳號",cursor:"pointer",onPress:v.Handler(toggle)},[
   frame({w:46},[ui.text("Copilot",{size:13})]),
   known?frame({grow:1,w:1,gap:3},[
    frame({direction:"row",w:"full",align:"center",gap:4},[ui.text(left+"%",{size:12,color,tabular:true}),low&&ui.icon("warning",{size:12,color:"status-warning",label:"偏低"}),frame({grow:1,w:1}),!!rest&&ui.text(rest,{size:12,color:"text-weak",tabular:true})]),
    frame({w:"full",h:3,radius:2,clip:true,fill:"border-weak"},[frame({w:`${Math.min(100,left)}%`,h:3,radius:2,fill:color||"text-weak"})])]):
   ui.text(a?a.used||"未取得":accounts.length?"未選擇帳號":gitState,{size:12,color:"text-weak",grow:1,w:1,truncate:true})])
 }
 // 左下角：每一列左右都對齊同一條邊。
 function footerCell(i:number,j:number){
  const parts=quota[i].split(" / "),part=parts[j]||"",left=parseFloat(part.replace("約 ",""))
  const known=!busy[1]&&Number.isFinite(left),low=known&&left<15
  const color=low?"status-warning":undefined
  return frame({grow:1,w:1,gap:3},[
   frame({direction:"row",align:"center",gap:4},[
    ui.text(busy[1]?"查詢中…":part||(parts.length<2?quota[i]:"—"),{size:12,color:color||(known?undefined:"text-weak"),tabular:true}),
    low&&ui.icon("warning",{size:12,color:"status-warning",label:"偏低"})]),
   frame({w:"full",h:3,radius:2,clip:true,fill:"border-weak"},[known&&frame({w:`${Math.max(0,Math.min(100,left))}%`,h:3,radius:2,fill:color||"text-weak"})])])
 }
 // 左下角可收成一列；展開或收合會記住，預設展開。
 const folded=store.Value<boolean>("footerFolded",false)
 function foldedRow(v:View){
  const part=(name:string,i:number)=>{
   if(!cliOn(name))return null
   // 優先顯示 5 小時剩餘，沒有時改顯示每週；任一項偏低都標示。
   const left=quota[i].split(" / ").map(x=>parseFloat(x.replace("約 ",""))),value=left.find(Number.isFinite),low=left.some(x=>x<15)
   return frame({key:"fold-"+name,direction:"row",align:"center",gap:4},[ui.text(name,{size:12,color:"text-weak"}),ui.text(busy[1]?"…":value===undefined?"—":value+"%",{size:12,tabular:true,color:low?"status-warning":undefined})])
  }
  return frame({key:"footer-expand",w:"full",h:30,direction:"row",align:"center",gap:8,radius:6,hover:"surface-hover",role:"button",focusable:true,label:"展開用量",help:"展開額度、Copilot 與全部 Token",cursor:"pointer",onPress:v.Handler(()=>folded.Set(false))},[
   ui.icon("stats",{size:16,color:"text-weak"}),frame({grow:1,w:1,direction:"row",align:"center",gap:10},names.some(cliOn)?names.map(part):[ui.text("用量",{size:12,color:"text-weak"})]),ui.icon("chevron-right",{size:14,color:"text-weak"})])
 }
 ctx.AddSlot({id:"account",at:"sidebar.footer",order:1,render:v=>{
  const n=waiting().length,label=(t:string)=>ui.text(t,{size:12,color:"text-weak"})
  const alert=n>0&&ui.button({key:"waiting",text:n+" 個等你處理",icon:"warning",size:"small",variant:"ghost",onPress:v.Handler(()=>popover.Toggle({id:"waiting",anchorKey:"waiting",triggerKey:"waiting",side:"top"}))})
  if(folded.Get())return frame({w:"full",gap:2,px:10,py:2},[alert,foldedRow(v)])
  const cli=names.some(cliOn),linked=copilotOn()
  return frame({w:"full",gap:2,px:10,py:2},[
   alert,
   (cli||linked)&&frame({w:"full",h:24,direction:"row",align:"center",gap:12,help:"CLI 剩餘額度"},[
    frame({key:"footer-fold",w:46,h:24,direction:"row",align:"center",gap:2,role:"button",focusable:true,label:"收合用量",help:"收成一列",cursor:"pointer",onPress:v.Handler(()=>folded.Set(true))},[label("剩餘"),ui.icon("chevron-down",{size:12,color:"text-weak"})]),frame({grow:1,w:1},[cli&&label("5 小時")]),
    frame({grow:1,w:1,direction:"row",justify:"between",align:"center"},[cli?label("7 天"):frame({}),frame({key:"quota-refresh",w:20,h:20,align:"end",justify:"center",role:"button",focusable:true,label:"透過本機 CLI 重新查詢額度",help:"重新查詢額度",cursor:"pointer",onPress:v.Handler(()=>{if(!busy[1])refresh()})},[busy[1]?ui.loader({size:14}):ui.icon("refresh",{size:14,color:"text-weak"})])])]),
   ...names.map((name,i)=>cliOn(name)&&frame({key:"quota-"+name,w:"full",h:32,direction:"row",align:"center",gap:12},[
    frame({w:46},[ui.text(name,{size:13})]),footerCell(i,0),footerCell(i,1)])),
   linked&&currentCopilot(v),
   (cli||linked)&&ui.divider(),
   frame({key:"tokens",w:"full",h:30,direction:"row",align:"center",gap:8,radius:6,hover:"surface-hover",role:"button",focusable:true,label:"全部 Token 統計",cursor:"pointer",onPress:v.Handler(show)},[
    ui.icon("stats",{size:16,color:"text-weak"}),ui.text("全部 Token",{size:13,grow:1,w:1}),ui.text(data?compact(data.total):status,{size:13,color:"text-weak",tabular:true})])])
 }})
 ctx.AddCommand({id:"context-usage",title:"查看脈絡用量",group:"工作台",slash:{name:"context-usage"},run:()=>{
  if(composer.Active())openUsage(false)
  else toast.Info("脈絡用量",summary(context(sessions.Routed())))
 }})
 ctx.AddCommand({id:"activity",title:"全部 Token 統計",group:"工作台",slash:{name:"tokens"},run:show})
 // 每格一天，欄為週；weeks 只畫最近幾週。
 function heat(v:View,d:Stats,weeks:number,cell:number){
  const vals=d.series[mode],max=Math.max(1,...vals),ramp=heatRamp(),weekly=mode===1,from=53-weeks
  return frame({key:"heat",w:"full",gap:3},Array.from({length:weekly?1:7},(_,y)=>frame({w:"full",direction:"row",gap:3},Array.from({length:weeks},(_,x)=>{
   const c=x+from,j=weekly?c:c*7+y,n=vals[j]??-1,date=d.dates[weekly?c*7:j]||"",now=!weekly&&date===d.asOf
   return ui.tooltip({grow:1,w:1,side:"top"},[frame({w:"full",h:weekly?cell*7+18:cell,radius:3,border:now?look().hot:undefined,borderWidth:now?1:0,fill:n<0?"#00000000":ramp[n<=0?0:Math.ceil(5*Math.sqrt(n/max))]}),ui.text(date+(weekly?" 當週":"")+(n<0?"":" · "+compact(n)+" Token"))])
  }))))
 }
 // 週一至週日由上到下，未來日期留白。
 function board(v:View){
  const d=data
  if(!d)return frame({w:"full",gap:8,pad:16,align:"center"},status==="無法讀取"?[
   ui.text("無法讀取本機用量",{weight:"semibold"}),ui.text("請確認本機 Python 與 OpenCode 資料庫可讀取，再重試。",{size:12,color:"text-weak",wrap:true}),
   ui.button({icon:"refresh",text:"重試",variant:"neutral",loading:busy[0],onPress:v.Handler(()=>task.spawn(()=>read(0)))})]:[ui.loader({label:"讀取中"}),ui.text(status,{size:12,color:"text-weak"})])
  const vals=d.series[mode],max=Math.max(1,...vals)
  const ramp:ui.Color[]=look().heat
  const labels=["每日","每週","累計"]
  const metrics=[["累計 Token",compact(d.total)],["單日最高",compact(d.peak)],["最長任務",longestTask(d)],["最長連續",d.best+" 天"],["目前連續",d.run+" 天"]]
  return frame({w:"full",gap:8,pad:12},[
   frame({w:"full",direction:"row",justify:"between",align:"center"},[
    ui.text("Token 活動",{size:20,weight:"semibold"}),ui.text(d.dates[0]+"  —  "+d.asOf+"   ·   近 53 週",{size:13,color:"text-weak"}),ui.button({icon:"refresh",text:"更新",variant:"ghost-muted",onPress:v.Handler(refresh)})]),
   frame({direction:"row",w:"full",justify:"between",gap:5,radius:16,border:look().line,borderWidth:1,py:16,px:8},metrics.map(m=>frame({align:"center",grow:1,gap:6},[ui.text(m[1],{weight:"semibold",size:16}),ui.text(m[0],{size:12,color:"text-weak"})]))),
   frame({w:"full",direction:"row",align:"center",justify:"between"},[
    ui.text("今日 "+compact(d.today)+"    本月 "+compact(d.month)+"    今年 "+compact(d.year),{size:13}),frame({direction:"row",gap:2},labels.map((s,i)=>ui.button({text:s,pressed:i===mode,variant:i===mode?"ghost":"ghost-muted",size:"small",onPress:v.Handler(()=>{mode=i})}))) ]),
   frame({w:"full",gap:3},Array.from({length:mode===1?1:7},(_,r)=>frame({w:"full",direction:"row",gap:3},Array.from({length:53},(_,c)=>{
    const j=mode===1?c:c*7+r,n=vals[j],date=d.dates[mode===1?c*7:j]
    const fill=n<=0?0:Math.ceil(5*Math.sqrt(n/max))
    return ui.tooltip({grow:1,w:1,side:"top"},[frame({w:"full",h:mode===1?92:13,radius:3,border:mode!==1&&date===d.asOf?look().hot:undefined,borderWidth:mode!==1&&date===d.asOf?1:0,fill:n<0?"#00000000":ramp[fill]}),ui.text(n<0?date:date+(mode===1?" 當週":"")+" · "+compact(n)+" Token")])
   })))),
   frame({direction:"row",justify:"between",w:"full"},Array.from({length:12},(_,i)=>ui.text((d.dates[Math.floor(i*371/12)+14].slice(5,7)==="01"?d.dates[Math.floor(i*371/12)+14].slice(0,4)+" / ":"")+Number(d.dates[Math.floor(i*371/12)+14].slice(5,7))+"月",{size:11,color:"text-weak"}))),
   copilotOn()&&ui.text("Copilot 聊天剩餘    ·    帳號 / 額度 / 本機 Token",{weight:"semibold"}),
   ...accounts.map((a,i)=>frame({direction:"row",w:"full",justify:"between"},[
    ui.text((i+1)+"   "+(a.name||a.label)+(a.active?"  ·  使用中":"")+(a.shared?"  ·  共用 "+a.shared:""),{size:13}),
    ui.text(copilotLeft(a).rest+"   "+copilotLeft(a).text+"    ·    "+compact(d.byAccount[a.label]||0)+" Token",{size:13})])),
   frame({direction:"row",w:"full",align:"center",justify:"between"},[ui.text("全部供應商   "+compact(d.total)+" Token",{weight:"semibold"}),ui.button({text:splitModels?"依供應商":"依模型",icon:"sliders",size:"small",variant:"ghost",onPress:v.Handler(()=>{splitModels=!splitModels})})]),
   ui.text("本機每 30 秒 · "+checked[0]+(names.some(cliOn)?"  ·  CLI 查詢 · "+checked[1]:"")+(copilotOn()?"  ·  Copilot "+checked[2]:""),{size:12,wrap:true,color:"text-weak"}),
   names.some(cliOn)&&ui.text("啟動時及每 30 分鐘由 "+names.filter(cliOn).map(n=>n==="GPT"?"Codex":"Claude Code").join(" 與 ")+" CLI 查詢，按更新可立即重查。— 代表已重設或未取得。",{size:12,color:"text-weak",wrap:true}),
   ...(splitModels?d.models:d.providers).map(p=>frame({direction:"row",justify:"between",w:"full"},[ui.text(p[0],{grow:1,w:1,wrap:true}),ui.text(compact(p[1]))])),
   ui.text(d.completedTurns?"已計時 "+d.completedTurns+" 輪，從提問計至同輪最後一則已完成的回覆，無 Token 也計時。":"尚無可計時的完整回覆。收到回覆後會自動更新。",{size:13,wrap:true,color:"text-weak"}),
   ui.text("統計本機 OpenCode 保留的對話，含封存。已刪除的對話及其他應用程式不計入。",{size:12,wrap:true,color:"text-weak"})])
 }
 function apiView(v:View,d:Stats){
  const names:Record<string,string>={"amd-radeon":"Radeon Cloud","radeon-cloud":"Radeon Cloud","zro":"Moonmath","uedu":"Uedu_Code","cloudflare-workers-ai":"Cloudflare Workers AI","google":"Google","nvidia":"NVIDIA","groq":"Groq"}
  const card=look().card
  const tile=([pid,a]:[string,ApiTotals])=>frame({grow:1,w:1,fill:card,radius:11,pad:11,gap:4},[
    frame({direction:"row",w:"full",align:"center",justify:"between",gap:8},[
     ui.text(names[pid]||pid,{weight:"medium",w:1,grow:1,wrap:true}),
     ui.text(a.reported?compact(a.total)+" Token":a.missing?"未回報":"尚無紀錄",{size:14,weight:"semibold",color:a.reported?look().ok:"text-weak"})]),
    ui.text(pid+"   ·   "+a.count+" 筆金鑰   ·   "+a.reported+" 步有用量   ·   "+a.missing+" 步無數值",{size:12,wrap:true,color:"text-weak"}),
    !!a.reported&&ui.text("輸入 "+compact(a.input)+"   輸出 "+compact(a.output)+"   推理 "+compact(a.reasoning)+"   快取讀取 "+compact(a.read)+"   寫入 "+compact(a.write),{size:13,wrap:true})])
  return frame({w:"full",gap:10,pad:12,scrollY:true},[
   frame({w:"full",direction:"row",align:"center",justify:"between"},[
    ui.text("API 用量",{weight:"semibold",size:19}),ui.button({icon:"refresh",text:"重新偵測",variant:"ghost",onPress:v.Handler(()=>task.spawn(()=>read(0)))})]),
   frame({w:"full",gap:5,pad:14,radius:12,fill:card},[
    ui.text(compact(d.apiTotal)+" Token",{size:22,weight:"semibold"}),
    ui.text(d.api.length+" 組供應商設定  ·  "+d.api.reduce((s,p)=>s+p[1].count,0)+" 筆金鑰  ·  本機 "+checked[0],{size:13,wrap:true}),
    ui.text("含推定 "+d.inferred+"  ·  其他登入 "+d.other+"  ·  無法歸類 "+d.unknown+"  ·  未回報或全零 "+d.missing+" 步",{size:12,color:"text-weak",wrap:true})]),
   ui.text("依本機 OpenCode 回報累計。金鑰數只代表已儲存，不驗證有效性，也不代表剩餘額度。",{size:12,color:"text-weak",wrap:true}),
   !d.api.length&&ui.text("尚未設定任何 API 金鑰。",{size:13,color:"text-weak"}),
   ...Array.from({length:Math.ceil(d.api.length/2)},(_,i)=>frame({w:"full",direction:"row",gap:10,align:"stretch"},[tile(d.api[2*i]),d.api[2*i+1]?tile(d.api[2*i+1]):frame({grow:1,w:1})])),
   ui.text("若缺少憑證編號，僅在該供應商目前只有金鑰登入時推定為 API。其他程式的用量與已刪除的對話不計入。",{size:12,wrap:true,color:"text-weak"})])
 }
 function cacheView(v:View,d:Stats){
  const selected=d.cacheModels.find(m=>m.id===cacheModel)
  const source=selected?selected.days:d.cacheAll
  const start=d.dates.indexOf(d.asOf)-cacheRange+1
  const cutoff=d.dates[Math.max(start,0)]
  const rows=source.filter(r=>r[0]>=cutoff)
  const input=rows.reduce((n,r)=>n+r[1],0)
  const cached=rows.reduce((n,r)=>n+r[2],0)
  const written=rows.reduce((n,r)=>n+r[3],0)
  const missing=rows.reduce((n,r)=>n+r[4],0)
  const measured=rows.filter(r=>r[1]+r[2]+r[3]>0)
  const rate=(i:number,r:number,w:number)=>i+r+w>0?100*r/(i+r+w):0
  // 圖表座標軸是原始數字，換算成萬或億再畫。
  const most=Math.max(0,...measured.flatMap(r=>[r[1],r[2]])),[unit,unitName]:[number,string]=most>=1e8?[1e8,"億"]:most>=1e4?[1e4,"萬"]:[1,""],scaled=(n:number)=>Math.round(n/unit*100)/100
  function selectModel(){
   task.spawn(async()=>{
    const value=await D.SelectAsync({title:"選擇模型",placeholder:"搜尋供應商或模型",value:cacheModel||"all",options:[
     {value:"all",label:"全部模型"},
     ...d.cacheModels.map(m=>({value:m.id,label:m.label}))
    ]})
    if(value!==null&&value!==undefined)cacheModel=value==="all"?"":value
   })
  }
  const dayLabels=measured.map((r,i)=>i===0||i===measured.length-1||i%Math.ceil(measured.length/6)===0?r[0].slice(5):"")
  const green=look().ok,blue=look().blue
  const card=look().card
  function metric(label:string,value:string,color:ui.Color){
   return frame({grow:1,w:1,gap:4,pad:9,radius:9,fill:card},[ui.text(label,{size:12,color:"text-weak"}),ui.text(value,{size:15,weight:"semibold",color})])
  }
  return frame({w:"full",gap:7,pad:10},[
   frame({direction:"row",w:"full",gap:6,align:"center"},[
    ui.button({icon:"models",text:selected?.label||"全部模型",variant:"ghost",onPress:v.Handler(selectModel)}),
    ...[7,30,90].map(n=>ui.button({pressed:n===cacheRange,text:"近 "+n+" 天",size:"small",variant:n===cacheRange?"ghost":"ghost-muted",onPress:v.Handler(()=>{cacheRange=n})}))
   ]),
   frame({direction:"row",w:"full",gap:6},[
    metric("快取命中率",measured.length?rate(input,cached,written).toFixed(1)+"%":"—",green),
    metric("快取讀取量",measured.length?compact(cached)+" Token":"—",green),
    metric("一般輸入量",measured.length?compact(input)+" Token":"—",blue)
   ]),
   ...(measured.length>1?[
    ui.text("每日快取命中率",{size:12,weight:"semibold"}),
    ui.chart({kind:"line",w:"full",height:130,range:[0,100],labels:dayLabels,series:[{name:"命中率 (%)",values:measured.map(r=>rate(r[1],r[2],r[3])),color:green}]}),
    ui.text("每日 Token 量"+(unitName?"（"+unitName+"）":"")+" · 快取讀取（綠）／一般輸入（藍）",{size:12,weight:"semibold"}),
    ui.chart({kind:"line",w:"full",height:130,labels:dayLabels,series:[
     {name:"快取讀取",values:measured.map(r=>scaled(r[2])),color:green},
     {name:"一般輸入",values:measured.map(r=>scaled(r[1])),color:blue}
    ]})
   ]:[ui.text(measured.length?"目前只有 1 天有資料，新增其他日期後會顯示趨勢。":"這段期間沒有可計算的快取資料。",{size:13,wrap:true,color:"text-weak"})]),
   ui.text(cutoff+" 至 "+d.asOf+"  ·  "+measured.length+" 天有資料  ·  "+missing+" 筆未完整回報",{size:12,color:"text-weak",wrap:true}),
   ui.text("命中率＝快取讀取 ÷（一般輸入＋快取讀取＋快取寫入）。圖表只顯示有資料的日期。",{size:12,color:"text-weak",wrap:true})
  ])
 }
 function page(v:View){
  return frame({w:"full",gap:3},[
   frame({direction:"row",w:"full",gap:6,px:12,align:"center"},[
    ui.button({text:"全部 Token",icon:"dot-grid",pressed:!apiMode&&!cacheMode,variant:apiMode||cacheMode?"ghost-muted":"ghost",onPress:v.Handler(()=>{apiMode=false;cacheMode=false})}),
    (apiOn()||apiMode)&&ui.button({text:"API 用量",icon:"providers",pressed:apiMode,variant:apiMode?"ghost":"ghost-muted",onPress:v.Handler(()=>{apiMode=true;cacheMode=false;task.spawn(()=>read(0))})}),
    ui.button({text:"快取趨勢",icon:"status",pressed:cacheMode,variant:cacheMode?"ghost":"ghost-muted",onPress:v.Handler(()=>{cacheMode=true;apiMode=false;task.spawn(()=>read(0))})})]),
   data&&cacheMode?cacheView(v,data):apiMode&&data?apiView(v,data):board(v)])
 }
 ctx.AddCommand({id:"api-usage",title:"偵測 API Token 用量",group:"工作台",slash:{name:"api-usage"},run:()=>{apiMode=true;cacheMode=false;task.spawn(()=>read(0));D.Open("activity")}})
 ctx.AddCommand({id:"cache-trends",title:"依模型查看快取趨勢",group:"工作台",slash:{name:"cache-trends"},run:()=>{cacheMode=true;apiMode=false;task.spawn(()=>read(0));D.Open("activity")}})
 ctx.AddSettingsPage({id:"usage",title:"Token 統計",icon:"dot-grid",render:page})
 // ── 監控面板：只在面板開著且視窗可見時取樣 ──
 type Source={data?:any,at:number,error:boolean,stale?:boolean,reason?:string}
 const sources:Record<string,Source>={}
 let timer:number|null=null,editing=false,signature=""
 let nextSystem=0,nextServices=0,nextPaint=0,needContext=false,generation=0
 let sampling=false,prevCpu:number[]|null=null
 let deltas:Connection[]=[],deltaError=false,deltaAt=0,loadingServices=false
 const buckets=new Map<string,Map<number,number>>()
 const order=()=>{const saved=prefs.Get().order.filter(id=>cardIds.includes(id));return [...saved,...cardIds.filter(id=>!saved.includes(id))]}
 const shown=()=>order().filter(id=>!prefs.Get().hidden.includes(id))
 const has=(id:string)=>shown().includes(id)
 // 這些卡片沒有登入或沒有資料時自動不顯示，有了就自己出現。
 const auto=["quota","copilot","api","models","pace","tools","services"]
 const vacant=(id:string)=>auto.includes(id)&&model(id).state==="empty"
 // data 為 null 代表查得到但沒有資料。
 function put(id:string,value:any,at=Date.now(),error=false,stale=false){sources[id]={data:value,at,error,stale}}
 function fail(id:string,reason=""){const s=sources[id]||(sources[id]={at:0,error:false});s.error=true;s.reason=reason}
 // 被動來源：只整理手上已有的資料，不另外查詢；不寫入代表仍在載入。
 const collectors:Record<string,()=>void>={
  status(){
   const seen=new Map<string,Session>()
   for(const s of sessions.List())seen.set(keyOf(s),s)
   const all=[...seen.values()],now=Date.now()
   for(const [k,f] of finished)if(f.until<=now)finished.delete(k)
   const kind=(s:Session)=>s.status==="waiting-permission"||s.status==="waiting-question"?"waiting":s.status==="error"?"error":s.busy||s.status==="busy"?"busy":"idle"
   const counts={busy:0,waiting:0,idle:0,error:0}
   for(const s of all)counts[kind(s)]++
   const list=all.filter(s=>kind(s)==="busy"||kind(s)==="waiting").slice(0,8).map(s=>({id:s.id,serverId:s.serverId,directory:s.directory,title:s.title||"未命名",kind:kind(s),ask:s.status==="waiting-permission"?"等你核准":s.status==="waiting-question"?"等你回答":"執行中"}))
   put("status",all.length||finished.size?{counts,list,done:[...finished.values()].map(f=>f.title)}:null)
  },
  speed(){
   if(deltaError){fail("speed");return}
   const s=sessions.Routed(),now=Date.now()
   if(!s){put("speed",null);return}
   const k=keyOf(s),sec=Math.floor(now/1000),mine=buckets.get(k),busy=!!s.busy
   const recent=mine?Array.from({length:30},(_,i)=>Math.round(mine.get(sec-29+i)||0)):[]
   const active=recent.some(n=>n>0)
   const last=mine?recent.slice(-5).reduce((a,b)=>a+b,0)/5:0
   const start=working.get(k),done=lastTurn.get(k)
   if(!busy&&done===undefined&&!active){put("speed",null);return}
   const quiet=busy&&!!mine&&now-deltaAt>10000
   put("speed",{busy,rate:last>0?Math.round(last*10)/10:null,series:active?recent:null,
    elapsed:busy&&start!==undefined?Math.round((now-start)/1000):null,last:busy?null:done??null},quiet?deltaAt:now,false,quiet)
  },
  context(){
   const s=sessions.Routed(),c=context(s),k=s?keyOf(s):""
   if(c.state==="empty"){
    if(loadingContext.has(k))return
    if(failedContext.has(k))fail("context")
    else put("context",null)
    return
   }
   put("context",c,Date.now(),false,!!s?.busy)
  },
  quota(){
   if(!keptQuota){if(quotaFailed)fail("quota");return}
   const now=Date.now(),live=quotaFailed?keptQuota:{quota,resetAt}
   const rows=names.map((name,i)=>({name,on:cliOn(name),cells:["5 小時","每週"].map((title,j)=>{
    const at=live.resetAt[i]?.[j]||0,left=parseFloat((live.quota[i].split(" / ")[j]||"").replace("約 ",""))
    const reset=!!at&&now>=at,known=!reset&&Number.isFinite(left)
    return {title,left:known?left:null,reset,countdown:known&&at?countdown(at-now):""}
   })})).filter(r=>r.on)
   put("quota",rows.length?rows:null,keptQuota.at,quotaFailed,now-keptQuota.at>2400000)
  },
  tokens(){
   if(!kept){if(statsFailed)fail("tokens");return}
   const d=kept.data,end=Date.parse(d.asOf+"T00:00:00Z")
   const inputs=new Map((d.cacheAll||[]).map(r=>[r[0],r] as const)),outputs=new Map((d.outDays||[]).map(r=>[r[0],r] as const))
   const rows=(Number.isFinite(end)?Array.from({length:7},(_,i)=>new Date(end-(6-i)*86400000).toISOString().slice(0,10)):[]).flatMap(day=>{
    const i=inputs.get(day),o=outputs.get(day),measured=!!i&&i[1]+i[2]+i[3]>0
    if(!measured&&!o)return []
    return [{day,input:measured?i![1]:null,read:measured?i![2]:null,output:o?o[1]:null,reasoning:o?o[2]:null}]
   })
   put("tokens",rows.length?{today:d.asOf,rows}:null,kept.at,statsFailed,Date.now()-kept.at>2400000)
  },
  models(){
   if(!kept){if(statsFailed)fail("models");return}
   const all=kept.data.models||[],total=all.reduce((n,m)=>n+m[1],0),rest=all.slice(5).reduce((n,m)=>n+m[1],0)
   const top:[string,number][]=[...all.slice(0,5),...(rest?[["其他",rest] as [string,number]]:[])]
   put("models",total?top.map(m=>({name:m[0],tokens:m[1],share:Math.round(1000*m[1]/total)/10})):null,kept.at,statsFailed,Date.now()-kept.at>2400000)
  },
  pulse(){fromInsight("pulse",d=>d.steps30?{...d.today,hours:d.hours,hour:d.hour}:null)},
  pace(){fromInsight("pace",d=>d.pace?.length?d.pace:null)},
  tools(){fromInsight("tools",d=>d.tools?.length?d.tools:null)},
  activity(){fromStats("activity",d=>d.total&&d.series?.length===3?{total:d.total,peak:d.peak,longest:longestTask(d),best:d.best,run:d.run,month:d.month,year:d.year,asOf:d.asOf}:null)},
  api(){fromStats("api",d=>d.api?.length?{total:d.apiTotal,other:d.other,keys:d.api.reduce((n,x)=>n+x[1].count,0),rows:d.api.map(([id,x])=>({id,name:apiNames[id]||id,keys:x.count,steps:x.reported,tokens:x.reported?x.total:null}))}:null)},
  cache(){fromStats("cache",d=>{
   const picked=d.cacheModels.find(m=>m.id===cacheModel),end=Date.parse(d.asOf+"T00:00:00Z")
   if(!Number.isFinite(end))return null
   const from=new Date(end-(cacheRange-1)*86400000).toISOString().slice(0,10)
   const rows=(picked?picked.days:d.cacheAll).filter(x=>x[0]>=from&&x[1]+x[2]+x[3]>0),sum=(i:1|2|3)=>rows.reduce((n,x)=>n+x[i],0)
   const input=sum(1),read=sum(2),write=sum(3),all=input+read+write
   return all?{name:picked?.label||"全部模型",range:cacheRange,rate:Math.round(1000*read/all)/10,input,read,write,days:rows.map(x=>[x[0].slice(5),Math.round(1000*x[2]/(x[1]+x[2]+x[3]))/10])}:null
  })},
  copilot(){
   if(!keptAccounts){if(accountsFailed)fail("copilot");return}
   put("copilot",keptAccounts.rows.length?keptAccounts.rows.map(a=>({name:a.name||a.label,active:a.label===kept?.data.active||a.active,used:a.used,amount:a.amount||"",tokens:kept?.data.byAccount?.[a.label]||0})):null,keptAccounts.at,accountsFailed,Date.now()-keptAccounts.at>2400000)
  }
 }
 function fromStats(id:string,pick:(d:Stats)=>any){
  if(!kept){if(statsFailed)fail(id);return}
  put(id,pick(kept.data),kept.at,statsFailed,Date.now()-kept.at>2400000)
 }
 function fromInsight(id:string,pick:(d:any)=>any){
  if(!insight){if(insightFailed)fail(id);return}
  put(id,pick(insight.data),insight.at,insightFailed,Date.now()-insight.at>1500000)
 }
 async function loadInsight(){
  if(insightBusy)return
  insightBusy=true
  try{
   const x=await P.RunAsync({program:PYTHON,args:["-I",PLUGIN+"insight.py"],timeout:25})
   if(!x.ok)throw Error()
   insight={data:JSON.parse(x.stdout),at:Date.now()};insightFailed=false
  }catch{insightFailed=true}finally{insightBusy=false}
  paint()
 }
 function unsubscribe(){for(const c of deltas)c.Disconnect();deltas=[];buckets.clear();deltaError=false}
 function subscribe(){
  if(deltas.length||deltaError)return
  try{
   deltas=["session.text.delta","session.reasoning.delta"].map(type=>server.OnEvent<{sessionID:string,delta:string}>(type).Connect(e=>{
    const s=sessions.Routed()
    if(!s||e.data?.sessionID!==s.id||typeof e.data.delta!=="string")return
    const k=keyOf(s),sec=Math.floor(Date.now()/1000),mine=buckets.get(k)||new Map<number,number>()
    mine.set(sec,(mine.get(sec)||0)+estimateTokens(e.data.delta))
    for(const t of mine.keys())if(t<sec-30)mine.delete(t)
    buckets.set(k,mine);deltaAt=Date.now()
   }))
  }catch{deltaError=true}
 }
 // 最近 30 次取樣，寬版畫成走勢。
 const history:{cpu:number[],gpu:number[]}={cpu:[],gpu:[]}
 const remember=(list:number[],value:number|null|undefined)=>{if(typeof value==="number")list.push(value);if(list.length>30)list.shift();return [...list]}
 // 每次取樣跑一次就結束，同時只跑一個。
 function received(line:string,full:boolean){
  let r:any
  try{r=JSON.parse(line)}catch{return false}
  if(!r||typeof r!=="object")return false
  saver=!!r.mmd
  // 依這次偵測結果重排下一次，剛進入省電模式就立刻改 30 秒。
  nextSystem=Date.now()+(saver||!focused||!full||!has("system")?30000:10000)
  if("cpu" in r){
   const label=(x:any)=>typeof x==="string"?x.slice(0,60):""
   const cpu=r.cpu as number[]|null,dt=cpu&&prevCpu?cpu[1]-prevCpu[1]:0
   const value={cpu:dt>0?Math.round(Math.max(0,Math.min(100,100*(1-(cpu![0]-prevCpu![0])/dt)))):typeof r.load==="number"?Math.round(Math.max(0,Math.min(100,r.load))):null,
    mem:r.mem?[gib(r.mem[0]),gib(r.mem[1]),Math.round(100*r.mem[0]/r.mem[1])]:null,
    gpu:r.gpu?[Math.round(r.gpu[0]),gib(r.gpu[1]*1048576),gib(r.gpu[2]*1048576),Math.round(100*r.gpu[1]/r.gpu[2])]:null,
    cpuName:label(r.cpuName),gpuName:label(r.gpuName),
    igpu:r.igpu?{name:label(r.igpu.name),load:typeof r.igpu.load==="number"?Math.round(r.igpu.load):null,used:typeof r.igpu.used!=="number"?"":r.igpu.used<1073741824?Math.round(r.igpu.used/1048576)+" MB":gib(r.igpu.used)+" GB",limit:r.igpu.limit>0?gib(r.igpu.limit)+" GB":""}:null}
   // 第一次沒有使用率時，約 1 秒後補一次。
   if(cpu&&!prevCpu&&value.cpu===null&&!saver)nextSystem=Date.now()+1000
   prevCpu=cpu
   put("system",value.cpu===null&&!value.mem&&!value.gpu?null:{...value,cpuLog:remember(history.cpu,value.cpu),gpuLog:remember(history.gpu,r.gpu?Math.round(r.gpu[0]):null)})
  }
  paint()
  return true
 }
 async function runSample(full:boolean){
  const g=generation
  let r:ProcessOutput|null=null
  try{r=await P.RunAsync({program:PYTHON,args:["-I","-S",PLUGIN+"sysmon.py"],stdin:full?"full\n":"procs\n",timeout:10})}catch{}
  sampling=false
  // 面板關過就丟棄。
  if(g!==generation)return
  if(r?.ok&&received(r.stdout.trim(),full))return
  fail("system",r?.timedOut?"逾時":!r||r.error||r.code===undefined?"啟動失敗":r.ok?"輸出格式不符":"結束碼 "+r.code)
  paint()
 }
 function sample(now:number){
  if(sampling||now<nextSystem)return
  // 系統卡片隱藏時只問有沒有 MMD，不讀 CPU、記憶體、GPU。
  const full=has("system")
  nextSystem=now+(saver||!focused||!full?30000:10000);sampling=true
  task.spawn(()=>runSample(full))
 }
 async function loadServices(){
  if(loadingServices)return
  loadingServices=true
  const g=generation,options={directory:composer.Directory()||undefined,timeout:8}
  const get=async(path:string)=>{try{const r=await server.RequestAsync<any>("GET",path,undefined,options);const list=r.ok?(Array.isArray(r.json)?r.json:r.json?.data):null;return Array.isArray(list)?list:null}catch{return null}}
  const [mcp,integrations]=await Promise.all([get("/api/mcp"),get("/api/integration")])
  if(g!==generation)return
  loadingServices=false
  if(!mcp&&!integrations){fail("services");paint();return}
  // 只取名稱與狀態；連線標籤等其他欄位不讀。
  const value={missing:!mcp?"MCP":!integrations?"供應商":"",
   mcp:(mcp||[]).map((m:any)=>({name:String(m.name),status:String(m.status?.status||"unknown")})),
   providers:(integrations||[]).filter((x:any)=>x.connections?.length).map((x:any)=>({name:String(x.name||x.id),auth:x.connections.some((c:any)=>c.status?.status==="needs_auth")}))}
  put("services",value.mcp.length||value.providers.length||value.missing?value:null)
  paint()
 }
 // 畫面要用的內容；時間只在過期時帶入，沒變就不重畫。
 function model(id:string){
  const s=sources[id]
  const state=!s||s.data===undefined?(s?.error?"error":"loading"):s.data===null?(s.error?"error":"empty"):"ok"
  const stale=state==="ok"&&(!!s!.error||!!s!.stale||(id==="system"&&Date.now()-s!.at>(saver||!focused?90000:45000))||(id==="services"&&Date.now()-s!.at>(saver?600000:300000)))
  return {id,state,data:state==="ok"?s!.data:null,stale,time:stale?clock(s!.at):"",reason:state==="error"?s!.reason||"":""}
 }
 function collect(){for(const id of shown())if(collectors[id])try{collectors[id]()}catch{fail(id)}}
 function paint(){
  if(timer===null)return
  collect()
  const next=JSON.stringify([editing,saver,prefs.Get(),shown().map(model)])
  if(next===signature)return
  signature=next
  redraw()
 }
 function tick(){
  if(timer===null)return
  if(!windowVisible||!showing()){stop();refreshSwitch();return}
  const now=Date.now()
  if(has("speed"))subscribe()
  else unsubscribe()
  sample(now)
  if(has("services")&&now>=nextServices){nextServices=now+(saver?300000:120000);task.spawn(loadServices)}
  if(insightIds.some(has)&&now>=nextInsight){nextInsight=now+600000;task.spawn(loadInsight)}
  if(needContext&&has("context")){needContext=false;loadRouted()}
  if(saver&&now<nextPaint)return
  nextPaint=now+30000
  paint()
 }
 function start(){
  if(timer!==null||!windowVisible)return
  nextSystem=nextServices=nextPaint=nextInsight=0;needContext=true;signature=""
  timer=setInterval(tick,1000)
  task.delay(0,tick)
 }
 function stop(){
  if(timer!==null)clearInterval(timer)
  timer=null;generation++;loadingServices=false;prevCpu=null
  unsubscribe();finished.clear()
 }
 // 還沒有對話時沒有原生右側面板，改用視窗右側的位置放同一個監控。
 const homeOpen=store.Value<boolean>("homeMonitor",false),homeWide=store.Value<boolean>("homeMonitorWide",false)
 const atHome=()=>{const kind=app.Route().kind;return kind==="home"||kind==="draft"}
 const showing=()=>atHome()?homeOpen.Get():layout.PanelState("monitor")==="visible"
 function redraw(){monitor.Refresh();side.Refresh();refreshSwitch()}
 function setHome(open:boolean){homeOpen.Set(open);if(open)start();else stop();redraw()}
 function openMonitor(){if(atHome()){setHome(true);return}
  const sid=sessions.Routed()?.id
  if(sid&&dismissed.Get().includes(sid))dismissed.Set(dismissed.Get().filter(x=>x!==sid))
  layout.OpenPanel("monitor");start()
 }
 function change(next:Partial<{order:string[],hidden:string[],animate:boolean}>){
  prefs.Set({...prefs.Get(),...next})
  nextSystem=nextServices=nextPaint=nextInsight=0;needContext=true
  redraw()
  if(timer!==null)task.delay(0,tick)
 }
 function retry(id:string){
  if(sources[id])sources[id].error=false
  if(id==="quota")task.spawn(()=>read(1))
  else if(statIds.includes(id))task.spawn(()=>read(0))
  else if(id==="copilot")task.spawn(()=>read(2))
  else if(insightIds.includes(id))nextInsight=0
  else if(id==="context")loadRouted()
  else if(id==="system")nextSystem=0
  else if(id==="services")nextServices=0
  else if(id==="speed")deltaError=false
  nextPaint=0
  redraw()
  task.delay(0,tick)
 }
 function cardBody(v:View,c:Ink,id:string,d:any,anim:boolean,chart=0){
  const line=(left:string,right:string,color:ui.Color=c.text)=>frame({direction:"row",w:"full",justify:"between",align:"start",gap:8},[
   ui.text(left,{size:12,color:c.weak,grow:1,w:1,wrap:true}),ui.text(right,{size:13,weight:"medium",color,tabular:true})])
  const note=(text:string)=>ui.text(text,{size:12,color:c.weak,wrap:true})
  // 寬度變化由 layout 過渡；減少動態或省電時直接跳到新值。
  const bar=(key:string,percent:number,color:ui.Color)=>frame({w:"full",h:6,radius:3,clip:true,direction:"row",fill:look().track},[
   frame({key,w:`${Math.max(0,Math.min(100,percent))}%`,h:6,fill:color,layout:anim})])
  const number=(key:string,value:number,text:string)=>ui.metric({key,value,text,size:20,weight:"semibold",tabular:true,color:c.text,animate:anim})
  if(id==="status"){
   const n=d.counts
   const cells:[string,number,ui.Color][]=[["執行中",n.busy,c.run],["等你處理",n.waiting,c.warn],["閒置",n.idle,c.text],["錯誤",n.error,c.bad]]
   return [
    frame({direction:"row",w:"full",gap:6},cells.map(x=>frame({grow:1,w:1,align:"center",gap:2},[ui.text(String(x[1]),{size:18,weight:"semibold",color:x[1]?x[2]:c.weak}),ui.text(x[0],{size:11,color:c.weak})]))),
    ...d.list.map((s:any)=>frame({key:s.serverId+s.id,direction:"row",w:"full",align:"center",gap:8,pad:6,radius:6,role:"button",focusable:true,label:"開啟 "+s.title+"（"+s.ask+"）",cursor:"pointer",hover:look().tile,press:look().track,hoverTransition:anim?0.15:0,enter:enter(anim),layout:anim,onPress:v.Handler(()=>openSession(s))},[
     s.kind==="waiting"?ui.icon("warning",{size:14,color:c.warn}):anim?ui.loader({size:12,label:"執行中"}):ui.icon("status-active",{size:14,color:c.run}),
     ui.text(s.title,{size:13,color:c.text,grow:1,w:1,truncate:true}),ui.text(s.ask,{size:11,color:s.kind==="waiting"?c.warn:c.run})])),
    ...d.done.map((title:string)=>frame({key:"done-"+title,direction:"row",w:"full",gap:6,align:"center",enter:enter(anim),exit:anim?"fade spring:0.16:0":undefined},[
     ui.icon("circle-check",{size:14,color:c.ok}),ui.text("剛完成："+title,{size:12,color:c.ok,grow:1,w:1,truncate:true})]))]
  }
  if(id==="speed")return [
   d.rate!==null?frame({direction:"row",gap:6,align:"end"},[number("rate",d.rate,String(d.rate)),note("Token／秒（估算）")])
    :note(d.busy?"尚無資料：正在等待輸出":"目前沒有輸出"),
   d.series&&ui.chart({kind:"sparkline",w:"full",height:28,series:[{name:"Token／秒（估算）",values:d.series,color:c.run}]}),
   d.elapsed!==null&&line("本回合耗時",d.elapsed+" 秒"),
   d.last!==null&&line("上一回合耗時",d.last+" 秒"),
   d.busy&&d.elapsed===null&&line("本回合耗時","尚無資料")]
  if(id==="context")return [
   d.limit?frame({direction:"row",gap:8,align:"end"},[number("ctx",100*d.used/d.limit,percentText(d)),note("已用"+(d.state==="estimate"?"（估算）":""))]):note(compact(d.used)+" Token，未提供上限"+(d.state==="estimate"?"（估算）":"")),
   !!d.limit&&bar("ctx-used",100*d.used/Math.max(d.limit,d.used),100*d.used/d.limit>85?c.warn:c.text),
   !!d.limit&&line("用量",compact(d.used)+" / "+compact(d.limit)),
   ...(d.split?[line("指令與工具",compact(d.instr)),line("對話",compact(d.chat)),line("剩餘",compact(Math.max(0,d.limit-d.used)))]:[])]
  const tiles=(list:[string,string,string?][],per:number)=>Array.from({length:Math.ceil(list.length/per)},(_,i)=>frame({direction:"row",w:"full",gap:12,align:"start"},list.slice(i*per,i*per+per).map(x=>frame({key:x[0],grow:1,w:1,gap:2},[
   ui.text(x[0],{size:11,color:c.weak,truncate:true}),ui.text(x[1],{size:16,weight:"semibold",tabular:true,color:c.text,truncate:true}),!!x[2]&&ui.text(x[2],{size:11,color:c.weak,truncate:true})]))))
  const blue:ui.Color=look().blue
  // 從頂端順時針的圓弧，每段不超過 90 度的貝茲曲線，不用折線近似。
  const curve=(r:number,part:number,o:number)=>{
   const n=Math.max(1,Math.ceil(part*4)),step=2*Math.PI*part/n,k=4/3*Math.tan(step/4)*r,f=(x:number)=>x.toFixed(3)
   let path=""
   for(let i=0;i<=n;i++){
    const t=i*step-Math.PI/2,x=o+r*Math.cos(t),y=o+r*Math.sin(t),dx=-k*Math.sin(t),dy=k*Math.cos(t)
    path+=i?" "+f(x-dx)+" "+f(y-dy)+" "+f(x)+" "+f(y):"M "+f(x)+" "+f(y)
    if(i<n)path+=" C "+f(x+dx)+" "+f(y+dy)
   }
   return path
  }
  if(id==="pulse"){
   // 24 小時時鐘：頂端 0 點、順時針一圈，光芒長度是該小時的 Token。
   const max=Math.max(1,...d.hours),ramp=heatRamp(),best=d.hours.indexOf(Math.max(...d.hours))
   const at=(h:number,r:number)=>{const a=2*Math.PI*h/24-Math.PI/2;return [80+r*Math.cos(a),80+r*Math.sin(a)]}
   const dial=ui.canvas({key:"dial",w:160,h:160,viewBox:[0,0,160,160],label:"今日各時段用量，最忙 "+best+" 點",align:"center",justify:"center",shapes:[
    ...d.hours.map((n:number,h:number)=>({kind:"line" as const,from:at(h,47),to:at(h,n?51+24*Math.sqrt(n/max):49),width:n?7:3,cap:"round" as const,color:n?ramp[1+Math.ceil(4*Math.sqrt(n/max))]:ramp[0]})),
    {kind:"circle" as const,center:at(d.hour,40),radius:2.5,fill:c.run}]},[
     frame({align:"center",gap:2},[ui.text(compact(d.total),{size:17,weight:"semibold",tabular:true,color:c.text}),ui.text("今日 Token",{size:11,color:c.weak})])])
   const mark=(t:string)=>ui.text(t,{size:11,color:c.weak,tabular:true})
   const clockFace=frame({align:"center",gap:0},[mark("0"),frame({direction:"row",align:"center",gap:4},[mark("18"),dial,mark("6")]),mark("12")])
   const stats:[string,string,string?][]=[["昨日",compact(d.before)],["今日輸出",compact(d.output)],["提問",String(d.asked)],["使用對話",String(d.sessions)],["模型步驟",String(d.steps)],["平均每輪",d.turn===null?"尚無資料":span(d.turn)],["工具呼叫",String(d.calls),d.failed?d.failed+" 次失敗":undefined],["工具成功率",d.calls?Math.round(1000*(d.calls-d.failed)/d.calls)/10+"%":"尚無資料"]]
   const side=frame({grow:1,w:chart?1:"full",gap:12},[...tiles(stats,4),note(d.total?"最忙 "+best+"–"+(best+1)+" 點，用了 "+compact(d.hours[best])+"。圓點是現在時刻。":"今天還沒有用量。")])
   return chart?[frame({direction:"row",w:"full",gap:24,align:"center"},[clockFace,side])]:[frame({w:"full",align:"center"},[clockFace]),side]
  }
  if(id==="activity"&&data)return [
   ...tiles([["累計",compact(d.total)],["今年",compact(d.year)],["本月",compact(d.month)],["單日最高",compact(d.peak)],["最長任務",d.longest],["最長連續",d.best+" 天"],["目前連續",d.run+" 天"]],chart?7:4),
   heat(v,data,chart?53:26,chart?13:10),
   frame({direction:"row",w:"full",align:"center",justify:"between"},[note(chart?"近 53 週，滑過格子看當天用量":"近 26 週"),frame({direction:"row",gap:2},["每日","每週","累計"].map((t,i)=>ui.button({key:"mode-"+i,text:t,pressed:i===mode,size:"small",variant:i===mode?"ghost":"ghost-muted",onPress:v.Handler(()=>{mode=i;redraw()})})))])]
  if(id==="activity")return [note("更新中")]
  if(id==="cache")return [
   frame({direction:"row",w:"full",align:"end",justify:"between"},[ui.text(d.rate+"%",{size:28,weight:"semibold",tabular:true,color:c.ok}),frame({direction:"row",gap:0},[7,30,90].map(n=>ui.button({key:"range-"+n,text:n+" 天",pressed:n===d.range,size:"small",variant:n===d.range?"ghost":"ghost-muted",onPress:v.Handler(()=>{cacheRange=n;collect();redraw()})})))]),
   bar("cache-rate",d.rate,c.ok),line("快取讀取",compact(d.read)),line("一般輸入",compact(d.input)),!!d.write&&line("快取寫入",compact(d.write)),
   ...d.days.slice(-3).map((x:any)=>line(x[0],x[1]+"%")),note(d.name)]
  if(id==="pace"){const max=Math.max(...d.map((x:any)=>x[1]));return [...d.map((x:any)=>frame({key:x[0],w:"full",gap:3},[line(x[0],x[1]+" Token／秒"),bar("pace-"+x[0],100*x[1]/max,c.run)])),note("近 30 天平均，含等待第一個字的時間。")]}
  if(id==="tools"){const max=d[0][1];return [...d.map((x:any)=>frame({key:x[0],w:"full",gap:3},[line(x[0]+(x[3]===null?"":" · 平均 "+span(x[3])),x[1]+" 次"+(x[2]?"，"+x[2]+" 失敗":""),x[2]?c.warn:c.text),bar("tool-"+x[0],100*x[1]/max,blue)])),note("近 30 天。")]}
  if(id==="copilot")return d.map((a:any)=>{const q=copilotLeft(a);return frame({key:a.name,w:"full",gap:3},[line(a.name+(a.active?" · 使用中":""),q.known?"剩餘 "+q.text:q.text,q.low?c.warn:c.text),q.known&&bar("copilot-"+a.name,q.left,q.low?c.warn:c.ok),note((q.rest?q.rest+" · ":"")+"本機 "+compact(a.tokens)+" Token")])})
  if(id==="api"){
   // 圓環：API 金鑰與其他登入方式的用量比例；每格一家供應商，一顆圓點是一筆金鑰，有用量才亮。
   const all=d.total+d.other,part=all?d.total/all:0,most=Math.max(1,...d.rows.map((x:any)=>x.tokens||0)),track:ui.Color=look().track
   const legend=(name:string,n:number,color:ui.Color)=>frame({direction:"row",w:"full",align:"center",gap:8},[frame({w:8,h:8,radius:4,fill:color}),ui.text(name,{size:12,color:c.weak,grow:1,w:1,truncate:true}),ui.text(compact(n),{size:13,weight:"medium",tabular:true,color:c.text})])
   const tile=(x:any)=>{
    const twin=d.rows.filter((y:any)=>y.name===x.name).length>1,name=twin?x.id:x.name
    return frame({key:"api-"+x.id,grow:1,w:1,gap:6,px:10,py:8,radius:8,fill:look().tile,helpSide:"top",help:x.name+"（"+x.id+"）· "+x.keys+" 筆金鑰 · "+(x.tokens?compact(x.tokens)+" Token":"尚無紀錄")},[
     ui.text(name,{size:12,color:x.tokens?c.text:c.weak,truncate:true}),
     frame({direction:"row",w:"full",h:14,align:"center",gap:4},[...Array.from({length:Math.min(8,x.keys)},()=>frame({w:7,h:7,radius:4,fill:x.tokens?c.ok:look().idle})),x.keys>8&&ui.text("+"+(x.keys-8),{size:11,color:c.weak}),frame({grow:1,w:1}),!!x.tokens&&ui.text(compact(x.tokens),{size:12,weight:"medium",tabular:true,color:c.ok})]),
     !!x.tokens&&bar("api-bar-"+x.id,100*x.tokens/most,c.ok)])
   }
   return [
    frame({direction:"row",w:"full",align:"center",gap:14},[
     ui.canvas({w:72,h:72,viewBox:[0,0,72,72],align:"center",justify:"center",label:"API 金鑰占全部用量 "+Math.round(100*part)+"%",shapes:[
      {kind:"circle",center:[36,36],radius:31,stroke:all?blue:track,strokeWidth:7},
      ...(part>=1?[{kind:"circle" as const,center:[36,36],radius:31,stroke:c.ok,strokeWidth:7}]:part>0?[{kind:"path" as const,d:curve(31,part,36),stroke:c.ok,strokeWidth:7}]:[])]},[ui.text(part>0&&part<.01?"<1%":Math.round(100*part)+"%",{size:14,weight:"semibold",tabular:true,color:c.text})]),
     frame({grow:1,w:1,gap:6},[legend("API 金鑰",d.total,c.ok),legend("其他登入方式",d.other,blue)])]),
    ...Array.from({length:Math.ceil(d.rows.length/2)},(_,i)=>frame({direction:"row",w:"full",gap:8,align:"stretch"},[tile(d.rows[2*i]),d.rows[2*i+1]?tile(d.rows[2*i+1]):frame({grow:1,w:1})])),
    note("圓點是金鑰，共 "+d.keys+" 筆；亮綠色代表有用量。")]
  }
  if(id==="quota"&&chart){
   // 雙環：外圈 5 小時、內圈每週，畫的是剩餘量。
   return [frame({direction:quotaRow?"row":undefined,w:"full",gap:quotaRow?28:14},d.map((row:any)=>{
    const [a,b]=row.cells,tone=(x:any,base:ui.Color)=>x.left!==null&&x.left<15?c.warn:base,track:ui.Color=look().track
    const ring=(x:any,r:number,color:ui.Color)=>[{kind:"circle" as const,center:[44,44],radius:r,stroke:track,strokeWidth:6},...(x.left>=100?[{kind:"circle" as const,center:[44,44],radius:r,stroke:tone(x,color),strokeWidth:6}]:x.left>0?[{kind:"path" as const,d:curve(r,x.left/100,44),stroke:tone(x,color),strokeWidth:6,cap:"round" as const}]:[])]
    const info=(x:any,color:ui.Color)=>line(x.title+(x.countdown?" · "+x.countdown+"重設":""),x.left!==null?"剩 "+x.left+"%":x.reset?"已重設":"尚無資料",tone(x,color))
    return frame({key:"ring-"+row.name,direction:"row",align:"center",gap:14,...(quotaRow?{grow:1,w:1}:{w:"full" as const})},[
     ui.canvas({w:88,h:88,viewBox:[0,0,88,88],align:"center",justify:"center",label:row.name+" 剩餘額度",shapes:[...ring(a,40,c.ok),...ring(b,31,blue)]},[ui.text(row.name,{size:12,weight:"semibold",color:c.text})]),
     frame({grow:1,w:1,gap:8},[info(a,c.ok),info(b,blue)])])
   }))]
  }
  if(id==="quota")return d.flatMap((row:any)=>row.cells.map((x:any)=>{
   const low=x.left!==null&&x.left<15
   return frame({w:"full",gap:3},[
    line(row.name+" · "+x.title,x.left!==null?"剩 "+x.left+"%"+(low?"（偏低）":""):x.reset?"已重設":"尚無資料",low?c.warn:c.text),
    x.left!==null&&bar(row.name+x.title,x.left,low?c.warn:c.ok),
    !!x.countdown&&note(x.countdown+"重設")])
  }))
  if(id==="tokens"){
   const show=(n:number|null|undefined)=>n===null||n===undefined?"尚無資料":compact(n)
   const sum=(field:string)=>{const list=d.rows.filter((r:any)=>r[field]!==null);return list.length?list.reduce((n:number,r:any)=>n+r[field],0):null}
   const today=d.rows.find((r:any)=>r.day===d.today),charted=d.rows.filter((r:any)=>r.input!==null&&r.output!==null)
   const half=chart||44,max=Math.max(1,...charted.flatMap((r:any)=>[r.input,r.output])),size=(n:number)=>Math.max(2,Math.round(half*n/max))
   const mirror=frame({key:"token-mirror",direction:"row",w:"full",gap:6,align:"center"},charted.map((r:any)=>frame({key:r.day,grow:1,w:1,align:"center",gap:2,helpSide:"top",help:r.day+" · 輸入 "+compact(r.input)+" · 輸出 "+compact(r.output)},[
    frame({w:"full",h:half,justify:"end",align:"center"},[frame({w:"full",maxW:36,h:size(r.input),radius:3,fill:blue})]),
    frame({w:"full",h:half,align:"center"},[frame({w:"full",maxW:36,h:size(r.output),radius:3,fill:c.ok})]),
    ui.text(r.day.slice(5),{size:11,color:c.weak,tabular:true})])))
   return [
    line("今日 輸入 / 輸出",today?show(today.input)+" / "+show(today.output):"尚無資料"),
    line("近 7 天 輸入 / 輸出",show(sum("input"))+" / "+show(sum("output"))),
    line("近 7 天 快取讀取 / 推理",show(sum("read"))+" / "+show(sum("reasoning"))),
    !!charted.length&&mirror,
    !!charted.length&&frame({direction:"row",gap:12},[ui.text("上：輸入",{size:11,color:blue}),ui.text("下：輸出",{size:11,color:c.ok})]),
    note("輸入不含快取讀取；只列有資料的日期。")]
  }
  if(id==="models")return [...d.map((m:any)=>frame({key:m.name,w:"full",gap:3},[line(m.name,m.share+"% · "+compact(m.tokens)),bar(m.name,m.share,c.text)])),note("依本機保留對話的累計 Token。")]
  // 名稱放在項目下一行，太長會換行，不擠到數字。
  const part=(kind:string,name:string,value:string)=>frame({w:"full",gap:1},[line(kind,value),!!name&&ui.text(name,{size:11,color:c.weak,wrap:true})])
  const inner=()=>d.igpu?[part("內顯",d.igpu.name,d.igpu.load===null?"尚無資料":d.igpu.load+"%"),d.igpu.load!==null&&bar("igpu",d.igpu.load,c.text),
   !!d.igpu.used&&line("內顯記憶體（與系統共用）","已用 "+d.igpu.used+(d.igpu.limit?" / 上限 "+d.igpu.limit:""))]:[]
  if(id==="system"&&chart){
   const trend=(name:string,log:number[],color:ui.Color)=>log?.length>1&&ui.chart({key:"trend-"+name,kind:"sparkline",w:"full",height:36,range:[0,100],series:[{name,values:log,color}]})
   return [
    part("CPU",d.cpuName,d.cpu===null?"尚無資料":d.cpu+"%"),d.cpu!==null&&bar("cpu",d.cpu,c.text),trend("CPU",d.cpuLog,c.run),
    ...(d.gpu?[part("GPU",d.gpuName,d.gpu[0]+"%"),bar("gpu",d.gpu[0],c.text),trend("GPU",d.gpuLog,c.ok)]:[]),
    line("記憶體",d.mem?d.mem[0]+" / "+d.mem[1]+" GB（"+d.mem[2]+"%）":"尚無資料"),!!d.mem&&bar("mem",d.mem[2],c.text),
    ...(d.gpu?[line("顯示記憶體",d.gpu[1]+" / "+d.gpu[2]+" GB（"+d.gpu[3]+"%）"),bar("vram",d.gpu[3],c.text)]:[]),
    ...inner(),
    (d.cpuLog?.length>1||d.gpuLog?.length>1)&&note("走勢為面板開啟後最近 30 次取樣。")]
  }
  if(id==="system")return [
   part("CPU",d.cpuName,d.cpu===null?"尚無資料":d.cpu+"%"),d.cpu!==null&&bar("cpu",d.cpu,c.text),
   line("記憶體",d.mem?d.mem[0]+" / "+d.mem[1]+" GB（"+d.mem[2]+"%）":"尚無資料"),!!d.mem&&bar("mem",d.mem[2],c.text),
   ...(d.gpu?[part("GPU",d.gpuName,d.gpu[0]+"%"),bar("gpu",d.gpu[0],c.text),line("顯示記憶體",d.gpu[1]+" / "+d.gpu[2]+" GB（"+d.gpu[3]+"%）"),bar("vram",d.gpu[3],c.text)]:[]),...inner()]
  const mcpStates:Record<string,string>={connected:"✓ 已連線",pending:"… 連線中",disabled:"已停用",needs_auth:"! 需登入",failed:"! 連線失敗"}
  // 每項一個燈號、三欄排列；有問題的另外列在該組最上面並寫明狀況。
  const group=(title:string,list:{name:string,good:boolean,off:boolean,state:string,color:ui.Color}[])=>{
   if(!list.length)return []
   const bad=list.filter(x=>!x.good&&!x.off),rest=list.filter(x=>x.good||x.off),good=list.filter(x=>x.good).length
   return [frame({key:"group-"+title,w:"full",gap:6},[
    frame({direction:"row",w:"full",align:"center",justify:"between"},[ui.text(title,{size:12,color:c.weak}),ui.text(good+" / "+list.length+" 正常",{size:12,weight:"medium",tabular:true,color:bad.length?c.warn:c.ok})]),
    ...bad.map(x=>line(x.name,x.state,x.color)),
    ...Array.from({length:Math.ceil(rest.length/3)},(_,i)=>frame({direction:"row",w:"full",gap:8},Array.from({length:3},(_,j)=>{
     const x=rest[i*3+j]
     return x?frame({key:x.name,grow:1,w:1,h:22,direction:"row",align:"center",gap:8,help:x.name+"："+x.state,helpSide:"top"},[frame({w:7,h:7,radius:4,shrink:false,fill:x.good?c.ok:c.weak}),ui.text(x.name,{size:12,color:x.good?c.text:c.weak,grow:1,w:1,truncate:true})]):frame({grow:1,w:1})
    })))])]
  }
  return [
   ...group("MCP",d.mcp.map((m:any)=>({name:m.name,good:m.status==="connected",off:m.status==="disabled",state:mcpStates[m.status]||"未確認",color:m.status==="failed"?c.bad:m.status==="needs_auth"?c.warn:c.weak}))),
   ...group("供應商",d.providers.map((x:any)=>({name:x.name,good:!x.auth,off:false,state:x.auth?"! 需重新登入":"✓ 已設定",color:c.warn}))),
   !!d.missing&&note(d.missing+" 狀態無法取得")]
 }
 function card(v:View,m:ReturnType<typeof model>,anim:boolean,chart=0){
  const c=ink()
  const again=ui.button({key:"retry-"+m.id,text:"重試",icon:"refresh",size:"small",variant:"neutral",label:"重試"+cardTitles[m.id],loading:(m.id==="quota"&&busy[1])||(statIds.includes(m.id)&&busy[0])||(m.id==="copilot"&&busy[2])||(insightIds.includes(m.id)&&insightBusy),onPress:v.Handler(()=>retry(m.id))})
  return frame({key:"card-"+m.id,w:"full",grow:chart?1:0,gap:chart?10:8,pad:chart?16:12,radius:10,fill:c.card,role:"group",label:cardTitles[m.id],enter:enter(anim),layout:anim},[
   frame({key:"head-"+m.id,direction:"row",w:"full",h:24,align:"center",justify:"between"},[ui.text(cardTitles[m.id],{size:13,weight:"semibold",color:c.text}),
    ["activity","cache","api"].includes(m.id)&&ui.button({key:"more-"+m.id,text:"詳細",label:cardTitles[m.id]+"詳細",size:"small",variant:"ghost-muted",onPress:v.Handler(()=>{apiMode=m.id==="api";cacheMode=m.id==="cache";D.Open("activity")})})]),
   m.stale&&frame({direction:"row",w:"full",gap:6,align:"center"},[ui.icon("warning",{size:12,color:c.warn}),ui.text("資料過期 · 更新於 "+m.time,{size:11,color:c.warn,wrap:true,grow:1,w:1}),again]),
   ...(m.state==="loading"?[frame({direction:"row",gap:8,align:"center"},[anim&&ui.loader({size:12,label:"載入中"}),ui.text("載入中…",{size:12,color:c.weak})])]
    :m.state==="empty"?[ui.text("尚無資料",{size:12,color:c.weak})]
    :m.state==="error"?[ui.text("無法取得"+cardTitles[m.id]+"資料",{size:12,color:c.bad,wrap:true}),!!m.reason&&ui.text("原因："+m.reason,{size:11,color:c.weak,wrap:true}),again]
    :cardBody(v,c,m.id,m.data,anim,chart))])
 }
 function editor(v:View,anim:boolean){
  const c=ink(),ids=order(),hidden=prefs.Get().hidden
  const move=(i:number,step:number)=>{const next=[...ids];[next[i],next[i+step]]=[next[i+step],next[i]];change({order:next})}
  return frame({key:"monitor-editor",w:"full",gap:2,pad:8,radius:10,fill:c.card,enter:enter(anim),exit:anim?"fade spring:0.16:0":undefined},ids.map((id,i)=>{
   const off=hidden.includes(id)
   return frame({key:"edit-"+id,direction:"row",w:"full",gap:4,align:"center",layout:anim},[
    ui.text(cardTitles[id],{size:12,color:off?c.weak:c.text,grow:1,w:1}),
    ui.button({text:off?"已隱藏":vacant(id)?"無資料":"顯示中",icon:off?"circle-ban-sign":"eye",label:(off?"顯示":"隱藏")+cardTitles[id],size:"small",variant:"ghost",onPress:v.Handler(()=>change({hidden:off?hidden.filter(x=>x!==id):[...hidden,id]}))}),
    ui.button({text:"上移",label:"上移"+cardTitles[id],size:"small",variant:"ghost",disabled:i===0,onPress:v.Handler(()=>move(i,-1))}),
    ui.button({text:"下移",label:"下移"+cardTitles[id],size:"small",variant:"ghost",disabled:i===ids.length-1,onPress:v.Handler(()=>move(i,1))})])
  }))
 }
 // 寬版：活動圖占整列、今日用量占兩欄，其餘依寬度排成兩或三欄；多出的高度給每日長條。
 const heights:Record<string,number>={status:170,speed:150,context:200,pulse:240,quota:240,activity:260,tokens:190,cache:270,models:270,pace:270,tools:340,system:330,copilot:330,api:300,services:310}
 // 兩欄時額度獨占整列，兩家並排；三欄時上下排。
 let quotaRow=false
 function wide(v:View,ids:string[],width:number,height:number,anim:boolean){
  const cols=width>=960?3:2,size=(id:string)=>id==="activity"?cols:id==="pulse"?2:1
  const rows:string[][]=[]
  quotaRow=cols===2
  let left=0
  for(const id of ids){
   if(size(id)>left){rows.push([]);left=cols}
   rows[rows.length-1].push(id);left-=size(id)
  }
  const used=rows.reduce((n,row)=>n+Math.max(...row.map(id=>id==="quota"&&quotaRow?140:heights[id]||150))+10,72)
  const half=Math.round(Math.max(56,Math.min(130,56+((height||0)-used)/2)))
  return rows.map(row=>frame({key:"row-"+row[0],direction:"row",w:"full",gap:10,align:"stretch"},row.map(id=>frame({key:"cell-"+id,grow:size(id),w:1},[card(v,model(id),anim,half)]))))
 }
 // 右側面板打開時在背景補上監控分頁；使用者關掉過的對話不再加。
 const dismissed=store.Value<string[]>("monitorClosed",[])
 ctx.AddSlot({id:"monitor-tab",at:"session.panel.end",render:(v,p)=>{
  const sid=p.sessionId
  const wanted=()=>!!sid&&layout.RegionOpen(sid)&&!dismissed.Get().includes(sid)&&!layout.StoredPanels(sid).includes("usageboard:monitor")
  if(wanted())task.delay(0,()=>{if(wanted())layout.OpenPanel("monitor",{sessionId:sid,background:true})})
  return null
 }})
 const monitor=ctx.AddPanel({id:"monitor",title:"監控",icon:"monitor",order:1,width:420,description:"執行狀態、用量與系統資源",onFocus:()=>{start();refreshSwitch()},onClose:p=>{
  const sid=p?.sessionId
  if(sid&&!dismissed.Get().includes(sid))dismissed.Set([...dismissed.Get().slice(-199),sid])
  if(!atHome())stop()
 },render:(v,p)=>monitorBoard(v,p.width,p.height)})
 function monitorBoard(v:View,width:number,height:number,extra:ui.Node[]=[]){
  start()
  const anim=motion(v.reducedMotion),picked=shown(),ids=picked.filter(id=>!vacant(id)),animate=prefs.Get().animate
  // 外框限定在面板高度內才捲得動；內層不壓縮，保留完整內容高度。
  return frame({key:"monitor-scroll",w:"full",h:"full",maxH:height||undefined,scrollY:true},[frame({w:"full",shrink:false,gap:8,pad:12,enter:enter(anim)},[
   frame({direction:"row",w:"full",gap:6,align:"center"},[
    ui.text("監控",{size:16,weight:"semibold",grow:1,w:1}),
    saver&&ui.badge({text:"省電模式",variant:"warning",icon:"warning"}),
    ui.button({text:animate?"動畫：開":"動畫：關",label:"切換動畫",pressed:animate,size:"small",variant:"ghost",onPress:v.Handler(()=>change({animate:!animate}))}),
    ui.button({text:editing?"完成":"自訂",icon:"sliders",label:"自訂監控卡片",pressed:editing,size:"small",variant:"ghost",onPress:v.Handler(()=>{editing=!editing;redraw()})}),...extra]),
   editing&&editor(v,anim),
   !ids.length&&ui.text(picked.length?"目前沒有可顯示的資料，登入服務或開始對話後會自動出現。":"所有卡片都已隱藏，按「自訂」重新顯示。",{size:13,color:"text-weak",wrap:true}),
   ...(width>=640?wide(v,ids,width,height,anim):ids.map(id=>card(v,model(id),anim)))])])
 }
 const side=ctx.AddSlot({id:"home-monitor",at:"window.right",render:(v,p)=>{
  if(!atHome()||!homeOpen.Get())return null
  const wideNow=homeWide.Get(),width=Math.min(wideNow?860:420,Math.max(320,(p.width||1400)-480)),height=p.height||0
  return frame({key:"home-monitor",w:width,h:"full",clip:true},[monitorBoard(v,width,height,[
   ui.button({key:"home-wide",icon:wideNow?"collapse":"expand",label:wideNow?"縮窄監控":"加寬監控",size:"small",variant:"ghost",onPress:v.Handler(()=>{homeWide.Set(!wideNow);redraw()})}),
   ui.button({key:"home-close",icon:"layout-right",pressed:true,label:"關閉監控",size:"small",variant:"ghost",onPress:v.Handler(()=>setHome(false))})])])
 }})
 // 開關一直都在：對話中放在標題列，開關原生右側面板的監控分頁；沒有對話時放在內容區右上角的同一個位置。
 const switchButton=(v:View,key:string)=>{
  const open=showing()
  return ui.button({key,icon:key==="home-switch"?"layout-right":"monitor",label:open?"關閉右側監控":"開啟右側監控",help:open?"關閉監控":"開啟監控",pressed:open,variant:"ghost-muted",onPress:v.Handler(()=>{
   if(atHome())setHome(!homeOpen.Get())
   else if(showing()){layout.HidePanel("monitor");stop()}
   else openMonitor()
   refreshSwitch();task.delay(.3,refreshSwitch)
  })})
 }
 const homeSwitch=ctx.AddSlot({id:"home-switch",at:"window.overlay",render:v=>atHome()&&!homeOpen.Get()?frame({key:"home-switch-pin",pin:{top:42,right:18}},[switchButton(v,"home-switch")]):null})
 const chatSwitch=ctx.AddSlot({id:"chat-switch",at:"session.header",order:30,render:(v,p)=>p.sessionId?switchButton(v,"chat-switch"):null})
 function refreshSwitch(){homeSwitch.Refresh();chatSwitch.Refresh()}
 app.RouteChanged.Connect(()=>{if(!showing())stop();redraw()})
 ctx.AddCommand({id:"monitor",title:"監控",group:"工作台",slash:{name:"monitor"},run:openMonitor})
 app.VisibilityChanged.Connect(visible=>{
  windowVisible=visible
  if(visible)catchUp()
  if(!visible)stop()
  else if(showing()){start();redraw()}
 })
 app.ReducedMotionChanged.Connect(()=>redraw())
 // 視窗不在最前面時，系統取樣由 10 秒放慢到 30 秒。
 ctx.FocusChanged.Connect(v=>{focused=v;if(v)nextSystem=Math.min(nextSystem,Date.now())})
 ctx.AddDialog({id:"activity",size:"x-large",radius:20,render:v=>frame({w:"full",pad:10},[frame({direction:"row",justify:"end",w:"full"},[ui.button({icon:"close",variant:"ghost-muted",onPress:v.Handler(()=>D.Close())})]),page(v)])})
})
