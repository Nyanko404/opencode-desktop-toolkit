/** 成果：訊息尾端摘要列與「成果」面板。 */
import type {Turns,Turn,Verification} from "./turn"
import {registerVerify} from "./verify"
import {frame,look} from "./skin"

const SYSTEM_AGENTS=["plan","compaction","title","summary"]
/** 有改檔或跑過驗證的一般回覆才顯示；沒有就回傳 null。 */
export function resultSummary(turn:Turn|null):{text:string,warn:boolean}|null{
 if(!turn||!turn.completed||SYSTEM_AGENTS.includes(turn.agent?.toLowerCase()||""))return null
 if(!turn.files.length&&!turn.checks.length)return null
 const count=(state:Verification["state"])=>turn.checks.filter(c=>c.state===state).length
 const pass=count("pass"),fail=count("fail"),unknown=count("unknown")
 const parts=[fail&&fail+" 項驗證失敗",pass&&pass+" 項驗證通過",unknown&&unknown+" 項結果不明"].filter(Boolean)
 return {text:turn.files.length+" 個檔案 · "+(parts.join("、")||"沒有執行驗證"),warn:fail>0}
}

export function duration(ms:number){
 const s=Math.round(ms/1000)
 if(s<1)return "不到 1 秒"
 if(s<60)return s+" 秒"
 if(s<3600)return Math.floor(s/60)+" 分"+(s%60?" "+s%60+" 秒":"")
 return Math.floor(s/3600)+" 小時"+(Math.floor(s%3600/60)?" "+Math.floor(s%3600/60)+" 分":"")
}

const KINDS:Record<Verification["kind"],string>={test:"測試",typecheck:"型別檢查",lint:"Lint",build:"建置"}
const STATES:Record<Verification["state"],string>={pass:"通過",fail:"失敗",unknown:"結果不明"}
const COLORS:Record<Verification["state"],string>={pass:"status-success",fail:"status-danger",unknown:"status-warning"}
const normal=(path:string)=>path.replace(/\\/g,"/").toLowerCase()

