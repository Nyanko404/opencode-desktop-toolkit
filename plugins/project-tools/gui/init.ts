import plugin from "@opencode/plugin"
import ui from "@opencode/ui"
import {follow,frame} from "./skin"

type Run={id:string,token:string,label:string,directory:string,exit?:number|null}
type State={key:string,directory:string,server:string,sessionId:string,tool:string,error:string,data:Record<string,any>,name:Editor,url:Editor}

const PANEL="project-tools",RPC="project-tools"
const GROUPS:[string,[string,string,string][]][]=[
 ["版本保護",[["snapshots","專案快照","不靠 Git 保存、比較、還原"]]],
 ["執行與檢視",[["scripts","腳本啟動器","看清楚指令後再執行"],["ports","連接埠","本機監聽中的連接埠"],["web","網頁檢查","只檢查 localhost 網頁"]]],
 ["掃描（唯讀）",[["todos","待辦掃描","TODO、FIXME、HACK"],["secrets","金鑰外洩掃描","只顯示位置與類型"],["space","空間分析","最大的檔案與資料夾"],["duplicates","重複檔案","大小與雜湊比對"]]],
 ["專案",[["health","專案健檢","缺少哪些基本項目"],["dependencies","相依套件","列出、查更新與漏洞"],["environment","環境檢查","工具版本"]]],
]
const SHOWN=200
const size=(n:number)=>n>=1073741824?(n/1073741824).toFixed(2)+" GB":n>=1048576?(n/1048576).toFixed(1)+" MB":n>=1024?(n/1024).toFixed(1)+" KB":n+" B"
const KIND:Record<string,string>={added:"新增",modified:"修改",deleted:"刪除"}

