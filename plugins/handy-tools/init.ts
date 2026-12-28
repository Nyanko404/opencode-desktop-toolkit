// 視窗端：單一面板「實用工具」。排定訊息的實際送出在 app.ts。
import plugin from "@opencode/plugin"
import ui from "@opencode/ui"
import {follow,frame} from "./skin"
import {registerRail} from "./rail"
import * as core from "./core"
import type {Later,Snippet,Mark,Timer,Cond,Conflict} from "./core"

type Tool={id:string,title:string,group:string,hint:string,native?:string}
const TOOLS:Tool[]=[
 {id:"later",title:"稍後送出",group:"訊息",hint:"定時或 MMD 關閉後送出訊息"},
 {id:"prompts",title:"常用提示",group:"訊息",hint:"範本與變數"},
 {id:"snippets",title:"程式片段",group:"訊息",hint:"收藏、標籤與搜尋"},
 {id:"find",title:"目前對話搜尋",group:"訊息",hint:"開啟內建搜尋",native:"session.search"},
 {id:"export",title:"匯出對話",group:"訊息",hint:"內建匯出 Markdown",native:"session.exportMarkdown"},
 {id:"notes",title:"專案便條",group:"整理",hint:"每個專案一份"},
 {id:"marks",title:"訊息書籤",group:"整理",hint:"收藏回覆並附短註"},
 {id:"json",title:"JSON 格式化",group:"文字",hint:"格式化、壓縮、驗證"},
 {id:"diff",title:"文字差異",group:"文字",hint:"逐行比較"},
 {id:"count",title:"字數與 Token 估算",group:"文字",hint:"Token 為估算值"},
 {id:"time",title:"時間戳轉換",group:"文字",hint:"秒、毫秒、日期"},
 {id:"codec",title:"Base64／URL",group:"文字",hint:"編碼與解碼"},
 {id:"color",title:"顏色與對比",group:"文字",hint:"格式轉換、對比值"},
 {id:"timer",title:"專注計時",group:"時間",hint:"工作與休息倒數"}
]
const STATUS={wait:"等待中",sending:"傳送中",sent:"已送出",missed:"已錯過",failed:"失敗"} as const