export function registerResult(env:{ctx:WindowContext,ui:any,turns:Turns,redraw:()=>void,changed:{Version():number},kit:any,browse:{url(sessionId:string,url:string):void,file(sessionId:string,directory:string,path:string):Promise<void>}}){
 const {ctx,ui,turns,redraw,changed,kit,browse}=env
 const {page,heading,note,empty,button,line}=kit
 const Sessions=ctx.GetService("Sessions"),Layout=ctx.GetService("Layout"),Diff=ctx.GetService("Diff"),System=ctx.GetService("System"),T=ctx.GetService("Toast"),Files=ctx.GetService("Workspace"),Popover=ctx.GetService("Popover")
 // 每個工作階段只留目前回合的差異文件。
 const docs=new Map<string,{turn:string,doc?:DiffDocument,open:boolean}>()
 const expanded=new Set<string>()
 const verify=registerVerify({ctx,ui,redraw,changed,kit})

 function diffState(sessionId:string,turn:Turn){
  const id=turn.userMessageId||turn.finalMessageId
  let st=docs.get(sessionId)
  if(st&&st.turn===id)return st
  st?.doc?.Close()
  st={turn:id,open:false}
  docs.set(sessionId,st)
  const current=st,messageId=turn.userMessageId
  if(turn.files.length&&messageId)task.defer(()=>{
   if(docs.get(sessionId)!==current)return
   try{current.doc=Diff.Open({sessionId,source:"turn",messageId});current.doc.Changed.Connect(redraw)}catch{current.doc=undefined}
   redraw()
  })
  return st
 }
 // 用 OpenCode 原生的檔案檢視器在右側打開，不另外做一個。
 function openFile(sessionId:string,path:string){
  const directory=Sessions.Get(sessionId)?.directory||""
  const inside=directory?Files.Relative(path,directory):path
  if(!inside||/^(\.\.([\\/]|$)|[a-z]:|[\\/])/i.test(inside)){T.Info("這個檔案在專案資料夾外","無法在右側檢視器開啟。");return}
  Files.OpenFile(sessionId,inside)
 }
 const fileRow=(v:View,sessionId:string,f:Turn["files"][number],count:any,before?:()=>void)=>{
  const parts=f.path.split(/[\\/]/),name=parts.pop()||f.path
  return frame({key:"file:"+f.path,direction:"row",w:"full",align:"center",gap:8,px:8,py:5,radius:6,role:"button",focusable:true,label:"在右側開啟 "+f.path,help:f.path,cursor:"pointer",hover:"surface-hover",onPress:v.Handler(()=>{before?.();openFile(sessionId,f.path)})},[
   ui.icon("file:"+name,{size:16}),ui.text(name,{size:13,weight:"medium",truncate:true}),
   ui.text(parts.slice(-2).join("/"),{size:12,color:"text-weak",grow:1,w:1,truncate:true}),count])
 }
 const amount=(added:number|null,removed:number|null)=>added===null?ui.text("行數不明",{size:12,color:"text-weak"}):frame({direction:"row",gap:6},[
  ui.text("+"+added,{size:12,color:"status-success",tabular:true}),ui.text("−"+(removed||0),{size:12,color:"status-danger",tabular:true})])
 const sum=(files:Turn["files"])=>amount(files.reduce((n,f)=>n+(f.additions||0),0),files.reduce((n,f)=>n+(f.deletions||0),0))
 const preview=(sessionId:string,url:string)=>{Popover.Close();browse.url(sessionId,url)}
 // 頂端列：這個工作階段的概覽，執行中也看得到。
 ctx.AddSlot({id:"changed-files",at:"session.header",order:20,render:(v,p)=>{
  changed.Version()
  if(!p.sessionId)return null
  const {files,urls}=turns.overview(p.sessionId)
  if(!files.length&&!urls.length)return null
  return frame({key:"changed-files",direction:"row",align:"center",gap:6,h:24,px:8,radius:6,role:"button",focusable:true,label:"概覽："+files.length+" 個檔案已變更",help:"概覽：改過的檔案、預覽與驗證",cursor:"pointer",hover:"surface-hover",
   onPress:v.Handler(()=>Popover.Toggle({id:"changed-files",anchorKey:"changed-files",triggerKey:"changed-files",side:"bottom"}))},
   files.length?[!p.compact&&ui.text(files.length+" 個檔案",{size:12,color:"text-weak"}),sum(files)]:[ui.text("預覽",{size:12,color:"text-weak"})])
 }})
 ctx.AddPopover({id:"changed-files",title:"概覽",width:380,render:v=>{
  changed.Version()
  const id=Sessions.Routed()?.id
  if(!id)return null
  const {files,urls,checks}=turns.overview(id)
  const pages=files.filter(f=>f.status!=="deleted"&&/\.html?$/i.test(f.path)).slice(-4)
  const count=(state:Verification["state"])=>checks.filter(c=>c.state===state).length
  const pass=count("pass"),fail=count("fail"),unknown=count("unknown")
  const row=(key:string,icon:IconName,color:any,text:string,label:string,run:()=>void)=>frame({key,direction:"row",w:"full",align:"center",gap:8,px:8,py:6,radius:6,role:"button",focusable:true,label,cursor:"pointer",hover:"surface-hover",onPress:v.Handler(run)},[
   ui.icon(icon,{size:16,color}),ui.text(text,{size:13,grow:1,w:1,truncate:true}),ui.icon("chevron-right",{size:14,color:"text-weak"})])
  const title=(text:string,right?:any)=>frame({direction:"row",w:"full",align:"center",justify:"between",px:8,py:4},[ui.text(text,{size:12,color:"text-weak"}),right])
  const badge=(f:Turn["files"][number])=>frame({direction:"row",align:"center",gap:8},[f.status==="added"&&ui.text("新增",{size:11,color:"status-success"}),amount(f.additions,f.deletions)])
  return frame({w:"full",gap:4,pad:8,fill:look().card,border:look().line,borderWidth:1,radius:12,shadow:"floating"},[
   (urls.length>0||pages.length>0)&&title("預覽"),
   ...urls.slice(-3).reverse().map(url=>row("url:"+url,"globe","text-weak",url.replace(/^https?:\/\//,""),"在右側預覽 "+url,()=>preview(id,url))),
   ...pages.map(f=>row("page:"+f.path,"globe","text-weak",f.path.split(/[\\/]/).pop()!,"在瀏覽器開啟 "+f.path,()=>{Popover.Close();const s=Sessions.Routed();if(s)task.spawn(()=>browse.file(id,s.directory,f.path))})),
   !!checks.length&&title("驗證"),
   !!checks.length&&row("checks",fail?"circle-exclamation":"circle-check",fail?"status-danger":unknown?"status-warning":"status-success",[fail&&fail+" 項失敗",pass&&pass+" 項通過",unknown&&unknown+" 項結果不明"].filter(Boolean).join("、"),"查看驗證結果",()=>{Popover.Close();openPanel()}),
   !!files.length&&title("改過的檔案（"+files.length+"）",sum(files)),
   !!files.length&&ui.scroll({w:"full",maxH:320},[frame({w:"full",gap:1},files.map(f=>fileRow(v,id,f,badge(f),()=>Popover.Close())))]),
   !!files.length&&frame({px:8,py:4},[ui.text("點檔名查看程式碼，選取幾行可以留言給 AI",{size:11,color:"text-weak",wrap:true})])])
 }})
 function openPanel(){if(Sessions.Routed())Layout.OpenPanel("result");else T.Info("請先開啟一個工作階段")}

 ctx.AddSlot({id:"result-row",at:"session.message.footer",order:41,render:(v,p)=>{
  changed.Version()
  if(!p.completed)return null
  const latest=turns.get(p.sessionId).turn,digest=turns.digest(p.sessionId,p.messageId)
  if(!digest||SYSTEM_AGENTS.includes(digest.agent?.toLowerCase()||""))return null
  // 最新回覆保留檔案清單與「查看成果」，舊回覆只留一行，點了才展開。
  const turn=latest?.finalMessageId===digest.finalMessageId?latest:null,summary=resultSummary(turn)
  const id="turn:"+digest.finalMessageId,open=expanded.has(id),files=turn?.files||digest.files,all=open||expanded.has("files:"+p.sessionId)
  const flip=(key:string)=>()=>{if(!expanded.delete(key))expanded.add(key);redraw()}
  const known=files.length>0&&files.every(f=>f.additions!==null),bad=digest.checks.some(c=>c.state==="fail"),weak=(text:string)=>ui.text(text,{size:12,color:"text-weak"})
  const {read,search,web,other}=digest.tools
  const used=[read&&"讀取 "+read+" 次",search&&"搜尋 "+search+" 次",web&&"上網 "+web+" 次",other&&"其他工具 "+other+" 次"].filter(Boolean).join("、")
  const row=frame({direction:"row",w:"full",align:"center",gap:6},[
   frame({key:id,direction:"row",grow:1,w:1,wrap:true,align:"center",gap:10,px:8,py:4,radius:6,role:"button",focusable:true,label:(open?"收合":"展開")+"這回合的細節",help:open?"收合細節":"看改了哪些檔案、跑了哪些指令",cursor:"pointer",hover:"surface-hover",onPress:v.Handler(flip(id))},[
    ui.icon(open?"chevron-down":"chevron-right",{size:14,color:"text-weak"}),
    bad&&ui.icon("circle-exclamation",{size:14,color:"status-warning"}),
    digest.fileCount>0&&ui.text(digest.fileCount+" 個檔案已變更",{size:12,weight:"medium"}),
    known&&sum(files),
    digest.commandCount>0&&weak("跑了 "+digest.commandCount+" 個指令"+(digest.failed?"（"+digest.failed+" 個沒成功）":"")),
    !digest.fileCount&&!digest.commandCount&&weak(used),
    digest.ms!==null&&weak("花了 "+duration(digest.ms))]),
   !!summary&&button(v,"查看成果",openPanel)])
  const shown=turn?(all?files:files.slice(0,5)):open?files:[]
  if(!shown.length&&!open)return row
  return frame({key:"result-card",w:"full",gap:2,pad:6,radius:10,border:"border-weak",borderWidth:1},[
   row,
   ...shown.map(f=>fileRow(v,p.sessionId,f,amount(f.additions,f.deletions))),
   !open&&files.length>5&&button(v,all?"收合":"再顯示 "+(files.length-5)+" 個檔案",flip("files:"+p.sessionId)),
   open&&digest.fileCount>files.length&&frame({px:8},[weak("還有 "+(digest.fileCount-files.length)+" 個檔案")]),
   open&&digest.commandCount>0&&frame({px:8,py:4},[weak("跑過的指令")]),
   open&&digest.commandCount>digest.commands.length&&frame({px:8},[weak("只列最後 "+digest.commands.length+" 個")]),
   ...(open?digest.commands.map((c,i)=>{
    const key=id+"|"+i,full=expanded.has(key)
    return frame({key:"command:"+i,direction:"row",w:"full",align:full?"start":"center",gap:8,px:8,py:4,radius:6,role:"button",focusable:true,label:(full?"收合指令 ":"顯示完整指令 ")+c.command,cursor:"pointer",hover:"surface-hover",onPress:v.Handler(flip(key))},[
     ui.icon(c.state==="pass"?"circle-check":c.state==="fail"?"circle-exclamation":"clock",{size:14,color:COLORS[c.state]}),
     ui.text(full?c.command:c.command.replace(/\s+/g," "),{size:12,font:"mono",grow:1,w:1,wrap:full,truncate:!full}),
     c.state!=="pass"&&weak(c.state==="unknown"?"結果不明":c.exit===null?"沒有執行成功":"結束碼 "+c.exit)])
   }):[]),
   open&&!!used&&frame({px:8,py:4},[weak("另外"+used)]),
   open&&digest.ms!==null&&frame({px:8,py:4},[weak("時間從送出提問算到回覆完成，包含等你核准的時間。")]),
   !!summary&&!!turn!.checks.length&&frame({px:8,py:4},[ui.text(summary.text.split(" · ")[1]||"",{size:12,color:summary.warn?"status-warning":"text-weak"})])])
 }})

 const output=(v:View,key:string,content:string)=>!!content&&frame({w:"full",gap:4},[
  line([button(v,expanded.has(key)?"收合輸出":"顯示輸出",()=>{if(!expanded.delete(key))expanded.add(key);redraw()})]),
  expanded.has(key)&&ui.code({content,wrap:true,w:"full"})
 ])

 ctx.AddPanel({id:"result",title:"成果",icon:"circle-check",width:420,description:"本回合改過的檔案與實際執行的驗證",render:(v,p)=>{
  changed.Version()
  if(!p.sessionId)return empty("成果","請先開啟一個工作階段。")
  const state=turns.get(p.sessionId),turn=state.turn
  const checking=verify.section(v,p.sessionId)
  // 沒有成果可列時，驗證設定與狀態仍要看得到。
  const blank=(text:string,action?:any)=>checking.length?page([...checking,heading("成果"),note(text),action]):empty("成果",text,action)
  if(state.phase==="error")return blank(state.error,button(v,"重試",()=>turns.invalidate(p.sessionId)))
  if(!turn)return blank(state.phase==="busy"?"回覆進行中，完成後顯示。":state.phase==="loading"?"讀取中…":"這個工作階段還沒有回覆。")
  if(!resultSummary(turn))return blank(turn.completed?"最新的回覆沒有改檔，也沒有執行驗證指令。":"最新的回覆沒有正常完成。")
  const diff=diffState(p.sessionId,turn)
  const counted=diff.doc?.Status()==="ready"?diff.doc.Files():[]
  const lines=(path:string,additions:number|null,deletions:number|null)=>{
   const found=counted.find(f=>{const a=normal(f.path),b=normal(path);return a===b||a.endsWith("/"+b)||b.endsWith("/"+a)})
   if(found)return "+"+found.added+" -"+found.removed
   return additions===null?"行數不明":"+"+additions+" -"+deletions
  }
  return page([
   ...checking,
   heading("改過的檔案（"+turn.files.length+"）"),
   !turn.files.length&&note("本回合沒有偵測到改檔。"),
   ...turn.files.map(f=>fileRow(v,p.sessionId,f,ui.text(lines(f.path,f.additions,f.deletions),{size:12,color:"text-weak"}))),
   !!turn.files.length&&line([button(v,"開啟 Git 面板",()=>Layout.OpenPanel("git")),
    !!diff.doc&&button(v,diff.open?"收合差異":"查看差異",()=>{diff.open=!diff.open;redraw()})]),
   diff.open&&!!diff.doc&&(diff.doc.Status()==="loading"?ui.loader():diff.doc.Status()==="ready"?ui.diffView({diff:diff.doc,mode:"unified",w:"full",h:360}):note("讀不到本回合的差異，請改用 Git 面板。")),
   ui.divider(),
   heading("執行過的驗證"),
   !turn.checks.length&&ui.text("沒有執行驗證",{size:13,color:"status-warning"}),
   ...turn.checks.map((c,i)=>{
    const key=p.sessionId+"|"+turn.finalMessageId+"|"+i
    return frame({key:"check:"+i,w:"full",gap:4,pad:8,radius:8,fill:"surface-1"},[
     line([ui.text(STATES[c.state],{size:13,weight:"medium",color:COLORS[c.state]}),ui.text(KINDS[c.kind]+(c.exit===null?"　沒有可用的結束碼":"　整個指令結束碼 "+c.exit),{size:12,color:"text-weak"})]),
     ui.text(c.command,{size:12,wrap:true}),
     output(v,key,c.output),
     ...c.history.map((h,n)=>frame({key:"history:"+n,w:"full",gap:4},[
      ui.text("先前失敗（結束碼 "+h.exit+"）："+h.command,{size:12,wrap:true,color:"text-weak"}),
      output(v,key+"|"+n,h.output)
     ]))
    ])
   }),
   !!turn.checks.length&&note("只列出這個回合實際呼叫的 shell 指令。結束碼無法確定屬於該驗證時標為「結果不明」，不算通過。"),
   !!turn.urls.length&&ui.divider(),
   !!turn.urls.length&&heading("本機網址"),
   ...turn.urls.map(url=>line([button(v,"開啟 "+url,()=>{if(/^https?:\/\//.test(url))System.OpenExternal(url)})]))
  ])
 }})
 ctx.AddCommand({id:"open-result",title:"查看本回合成果",group:"代理工具箱",slash:{name:"results"},run:openPanel})
}