const stamp=(ms:number)=>{const d=new Date(ms),p=(n:number)=>String(n).padStart(2,"0");return d.getFullYear()+"-"+p(d.getMonth()+1)+"-"+p(d.getDate())+" "+p(d.getHours())+":"+p(d.getMinutes())}
export default plugin.defineWindow(raw=>{
 const ctx=follow(raw)
 const Server=ctx.GetService("Server"),Sessions=ctx.GetService("Sessions"),D=ctx.GetService("Dialog"),T=ctx.GetService("Toast")
 const C=ctx.GetService("Composer"),Layout=ctx.GetService("Layout"),System=ctx.GetService("System"),Store=ctx.GetService("Store")
 const Terminal=ctx.GetService("Terminal"),Workspace=ctx.GetService("Workspace")
 const changed=ctx.CreateSignal()
 const redraw=()=>changed.Fire()

 const states=new Map<string,State>()
 function state(sessionId:string,directory:string){
  const server=Sessions.Get(sessionId)?.serverId||Sessions.Routed()?.serverId||""
  const key=server+"|"+directory
  let st=states.get(key)
  if(!st){st={key,directory,server,sessionId,tool:"",error:"",data:{},name:ctx.CreateEditor(),url:ctx.CreateEditor()};states.set(key,st)}
  st.sessionId=sessionId
  return st
 }

 // ---- 工作 ----------------------------------------------------------------
 // 一次只跑一項；busy 在第一個 await 之前設定，連點不會重複送出。
 let busy:null|{key:string,kind:string,id:string,cancelled:boolean,progress:any}=null
 let asking=false
 async function rpc(st:State,method:string,input:any){
  const r=await Server.RpcAsync(RPC,method,input,{server:st.server||undefined,directory:st.directory,timeout:30})
  const out=r.ok?(r.json?.output??r.json?.data??r.json):undefined
  if(!out)throw Error("伺服器端沒有回應。請確認「專案工具」的伺服器端已啟用。")
  return out
 }
 async function job(st:State,kind:string,args:any={}):Promise<any>{
  if(busy){T.Info("另一項工作正在進行","請等它完成或按取消。");return undefined}
  const mine={key:st.key,kind,id:"",cancelled:false,progress:{label:"準備中",done:0} as any}
  busy=mine;st.error="";redraw()
  try{
   let started=await rpc(st,"start",{kind,args})
   if(started.mmd){
    const yes=await D.ConfirmAsync({title:"MMD 正在執行",body:"偵測到 "+started.mmd.join("、")+"。這項掃描會讀取大量檔案，可能影響算圖。仍要執行嗎？",confirmLabel:"仍要執行",cancelLabel:"稍後再說"})
    if(!yes||mine.cancelled)return undefined
    started=await rpc(st,"start",{kind,args,confirmed:true})
   }
   if(!started.ok)throw Error(started.reason||"無法開始。")
   mine.id=started.id
   if(mine.cancelled)await rpc(st,"cancel",{id:mine.id})
   while(true){
    const s=await rpc(st,"status",{id:mine.id})
    if(!s.ok)throw Error(s.reason)
    if(s.done){if(s.error)throw Error(s.error);return s.result}
    mine.progress=s.progress;redraw()
    await task.wait(0.2)
   }
  }catch(error:any){st.error=String(error?.message||error);return undefined}
  finally{if(busy===mine)busy=null;redraw()}
 }
 async function cancel(st:State){
  if(!busy)return
  busy.cancelled=true
  if(busy.id)await rpc(st,"cancel",{id:busy.id})
 }
 /** 跑工作並把結果存到目前工具。 */
 async function load(st:State,key:string,kind:string,args:any={}){
  const result=await job(st,kind,args)
  if(result!==undefined)st.data[key]=result
  redraw()
  return result
 }
 /** 確認框開著時忽略其他確認，避免連點疊出多個動作。 */
 async function confirm(spec:DialogConfirmSpec){
  if(asking||busy)return false
  asking=true
  try{return await D.ConfirmAsync(spec)}finally{asking=false}
 }

 // ---- 版面 ----------------------------------------------------------------
 const text=(value:string,props:UiTextProps={})=>ui.text(value,{wrap:true,...props})
 const weak=(value:string)=>text(value,{color:"text-weak",size:12})
 const heading=(value:string)=>text(value,{weight:"semibold"})
 const row=(children:any[])=>frame({direction:"row",gap:8,align:"center",wrap:true,w:"full"},children)
 const card=(key:string,children:any[])=>frame({key,gap:4,pad:8,radius:8,border:"border-weak",fill:"surface-1",w:"full"},children)
 const button=(v:View,label:string,run:()=>any,props:any={})=>
  ui.button({text:label,size:"small",variant:"ghost",...props,onPress:v.Handler(()=>{task.spawn(async()=>{await run()})})})
 const act=(v:View,label:string,run:()=>any,props:any={})=>button(v,label,run,{variant:"neutral",disabled:!!busy,...props})
 const more=(total:number)=>total>SHOWN?weak("只顯示前 "+SHOWN+" 筆，共 "+total+" 筆。"):null
 const open=(st:State,path:string,line?:number)=>Workspace.OpenFile(st.sessionId,path,line?{startLine:line}:undefined)

 // ---- 快照 ----------------------------------------------------------------
 async function refreshSnapshots(st:State){await load(st,"snapshots","snapshotList")}
 async function createSnapshot(st:State){
  const name=st.name.Text().trim()
  if(!name){st.error="請先輸入快照名稱。";redraw();return}
  const made=await job(st,"snapshotCreate",{name})
  if(!made)return
  st.name.SetText("");st.data.created=made
  const large=made.skipped.filter((s:any)=>s.large).length
  if(large)T.Info("快照已建立，但有 "+large+" 個大檔沒有備份","大檔沒有備份，還原時不會動到它們。")
  else T.Success("快照已建立")
  await refreshSnapshots(st)
 }
 async function compareSnapshot(st:State,id:string){
  delete st.data.compare
  await load(st,"compare","snapshotCompare",{id})
 }
 async function restoreSnapshot(st:State,path?:string){
  const cmp=st.data.compare
  if(!cmp)return
  const list=cmp.changes.filter((c:any)=>!path||c.path===path)
  const lines=list.slice(0,15).map((c:any)=>(c.kind==="added"?"刪除  ":c.kind==="deleted"?"重建  ":"覆寫  ")+c.path)
  const yes=await confirm({title:path?"還原這個檔案？":"還原全部 "+list.length+" 個變更？",destructive:true,confirmLabel:"還原",
   body:"以快照「"+cmp.name+"」為準。還原前會先自動備份現況。\n"+lines.join("\n")+(list.length>15?"\n…另有 "+(list.length-15)+" 個":"")+"\n大檔沒有備份，還原時不會動到它們。"})
  if(!yes)return
  const result=await job(st,"snapshotRestore",{id:cmp.id,token:cmp.token,path})
  if(result)T.Success("已還原 "+result.restored+" 個檔案")
  // 成功或失敗都重新比較，畫面反映實際狀態；保留錯誤訊息。
  const error=st.error
  await compareSnapshot(st,cmp.id);await refreshSnapshots(st)
  if(error)st.error=error
  redraw()
 }
 async function deleteSnapshot(st:State,s:any){
  if(!await confirm({title:"刪除快照「"+s.name+"」？",body:"會永久刪除這份快照（"+size(s.bytes)+"），無法復原。專案檔案不受影響。",destructive:true,confirmLabel:"刪除"}))return
  if(await job(st,"snapshotDelete",{id:s.id})){if(st.data.compare?.id===s.id)delete st.data.compare}
  await refreshSnapshots(st)
 }
 function snapshotsView(v:View,st:State){
  const info=st.data.snapshots,cmp=st.data.compare,created=st.data.created
  const large=(created?.skipped||[]).filter((s:any)=>s.large),others=(created?.skipped||[]).filter((s:any)=>!s.large)
  return [
   ui.field({editor:st.name,placeholder:"快照名稱，例如：改版前",w:"full",label:"快照名稱"}),
   row([act(v,"建立快照",()=>createSnapshot(st)),act(v,"重新整理清單",()=>refreshSnapshots(st))]),
   weak("不含：相依套件、建置輸出、.git、憑證與 .env 類檔案、符號連結與 junction。\n超過單檔 20 MB 的大檔沒有備份，還原時不會動到它們。納入的檔案總量上限 500 MB。"),
   large.length>0&&card("large",[text("上次建立有 "+large.length+" 個大檔沒有備份，還原時不會動到它們。",{weight:"medium"}),
    ...large.slice(0,SHOWN).map((s:any)=>weak(s.rel+"　"+size(s.size)+"："+s.reason)),more(large.length)]),
   others.length>0&&card("skipped",[text("上次建立時另外略過 "+others.length+" 項"),
    ...others.slice(0,30).map((s:any)=>weak(s.rel+(s.isDir?"/":"")+"："+s.reason))]),
   info&&weak("本專案 "+size(info.projectBytes)+"，全部專案 "+size(info.allBytes)+"\n存放位置："+info.store),
   info&&info.snapshots.length===0&&weak("這個專案還沒有快照。"),
   ...(info?.snapshots||[]).map((s:any)=>card(s.id,[
    text(s.name,{weight:"medium"}),
    weak(stamp(+new Date(s.created))+"｜"+s.files+" 檔｜"+size(s.bytes)+"｜略過 "+s.skipped+" 項"),
    s.large>0&&weak("有 "+s.large+" 個大檔沒有備份，還原時不會動到它們。"),
    row([act(v,"與目前比較",()=>compareSnapshot(st,s.id)),act(v,"刪除",()=>deleteSnapshot(st,s),{variant:"ghost"})]),
   ])),
   cmp&&ui.divider(),
   cmp&&heading("與「"+cmp.name+"」比較：新增 "+cmp.changes.filter((c:any)=>c.kind==="added").length+"、修改 "+cmp.changes.filter((c:any)=>c.kind==="modified").length+"、刪除 "+cmp.changes.filter((c:any)=>c.kind==="deleted").length),
   cmp&&cmp.changes.length===0&&cmp.blocked.length===0&&weak("納入比較的檔案沒有差異。"),
   cmp&&cmp.changes.length>0&&row([act(v,"全部還原",()=>restoreSnapshot(st))]),
   cmp&&cmp.blocked.length>0&&text("下列檔案目前被略過，無法比較或還原（有這類檔案時不能全部還原，其他檔案可逐一還原）："+cmp.blocked.slice(0,10).map((b:any)=>b.path+"（"+b.reason+"）").join("、"),{color:"text-weak"}),
   ...(cmp?.changes||[]).slice(0,SHOWN).map((c:any)=>row([ui.badge({text:KIND[c.kind]}),text(c.path,{grow:1,mono:true,size:12}),
    c.kind!=="deleted"&&button(v,"開啟",()=>open(st,c.path)),act(v,"還原此檔",()=>restoreSnapshot(st,c.path),{variant:"ghost"})])),
   cmp&&more(cmp.changes.length),
  ]
 }

 // ---- 腳本 ----------------------------------------------------------------
 const saved=Store.Memory<Run[]>("runs",[])
 const sessions=new Map<string,PtySession>()
 let starting=false
 // 以辨識碼對應：終端機的 id 可能稍後才由伺服器給定。
 function watch(run:Run,session:PtySession){
  sessions.set(run.token,session)
  const update=(patch:Partial<Run>)=>{saved.Set(saved.Get().map(r=>r.token===run.token?{...r,id:session.Id||r.id,...patch}:r));redraw()}
  session.TitleChanged.Connect(()=>update({}))
  session.Exited.Connect(code=>update({exit:code??null}))
 }
 for(const run of saved.Get()){const session=Terminal.Attach(run.id);if(session)watch(run,session)}
 const running=()=>saved.Get().filter(r=>sessions.get(r.token)?.Running())
 async function startScript(st:State,item:any){
  if(starting)return
  starting=true
  try{
   if(!Terminal.Available()){st.error="這個視窗目前無法啟動終端機。";return}
   const plan=await job(st,"prepareRun",{id:item.id,command:item.command,detail:item.detail})
   if(!plan)return
   const session=Terminal.Create({directory:st.directory,title:plan.label,command:plan.program,args:plan.args})
   const run:Run={id:session.Id,token:plan.token,label:plan.label,directory:st.directory}
   saved.Set([...saved.Get(),run]);watch(run,session)
  }finally{starting=false;redraw()}
 }
 async function stopScript(st:State,run:Run){
  const session=sessions.get(run.token)
  // 先在伺服器端停掉整棵程序樹（含脫離終端機的子程序），再關終端機。
  if(session&&run.exit===undefined){
   const r=await rpc(st,"start",{kind:"killRun",args:{token:run.token}}).catch((e:any)=>({ok:false,reason:e.message}))
   if(!r.ok)T.Error("停止子程序時發生問題",r.reason+" 已關閉終端機，請自行確認是否有殘留程序。")
  }
  session?.Close();sessions.delete(run.token)
  saved.Set(saved.Get().filter(r=>r.token!==run.token));redraw()
 }
 function scriptsView(v:View,st:State){
  const info=st.data.scripts
  const mine=saved.Get().filter(r=>r.directory===st.directory)
  return [
   row([act(v,info?"重新整理":"讀取可執行項目",()=>load(st,"scripts","scripts"))]),
   weak("按「執行」才會啟動。關閉面板後腳本會繼續執行，請回到這裡停止。"),
   ...mine.map(r=>{
    const session=sessions.get(r.token),live=!!session?.Running()
    return card(r.token,[row([ui.badge({text:live?"執行中":r.exit===0?"完成":r.exit!=null?"結束碼 "+r.exit:"已結束"}),text(r.label,{grow:1}),
      button(v,live?"停止":"移除",()=>stopScript(st,r))]),
     session&&ui.terminalSurface({key:"pty-"+r.token,session,w:"full",h:220})])
   }),
   info&&info.items.length===0&&weak("找不到可執行項目（package.json scripts、main.py／app.py、*.ps1）。"),
   ...(info?.items||[]).slice(0,SHOWN).map((i:any)=>card(i.id,[
    row([text(i.label,{grow:1,weight:"medium"}),act(v,"執行",()=>startScript(st,i),{disabled:!!busy||!!i.missing})]),
    text(i.detail,{mono:true,size:12,selectable:true}),
    weak(i.missing||"實際啟動："+i.command),
   ])),
   ...(info?.notes||[]).map((n:string)=>weak(n)),
  ]
 }

 // ---- 其他工具 ------------------------------------------------------------
 function portsView(v:View,st:State){
  const info=st.data.ports
  return [
   row([act(v,info?"重新整理":"讀取連接埠",()=>load(st,"ports","ports"))]),
   !Server.IsLocal()&&weak("目前伺服器不在本機，列出的是伺服器那台電腦的連接埠。"),
   ...(info?.ports||[]).slice(0,SHOWN).map((p:any)=>row([text(String(p.port),{mono:true,minW:56}),text(p.name+"（PID "+p.pid+"）",{grow:1,size:12}),
    button(v,"開啟",()=>System.OpenExternal("http://localhost:"+p.port+"/"))])),
   info&&more(info.ports.length),
  ]
 }
 function todosView(v:View,st:State){
  const info=st.data.todos
  let shown=0
  return [
   row([act(v,"掃描",()=>load(st,"todos","todos"))]),
   info&&weak("共 "+info.count+" 筆，"+info.groups.length+" 個檔案"+(info.truncated?"（已達上限，未掃完）":"")),
   ...(info?.groups||[]).map((g:any)=>{
    if(shown>=SHOWN)return null
    const items=g.items.slice(0,SHOWN-shown);shown+=items.length
    return card(g.path,[row([text(g.path,{grow:1,mono:true,size:12,weight:"medium"}),button(v,"開啟",()=>open(st,g.path))]),
     ...items.map((i:any)=>row([button(v,"第 "+i.line+" 行",()=>open(st,g.path,i.line)),text(i.text,{grow:1,size:12})]))])
   }),
   info&&more(info.count),
  ]
 }
 function secretsView(v:View,st:State){
  const info=st.data.secrets
  return [
   row([act(v,"掃描",()=>load(st,"secrets","secrets"))]),
   weak("只顯示檔案、行號與類型，內容不顯示、不送給模型。憑證與 .env 類檔案不開啟。這是樣式比對，可能有誤判或漏掉。"),
   info&&heading("疑似金鑰 "+info.hits.length+" 處"+(info.truncated?"（已達上限）":"")),
   ...(info?.hits||[]).slice(0,SHOWN).map((h:any)=>row([text(h.path+":"+h.line,{grow:1,mono:true,size:12}),ui.badge({text:h.type}),button(v,"開啟",()=>open(st,h.path,h.line))])),
   info&&more(info.hits.length),
   info&&heading("憑證類檔案 "+info.credentials.length+" 個（未讀取內容）"),
   ...(info?.credentials||[]).slice(0,SHOWN).map((c:any)=>row([text(c.path,{grow:1,mono:true,size:12}),
    ui.badge({text:c.ignored===null?"無法判定是否排除":c.ignored?".gitignore 已排除":"未被 .gitignore 排除"})])),
  ]
 }
 function spaceView(v:View,st:State){
  const info=st.data.space
  return [
   row([act(v,"分析",()=>load(st,"space","space"))]),
   weak("包含 node_modules 與 .git，不跟隨連結。只讀取大小，不提供刪除。"),
   info&&heading("合計 "+size(info.total)+"，"+info.count+" 個檔案"),
   info&&heading("最大的資料夾"),
   ...(info?.folders||[]).map((f:any)=>row([text(size(f.size),{mono:true,minW:80,size:12}),text(f.path,{grow:1,size:12})])),
   info&&heading("最大的檔案"),
   ...(info?.files||[]).map((f:any)=>row([text(size(f.size),{mono:true,minW:80,size:12}),text(f.path,{grow:1,size:12})])),
  ]
 }
 function duplicatesView(v:View,st:State){
  const info=st.data.duplicates
  return [
   row([act(v,"比對",()=>load(st,"duplicates","duplicates"))]),
   weak("唯讀報告。空檔、相依套件與建置輸出不列入。"),
   info&&heading(info.total+" 組重複，多占 "+size(info.wasted)),
   ...(info?.groups||[]).slice(0,50).map((g:any,n:number)=>card("dup"+n,[weak(size(g.size)+" × "+g.paths.length),
    ...g.paths.slice(0,20).map((p:string)=>row([text(p,{grow:1,mono:true,size:12}),button(v,"開啟",()=>open(st,p))]))])),
   info&&info.total>50&&weak("只顯示占用最多的 50 組。"),
  ]
 }
 async function online(st:State,kind:string){
  const what=kind==="dependenciesUpdates"?"查詢最新版本":"查詢已知漏洞"
  if(!await confirm({title:what+"會連網",body:"會把直接相依套件的名稱與版本送到 registry.npmjs.org（npm）或 pypi.org（Python）。私有套件的名稱也會送出。只回報結果，不會升級任何東西。",confirmLabel:"連網查詢"}))return
  delete st.data.online
  await load(st,"online",kind)
 }
 function dependenciesView(v:View,st:State){
  const info=st.data.dependencies,found=st.data.online
  return [
   row([act(v,"列出套件",()=>load(st,"dependencies","dependencies")),act(v,"檢查更新（連網）",()=>online(st,"dependenciesUpdates")),
    act(v,"安全性檢查（連網）",()=>online(st,"dependenciesAudit"))]),
   weak("只看 package.json 與 requirements.txt 的直接相依。按下連網按鈕前會先說明送出的資料。"),
   found&&heading(found.mode==="updates"?"版本檢查":"安全性檢查（僅直接相依）"),
   ...(found?.results||[]).slice(0,SHOWN).map((r:any)=>found.mode==="updates"
    ?row([text(r.name,{grow:1,size:12}),text((r.version||r.spec)+" → "+r.latest,{mono:true,size:12}),r.outdated&&ui.badge({text:"有新版"})])
    :card("audit-"+r.name+r.version,[text(r.name+" "+r.version+"："+(r.issues.length?r.issues.length+" 個已知漏洞":"登錄站未回報漏洞"),{size:12}),
      ...r.issues.slice(0,10).map((i:string)=>weak(i))])),
   found&&found.unchecked.length>0&&weak("未檢查："+found.unchecked.slice(0,30).join("、")),
   info&&heading("直接相依 "+info.items.length+" 個"),
   ...(info?.items||[]).slice(0,SHOWN).map((i:any)=>row([text(i.name,{grow:1,size:12}),text(i.version||i.spec,{mono:true,size:12}),weak(i.group)])),
   ...(info?.notes||[]).map((n:string)=>weak(n)),
  ]
 }
 function environmentView(v:View,st:State){
  const info=st.data.environment
  return [
   row([act(v,"檢查版本",()=>load(st,"environment","environment"))]),
   weak("缺少的工具只標示，不會自動安裝。GPU 只查 NVIDIA。"),
   ...(info?.items||[]).map((i:any)=>row([text(i.name,{minW:130}),i.version?text(i.version,{grow:1,mono:true,size:12,selectable:true}):ui.badge({text:"找不到"})])),
  ]
 }
 function appendDraft(st:State,addition:string){
  if(!C.Active()||C.Directory()!==st.directory){T.Info("請先切到這個專案的對話");return}
  const draft=C.Text()
  if(draft.includes(addition))return
  C.SetText(draft+(draft.trim()?"\n\n":"")+addition);C.Focus()
 }
 function healthView(v:View,st:State){
  const info=st.data.health
  return [
   row([act(v,"檢查",()=>load(st,"health","health"))]),
   ...(info?.items||[]).map((i:any)=>row([ui.badge({text:i.ok?"有":"缺"}),text(i.title,{minW:100}),!i.ok&&text(i.advice,{grow:1,size:12,color:"text-weak"})])),
   info&&info.suggestion&&row([button(v,"把建議附加到輸入框",()=>appendDraft(st,info.suggestion),{variant:"neutral"})]),
   info&&info.suggestion&&weak("只加到草稿，由你決定是否送出。"),
  ]
 }
 function webView(v:View,st:State){
  const info=st.data.web
  const check=async()=>{const url=st.url.Text().trim();if(!url){st.error="請輸入網址。";redraw();return}delete st.data.web;await load(st,"web","web",{url})}
  return [
   ui.field({editor:st.url,placeholder:"http://localhost:3000/",w:"full",label:"本機網址",onSubmit:v.Handler(()=>{task.spawn(check)})}),
   row([act(v,"檢查",check)]),
   weak("只連 localhost／127.0.0.1，最多 30 頁、約 20 秒，不跟隨到外部網址。連結以 GET 請求檢查。"),
   info?.first&&card("first",[text("回應 "+info.first.status+(info.first.title?"｜"+info.first.title:"")),
    ...Object.entries(info.first.headers).map(([k,value])=>weak(k+": "+value))]),
   info&&heading("檢查 "+info.checked+" 個網址，失效 "+info.broken.length+" 個"+(info.truncated?"（已達上限）":"")),
   ...(info?.broken||[]).slice(0,50).map((b:any)=>weak(b.status+"  "+b.url+(b.from?"（來自 "+b.from+"）":""))),
   info&&info.external>0&&weak("另有 "+info.external+" 個外部連結，未連線。"),
  ]
 }
 const VIEWS:Record<string,(v:View,st:State)=>any[]>={snapshots:snapshotsView,scripts:scriptsView,ports:portsView,web:webView,todos:todosView,secrets:secretsView,
  space:spaceView,duplicates:duplicatesView,health:healthView,dependencies:dependenciesView,environment:environmentView}

 function progressView(v:View,st:State){
  if(!busy)return null
  const p=busy.progress
  return card("progress",[row([ui.loader(),text((busy.key===st.key?"":"其他專案：")+p.label+(p.done?"　"+p.done+(p.total?" / "+p.total:""):""),{grow:1}),
    button(v,"取消",()=>cancel(st))]),
   p.total?ui.progressBar({value:p.done,max:p.total,w:"full"}):ui.progressBar({indeterminate:true,w:"full"})])
 }
 function render(v:View,props:PanelProps){
  changed.Version()
  if(!props.directory)return frame({pad:12},[weak("請先開啟有資料夾的工作階段。")])
  const st=state(props.sessionId,props.directory)
  const tools=GROUPS.flatMap(g=>g[1])
  const tool=tools.find(t=>t[0]===st.tool)
  const live=running().length
  const body=tool
   ?[row([button(v,"返回",()=>{st.tool="";st.error="";redraw()},{icon:"arrow-left"}),heading(tool[1])]),...VIEWS[tool[0]](v,st)]
   :[live>0&&weak("有 "+live+" 個腳本仍在執行。"),
     ...GROUPS.flatMap(([group,items])=>[heading(group),...items.map(([id,title,description])=>
      frame({key:id,direction:"row",gap:8,pad:8,radius:8,border:"border-weak",fill:"surface-1",hover:"surface-hover",align:"center",w:"full",cursor:"pointer",focusable:true,role:"button",label:title,
       onPress:v.Handler(()=>{
        st.tool=id;st.error="";redraw()
        if(id==="snapshots")task.spawn(()=>refreshSnapshots(st))
       })},[frame({gap:2,grow:1},[text(title,{weight:"medium"}),weak(description)]),ui.icon("chevron-right")]))])]
  return frame({w:"full",h:"full",scrollY:true,pad:12,gap:8},[progressView(v,st),st.error&&card("error",[text(st.error,{selectable:true})]),...body])
 }

 ctx.AddPanel({id:PANEL,title:"專案工具",icon:"checklist",width:440,description:"快照、腳本、掃描與健檢",render,
  tabTitle:()=>{const n=running().length;return n?"專案工具（"+n+" 執行中）":"專案工具"},
  onClose:(props)=>{
   // 關閉面板就停掉掃描；已確認的還原讓它做完，避免中途停下。
   if(busy&&busy.kind!=="snapshotRestore")task.spawn(()=>cancel(state(props.sessionId,props.directory)))
   if(running().length)T.Info("腳本仍在執行","重新開啟「專案工具」的腳本啟動器可以停止。")
  }})
 ctx.AddCommand({id:"open",title:"開啟專案工具",group:"專案工具",slash:{name:"project-tools"},run:()=>{
  if(!Sessions.Routed()){T.Info("請先開啟一個工作階段");return}
  Layout.OpenPanel(PANEL)
 }})
})