const tokenText=(n:number)=>n>=99995000?Math.round(n/1e7)/10+" 億":n>=1e4?Math.round(n/1000)/10+" 萬":String(n)
export default plugin.defineWindow(raw=>{
 const ctx=follow(raw)
 const Store=ctx.GetService("Store"),Sessions=ctx.GetService("Sessions"),C=ctx.GetService("Composer"),D=ctx.GetService("Dialog")
 const T=ctx.GetService("Toast"),System=ctx.GetService("System"),Layout=ctx.GetService("Layout"),Tabs=ctx.GetService("Tabs")
 const Commands=ctx.GetService("Commands"),Timeline=ctx.GetService("Timeline"),Workspace=ctx.GetService("Workspace")
 const later=Store.Value<Later[]>("later",[]),snippets=Store.Value<Snippet[]>("snippets",core.BUILTIN),notes=Store.Value<Record<string,string>>("notes",{})
 const marks=Store.Value<Mark[]>("marks",[]),timer=Store.Value<Timer|null>("timer",null),prefs=Store.Value<{recent:string[],hidden:string[]}>("prefs",{recent:[],hidden:[]})
 const changed=ctx.CreateSignal()
 const redraw=()=>changed.Fire()
 for(const store of [later,snippets,marks,timer,prefs])store.Changed.Connect(redraw)

 const editors=new Map<string,Editor>()
 const ed=(name:string,initial="")=>{let e=editors.get(name);if(!e){e=ctx.CreateEditor(initial);editors.set(name,e)}return e}
 let view="",manage=false,cond:Cond="time",target="",editing="",out="",pending:ReturnType<typeof core.parseImport>|null=null,ticking=false
 const newId=(prefix:string)=>prefix+System.RandomId().replace(/-/g,"")

 registerRail({ctx,marks,newId})

 const note=(text:string)=>ui.text(text,{size:12,color:"text-weak",wrap:true})
 const line=(children:any[])=>frame({direction:"row",w:"full",align:"center",gap:6},children)
 const card=(key:string,children:any[])=>frame({key,w:"full",gap:4,py:6},[...children,ui.divider()])
 const button=(v:View,text:string,run:()=>unknown,disabled=false,variant:ButtonVariant="ghost",key?:string)=>
  ui.button({key,text,size:"small",variant,disabled,onPress:v.Handler(()=>{task.spawn(async()=>{try{await run()}catch(e){T.Error("操作失敗",e instanceof Error?e.message:String(e))}redraw()})})})
 const input=(name:string,label:string,multiline=false,h=80)=>ui.field({editor:ed(name),label,placeholder:label,w:"full",multiline,...(multiline?{h}:{})})
 const output=(text:string)=>!!text&&ui.code({content:text,wrap:true,w:"full"})
 /** 有倒數在畫面上時每秒重畫一次；面板沒在畫就自然停止。 */
 function countdown(){
  if(ticking)return
  ticking=true
  task.delay(1,()=>{ticking=false;redraw()})
 }

 function copy(text:string){System.CopyText(text);T.Success("已複製")}
 // 還沒有對話時，工具開在對話框裡；要寫進輸入框前先關掉它。
 const floating=()=>!Sessions.Routed()
 async function leave(){if(floating()){D.Close();await new Promise<void>(done=>task.delay(0.1,done))}}
 /** 插入到草稿；atCaret 為否時接在最後。不取代任何既有文字。 */
 async function put(text:string,atCaret=false){
  await leave()
  if(!C.Active()){T.Info("目前畫面沒有輸入框");return false}
  const draft=C.Text(),sel=C.Selection()
  const at=atCaret?Math.max(sel.start,sel.stop):draft.length
  const moved=C.SetSelection(at,at),now=C.Selection()
  if(draft&&(!moved||now.start!==at||now.stop!==at)){T.Error("無法移動游標，未插入以免蓋掉草稿");return false}
  C.InsertText(!atCaret&&draft&&!draft.endsWith("\n")?"\n"+text:text)
  C.Focus()
  return true
 }

 // ---- 稍後送出 ----
 async function schedule(){
  const session=Sessions.Get(target)||Sessions.Routed(),text=ed("later-text").Text()
  if(!session){T.Info("請先選擇對話");return}
  if(!text.trim()){T.Info("請輸入訊息");return}
  let due:number|undefined
  if(cond==="time"){
   const when=core.parseWhen(ed("later-when").Text(),Date.now())
   if(!when){T.Error("時間格式不正確","例如 30（分鐘後）、14:30、2026-12-25 09:00");return}
   due=when
  }
  const ok=await D.ConfirmAsync({title:"排定這則訊息？",confirmLabel:"排定",cancelLabel:"取消",
   body:"對話："+session.title+"\n條件："+(due?core.stamp(due):"MMD 關閉後")+"\n送出時會使用模型額度，沿用該對話當時的代理與權限。需要 OpenCode 保持開啟。"})
  // 確認期間若內容已清空，代表另一次點擊已排定。
  if(!ok||ed("later-text").Text()!==text)return
  ed("later-text").SetText("")
  later.Set([...later.Get(),{id:newId("msg_"),server:session.serverId||"local",sessionId:session.id,title:session.title,text,cond,due,status:"wait",created:Date.now()}])
 }
 const drop=(id:string)=>later.Set(later.Get().filter(x=>x.id!==id))
 function sendNow(id:string){
  later.Set(later.Get().map(x=>x.id===id&&x.status!=="sent"&&x.status!=="sending"?{...x,status:"wait",now:true}:x))
 }
 async function chooseSession(){
  const pick=await D.SelectAsync({title:"送到哪個對話",placeholder:"搜尋對話",options:Sessions.List().filter(s=>!s.parentId).slice(0,200).map(s=>({value:s.id,label:s.title,description:s.directory}))})
  if(pick)target=pick
 }
 function laterView(v:View){
  const session=Sessions.Get(target)||Sessions.Routed(),list=later.Get()
  if(list.some(x=>x.status==="wait"&&x.cond==="time"))countdown()
  return [
   note("到點時把訊息送到指定對話；對話忙碌時進入內建訊息佇列。需要 OpenCode 開著，錯過的不會自動補送。額度重設時間沒有公開介面可讀，請自行填時間。"),
   line([ui.text("對話："+(session?.title||"未選擇"),{grow:1,w:1,wrap:true}),button(v,"更換",chooseSession)]),
   line([button(v,"指定時間",()=>{cond="time"},false,cond==="time"?"neutral":"ghost"),button(v,"MMD 關閉後",()=>{cond="mmd"},false,cond==="mmd"?"neutral":"ghost")]),
   cond==="time"?input("later-when","30（分鐘後）、14:30 或 2026-12-25 09:00"):note("需先偵測到 MikuMikuDance 執行中，之後關閉才會送出。約每 30 秒檢查一次，只讀程序名稱。"),
   input("later-text","要送出的訊息",true),
   button(v,"排定",schedule,false,"primary"),
   !list.length&&note("目前沒有排定的訊息。"),
   ...[...list].reverse().map(x=>card(x.id,[
    ui.text(x.text.slice(0,200),{wrap:true,size:13}),
    note(x.title+"｜"+STATUS[x.status]+"｜"+(x.cond==="mmd"?"MMD 關閉後"+(x.status==="wait"?(x.seen?"（已偵測到執行中）":"（尚未偵測到）"):""):core.stamp(x.due!)+(x.status==="wait"?"（剩 "+core.left(x.due!-Date.now())+"）":""))+(x.note?"｜"+x.note:"")),
    line([x.status!=="sent"&&x.status!=="sending"&&button(v,"立即送出",()=>sendNow(x.id)),
     x.status!=="sending"&&button(v,x.status==="wait"?"取消":"移除",()=>drop(x.id))])
   ]))
  ]
 }

 // ---- 常用提示與程式片段（共用清單） ----
 async function use(s:Snippet,atCaret:boolean){
  await leave()
  const values:Record<string,string>={}
  if(s.kind==="prompt")for(const name of core.variables(s.text)){
   const value=await D.PromptAsync({title:"填入「"+name+"」",body:s.name,confirmLabel:"確定",cancelLabel:"取消"})
   if(value===null||value===undefined)return
   values[name]=value
  }
  await put(core.fill(s.text,values),atCaret)
 }
 function save(kind:Snippet["kind"]){
  const name=ed(kind+"-name").Text().trim().slice(0,100),text=ed(kind+"-text").Text(),tags=core.tagsOf(ed(kind+"-tags").Text())
  if(!name||!text.trim()){T.Info("請填寫名稱與內容");return}
  if(text.length>20000){T.Error("內容超過 20,000 字元");return}
  const old=snippets.Get().find(x=>x.id===editing&&x.kind===kind)
  snippets.Set(old?snippets.Get().map(x=>x===old?{...x,name,text,tags}:x):[...snippets.Get(),{id:newId("s"),kind,name,text,tags}])
  editing="";for(const f of ["name","text","tags"])ed(kind+"-"+f).SetText("")
 }
 function edit(s:Snippet){editing=s.id;ed(s.kind+"-name").SetText(s.name);ed(s.kind+"-text").SetText(s.text);ed(s.kind+"-tags").SetText(s.tags.join(" "))}
 async function remove(s:Snippet){
  if(await D.ConfirmAsync({title:"刪除「"+s.name+"」？",confirmLabel:"刪除",cancelLabel:"取消",destructive:true}))snippets.Set(snippets.Get().filter(x=>x.id!==s.id))
 }
 async function exportAll(){
  const r=await Workspace.SaveDownloadAsync("handy-tools-"+core.stamp(Date.now()).replace(/\D/g,"")+"-"+System.RandomId().slice(0,4)+".json",core.exportSnippets(snippets.Get()))
  if(r.error||!r.path)T.Error("匯出失敗",r.error)
  else T.Success("已匯出到下載資料夾",r.path)
 }
 async function pickImport(){
  const files=await Workspace.PickFileAsync({title:"選擇工作區內的 JSON",extensions:["json"]})
  if(!files?.length)return
  const r=await Workspace.ReadFileAsync(files[0])
  if(r.text===undefined){T.Error("無法讀取（只能讀目前工作區內的檔案）",r.error);return}
  if(r.text.length>core.MAX_IMPORT){T.Error("檔案太大");return}
  ed("import").SetText(r.text);preview()
 }
 function preview(){pending=null;pending=core.parseImport(ed("import").Text())}
 async function doImport(){
  const items=pending
  if(!items)return
  const clash=items.filter(i=>snippets.Get().some(x=>x.kind===i.kind&&x.name===i.name)).length
  let mode:Conflict="keep"
  if(clash){
   const pick=await D.SelectAsync({title:"有 "+clash+" 個同名項目",options:[{value:"keep",label:"保留兩份"},{value:"replace",label:"取代現有"},{value:"skip",label:"略過同名"}]})
   if(!pick)return
   mode=pick as Conflict
  }
  if(pending!==items)return
  pending=null
  snippets.Set(core.mergeImport(snippets.Get(),items,mode,()=>newId("s")))
  ed("import").SetText("")
  T.Success("已匯入")
 }
 function libraryView(v:View,kind:Snippet["kind"]){
  const query=ed(kind+"-q").Text()
  const list=snippets.Get().filter(x=>x.kind===kind&&core.matches(query,x.name,x.text,x.tags.join(" ")))
  return [
   note(kind==="prompt"?"用 {{名稱}} 標示變數。插入不會自動送出，也不會覆蓋草稿。":"收藏程式片段。插入不會自動送出。"),
   input(kind+"-q","搜尋"),
   !list.length&&note("沒有符合的項目。"),
   ...list.slice(0,100).map(s=>card(s.id,[
    ui.text(s.name+(s.tags.length?"　#"+s.tags.join(" #"):""),{weight:"medium",wrap:true}),
    kind==="code"?ui.code({content:s.text.slice(0,2000),wrap:true,w:"full"}):note(s.text.slice(0,200)),
    line([button(v,"附加到草稿",()=>use(s,false),false,"neutral"),button(v,"插入游標處",()=>use(s,true)),button(v,"複製",()=>copy(s.text)),button(v,"編輯",()=>edit(s)),button(v,"刪除",()=>remove(s))])
   ])),
   ui.text(editing?"編輯項目":"新增項目",{weight:"semibold"}),
   input(kind+"-name","名稱"),input(kind+"-tags","標籤（空格分隔）"),input(kind+"-text","內容",true,120),
   line([button(v,"儲存",()=>save(kind),false,"primary"),button(v,"清除",()=>{editing="";for(const f of ["name","text","tags"])ed(kind+"-"+f).SetText("")})]),
   ui.divider(),
   line([button(v,"匯出全部",exportAll),button(v,"選擇檔案匯入",pickImport)]),
   input("import","或貼上匯出的 JSON",true,60),
   button(v,"預覽匯入",preview),
   pending&&note("將匯入 "+pending.length+" 筆："+pending.slice(0,20).map(x=>x.name).join("、")),
   pending&&button(v,"確定匯入",doImport,false,"primary")
  ]
 }

 // ---- 便條與書籤 ----
 function notesView(v:View,directory:string){
  if(!directory)return [note("目前沒有專案資料夾。")]
  const e=ed("note:"+directory,notes.Get()[directory]||""),text=e.Text()
  if((notes.Get()[directory]||"")!==text){const all={...notes.Get()};if(text)all[directory]=text;else delete all[directory];notes.Set(all)}
  return [
   note("自動儲存在本機，不會自動傳給模型。\n"+directory),
   ui.field({editor:e,label:"專案便條",placeholder:"寫下待辦或提醒",w:"full",h:220,multiline:true}),
   line([button(v,"附加到草稿",async()=>{if(e.Text())await put(e.Text())},!text),button(v,"複製",()=>copy(e.Text()),!text)])
  ]
 }
 async function addMark(messageId:string,sessionId:string){
  if(marks.Get().some(m=>m.sessionId===sessionId&&m.messageId===messageId)){T.Info("這則回覆已在書籤");return}
  const text=await D.PromptAsync({title:"加入書籤",body:"短註（可留空）",confirmLabel:"加入",cancelLabel:"取消"})
  if(text===null||text===undefined||marks.Get().some(m=>m.messageId===messageId&&m.sessionId===sessionId))return
  const s=Sessions.Get(sessionId)
  marks.Set([{id:newId("m"),server:s?.serverId||"local",sessionId,messageId,title:s?.title||"未命名對話",note:text.slice(0,200),at:Date.now()},...marks.Get()])
  T.Success("已加入書籤")
 }
 function openMark(m:Mark){
  if(floating())D.Close()
  Tabs.Open({sessionId:m.sessionId,server:m.server,focus:true})
  task.delay(0.8,()=>{if(!Timeline.ScrollToMessage(m.sessionId,m.messageId,{}))T.Info("已開啟對話，但無法跳到該則訊息")})
 }
 function marksView(v:View){
  const list=marks.Get().filter(m=>core.matches(ed("mark-q").Text(),m.title,m.note))
  return [
   note("在回覆的訊息選單按「加入書籤」。只保存識別碼、對話標題與短註。"),
   input("mark-q","搜尋標題或短註"),
   !list.length&&note("沒有書籤。"),
   ...list.slice(0,100).map(m=>card(m.id,[
    ui.text(m.note||"（無短註）",{wrap:true}),note(m.title+"｜"+core.stamp(m.at)),
    line([button(v,"開啟",()=>openMark(m)),button(v,"刪除",()=>marks.Set(marks.Get().filter(x=>x.id!==m.id)))])
   ]))
  ]
 }

 // ---- 文字小工具 ----
 const attempt=(run:()=>string)=>{try{out=run()}catch(e){out="錯誤："+(e instanceof Error?e.message:String(e))}}
 function textView(v:View,id:string){
  const a=()=>ed(id+"-a").Text(),b=()=>ed(id+"-b").Text()
  const act=(label:string,run:()=>string)=>button(v,label,()=>{
   if(a().length>200000||b().length>200000){out="內容超過 200,000 字元上限。";return}
   attempt(run)
  },false,"neutral")
  const result=[output(out),!!out&&button(v,"複製結果",()=>copy(out))]
  if(id==="json")return [input("json-a","貼上 JSON",true,140),line([act("格式化",()=>core.formatJson(a())),act("壓縮",()=>core.formatJson(a(),true))]),...result]
  if(id==="diff")return [input("diff-a","原文",true),input("diff-b","新版",true),act("比較",()=>core.diffLines(a(),b())),...result]
  if(id==="count")return [input("count-a","貼上文字",true,140),
   act("計算",()=>{const c=core.counts(a());return "字元："+c.chars+"\n不含空白："+c.noSpace+"\n字詞："+c.words+"\n行數："+c.lines+"\nToken（估算）："+tokenText(c.tokens)}),...result]
  if(id==="time")return [input("time-a","時間戳或日期"),line([act("轉換",()=>core.convertTime(a())),act("現在",()=>core.convertTime(String(Date.now())))]),...result]
  if(id==="codec")return [input("codec-a","文字",true),
   line([act("Base64 編碼",()=>core.base64Encode(a())),act("Base64 解碼",()=>core.base64Decode(a()))]),
   line([act("URL 編碼",()=>encodeURIComponent(a())),act("URL 解碼",()=>decodeURIComponent(a()))]),...result]
  return [input("color-a","顏色，例如 #3366ff"),input("color-b","對比顏色（可留空）"),
   act("轉換",()=>{const c=core.color(a());return c.hex+"\n"+c.rgb+"\n"+c.hsl+(b().trim()?"\n對比值："+core.contrast(a(),b())+":1（一般文字建議至少 4.5:1）":"")}),...result]
 }

 // ---- 專注計時 ----
 function start(phase:Timer["phase"]){
  const minutes=+(ed("min-"+phase,phase==="work"?"25":"5").Text())
  if(!(minutes>0&&minutes<=600)){T.Error("分鐘數需在 1 到 600 之間");return}
  timer.Set({phase,end:Date.now()+minutes*60000})
 }
 function timerView(v:View){
  const t=timer.Get(),active=!!t&&!t.done&&t.end>Date.now()
  if(active)countdown()
  return [
   ui.text(active?(t!.phase==="work"?"專注中 ":"休息中 ")+core.left(t!.end-Date.now()):t?(t.phase==="work"?"專注已結束":"休息已結束"):"尚未開始",{size:20,weight:"semibold"}),
   line([ui.text("工作（分）"),ui.field({editor:ed("min-work","25"),w:70,label:"工作分鐘"}),ui.text("休息（分）"),ui.field({editor:ed("min-rest","5"),w:70,label:"休息分鐘"})]),
   line([button(v,"開始工作",()=>start("work"),false,"primary"),button(v,"開始休息",()=>start("rest")),button(v,"停止",()=>timer.Set(null),!t)]),
   note("結束時使用系統通知。重新啟動後會依結束時間接續。")
  ]
 }

 // ---- 首頁 ----
 function open(id:string){
  const tool=TOOLS.find(t=>t.id===id)!
  if(tool.native){
   if(!Commands.Run(tool.native))T.Info("無法直接開啟",id==="find"?"請使用內建的「在對話中尋找」。":"請從指令面板執行「匯出對話為 Markdown」。")
  }else{view=id;out="";editing="";pending=null}
  const p=prefs.Get()
  prefs.Set({...p,recent:[id,...p.recent.filter(x=>x!==id)].slice(0,4)})
  redraw()
 }
 function home(v:View){
  const query=ed("home-q").Text(),p=prefs.Get()
  const found=TOOLS.filter(t=>!(t.native&&floating())&&(manage||!p.hidden.includes(t.id))&&core.matches(query,t.title,t.hint,t.group))
  const recent=query||manage?[]:p.recent.map(id=>found.find(t=>t.id===id)).filter(Boolean) as Tool[]
  const groups:[string,Tool[]][]=[["最近使用",recent],...["訊息","整理","文字","時間"].map(g=>[g,found.filter(t=>t.group===g&&!recent.includes(t))] as [string,Tool[]])]
  const row=(t:Tool)=>frame({key:t.id,w:"full",gap:2},[line([
   button(v,t.title,()=>open(t.id)),ui.text(t.hint,{size:12,color:"text-weak",grow:1,w:1,wrap:true}),
   manage&&button(v,p.hidden.includes(t.id)?"顯示":"隱藏",()=>prefs.Set({...p,hidden:p.hidden.includes(t.id)?p.hidden.filter(x=>x!==t.id):[...p.hidden,t.id]}))
  ])])
  return [
   line([ui.field({editor:ed("home-q"),label:"搜尋工具",placeholder:"搜尋工具",grow:1,w:1}),button(v,manage?"完成":"管理",()=>{manage=!manage})]),
   !found.length&&note("沒有符合的工具。"),
   ...groups.filter(g=>g[1].length).map(([name,tools])=>frame({key:name,w:"full",gap:2},[note(name),...tools.map(row)]))
  ]
 }
 function panel(v:View,p:{directory:string}){
  changed.Version()
  const tool=TOOLS.find(t=>t.id===view)
  const body=!tool?home(v):view==="later"?laterView(v):view==="prompts"?libraryView(v,"prompt"):view==="snippets"?libraryView(v,"code"):
   view==="notes"?notesView(v,p.directory):view==="marks"?marksView(v):view==="timer"?timerView(v):textView(v,view)
  return frame({w:"full",h:"full",scrollY:true,pad:12,gap:10},[
   !!tool&&line([button(v,"返回",()=>{view="";out=""}),ui.text(tool.title,{weight:"semibold",size:14,grow:1,w:1})]),
   ...body
  ])
 }

 ctx.AddPanel({id:"tools",title:"實用工具",icon:"sliders",width:380,description:"稍後送出、常用提示、便條與文字小工具",render:panel})
 ctx.AddDialog({id:"tools-home",title:"實用工具",size:"large",render:v=>frame({w:"full",h:520},[panel(v,{directory:C.Directory()||""})])})
 // 首頁輸入框下方：常用的四個直接點，其餘在「更多工具」。
 ctx.AddSlot({id:"home-tools",at:"new-session.composer.after",order:10,render:(v,p)=>{
  changed.Version()
  const t=timer.Get(),active=!!t&&!t.done&&t.end>Date.now(),waiting=later.Get().filter(x=>x.status==="wait").length,directory=p.directory||C.Directory()||""
  if(active)countdown()
  const item=(id:string,icon:IconName,text:string)=>ui.button({key:"home-"+(id||"more"),icon,text,size:"small",variant:"ghost-muted",onPress:v.Handler(()=>show(id))})
  return frame({key:"home-tools",direction:"row",w:"full",justify:"center",align:"center",gap:4,pt:12,wrap:true},[
   item("prompts","prompt","常用提示"),item("notes","pencil-line",notes.Get()[directory]?"便條 · 有內容":"便條"),
   item("later","clock",waiting?"稍後送出 · "+waiting:"稍後送出"),
   item("timer","notifications",active?(t!.phase==="work"?"專注 ":"休息 ")+core.left(t!.end-Date.now()):"專注計時"),
   item("","sliders","更多工具")])
 }})
 function show(id=""){
  if(id)open(id);else{view="";redraw()}
  if(floating()){D.Open("tools-home");return}
  Layout.OpenPanel("tools")
 }
 const command=(id:string,title:string,tool="")=>ctx.AddCommand({id,title,group:"實用工具",slash:{name:id},run:()=>show(tool)})
 command("tools","開啟實用工具")
 command("later","稍後送出訊息","later")
 command("prompts","開啟常用提示","prompts")
 command("notes","開啟專案便條","notes")
 ctx.AddMenuItem({id:"bookmark",menu:"session.message",title:"加入書籤",
  when:(_,c)=>c?.role==="assistant",
  run:(messageId,c)=>{task.spawn(()=>addMark(messageId,c?.sessionId||Sessions.Routed()?.id||""))}})
})
