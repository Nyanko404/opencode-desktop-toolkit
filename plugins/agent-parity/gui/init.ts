import plugin from "@opencode/plugin"
import ui from "@opencode/ui"
import {parseStatus,parseRemote,maskUrl,ghProblem,ghMessages,checks,transition,shouldToast,planAppend,PLAN_PROMPT} from "./core"
import type {Status,Change,Repo,Check,NotifyMode} from "./core"
import {createTurns} from "./turn"
import {registerPlan} from "./plan"
import {registerResult} from "./result"
import {registerAway} from "./away"
import {registerSafety} from "./safety"
import {registerVisual} from "./visual"
import {registerFormula} from "./formula"
import {registerAsk} from "./ask"
import {registerBrowse} from "./browse"
import type {Browse} from "./browse"
import {frame,follow,look} from "./skin"

type Area="staged"|"unstaged"|"untracked"|"conflicts"
type Remote={name:string,url:string}
type Pr={number:number,title:string,url:string,state:string,isDraft?:boolean,baseRefName:string,headRefName:string,statusCheckRollup?:any[]}
type GitState={key:string,dir:string,root:string,phase:"idle"|"loading"|"ready"|"nogit"|"norepo"|"error",error:string,notice:string,busy:string,gen:number,
 status?:Status,remotes:Remote[],
 selected?:{path:string,area:Area},diffGen:number,diffLoading:boolean,diffText:string,diffDoc?:DiffDocument,
 prPhase:"idle"|"loading"|"ready"|"none",prBranch:string,pr?:Pr,prMessage:string,prGen:number,
 message:Editor,title:Editor,body:Editor,base:Editor}
type Memory={id:string,text:string,enabled:boolean}
type MemoryState={dir:string,phase:"idle"|"loading"|"ready"|"error",error:string,busy:boolean,gen:number,entries:Memory[],skipped:number,draft:Editor,edit:Editor,editing:string}

const ENV={GIT_TERMINAL_PROMPT:"0",GIT_OPTIONAL_LOCKS:"0",GH_PROMPT_DISABLED:"1",NO_COLOR:"1",LC_MESSAGES:"C"}
const GIT=["-c","core.quotepath=false","-c","core.fsmonitor=false","--literal-pathspecs"]
const DIFF=["diff","--no-color","--no-ext-diff","--no-textconv"]
const MODES=[{id:"never",label:"從不"},{id:"background",label:"只在背景"},{id:"always",label:"一律"}]

