import plugin from "@opencode/plugin"
import ui from "@opencode/ui"
import {follow,frame,look} from "./skin"

// 只在目前草稿插入指示，不送出訊息，也不改動全域連線。
const sources = [
 ["github","GitHub","程式碼、儲存庫、Issue 與 PR"],
 ["context7","Context7","套件版本與官方 API 文件"],
 ["websearch","Exa","語意搜尋、研究與技術文章"],
 ["tavily","Tavily","近期資訊與指定網址"],
 ["gmail","Gmail","搜尋郵件、撰寫草稿"],
 ["calendar","Google 日曆","日程與活動"],
 ["drive","Google 雲端硬碟","尋找檔案與資料夾"],
 ["docs","Google 文件","讀取與編輯文件"],
 ["sheets","Google 試算表","表格與儲存格"],
 ["slides","Google 簡報","頁面與投影片"],
 ["notion","Notion","頁面與資料庫"],
 ["canva","Canva","設計與素材"]
]
const flows = [
 ["plan","規劃","checklist","先唯讀檢查專案，整理目標、限制、實作步驟與驗收條件。這一輪只提出計畫。"],
 ["build","實作","code","先閱讀相關程式，保留現有功能與使用者變更。完成必要修改並執行針對性測試，列出實際結果與限制。"],
 ["review","審查變更","review","唯讀審查目前 Git 差異。依嚴重度列出可重現的問題、檔案與行號、影響和修正建議。沒有發現就說明測試缺口。"],
 ["test","執行測試","circle-check","找出專案既有測試與建置指令，先跑相關範圍，列出通過與失敗項目、可重現步驟。不要執行部署或修改外部資料。"],
 ["debug","除錯","terminal","重現問題、驗證原因、做最小修正，再用相同案例和邊界案例驗證。"],
 ["search","網路研究","mcp","載入 web-research 技能，依任務選擇來源，查閱原始文件，標註適用版本與可追溯連結。"],
 ["summary","交接摘要","bullet-list","彙整本對話的目標、已更動檔案、驗證結果、未完成項目與下一步。排除金鑰與私人資料。"],
 ["commit","提交說明","github","分析暫存與未暫存差異，分開列出並擬定提交訊息和 PR 說明。不要執行 git add、commit、push 或建立 PR。"]
]
function note(s:string[]) {
 return "本則訊息只指定使用 "+s[1]+"（MCP 伺服器 ID："+s[0]+"）。需要外部工具時只用此 MCP。若缺少權限、檔案 ID 或功能，請先說明，不自行改用其他服務。這項選擇不代表同意寄出、公開或刪除資料。"
}
export default plugin.defineWindow((raw)=>{
 const ctx=follow(raw)
 const C=ctx.GetService("Composer"), D=ctx.GetService("Dialog"), T=ctx.GetService("Toast")
 const Cmd=ctx.GetService("Commands"), Tabs=ctx.GetService("Tabs"), Theme=ctx.GetService("Theme")
 const Diff=ctx.GetService("Diff")
 ctx.AddTheme({id:"clay", name:"Clay · 陶土",
 dark:{palette:{neutral:"#1A1A1A",ink:"#EDEDEB",primary:"#D97757",accent:"#D97757",interactive:"#E08A6D",success:"#67CF9D",warning:"#F5B85F",error:"#FF8181",info:"#88BAFF",diffAdd:"#48B88A",diffDelete:"#EB7777"}},
 light:{palette:{neutral:"#FAFAF8",ink:"#262624",primary:"#A8482A",accent:"#A8482A",interactive:"#A8482A",success:"#147951",warning:"#8A5A10",error:"#B03A42",info:"#326EC1",diffAdd:"#168461",diffDelete:"#BC404B"}}})
 ctx.AddTheme({id:"graphite", name:"Graphite · 石墨",
 dark:{palette:{neutral:"#202020",ink:"#F1F1F0",primary:"#EDEDED",accent:"#9DC9FF",interactive:"#92C2FF",success:"#67CF9D",warning:"#F5B85F",error:"#FF8181",info:"#88BAFF",diffAdd:"#48B88A",diffDelete:"#EB7777"}},
 light:{palette:{neutral:"#FAFAF9",ink:"#202123",primary:"#202123",accent:"#255EA6",interactive:"#245FA7",success:"#147951",warning:"#996211",error:"#BE3842",info:"#326EC1",diffAdd:"#168461",diffDelete:"#BC404B"}}})
 const picks:Record<string,string>={}
 function tab(){return Tabs.List().find(t=>t.active)?.id || ""}
 function use(s:string[]){
  if(s[3]&&s[3]!=="connected"&&s[3]!=="unknown"){T.Info(s[1]+" · "+states[s[3]],"請在 MCP 設定確認連線與授權");return}
  const key=tab()
  if(!key || !C.Active()){ T.Info("請先開啟對話或新草稿");return }
  const old=picks[key]
  const id=C.AttachNote({title:"工具偏好 · "+s[1],text:note(s),origin:"workbench"})
  if(!id){T.Info("未能附加工具，請在對話輸入框使用 @mcp:");return}
  if(old) C.DetachAttachment(old)
  picks[key]=id
  C.Focus()
 }
 // 只讀目前工作區的 MCP 目錄，不執行工具、不儲存遠端錯誤內容。
 const server=ctx.GetService("Server")
 type Entry={name:string,status:{status:string}}
 type Catalog=Entry[]|{data:Entry[]}
 const states:Record<string,string>={connected:"已連線",pending:"連線中",disabled:"已停用",needs_auth:"需登入",failed:"連線失敗"}
 function catalog(raw?:Catalog){
  const entries=Array.isArray(raw)?raw:raw?.data
  if(!Array.isArray(entries))return sources.map(s=>[...s,"unknown"])
  return entries.filter(e=>typeof e.name==="string"&&/^[a-zA-Z0-9._-]+$/.test(e.name)).map(e=>{
   const row=sources.find(s=>s[0]===e.name)||[e.name,e.name,"MCP"]
   return [...row,e.status?.status||"unknown"]
  }).sort((a,b)=>Number(b[3]==="connected")-Number(a[3]==="connected"))
 }
 let revision=0
 server.OnEvent("mcp.status.changed").Connect(()=>{revision++})
 function browse(){return server.Resource<Catalog>("/api/mcp",C.Directory()+":"+revision)}
 function clearPick(){
  const k=tab()
  if(picks[k])C.DetachAttachment(picks[k])
  delete picks[k];C.Focus()
 }
 function choose(){
  const key=tab(),directory=C.Directory()
  task.spawn(async()=>{
   let raw:Catalog|undefined
   try{const r=await server.RequestAsync<Catalog>("GET","/api/mcp",undefined,{directory,timeout:6});if(r.ok)raw=r.json}catch{}
   if(key!==tab()||directory!==C.Directory())return
   const list=catalog(raw)
   const options=list.map(s=>({value:"id."+s[0],label:s[1],description:(states[s[3]]||"未確認")+" · "+s[2]}))
   options.push({value:"auto",label:"自動選擇",description:"移除這則訊息的工具偏好"})
   const id=await D.SelectAsync({title:"選擇 MCP",body:"本則訊息的偏好，不限制其他工具的執行權限。",placeholder:"搜尋名稱或功能",options})
   if(!id||key!==tab()||directory!==C.Directory())return
   if(id==="auto"){clearPick();return}
   const row=list.find(s=>"id."+s[0]===id)
   if(row)use(row)
  })
 }
 function flow(x:string[]){
  if(!C.Active()){T.Info("請先開啟對話");return}
  if(!C.AttachNote({title:"工作方式 · "+x[1],text:x[3],origin:"workbench"}))C.InsertText(x[3]+"\n")
  C.Focus()
 }
 function quick(){
  const key=tab()
  task.spawn(async()=>{
   const id=await D.SelectAsync({title:"工作方式",placeholder:"搜尋工作方式",options:flows.map(f=>({value:f[0],label:f[1],description:f[3]}))})
   const x=flows.find(f=>f[0]===id)
   if(x && key===tab())flow(x)
  })
 }
 function modes(){
  const key=tab()
  task.spawn(async()=>{
   const id=await D.SelectAsync({title:"核准模式",value:C.Agent()||undefined,options:[
   {value:"代我核准",label:"代我核准",description:"專案編輯及本專案 13 個 MCP 免詢問，含寫入、寄送、發布和刪除"},
   {value:"要求核准",label:"要求核准",description:"編輯、網路、命令與 MCP 操作先詢問"}],body:"需先設定對應代理。桌面的「自動接受權限」需關閉，才能顯示詢問。"})
   if(id && key===tab() && !C.SetAgent(id))T.Info("無法切換，請檢查專案代理設定")
  })
 }
 C.Submitted.Connect(()=>{delete picks[tab()]})
 ctx.AddMenuItem({menu:"composer.add",id:"source",order:1,title:"選擇 MCP",icon:"mcp",run:choose})
 ctx.AddMentionProvider({id:"sources",prefix:"mcp:",label:"MCP 連接器",icon:"mcp",query:(q)=>{
  const v=q.toLowerCase().replace(/^@?mcp:/,"").trim()
  return catalog(browse().json).filter(s=>["unknown","connected"].includes(s[3])).filter(s=>s.join(" ").toLowerCase().includes(v)).map(s=>({id:s[0],label:s[1],description:s[2],text:"@"+s[1],note:note(s)}))
 }})
 function command(id:string,title:string,run:()=>void){
  ctx.AddCommand({id,title,group:"工作台",slash:{name:id},run})
 }
 command("work-mode","工作方式",quick)
 command("ask-mode","切換核准模式",modes)
 command("pick-mcp","選擇 MCP",choose)
 command("mcp-status","管理 MCP 連線",()=>{if(!Cmd.Run("mcp.toggle"))T.Info("請從設定開啟 MCP")})
 for(const x of flows)command("work-"+x[0],x[1],()=>flow(x))
 command("diff-view","切換並排／合併差異",()=>Diff.SetMode(Diff.Mode()==="split"?"unified":"split"))
 command("light-dark","切換深淺色",()=>Theme.SetScheme(Theme.IsDark()?"light":"dark"))
 // 使用原生輸入框，保留附件、輸入法與停止生成的行為。
 const layout=ctx.GetService("Layout")
 const sessions=ctx.GetService("Sessions")
 // 只搜尋目前工作區，避免把其他專案重新帶回側欄。
 function actions(){
  const key=tab(),dir=C.Directory()||sessions.Routed()?.directory
  const entries:{label:string,description:string,group:string,run:()=>void}[]=[]
  function add(group:string,label:string,description:string,run:()=>void){entries.push({group,label,description,run})}
  add("工作台","工作詳情","變更、子工作  /task-info",details)
  add("工作台","工具與外掛程式","查看 MCP 狀態及搜尋連接器",picker)
  add("工作台","選擇 MCP","指定本則訊息的工具偏好",choose)
  add("工作台","建立分支","從最新回覆分出新對話  /branch",()=>task.spawn(()=>branch()))
  add("工作台","核准模式",C.Agent()||"選擇代理",modes)
  add("工作台","全部 Token","活動熱圖、帳號與模型統計",()=>{if(!Cmd.Run("usageboard.activity"))T.Info("請在設定開啟 Token 統計")})
  add("工作台","API 用量","偵測金鑰連線與本機 Token",()=>{if(!Cmd.Run("usageboard.api-usage"))T.Info("請在設定開啟 Token 統計")})
  if(dir){
   const list=sessions.List({directory:dir}).filter(s=>s.directory===dir&&!s.parentId)
   for(const s of list.slice().sort((a,b)=>(b.updated||0)-(a.updated||0)).slice(0,60)){
    add("目前專案",s.title||"未命名",phases[s.status||""]||"工作階段",()=>Tabs.Open({server:s.serverId,sessionId:s.id,directory:s.directory,focus:true}))
   }
  }
  for(const x of flows)add("工作方式",x[1],x[3],()=>flow(x))
  add("檢視","並排差異","左右比較變更",()=>Diff.SetMode("split"))
  add("檢視","合併差異","在同一頁檢視變更",()=>Diff.SetMode("unified"))
  add("檢視","切換深淺色","使用目前主題",()=>Theme.SetScheme(Theme.IsDark()?"light":"dark"))
  add("檢視","設定","開啟偏好設定",()=>layout.OpenSettings())
  task.spawn(async()=>{
   const options=entries.map((e,i)=>({value:String(i),label:e.label,description:e.description,group:e.group}))
   const id=await D.SelectAsync({title:"快速操作",placeholder:"搜尋功能、工作方式或目前專案的對話",options})
   if(id!=null&&id!==""&&tab()===key)entries[Number(id)]?.run()
  })
 }
 function picker(){revision++;D.Open("tools")}
 command("tools-menu","工具與外掛程式",picker)
 ctx.AddMenuItem({menu:"composer.add",id:"tools",title:"工具與外掛程式",icon:"extensions",order:-20,run:picker})
 ctx.AddDialog({id:"tools",size:"large",radius:18,render:v=>{
  const res=browse(),list=catalog(res.json)
  const good=list.filter(x=>x[3]==="connected").length
  const label=res.status==="loading"?"檢查中":res.status==="error"?"狀態未確認":good+" / "+list.length+" 已連線"
  function item(name:string,desc:string,icon:string,fn:()=>void,state?:string){
   return frame({direction:"row",w:"full",align:"center",gap:10,radius:9,px:9,py:6,hover:"surface-hover",cursor:"pointer",onPress:v.Handler(()=>{D.Close();fn()})},[
    ui.icon(icon,{size:16}),ui.text(name,{weight:"medium",w:130,wrap:true}),ui.text(desc,{color:"text-weak",size:13,w:1,grow:1,wrap:true}),
    state&&ui.text(states[state]||"未確認",{size:12,color:state==="connected"?look().ok:"text-weak"})])
  }
  const icons:Record<string,string>={github:"github",drive:"folder",websearch:"globe",tavily:"globe",context7:"code",calendar:"clock",canva:"edit",docs:"file-document",sheets:"dot-grid",slides:"monitor",notion:"bullet-list",gmail:"comment"}
  return frame({w:"full",pad:16,gap:4},[
   frame({direction:"row",align:"center",justify:"between",w:"full"},[ui.text("工具與外掛程式",{weight:"semibold",size:17}),ui.button({icon:"close",variant:"ghost-muted",onPress:v.Handler(()=>D.Close())})]),
   item("工作詳情","檔案變更與子工作","status",details),
   item("規劃提示","本則先列步驟，不更動代理權限","checklist",()=>flow(flows[0])),
   item("網路搜尋","依任務挑選來源並附上引用","globe",()=>flow(flows[5])),
   item("工作方式","除錯、審查變更、測試與交接","code",quick),
   item("核准模式",C.Agent()||"選擇核准方式","shield",modes),
   frame({direction:"row",align:"center",gap:6,w:"full",pt:6},[
    ui.text("MCP  ·  "+label,{size:13,grow:1,weight:"semibold"}),
    ui.button({icon:"magnifying-glass",text:"搜尋",variant:"ghost-muted",size:"small",onPress:v.Handler(()=>{D.Close();choose()})}),
    ui.button({icon:"refresh",label:"更新連線",variant:"ghost-muted",size:"small",onPress:v.Handler(()=>{revision++})})]),
   ui.text("只為這則訊息指定偏好，不變更連線或權限。",{size:12,color:"text-weak"}),
   frame({w:"full",scrollY:true,h:291,gap:2},[
    item("自動選擇","移除本則指定","outline-reset",clearPick),
    ...list.map(s=>item(s[1],s[2],icons[s[0]]||"mcp",()=>use(s),s[3]))])])
 }})
 command("actions","快速操作",actions)
 // 側欄常駐列（沿用 1.3.0 的內容與點擊行為）。
 const footerRow=(v:View,key:string,icon:IconName,text:string,run:()=>void)=>frame({key,w:"full",h:30,direction:"row",align:"center",gap:8,radius:6,hover:"surface-hover",role:"button",focusable:true,label:text,cursor:"pointer",onPress:v.Handler(run)},[
  ui.icon(icon,{size:16,color:"text-weak"}),ui.text(text,{size:13})])
 ctx.AddSlot({id:"preferences",at:"sidebar.footer",order:99,render:v=>frame({w:"full",gap:2,px:10},[
  footerRow(v,"actions","keyboard","快速操作",actions),footerRow(v,"settings","settings-gear","設定",()=>layout.OpenSettings())])})
 // ── 分支對話：只分開對話內容，專案檔案仍是同一份 ──
 const Store=ctx.GetService("Store")
 // 由本外掛建立的分支記下「第幾則回覆」，最多保留 100 筆。
 const origins=Store.Value<Record<string,number>>("branches",{})
 const shared="分支只分開對話內容，不會分開專案檔案；兩條對話改的是同一份檔案。"
 type Info={id:string,title?:string,time?:{created?:number},fork?:{sessionID:string,boundary?:{messageID:string}}}
 type Message={id:string,type:string,time?:{completed?:number},error?:unknown}
 const listPath="/api/session?limit=200&order=desc"
 let forking=false,listRevision=0
 const sessionPath=(id:string)=>"/api/session/"+server.EncodeUri(id)
 const rows=(raw:any):Info[]=>Array.isArray(raw?.data)?raw.data.filter((x:any)=>typeof x?.id==="string"):[]
 // 沿 fork 來源往上找到最早的對話，同一個根就是同源。
 function rootOf(all:Map<string,Info>,id:string){
  const seen=new Set<string>()
  while(!seen.has(id)){seen.add(id);const up=all.get(id)?.fork?.sessionID;if(!up)break;id=up}
  return id
 }
 function family(list:Info[],id:string){
  const all=new Map(list.map(x=>[x.id,x])),root=rootOf(all,id)
  return {root,source:all.get(root),members:list.filter(x=>x.id!==root&&rootOf(all,x.id)===root)}
 }
 // 最新一則「整輪已完成」的回覆；before 是它後面第一則訊息。
 function latest(list:Message[],busy:boolean){
  for(let i=list.length-1;i>=0;i--){
   const m=list[i]
   if(m.type!=="assistant"||!m.time?.completed||m.error)continue
   const after=list.slice(i+1),next=after.findIndex(x=>x.type==="user")
   if(after.slice(0,next<0?after.length:next).some(x=>x.type==="assistant"))continue
   if(next<0&&busy)continue
   return {before:after[0]?.id,turn:list.slice(0,i).filter(x=>x.type==="user").length}
  }
 }
 function reason(r:{status:number,json?:any}){
  const tag=r.json?._tag
  if(tag==="SessionNotFoundError")return "原對話已刪除，無法建立分支。"
  if(tag==="MessageNotFoundError")return "找不到分支位置的訊息，請重新整理後再試。"
  if(r.json?.kind==="empty_session")return "這個對話沒有可分支的內容。"
  return "伺服器沒有完成要求（HTTP "+r.status+"），原對話未變更，可以再試一次。"
 }
 // 指定回覆：複製到下一則使用者訊息之前。
 function upTo(list:Message[],id:string,busy:boolean){
  const i=list.findIndex(m=>m.id===id)
  if(i<0)return
  const next=list.slice(i+1).find(m=>m.type==="user")
  if(!next&&busy)return
  return {before:next?.id,turn:list.slice(0,i).filter(m=>m.type==="user").length}
 }
 async function branch(from?:Session,messageId?:string){
  if(forking){T.Info("正在建立分支","請稍候，不需要再按一次。");return}
  const s=from||sessions.Routed()
  if(!s){T.Info("請先開啟要分支的對話");return}
  forking=true
  const options={server:s.serverId,directory:s.directory,timeout:15}
  const failed=(text:string)=>T.Info("無法建立分支",text)
  try{
   const read=await server.RequestAsync<any>("GET",sessionPath(s.id)+"/message?limit=200&order=desc",undefined,options)
   if(!read.ok){failed(reason(read));return}
   const messages:Message[]=[...(read.json?.data||[])].reverse()
   const target=messageId?upTo(messages,messageId,!!s.busy):latest(messages,!!s.busy)
   if(!target){failed(messageId?"找不到這則回覆，或它仍在進行中（只能查最近 200 則訊息）。":s.busy?"第一則回覆還在進行中，完成後再建立分支。":"目前沒有已完成的回覆可分支。");return}
   const listed=await server.RequestAsync<any>("GET",listPath,undefined,options)
   const known=listed.ok?rows(listed.json):[]
   const kin=family(known,s.id)
   const running=[kin.root,s.id,...kin.members.map(x=>x.id)].some(id=>sessions.Get(id,s.serverId)?.busy)||s.busy
   if(running){
    const go=await D.SelectAsync({title:"有同源對話正在執行",body:"它修改的檔案，新分支也會看到。"+shared,options:[{value:"go",label:"仍要建立分支",description:"只複製到最後一則已完成的回覆"},{value:"no",label:"取消"}]})
    if(go!=="go")return
   }
   const made=await server.RequestAsync<any>("POST",sessionPath(s.id)+"/fork",target.before?{before:target.before}:{},options)
   const id=made.json?.data?.id
   if(!made.ok||!id){failed(reason(made));return}
   const base=(s.title||"未命名").replace(/ 分支 \d+$/,""),prefix=base+" 分支 "
   const numbers=[...known,...sessions.List()].map(x=>x.title||"").filter(t=>t.startsWith(prefix)).map(t=>Number(t.slice(prefix.length))||0)
   const title=prefix+(Math.max(0,...numbers)+1)
   let renamed=false
   try{renamed=(await server.RequestAsync("PATCH",sessionPath(id),{title},options)).ok}catch{}
   if(!read.json?.cursor?.next)origins.Set(Object.fromEntries([...Object.entries(origins.Get()).slice(-99),[id,target.turn]]))
   listRevision++;panel?.Refresh()
   Tabs.Open({server:s.serverId,sessionId:id,directory:s.directory,focus:true})
   T.Info(renamed?"已建立「"+title+"」":"分支已建立，但改名失敗，可自行重新命名",shared)
  }catch{failed("連線中斷或逾時。請先到對話清單確認是否已建立，再重試。")}
  finally{forking=false}
 }
 for(const type of ["session.forked","session.deleted"])server.OnEvent(type).Connect(()=>{listRevision++;panel?.Refresh()})
 command("branch","從最新回覆建立分支",()=>task.spawn(()=>branch()))
 const when=(ms?:number)=>{if(!ms)return "時間未知";const d=new Date(ms),two=(n:number)=>(n<10?"0":"")+n;return two(d.getMonth()+1)+"/"+two(d.getDate())+" "+two(d.getHours())+":"+two(d.getMinutes())}
 // 沒有任何分支關係時不顯示。
 function branches(v:View,s:Session):UiNode[]{
  const resource=server.Resource<any>(listPath,s.id+":"+listRevision,{server:s.serverId})
  const list=rows(resource.json),{root,source,members}=family(list,s.id)
  if(!members.length)return []
  const item=(id:string,info:Info|undefined,from:string)=>{
   const live=sessions.Get(id,s.serverId),name=live?.title||info?.title||"未命名",current=id===s.id
   const state=live?(phases[live.status||""]||(live.busy?"執行中":"閒置")):"未載入"
   return frame({key:"branch-"+id,w:"full",gap:2,pad:8,radius:8,fill:current?"surface-selected":undefined,hover:"surface-hover",role:"button",focusable:true,cursor:current?"default":"pointer",label:(current?"目前對話 ":"切換到 ")+name,
    onPress:v.Handler(()=>{if(!current)Tabs.Open({server:s.serverId,sessionId:id,directory:s.directory,focus:true})})},[
    ui.text((current?"目前 · ":"")+name,{size:13,weight:current?"semibold":"regular",truncate:true}),
    ui.text(from+" · "+state+" · "+when(info?.time?.created),{size:12,color:"text-weak",wrap:true})])
  }
  const from=(info:Info)=>origins.Get()[info.id]?"從第 "+origins.Get()[info.id]+" 則回覆分出":info.fork?.boundary?"從指定訊息前分出":"複製完整對話"
  return [
   frame({direction:"row",align:"center",gap:8,mt:6},[ui.icon("branch",{size:16}),ui.text("分支",{weight:"semibold"})]),
   source?item(root,source,"來源"):ui.text("來源對話已刪除，或不在最近 200 個對話內。",{size:12,color:"text-weak",wrap:true}),
   ...members.map(x=>item(x.id,x,from(x))),
   !!source&&root!==s.id&&ui.button({text:"回到來源",icon:"arrow-left",size:"small",variant:"neutral",onPress:v.Handler(()=>Tabs.Open({server:s.serverId,sessionId:root,directory:s.directory,focus:true}))}),
   ui.text(shared,{size:12,color:"text-weak",wrap:true})
  ].filter(Boolean) as UiNode[]
 }
 // 詳情使用原生面板，隱藏時不佔輸入區。
 const phases:Record<string,string>={"idle":"閒置","busy":"執行中","waiting-permission":"等待核准","waiting-question":"等待回覆","error":"發生錯誤"}
 function info(v:View,sid?:string){
  const s=sid?sessions.Get(sid):sessions.Routed(),m=C.Model()
  const diff=s?Diff.Summary(s.id):null
  const jobs=s?sessions.List().filter(t=>t.parentId===s.id&&t.serverId===s.serverId):[]
  const changes=diff?.status==="ready"?diff.files+" 個檔案    +"+diff.added+"  −"+diff.removed:diff?.status==="no-vcs"?"未使用版本控制":diff?.status==="loading"?"讀取中":"尚無差異資訊"
  function row(k:string,value:string){
   return frame({direction:"row",w:"full",align:"start",gap:10,py:3},[ui.text(k,{w:88,color:"text-weak",size:13}),ui.text(value,{grow:1,w:1,wrap:true,size:13})])
  }
  function title(icon:string,name:string){return frame({direction:"row",align:"center",gap:8,mt:6},[ui.icon(icon,{size:16}),ui.text(name,{weight:"semibold"})])}
  return frame({w:"full",gap:8,pad:16,scrollY:true,enter:v.reducedMotion?undefined:"fade spring:0.16:0"},[
   title("status","目前工作"),row("狀態",s?phases[s.status||""]||(s.busy?"執行中":"閒置"):"新草稿"),
   row("工作目錄",s?.directory||C.Directory()||"未選取"),row("代理",s?.agent||C.Agent()||"未選擇"),
   row("選用模型",m?m.providerId+" / "+m.name+(m.variant?" · "+m.variant:""):"未選擇"),
   title("review","變更與子工作"),row("檔案變更",changes),
   ...(s&&diff?.dirty?Diff.Files(s.id).slice(0,10).map(f=>row("+"+f.added+"  −"+f.removed,f.path)):[]),
   row("已載入子工作",String(jobs.length)),...jobs.slice(0,8).map((j,i)=>row("子工作 "+(i+1),phases[j.status||""]||(j.busy?"執行中":"閒置"))),
   ...(s?branches(v,s):[]),
   diff?.dirty&&frame({direction:"row",gap:8},[ui.button({icon:"review-split",text:"並排",variant:"ghost",onPress:v.Handler(()=>Diff.SetMode("split"))}),ui.button({icon:"review-unified",text:"合併",variant:"ghost",onPress:v.Handler(()=>Diff.SetMode("unified"))})]),
   ui.text("實際核准取決於代理規則與桌面設定。若要逐次詢問，請檢查「自動接受權限」。",{size:12,color:"text-weak",wrap:true})])
 }
 function details(){layout.OpenPanel("task-info")}
 const panel=ctx.AddPanel({id:"task-info",title:"工作詳情",icon:"status",order:7,width:360,description:"工作目錄、變更與子工作",render:(v,p)=>info(v,p.sessionId)})
 command("task-info","工作詳情",details)
 // 面板開在對話旁；目前沒有對話時，先開目前專案最近的一個。
 function withSession(run:(s:Session)=>void,directory?:string){
  const routed=sessions.Routed()
  if(routed){run(routed);return}
  const dir=directory||C.Directory(),all=sessions.List().filter(x=>!x.parentId)
  const near=all.filter(x=>x.directory===dir),recent=(near.length?near:all).sort((a,b)=>(b.updated||b.created||0)-(a.updated||a.created||0))[0]
  if(!recent){T.Info("請先開始一個對話");return}
  Tabs.Open({server:recent.serverId,sessionId:recent.id,directory:recent.directory,focus:true})
  run(recent)
 }
 const open=(id:string)=>(s:Session)=>layout.OpenPanel(id,{sessionId:s.id})
 ctx.AddMenuItem({menu:"composer.add",id:"handy",order:3,title:"實用工具",icon:"sliders",run:()=>withSession(open("handy-tools:tools"),C.Directory())})
 ctx.AddComposerPill({id:"changes",show:(p)=>{
  const diff=Diff.Summary(p.sessionId)
  if(!diff.dirty)return null
  return {label:diff.files+" 個檔案  +"+diff.added+"  −"+diff.removed,icon:"review",rows:[
   {id:"review",label:"審查變更",run:()=>flow(flows[2])},{id:"test",label:"執行測試",run:()=>flow(flows[3])},
   {id:"split",label:"並排差異",run:()=>Diff.SetMode("split")},{id:"single",label:"合併差異",run:()=>Diff.SetMode("unified")}]}
 }})
})