export default plugin.defineWindow(raw=>{
 const ctx=follow(raw)
 const P=ctx.GetService("Process"),D=ctx.GetService("Dialog"),T=ctx.GetService("Toast"),C=ctx.GetService("Composer")
 const Server=ctx.GetService("Server"),Sessions=ctx.GetService("Sessions"),Tabs=ctx.GetService("Tabs"),Layout=ctx.GetService("Layout")
 const Diff=ctx.GetService("Diff"),System=ctx.GetService("System"),Store=ctx.GetService("Store"),App=ctx.GetService("App")
 // 各功能分開啟動：其中一個出錯只少那一項，其餘照常。
 const part=(name:string,run:()=>void)=>{try{run()}catch(e){console.error("agent-parity "+name,e)}}
 part("對話中的圖",()=>registerVisual(raw,(s,d,html)=>browse.page(s,d,html)))
 part("公式",()=>registerFormula(raw))
 const changed=ctx.CreateSignal()
 const redraw=()=>changed.Fire()
 const notifyMode=Store.Value<NotifyMode>("notify","background")
 const planPrevious=Store.Value<Record<string,string>>("planPrevious",{})

 // 使用者目前看到的分頁與資料夾。確認框回來後用它判斷畫面是否換過。
 function view(){const s=Sessions.Routed();return (Tabs.List().find(t=>t.active)?.id||"")+"|"+(s?.id||"")+"|"+(s?.directory||"")}
 function activeDirectory(){return Sessions.Routed()?.directory||C.Directory()}

 // ---- Git ----------------------------------------------------------------
 const repos=new Map<string,GitState>()
 function repo(dir:string){
  const key=(Sessions.Routed()?.serverId||"")+"|"+dir
  let st=repos.get(key)
  if(!st){
   st={key,dir,root:dir,phase:"idle",error:"",notice:"",busy:"",gen:0,remotes:[],diffGen:0,diffLoading:false,diffText:"",prPhase:"idle",prBranch:"",prMessage:"",prGen:0,
    message:ctx.CreateEditor(),title:ctx.CreateEditor(),body:ctx.CreateEditor(),base:ctx.CreateEditor()}
   repos.set(key,st)
  }
  return st
 }
 function exec(st:GitState,program:string,args:string[],stdin?:string,timeout=30){
  return P.RunAsync({program,args,cwd:st.root,env:ENV,stdin,timeout,encoding:"utf8"})
 }
 const git=(st:GitState,...args:string[])=>exec(st,"git",[...GIT,...args])
 async function gitOk(st:GitState,args:string[],stdin?:string,timeout=30){
  const r=await exec(st,"git",[...GIT,...args],stdin,timeout)
  if(!r.ok)throw Error((r.timedOut?"git 執行逾時。":r.stderr.trim()||r.stdout.trim()||r.error||"git 執行失敗").slice(0,600))
  return r.stdout
 }
 function closeDiff(st:GitState){st.diffDoc?.Close();st.diffDoc=undefined;st.diffText=""}

 async function refresh(st:GitState,withPr=true){
  const gen=++st.gen
  if(st.phase!=="ready")st.phase="loading"
  redraw()
  try{
   const top=await P.RunAsync({program:"git",args:["rev-parse","--show-toplevel"],cwd:st.dir,env:ENV,timeout:15,encoding:"utf8"})
   if(gen!==st.gen)return
   if(!top.ok){
    st.phase=top.error&&top.code===undefined&&!top.timedOut?"nogit":/not a git repository|must be run in a work tree/i.test(top.stderr)?"norepo":"error"
    st.error=(top.stderr||top.error||"").trim().slice(0,400);st.status=undefined;closeDiff(st);redraw();return
   }
   st.root=top.stdout.replace(/\r?\n$/,"")
   const raw=await gitOk(st,["status","--porcelain=v2","-z","--branch","--untracked-files=all"])
   const names=(await gitOk(st,["remote"])).split(/\r?\n/).filter(Boolean)
   const remotes:Remote[]=[]
   for(const name of names){
    const url=await git(st,"remote","get-url","--push",name)
    remotes.push({name,url:url.ok?url.stdout.trim():""})
   }
   if(gen!==st.gen)return
   st.status=parseStatus(raw);st.remotes=remotes;st.phase="ready";st.error=""
   // 分支換了就丟掉舊 PR 與進行中的查詢，即使這次只要求更新狀態。
   if(st.prPhase!=="idle"&&st.prBranch!==st.status.branch){st.pr=undefined;st.prPhase="idle";st.prMessage="";st.prGen++;withPr=true}
   const sel=st.selected
   if(sel){
    if(st.status[sel.area].some(c=>c.path===sel.path))task.spawn(()=>showDiff(st,sel.path,sel.area))
    else{st.selected=undefined;closeDiff(st)}
   }
   redraw()
   if(withPr)task.spawn(()=>readPr(st))
  }catch(e){
   if(gen!==st.gen)return
   st.phase="error";st.error=message(e);redraw()
  }
 }
 function message(e:unknown){return e instanceof Error?e.message:String(e)}

 async function showDiff(st:GitState,path:string,area:Area){
  const gen=++st.diffGen
  st.selected={path,area};st.diffLoading=true;redraw()
  const entry=st.status?.[area].find(c=>c.path===path)
  const paths=entry?.orig?[entry.orig,path]:[path]
  const r=area==="untracked"
   ?await git(st,...DIFF,"--no-index","--","/dev/null",path)
   :await git(st,...DIFF,...(area==="staged"?["--cached"]:[]),"--",...paths)
  if(gen!==st.diffGen)return
  closeDiff(st)
  st.diffLoading=false
  const patch=r.stdout
  if(!patch.trim())st.diffText=r.stderr.trim()||"沒有可顯示的文字差異（可能是空檔案或只有權限變更）。"
  else if(patch.length>200000)st.diffText="差異太大，請改用終端機或內建的 Review 面板檢視。"
  else if(!/^@@/m.test(patch))st.diffText=patch.trim().slice(0,2000)
  else st.diffDoc=Diff.FromPatch(patch)
  redraw()
 }

 // 一個儲存庫同時只跑一個寫入動作；st 在點擊當下就固定，切換畫面不會改到別的專案。
 async function act(st:GitState,label:string,run:()=>Promise<string|void>){
  if(st.busy||st.phase!=="ready")return
  st.busy=label;st.notice="";redraw()
  try{
   const done=await run()
   if(done){st.notice=done;T.Success(done)}
  }catch(e){
   st.notice=label+"失敗："+message(e);T.Error(label+"失敗",message(e))
  }finally{
   st.busy="";redraw()
   await refresh(st)
  }
 }
 const stage=(st:GitState,c:Change)=>act(st,"暫存",async()=>{await gitOk(st,["add","-A","--",c.path])})
 async function removeFromIndex(st:GitState,paths:string[]){
  const head=await git(st,"rev-parse","--verify","-q","HEAD")
  // 尚無任何提交時沒有 HEAD 可還原；只從索引移除，工作目錄的檔案保留。
  await gitOk(st,head.ok?["restore","--staged","--",...paths]:["rm","--cached","-r","-f","-q","--",...paths])
 }
 const unstage=(st:GitState,c:Change)=>act(st,"取消暫存",()=>removeFromIndex(st,c.code==="R"&&c.orig?[c.orig,c.path]:[c.path]))
 const stageAll=(st:GitState)=>act(st,"全部暫存",async()=>{await gitOk(st,["add","-A","--","."])})
 const unstageAll=(st:GitState)=>act(st,"全部取消暫存",()=>removeFromIndex(st,["."]))
 const commit=(st:GitState)=>act(st,"提交",async()=>{
  const text=st.message.Text().trim()
  if(!text)throw Error("請先填寫提交訊息。")
  await gitOk(st,["commit","-F","-"],text+"\n",180)
  st.message.SetText("")
  return "已提交"
 })

 async function branchConfig(st:GitState,branch:string){
  const remote=await git(st,"config","--get","branch."+branch+".remote")
  const merge=await git(st,"config","--get","branch."+branch+".merge")
  return {remote:remote.ok?remote.stdout.trim():"",merge:merge.ok?merge.stdout.trim():""}
 }
 async function currentBranch(st:GitState){
  const r=await git(st,"symbolic-ref","-q","--short","HEAD")
  return r.ok?r.stdout.trim():""
 }
 const push=(st:GitState)=>act(st,"推送",async()=>{
  const opened=view()
  const branch=await currentBranch(st)
  if(!branch)throw Error("目前是分離的 HEAD，請先切換到分支。")
  if(!st.remotes.length)throw Error("這個儲存庫沒有遠端。")
  const cfg=await branchConfig(st,branch)
  let remote=st.remotes.find(r=>r.name===cfg.remote)||st.remotes.find(r=>r.name==="origin")||(st.remotes.length===1?st.remotes[0]:undefined)
  if(!remote){
   const pick=await D.SelectAsync({title:"選擇推送的遠端",options:st.remotes.map(r=>({value:r.name,label:r.name,description:maskUrl(r.url)}))})
   remote=st.remotes.find(r=>r.name===pick)
  }
  if(!remote)return
  if(remote.name.startsWith("-"))throw Error("遠端名稱無效。")
  const tracked=cfg.remote===remote.name&&cfg.merge.startsWith("refs/heads/")
  const target=tracked?cfg.merge:"refs/heads/"+branch
  const ok=await D.ConfirmAsync({title:"推送到遠端？",confirmLabel:"推送",cancelLabel:"取消",
   body:"遠端："+remote.name+"（"+maskUrl(remote.url)+"）\n本機分支："+branch+"\n遠端分支："+target.slice("refs/heads/".length)+"\n不會使用 force push。"})
  if(!ok)return
  if(view()!==opened||await currentBranch(st)!==branch)throw Error("畫面或分支在確認期間改變，未推送。")
  await gitOk(st,["push",...(tracked?[]:["-u"]),"--end-of-options",remote.name,"refs/heads/"+branch+":"+target],undefined,180)
  return "已推送 "+branch+" 到 "+remote.name
 })

 async function readPr(st:GitState){
  const gen=++st.prGen
  st.prBranch=st.status?.branch||""
  if(!st.status?.branch||!st.remotes.length){
   st.pr=undefined;st.prPhase="none";st.prMessage=!st.remotes.length?"沒有設定遠端，無法查詢或建立 PR。":"分離的 HEAD，沒有對應的 PR。";redraw();return
  }
  const branch=st.status.branch
  st.prPhase="loading";redraw()
  const r=await exec(st,"gh",["pr","view","--json","number,title,url,state,isDraft,baseRefName,headRefName,statusCheckRollup"],undefined,30)
  if(gen!==st.prGen||st.status?.branch!==branch)return
  if(r.ok){
   try{st.pr=JSON.parse(r.stdout);st.prPhase="ready";st.prMessage=""}
   catch{st.pr=undefined;st.prPhase="none";st.prMessage="gh 回傳的內容無法解析。"}
  }else{
   const kind=ghProblem(r)
   st.pr=undefined;st.prPhase="none";st.prMessage=ghMessages[kind]+(kind==="error"&&r.stderr?" "+r.stderr.trim().slice(0,200):"")
  }
  redraw()
 }
 const slug=(r:Repo)=>r.host+"/"+r.owner+"/"+r.name
 const createPr=(st:GitState)=>act(st,"建立 PR",async()=>{
  const opened=view()
  const title=st.title.Text().trim(),body=st.body.Text(),base=st.base.Text().trim()
  if(!title)throw Error("請先填寫 PR 標題。")
  if(base.startsWith("-"))throw Error("基底分支名稱無效。")
  const branch=await currentBranch(st)
  if(!branch)throw Error("目前是分離的 HEAD。")
  const cfg=await branchConfig(st,branch)
  const remote=st.remotes.find(r=>r.name===cfg.remote)
  if(!remote||!cfg.merge.startsWith("refs/heads/"))throw Error("這個分支還沒推送到遠端，請先按「推送」。")
  const head=cfg.merge.slice("refs/heads/".length)
  const own=parseRemote(remote.url)
  const targets=new Map<string,Repo>()
  for(const r of st.remotes){const parsed=parseRemote(r.url);if(parsed)targets.set(slug(parsed),parsed)}
  let target=own
  if(targets.size>1){
   const pick=await D.SelectAsync({title:"PR 要開到哪個儲存庫？",value:own?slug(own):undefined,options:[...targets.keys()].map(k=>({value:k,label:k}))})
   if(!pick)return
   target=targets.get(pick)!
  }
  const headRef=target&&own&&slug(target)!==slug(own)?own.owner+":"+head:head
  const ok=await D.ConfirmAsync({title:"建立 Pull Request？",confirmLabel:"建立 PR",cancelLabel:"取消",
   body:"遠端："+remote.name+"（"+maskUrl(remote.url)+"）\n目標儲存庫："+(target?slug(target):"由 gh 判斷")+"\n來源分支："+headRef+"\n基底分支："+(base||"儲存庫預設分支")+"\n標題："+title+(st.status?.ahead?"\n注意：還有 "+st.status.ahead+" 個提交尚未推送。":"")})
  if(!ok)return
  if(view()!==opened||await currentBranch(st)!==branch)throw Error("畫面或分支在確認期間改變，未建立 PR。")
  const args=["pr","create","--title="+title,"--body-file","-","--head="+headRef,...(target?["--repo="+slug(target)]:[]),...(base?["--base="+base]:[])]
  const r=await exec(st,"gh",args,body,120)
  if(!r.ok){
   const kind=ghProblem(r)
   throw Error(kind==="error"?r.stderr.trim().slice(0,600)||ghMessages.error:ghMessages[kind])
  }
  st.title.SetText("");st.body.SetText("")
  return "已建立 PR "+r.stdout.trim().split(/\r?\n/).pop()
 })

 // ---- 畫面元件 -----------------------------------------------------------
 const page=(children:any[])=>frame({w:"full",h:"full",scrollY:true,pad:12,gap:10},children)
 const heading=(text:string)=>ui.text(text,{weight:"semibold",size:14})
 const note=(text:string)=>ui.text(text,{size:12,color:"text-weak",wrap:true})
 const empty=(title:string,body:string,extra?:any)=>page([heading(title),note(body),extra])
 const button=(v:View,text:string,run:()=>unknown,disabled=false,variant?:ButtonVariant,key?:string)=>
  ui.button({key,text,size:"small",variant:variant||"ghost",disabled,onPress:v.Handler(()=>{task.spawn(async()=>{await run()})})})
 const line=(children:any[])=>frame({direction:"row",w:"full",align:"center",gap:6},children)

 const CODES:Record<string,string>={M:"修改",A:"新增",D:"刪除",R:"更名",C:"複製",T:"類型","?":"新檔"}
 const CHECKS:Record<Check["state"],string>={pass:"通過",fail:"失敗",pending:"進行中",skip:"略過"}
 const AREAS:[Area,string,string][]=[["conflicts","衝突","解決後暫存"],["staged","已暫存","取消暫存"],["unstaged","未暫存","暫存"],["untracked","未追蹤","暫存"]]

 function gitPanel(v:View,p:PanelProps){
  if(!p.directory)return empty("Git","目前沒有工作資料夾。")
  if(!Server.IsLocal())return empty("Git","此工作階段在遠端伺服器上。Git 面板只能在本機執行指令。")
  const st=repo(p.directory)
  if(st.phase==="idle"){st.phase="loading";task.defer(()=>task.spawn(()=>refresh(st)))}
  const again=button(v,"重新整理",()=>refresh(st),!!st.busy)
  if(st.phase==="loading")return page([line([ui.loader(),ui.text("讀取 Git 狀態…")])])
  if(st.phase==="nogit")return empty("找不到 git","請先安裝 Git，並確認它在 PATH 中。",again)
  if(st.phase==="norepo")return empty("此資料夾不是 Git 儲存庫",st.dir+"\n不會自動執行 git init。需要版本控制時請自行初始化。",again)
  if(st.phase==="error"||!st.status)return empty("無法讀取 Git 狀態",st.error||"未知錯誤",again)
  const s=st.status,busy=!!st.busy,sel=st.selected
  const sections=AREAS.filter(([area])=>s[area].length).map(([area,label,actionLabel])=>frame({key:area,w:"full",gap:4},[
   line([ui.text(label+"（"+s[area].length+"）",{weight:"semibold",grow:1,w:1}),
    area==="staged"&&button(v,"全部取消暫存",()=>unstageAll(st),busy||!!s.conflicts.length)]),
   ...s[area].slice(0,300).map(c=>frame({key:area+":"+c.path,w:"full",gap:4},[
    line([ui.text((CODES[c.code]||c.code)+"  "+(c.orig?c.orig+" → ":"")+c.path,{grow:1,w:1,wrap:true,size:13}),
     button(v,sel?.path===c.path&&sel.area===area?"收合":"差異",()=>{
      if(sel?.path===c.path&&sel.area===area){st.diffGen++;st.selected=undefined;st.diffLoading=false;closeDiff(st);redraw()}
      else return showDiff(st,c.path,area)
     }),
     button(v,area==="conflicts"?"標為已解決":actionLabel,()=>area==="staged"?unstage(st,c):stage(st,c),busy)]),
    sel?.path===c.path&&sel.area===area&&(st.diffLoading?ui.loader():st.diffDoc?ui.diffView({diff:st.diffDoc,mode:"unified",w:"full",h:320}):ui.code({content:st.diffText,wrap:true,w:"full"}))
   ])),
   s[area].length>300&&note("只列出前 300 個檔案。")
  ]))
  const pr=st.pr
  const list=pr?checks(pr.statusCheckRollup||[]):[]
  return page([
   line([ui.icon("branch",{size:16}),ui.text(s.branch||"分離的 HEAD",{weight:"semibold",grow:1,w:1,wrap:true}),again]),
   note((s.upstream?s.upstream+"　領先 "+s.ahead+"、落後 "+s.behind:s.unborn?"尚無任何提交":st.remotes.length?"尚未設定上游分支":"沒有設定遠端")+"\n"+st.root),
   busy&&line([ui.loader(),ui.text(st.busy+"中…")]),
   !!st.notice&&ui.text(st.notice,{size:12,wrap:true}),
   line([button(v,"全部暫存",()=>stageAll(st),busy||!!s.conflicts.length||!(s.unstaged.length+s.untracked.length)),
    button(v,"推送",()=>push(st),busy||!st.remotes.length||s.detached||s.unborn,"neutral")]),
   ...sections,
   !sections.length&&note("工作目錄乾淨，沒有變更。"),
   ui.divider(),
   heading("提交"),
   ui.field({editor:st.message,multiline:true,placeholder:"提交訊息",w:"full",h:72,label:"提交訊息"}),
   button(v,"提交已暫存的變更",()=>commit(st),busy||!s.staged.length||!!s.conflicts.length,"primary"),
   ui.divider(),
   heading("Pull Request"),
   st.prPhase==="loading"&&line([ui.loader(),ui.text("透過 gh 查詢中…")]),
   st.prPhase==="none"&&note(st.prMessage),
   st.prPhase==="ready"&&!!pr&&frame({w:"full",gap:4},[
    ui.text("#"+pr.number+" "+pr.title,{wrap:true,weight:"medium"}),
    note((pr.isDraft?"草稿":pr.state==="OPEN"?"開啟中":pr.state==="MERGED"?"已合併":"已關閉")+"　"+pr.headRefName+" → "+pr.baseRefName),
    line([button(v,"在瀏覽器開啟",()=>{if(/^https:\/\//.test(pr.url))System.OpenExternal(pr.url)})]),
    note(list.length?"CI 檢查："+(["pass","fail","pending","skip"] as const).map(k=>CHECKS[k]+" "+list.filter(c=>c.state===k).length).join("、"):"沒有 CI 檢查。"),
    ...list.slice(0,30).map(c=>ui.text(CHECKS[c.state]+"　"+c.name,{size:12,wrap:true}))
   ]),
   st.prPhase!=="loading"&&(st.prPhase==="none"||pr?.state!=="OPEN")&&!!st.remotes.length&&frame({w:"full",gap:6},[
    ui.field({editor:st.title,placeholder:"PR 標題",w:"full",label:"PR 標題"}),
    ui.field({editor:st.body,multiline:true,placeholder:"PR 說明（可留空）",w:"full",h:72,label:"PR 說明"}),
    ui.field({editor:st.base,placeholder:"基底分支（留空用預設）",w:"full",label:"基底分支"}),
    button(v,"建立 PR",()=>createPr(st),busy||s.detached||s.unborn,"neutral")
   ])
  ])
 }

 // ---- 專案記憶 -----------------------------------------------------------
 const memories=new Map<string,MemoryState>()
 function memory(dir:string){
  const key=(Sessions.Routed()?.serverId||"")+"|"+dir
  let st=memories.get(key)
  if(!st){st={dir,phase:"idle",error:"",busy:false,gen:0,entries:[],skipped:0,draft:ctx.CreateEditor(),edit:ctx.CreateEditor(),editing:""};memories.set(key,st)}
  return st
 }
 async function call(dir:string,method:string,input:object){
  const r=await Server.RpcAsync("agent-parity",method,input,{directory:dir,timeout:15})
  const out=r.ok?(r.json?.output??r.json?.data??r.json):undefined
  if(!out)throw Error("伺服器端外掛沒有回應。請確認代理工具箱的伺服器端已啟用。")
  return out as {ok:boolean,reason?:string,entries:Memory[],skipped?:number}
 }
 /** 回傳是否成功。世代編號讓較舊的回應不覆蓋較新的結果。 */
 async function request(st:MemoryState,method:string,input:object){
  const gen=++st.gen
  st.busy=true;st.error=""
  if(st.phase!=="ready")st.phase="loading"
  redraw()
  try{
   const out=await call(st.dir,method,input)
   if(gen===st.gen){st.entries=out.entries;st.skipped=out.skipped||0;st.phase="ready";st.error=out.ok?"":out.reason||"操作失敗"}
   return out.ok
  }catch(e){
   if(gen===st.gen){st.error=message(e);if(st.phase!=="ready")st.phase="error"}
   return false
  }finally{if(gen===st.gen)st.busy=false;redraw()}
 }
 function memoryPanel(v:View,p:PanelProps){
  if(!p.directory)return empty("專案記憶","目前沒有工作資料夾。")
  const st=memory(p.directory)
  if(st.phase==="idle"){st.phase="loading";task.defer(()=>task.spawn(()=>request(st,"memoryList",{})))}
  if(st.phase==="loading")return page([line([ui.loader(),ui.text("讀取專案記憶…")])])
  if(st.phase==="error")return empty("無法讀取專案記憶",st.error,button(v,"重試",()=>request(st,"memoryList",{})))
  return page([
   heading("專案記憶"),
   note("只儲存你手動加入的內容，不會從對話擷取。啟用中的項目會附加到本專案每次對話請求，請勿放金鑰或密碼。\n"+st.dir),
   !!st.error&&ui.text(st.error,{size:12,wrap:true}),
   ui.field({editor:st.draft,multiline:true,placeholder:"例如：測試指令是 npm test",w:"full",h:64,label:"新增記憶"}),
   button(v,"新增",async()=>{if(await request(st,"memoryAdd",{text:st.draft.Text()}))st.draft.SetText("")},st.busy,"primary"),
   !!st.skipped&&note("總長度超過上限，有 "+st.skipped+" 則啟用中的記憶不會注入。請停用或精簡部分內容。"),
   !st.entries.length&&note("尚無記憶。可在上方新增，或在輸入框使用 /remember。"),
   ...st.entries.map(e=>frame({key:e.id,w:"full",gap:4,pad:8,radius:8,fill:look().card},[
    st.editing===e.id
     ?ui.field({editor:st.edit,multiline:true,w:"full",h:72,label:"編輯記憶"})
     :ui.text(e.text,{wrap:true,size:13,color:e.enabled?undefined:"text-weak"}),
    line([
     ui.switch({checked:e.enabled,disabled:st.busy,label:"啟用這則記憶",onChange:v.Handler(event=>{task.spawn(async()=>{await request(st,"memoryUpdate",{id:e.id,enabled:event.checked??!e.enabled})})})}),
     ui.text(e.enabled?"啟用":"已停用",{size:12,grow:1,w:1}),
     st.editing===e.id
      ?button(v,"儲存",async()=>{if(await request(st,"memoryUpdate",{id:e.id,text:st.edit.Text()})){st.editing="";redraw()}},st.busy)
      :button(v,"編輯",()=>{st.editing=e.id;st.edit.SetText(e.text);redraw()},st.busy),
     st.editing===e.id
      ?button(v,"取消",()=>{st.editing="";redraw()})
      :button(v,"刪除",async()=>{
        if(await D.ConfirmAsync({title:"刪除這則記憶？",body:e.text.slice(0,200),confirmLabel:"刪除",cancelLabel:"取消",destructive:true}))await request(st,"memoryDelete",{id:e.id})
       },st.busy)
    ])
   ]))
  ])
 }
 async function remember(input?:string){
  const dir=C.Directory()||activeDirectory()
  if(!dir){T.Info("請先開啟專案中的對話");return}
  const text=input?.trim()||(await D.PromptAsync({title:"加入專案記憶",body:dir,placeholder:"要讓之後的對話知道的事",confirmLabel:"儲存",cancelLabel:"取消"}))?.trim()
  if(!text)return
  const st=memory(dir)
  if(await request(st,"memoryAdd",{text}))T.Success("已加入本專案記憶")
  else T.Error("未儲存",st.error)
 }

 // ---- 計畫模式 -----------------------------------------------------------
 const isPlan=(agent:string|null)=>agent?.toLowerCase()==="plan"
 // 草稿送出後才有工作階段 id，所以草稿階段改用分頁與資料夾記錄。
 function planKeys(){
  const session=Sessions.Routed()?.id,tab=Tabs.List().find(t=>t.active)?.id
  return [session&&"s:"+session,tab&&"t:"+tab,"d:"+activeDirectory()].filter(Boolean) as string[]
 }
 function enterPlan(){
  const previous=C.Agent()||"build"
  if(isPlan(previous))return
  if(!C.SetAgent("plan")&&!C.SetAgent("Plan")){T.Error("找不到 plan 代理","請確認內建的計畫代理沒有被停用。");return}
  const all={...planPrevious.Get()}
  for(const key of Sessions.Routed()?planKeys().slice(0,1):planKeys()){delete all[key];all[key]=previous}
  for(const old of Object.keys(all).slice(0,-60))delete all[old]
  planPrevious.Set(all)
 }
 function executePlan(){
  const all=planPrevious.Get(),previous=planKeys().map(k=>all[k]).find(Boolean)
  if(!(previous&&C.SetAgent(previous))){
   if(!C.SetAgent("build")&&!C.SetAgent("Build")){T.Error("無法切回原本的代理");return}
   T.Info("已切換到 build","找不到進入計畫模式前的代理紀錄，請確認目前的代理與權限。")
  }
  const draft=C.Text(),addition=planAppend(draft)
  // 只接在草稿最後面，送出仍由使用者決定。游標移不到結尾時改寫入「原文＋附加」，避免蓋掉選取的文字。
  if(addition){
   C.SetSelection(draft.length,draft.length)
   const at=C.Selection()
   if(at.start===draft.length&&at.stop===draft.length)C.InsertText(addition)
   else C.SetText(draft+addition)
  }
  C.Focus()
 }
 function togglePlan(){if(!C.Active()){T.Info("請先開啟對話或新草稿");return}isPlan(C.Agent())?executePlan():enterPlan();redraw()}
 ctx.AddSlot({id:"plan",at:"composer.toolbar",order:50,render:(v,p)=>{
  // 平常不佔工具列，只有計畫模式中才顯示執行鈕；進入計畫模式由「+」選單。
  if(!isPlan(C.Agent()))return null
  const label="依計畫執行"
  return ui.button({icon:"arrow-right",text:p.compact?undefined:label,label,help:"切回原本的代理，並把「依計畫執行」放進草稿",size:"small",variant:"neutral",onPress:v.Handler(togglePlan)})
 }})
 ctx.AddMenuItem({menu:"composer.add",id:"plan",title:"計畫模式",icon:"checklist",order:2,run:()=>{if(isPlan(C.Agent()))T.Info("目前已是計畫模式");else togglePlan()}})

 // ---- 計畫審閱與成果 ------------------------------------------------------
 const turns=createTurns({Server,Sessions,redraw})
 const kit={page,heading,note,empty,button,line}
 let browse:Browse={url:(_,url)=>System.OpenExternal(url),file:async()=>{T.Info("瀏覽器功能沒有啟動")},page:async()=>{T.Info("瀏覽器功能沒有啟動")}}
 part("瀏覽器",()=>{browse=registerBrowse({ctx,raw,redraw,changed,kit})})
 registerPlan({ctx,ui,turns,redraw,changed,kit,executePrompt:PLAN_PROMPT,
  previousAgent:()=>{const all=planPrevious.Get();return planKeys().map(k=>all[k]).find(Boolean)}})
 part("成果",()=>registerResult({ctx,ui,turns,redraw,changed,kit,browse}))
 part("你不在的時候",()=>registerAway({ctx,ui,turns,redraw,changed}))
 const safety=registerSafety({ctx,ui,redraw,kit,directory:()=>activeDirectory()||""})

 // ---- 通知 ---------------------------------------------------------------
 // 背景通知由內建功能發送（設定中的代理、權限、問題三項），這裡不重複送。
 let focused=true
 const seen=new Map<string,string>()
 const statusOf=(s:Session):string=>s.status||(s.busy?"busy":"idle")
 for(const s of Sessions.List())seen.set(s.serverId+"/"+s.id,statusOf(s))
 ctx.FocusChanged.Connect(value=>{focused=value})
 App.VisibilityChanged.Connect(visible=>{if(!visible)focused=false})
 const NOTICES={done:"回合完成",permission:"需要您核准",question:"需要您回答"}
 Sessions.Changed.Connect(s=>{
  const key=s.serverId+"/"+s.id,before=seen.get(key),after=statusOf(s)
  seen.set(key,after)
  if(before==="busy"&&after==="idle")for(const st of repos.values())if(st.dir===s.directory&&st.phase==="ready"&&!st.busy)task.spawn(()=>refresh(st,false))
  const kind=transition(before,after,!!s.parentId)
  if(!kind||!shouldToast(notifyMode.Get(),focused))return
  // 只放事件類型與資料夾名稱，不帶任何對話內容或標題。
  T.Show({title:NOTICES[kind],description:s.directory.split(/[\\/]/).filter(Boolean).pop(),icon:"notifications",
   actions:[{label:"開啟",run:()=>{Tabs.Open({server:s.serverId,sessionId:s.id,directory:s.directory,focus:true})}}]})
 })

 // ---- 面板、指令、設定 ---------------------------------------------------
 ctx.AddPanel({id:"git",title:"Git",icon:"branch",width:420,description:"狀態、差異、暫存、提交、推送與 PR",render:gitPanel})
 ctx.AddPanel({id:"memory",title:"專案記憶",icon:"brain",width:380,description:"本專案的手動記憶",render:memoryPanel})
 const open=(panel:string)=>{
  if(!Sessions.Routed()){T.Info("請先開啟一個工作階段");return}
  Layout.OpenPanel(panel)
 }
 ctx.AddCommand({id:"open-git",title:"開啟 Git 面板",group:"代理工具箱",slash:{name:"git-panel"},run:()=>open("git")})
 ctx.AddCommand({id:"open-memory",title:"開啟專案記憶",group:"代理工具箱",slash:{name:"memory"},run:()=>open("memory")})
 ctx.AddCommand({id:"remember",title:"加入專案記憶",group:"代理工具箱",slash:{name:"remember",arguments:true},run:(input?:string)=>{task.spawn(()=>remember(input))}})
 ctx.AddCommand({id:"plan",title:"切換計畫模式／依計畫執行",group:"代理工具箱",slash:{name:"plan-mode"},run:togglePlan})
 let ask:ReturnType<typeof registerAsk>|undefined
 part("程式碼留言",()=>{ask=registerAsk(ctx,{heading,note,line})})

 ctx.AddSettingsPage({id:"settings",title:"代理工具箱",description:"防護、通知、專案記憶、審查、任務清單與 Git",icon:"sliders",render:v=>{changed.Version();return frame({w:"full",gap:14,pad:12},[
  ...safety.section(v),
  ui.divider(),
  ...(ask?[...ask.section(v),ui.divider()]:[]),
  heading("完成通知"),
  ui.segmented({items:MODES,value:notifyMode.Get(),label:"完成通知",onChange:v.Handler(event=>{notifyMode.Set((event.value||"background") as NotifyMode);redraw()})}),
  note("這個選項只管代理工具箱自己的提示，不會開啟或關閉 OpenCode 的內建通知：\n從不：不另外提示（內建通知仍照你的 OpenCode 設定發送）。\n只在背景（預設）：交給 OpenCode 內建通知，不重複發送。\n一律：另外在視窗位於前景時顯示應用程式內提示。\n內建的系統通知要開或關，請到 OpenCode 設定的「通知」。子代理完成不會提示。"),
  ui.divider(),
  heading("專案記憶"),
  note("以專案為範圍，只儲存手動加入的內容。用面板管理，或輸入 /remember 快速新增。"),
  line([button(v,"開啟專案記憶面板",()=>{D.Close();open("memory")})]),
  ui.divider(),
  heading("審查指令"),
  note("/review-uncommitted：唯讀審查尚未提交的變更。\n/review-base [分支]：唯讀審查與基底分支的差異。\n審查回合只開放 read、glob、grep。內建的 /review 保持不變。"),
  ui.divider(),
  heading("任務清單"),
  note("使用 OpenCode 內建功能。在 opencode.jsonc 加入下列設定後重新載入：\n\"experimental\": { \"todo\": true }"),
  ui.divider(),
  heading("Git 面板"),
  note("從右側面板選「Git」，或輸入 /git-panel。提交、推送與建立 PR 只在按下按鈕時執行。")
 ])}})
})
