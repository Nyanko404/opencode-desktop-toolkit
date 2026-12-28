// 以假的桌面外掛 API 載入視窗端；git 是真的（只操作暫存儲存庫與本機 bare remote），gh 是假的。
import test,{after} from "node:test"
import assert from "node:assert/strict"
import {readFileSync,writeFileSync,mkdtempSync,rmSync,mkdirSync,existsSync} from "node:fs"
import {execFile,execFileSync} from "node:child_process"
import {stripTypeScriptTypes} from "node:module"
import {tmpdir} from "node:os"
import {join} from "node:path"
import {fileURLToPath} from "node:url"
import vm from "node:vm"
import server,{reviewPrompt} from "../../plugins/agent-parity/server/index.js"

const root=fileURLToPath(new URL("../../plugins/agent-parity",import.meta.url))
const temp=mkdtempSync(join(tmpdir(),"agent-parity-"))
after(()=>rmSync(temp,{recursive:true,force:true,maxRetries:5,retryDelay:200}))
const ghLog=join(temp,"gh.log")
writeFileSync(join(temp,"gitconfig"),"[user]\n\tname = Fixture\n\temail = fixture@example.invalid\n[core]\n\tautocrlf = false\n[init]\n\tdefaultBranch = main\n")
// 隔離使用者的 git 設定。
Object.assign(process.env,{GIT_CONFIG_GLOBAL:join(temp,"gitconfig"),GIT_CONFIG_NOSYSTEM:"1",GIT_CEILING_DIRECTORIES:temp})
const git=(cwd,...args)=>execFileSync("git",["-c","core.quotepath=false",...args],{cwd,encoding:"utf8"})

function load(file){
 let code=stripTypeScriptTypes(readFileSync(join(root,"gui",file),"utf8"),{mode:"strip"})
 const names=[...code.matchAll(/^export (?:const|function) (\w+)/gm)].map(m=>m[1])
 return code.replace(/^import (\w+) from "([^"]+)"/gm,'const $1=require("$2")').replace(/^import \{([^}]*)\} from "([^"]+)"/gm,'const {$1}=require("$2")')
  .replace(/^export default /gm,"module.exports=").replace(/^export /gm,"")+(names.length?"\nmodule.exports={"+names+"}":"")
}
function evaluate(code,require,globals){
 const module={exports:{}}
 vm.runInNewContext("(function(module,require){"+code+"\n})",globals)(module,require)
 return module.exports
}

async function harness({stores=new Map(),shared=new Map(),theme}={}){
 const h={pending:[],deferred:[],toasts:[],confirms:[],answers:[],selects:[],prompts:[],runs:[],external:[],opened:[],commands:{},panels:{},slots:{},pages:{},
  chats:{},sent:[],switched:[],failPrompt:false,diffs:[],
  ghMode:"nopr",ghMissing:false,delay:null,directory:"",agent:"build",agents:["build","plan","要求核准"],draft:"",selection:[0,0],sessions:[],routed:null,local:true,rpcDown:false}
 const signal=()=>{const list=[];let version=0;return {Connect:f=>list.push(f),Version:()=>version,Fire:(...a)=>{version++;list.forEach(f=>f(...a))}}}
 h.sessionsChanged=signal();h.routedChanged=signal();h.focus=signal();h.visibility=signal()
 const instances=new Map()
 async function instance(directory){
  if(!instances.has(directory)){
   const made={}
   await server.setup({location:{directory,project:{id:"p:"+directory,directory,canonical:directory}},
    storage:{get:async k=>shared.has(k)?structuredClone(shared.get(k)):undefined,set:async(k,v)=>{shared.set(k,structuredClone(v))}},
    rpc:{register:async(_,handlers)=>{made.handlers=handlers;return {dispose(){}}}},
    session:{hook:async(_,f)=>{made.hook=f;return {dispose(){}}},
     get:async({sessionID})=>{const c=h.chats[sessionID];if(!c)throw Error("not found");return {id:sessionID,location:{directory:c.directory},agent:c.agent,time:c.time||{}}},
     context:async({sessionID})=>structuredClone(h.chats[sessionID].messages),
     switchAgent:async({sessionID,agent})=>{h.switched.push(agent);h.chats[sessionID].agent=agent},
     prompt:async({sessionID,text})=>{if(h.failPrompt)throw Error("引擎拒絕 sk-"+"a1B2".repeat(8));const c=h.chats[sessionID];h.sent.push({sessionID,text,agent:c.agent});c.messages.push({id:"u"+h.sent.length,type:"user",text})}},
    agent:{list:async()=>({data:h.agents.map(id=>({id}))})},
    command:{transform:async()=>({dispose(){}})}})
   instances.set(directory,made)
  }
  return instances.get(directory)
 }
 h.instance=instance
 const store=(name,initial)=>{if(!stores.has(name))stores.set(name,initial);return {Get:()=>stores.get(name),Set:v=>stores.set(name,v)}}
 const editor=()=>{let t="";return {Text:()=>t,SetText:v=>{t=v}}}
 const services={
  Process:{RunAsync:spec=>new Promise(resolve=>{
   assert.ok(Array.isArray(spec.args)&&spec.args.every(a=>typeof a==="string"),"必須用參數陣列")
   h.runs.push(spec)
   let program=spec.program,args=spec.args
   if(program==="gh"){if(h.ghMissing)program="gh-not-installed";else{program=process.execPath;args=[fileURLToPath(new URL("./fake-gh.mjs",import.meta.url)),...args]}}
   const go=()=>{
    const child=execFile(program,args,{cwd:spec.cwd,env:{...process.env,...spec.env,FAKE_GH_MODE:h.ghMode,FAKE_GH_LOG:ghLog},encoding:"utf8",timeout:(spec.timeout||30)*1000,windowsHide:true},(error,stdout,stderr)=>{
     if(error&&typeof error.code!=="number")return resolve({ok:false,stdout,stderr,error:String(error.message),timedOut:!!error.killed})
     resolve({ok:!error,code:error?error.code:0,stdout,stderr,timedOut:false})
    })
    child.stdin?.on("error",()=>{});child.stdin?.end(spec.stdin||"")
   }
   const wait=h.delay?.(spec)
   if(wait)wait.then(go);else go()
  })},
  Dialog:{ConfirmAsync:async spec=>{h.confirms.push(spec);const a=h.answers.shift();return typeof a==="function"?a():!!a},SelectAsync:async spec=>{h.selects.push(spec);return h.answers.shift()},PromptAsync:async()=>h.prompts.shift()??null,Close(){}},
  Toast:{Info:(t,d)=>h.toasts.push({title:t,d}),Success:(t)=>h.toasts.push({title:t}),Error:(t,d)=>h.toasts.push({title:t,d}),Show:s=>h.toasts.push(s)},
  Composer:{Directory:()=>h.directory,Active:()=>true,Agent:()=>h.agent,SetAgent:a=>{if(!h.agents.includes(a))return false;h.agent=a;return true},Text:()=>h.draft,
   SetSelection:(a,b)=>{if(h.stuckCaret)return false;h.selection=[a,b];return true},Selection:()=>({start:h.selection[0],stop:h.selection[1]}),SetText:t=>{h.draft=t},InsertText:t=>{h.draft=h.draft.slice(0,h.selection[0])+t+h.draft.slice(h.selection[1])},Focus(){}},
  Server:{IsLocal:()=>h.local,RpcAsync:async(id,method,input,options)=>{assert.equal(id,"agent-parity");await h.delay?.({rpc:method,directory:options.directory});if(h.rpcDown)return {ok:false,status:404};const i=await instance(options.directory);return {ok:true,json:{output:await i.handlers[method](input)}}}},
  Sessions:{Routed:()=>h.routed,Get:id=>h.sessions.find(s=>s.id===id)||null,List:()=>h.sessions,Changed:h.sessionsChanged,RoutedChanged:h.routedChanged},
  Tabs:{List:()=>[{id:h.tabId||"tab-"+(h.routed?.id||"draft"),active:true}],Open:x=>h.opened.push(x)},
  Layout:{OpenPanel:id=>h.opened.push(id)},Diff:{FromPatch:patch=>({patch,closed:false,Close(){this.closed=true}}),Open:spec=>{const doc={spec,Changed:signal(),Status:()=>"ready",Files:()=>h.diffFiles||[],Close(){}};h.diffs.push(doc);return doc}},
  Contracts:{Use:()=>({Get:()=>h.noBrowser?null:{canOpen:()=>true,open:(sessionId,url)=>{(h.pages2??=[]).push({url,sessionId})}}})},
  Popover:{Toggle:x=>(h.toggled??=[]).push(x),Close:()=>{h.closed=(h.closed||0)+1}},
  Workspace:{OpenFile:(id,path)=>(h.files??=[]).push([id,path]),Relative:(path,dir)=>{
   const a=path.replace(/\\/g,"/"),d=dir.replace(/\\/g,"/")
   if(!/^([a-z]:|\/)/i.test(a))return a
   return a.toLowerCase().startsWith(d.toLowerCase()+"/")?a.slice(d.length+1):null}},
  Images:{},Comments:{List:()=>[],Remove(){},Changed:signal()},Browser:{Selected:()=>null,Tabs:()=>[],Changed:signal()},
  System:{OpenExternal:u=>h.external.push(u)},Store:{Value:store},App:{VisibilityChanged:h.visibility}
 }
 if(theme)services.Theme=theme
 const ctx={GetService:n=>{assert.ok(services[n],"未提供服務 "+n);return services[n]},CreateSignal:()=>signal(),CreateEditor:editor,FocusChanged:h.focus,
  AddCodeBlockAction(){},AddLinkHandler:x=>h.link=x,AddCodeBlock:x=>{h.block=x;return {Refresh(){}}},AddSlot:x=>h.slots[x.id]=x,AddPopover:x=>(h.popovers??={})[x.id]=x,AddPanel:x=>h.panels[x.id]=x,AddMenuItem(x){(h.menuItems??={})[x.id]=x},AddCommand:x=>h.commands[x.id]=x,AddSettingsPage:x=>h.pages[x.id]=x}
 const ui=new Proxy({},{get:(_,kind)=>(a,b)=>typeof a==="string"||typeof a==="number"?{kind,text:String(a),props:b||{}}:{kind,props:a||{},children:b}})
 h.delayed=[]
 const globals={task:{spawn:f=>{h.pending.push(Promise.resolve(f()))},defer:f=>h.deferred.push(f),delay:(_,f)=>h.delayed.push(f)},console}
 const local={"./skin":loadSkin(ui)}
 for(const name of ["core","turn","verify","safety","plan","result","away","figure","png","visual","formula","ask","browse"])local["./"+name]=evaluate(load(name+".ts"),other=>other==="@opencode/ui"?ui:local[other],globals)
 evaluate(load("init.ts"),name=>name==="@opencode/plugin"?{defineWindow:f=>{f(ctx);return {}}}:name==="@opencode/ui"?ui:local[name],globals)
 h.settle=async()=>{for(;;){while(h.deferred.length)h.deferred.shift()();if(!h.pending.length)return;await Promise.all(h.pending.splice(0))}}
 h.view={dark:true,Handler:f=>f}
 h.show=(directory,id="s1")=>{h.directory=directory;h.routed={id,directory,serverId:"local",busy:false}}
 h.render=(panel="git",directory=h.directory)=>h.panels[panel].render(h.view,{sessionId:h.routed?.id,directory,active:true,width:300})
 return h
}
// 載入真正的共用外觀模組。
function loadSkin(ui){
 const body=stripTypeScriptTypes(readFileSync(new URL("../../shared/skin.ts",import.meta.url),"utf8"),{mode:"strip"}).replace(/^import .*$/gm,"").replace(/^export /gm,"")
 return new Function("ui",body+"\nreturn {look,frame,follow,contrast,channels}")(ui)
}
function walk(node,fn){if(Array.isArray(node))node.forEach(n=>walk(n,fn));else if(node&&typeof node==="object"){fn(node);walk(node.children,fn)}}
function all(node,test){const found=[];walk(node,n=>{if(test(n))found.push(n)});return found}
const textOf=node=>all(node,n=>n.text!==undefined||n.props.content).map(n=>n.text??n.props.content).join("\n")
function button(tree,text,key){
 const scope=key?all(tree,n=>n.props.key===key)[0]:tree
 assert.ok(scope,"找不到列 "+key)
 const found=all(scope,n=>n.kind==="button"&&n.props.text===text)[0]
 assert.ok(found,"找不到按鈕 "+text+"\n"+textOf(tree))
 return found.props
}
const field=(tree,label)=>all(tree,n=>n.kind==="field"&&n.props.label===label)[0].props.editor
async function press(h,text,key,panel="git"){
 const b=button(h.render(panel),text,key)
 assert.ok(!b.disabled,text+" 不可按")
 b.onPress();await h.settle()
}
async function opened(h,directory,panel="git"){h.show(directory);h.render(panel);await h.settle();return h.render(panel)}
function repository(name){
 const dir=join(temp,name);mkdirSync(dir)
 git(dir,"init","-q")
 writeFileSync(join(dir,"base.txt"),"one\n");git(dir,"add","-A");git(dir,"commit","-qm","init")
 return dir
}
const SPECIAL=["-dash.txt","has space.txt","中文檔案.txt","[x].txt","--help"]

test("非 Git 目錄顯示空狀態，不會 git init",async()=>{
 const dir=join(temp,"plain");mkdirSync(dir)
 const h=await harness()
 assert.match(textOf(await opened(h,dir)),/不是 Git 儲存庫/)
 assert.ok(!existsSync(join(dir,".git")))
 assert.ok(h.runs.every(r=>!r.args.includes("init")))
})
test("遠端伺服器不在本機執行指令",async()=>{
 const h=await harness();h.local=false
 assert.match(textOf(await opened(h,temp)),/遠端伺服器/)
 assert.equal(h.runs.length,0)
})
test("尚無提交、沒有遠端：特殊檔名的差異、暫存、取消暫存",async()=>{
 const dir=join(temp,"unborn");mkdirSync(dir);git(dir,"init","-q")
 for(const name of SPECIAL)writeFileSync(join(dir,name),"content of "+name+"\n")
 writeFileSync(join(dir,"x.txt"),"不可被 [x] 萬用字元誤選\n")
 const h=await harness()
 let tree=await opened(h,dir)
 assert.match(textOf(tree),/尚無任何提交/)
 assert.match(textOf(tree),/沒有設定遠端/)
 assert.ok(button(tree,"推送").disabled)
 const staged=()=>git(dir,"diff","--cached","--name-only","-z").split("\0").filter(Boolean)
 for(const name of SPECIAL){
  await press(h,"差異","untracked:"+name)
  const doc=all(h.render(),n=>n.kind==="diffView")[0]
  assert.ok(doc&&doc.props.diff.patch.includes("content of "+name),"差異："+name+textOf(h.render()))
  await press(h,"暫存","untracked:"+name)
  assert.ok(staged().includes(name),"暫存："+name)
 }
 assert.ok(!staged().includes("x.txt"),"[x].txt 不可當成萬用字元")
 for(const name of SPECIAL){
  await press(h,"取消暫存","staged:"+name)
  assert.ok(!staged().includes(name),"取消暫存："+name)
  assert.ok(existsSync(join(dir,name)),"取消暫存不可刪檔")
 }
 await press(h,"全部暫存");assert.equal(staged().length,6)
 await press(h,"全部取消暫存");assert.equal(staged().length,0)
 assert.ok(SPECIAL.every(n=>existsSync(join(dir,n))))
 assert.ok(h.runs.every(r=>!r.args.some(a=>/^--force|^-f$|^reset$|^checkout$|^clean$/.test(a))||r.args.includes("--cached")))
})
test("提交、更名、推送（需確認）、PR（需確認）與檢查狀態",async()=>{
 const dir=repository("main"),bare=join(temp,"remote.git")
 execFileSync("git",["init","-q","--bare",bare])
 git(dir,"remote","add","origin",bare);git(dir,"checkout","-qb","feature")
 git(dir,"mv","base.txt","新 名稱.txt")
 const h=await harness()
 await opened(h,dir)
 assert.match(textOf(h.render()),/base\.txt → 新 名稱\.txt/)
 await press(h,"取消暫存","staged:新 名稱.txt")
 assert.equal(git(dir,"diff","--cached","--name-only"),"")
 await press(h,"全部暫存")
 assert.ok(button(h.render(),"提交已暫存的變更").disabled===false)
 await press(h,"提交已暫存的變更")
 assert.match(textOf(h.render()),/請先填寫提交訊息/)
 field(h.render(),"提交訊息").SetText('更名 "引號" & $(x) ; 中文\n\n第二段')
 await press(h,"提交已暫存的變更")
 assert.equal(git(dir,"log","-1","--format=%s").trim(),'更名 "引號" & $(x) ; 中文')
 // 尚未推送就建立 PR
 field(h.render(),"PR 標題").SetText("標題")
 await press(h,"建立 PR")
 assert.match(textOf(h.render()),/還沒推送/)
 // 取消確認不推送
 h.answers.push(false);await press(h,"推送")
 assert.equal(h.confirms.length,1)
 assert.match(h.confirms[0].body,/遠端：origin.*\n本機分支：feature\n遠端分支：feature/)
 assert.equal(git(bare,"branch","--list"),"")
 assert.ok(!button(h.render(),"推送").disabled&&!button(h.render(),"重新整理").disabled,"取消確認後面板不可卡住")
 h.answers.push(true);await press(h,"推送")
 assert.equal(git(bare,"rev-parse","feature"),git(dir,"rev-parse","HEAD"))
 assert.equal(git(dir,"rev-parse","--abbrev-ref","@{u}").trim(),"origin/feature")
 const pushes=h.runs.filter(r=>r.args.includes("push"))
 assert.equal(pushes.length,1)
 assert.ok(!pushes[0].args.some(a=>a.startsWith("--force")||a.startsWith("+")||a==="-f"))
 // PR：遠端網址改成 GitHub 形式（之後只呼叫假的 gh，不執行 git 網路動作）
 git(dir,"remote","set-url","origin","https://user:secret@github.com/me/repo.git")
 await press(h,"重新整理")
 writeFileSync(ghLog,"")
 field(h.render(),"PR 標題").SetText("-標題 測試");field(h.render(),"PR 說明").SetText("內文\n第二行");field(h.render(),"基底分支").SetText("main")
 h.answers.push(false);await press(h,"建立 PR")
 assert.ok(!readFileSync(ghLog,"utf8").includes('"create"'))
 h.answers.push(true);await press(h,"建立 PR")
 const confirm=h.confirms.at(-1)
 assert.match(confirm.body,/遠端：origin（https:\/\/github\.com\/me\/repo\.git）/)
 assert.match(confirm.body,/來源分支：feature\n基底分支：main/)
 assert.ok(!confirm.body.includes("secret"))
 const create=readFileSync(ghLog,"utf8").trim().split("\n").map(JSON.parse).find(c=>c.args[1]==="create")
 assert.deepEqual(create.args,["pr","create","--title=-標題 測試","--body-file","-","--head=feature","--repo=github.com/me/repo","--base=main"])
 assert.equal(create.stdin,"內文\n第二行")
 h.ghMode="pr";await press(h,"重新整理")
 const text=textOf(h.render())
 assert.match(text,/#7 測試 PR/);assert.match(text,/通過 1、失敗 1、進行中 1/)
 await press(h,"在瀏覽器開啟");assert.deepEqual(h.external,["https://github.com/me/repo/pull/7"])
})
test("gh 未登入與沒有安裝",async()=>{
 const dir=repository("gh"),h=await harness()
 git(dir,"remote","add","origin","https://github.com/me/gh.git")
 h.ghMode="auth"
 assert.match(textOf(await opened(h,dir)),/gh 尚未登入/)
 h.ghMissing=true;await press(h,"重新整理")
 assert.match(textOf(h.render()),/找不到 gh/)
})
test("切換畫面後，舊的非同步結果不寫到新畫面；確認期間切換則不推送",async()=>{
 const a=repository("race-a"),b=repository("race-b"),h=await harness()
 writeFileSync(join(a,"only-a.txt"),"a\n");writeFileSync(join(b,"only-b.txt"),"b\n")
 let release;const gate=new Promise(r=>{release=r})
 h.delay=spec=>spec.cwd===a&&spec.args?.includes("status")?gate:null
 h.show(a,"sa");h.render();h.deferred.splice(0).forEach(f=>f())
 h.show(b,"sb");h.render();h.deferred.splice(0).forEach(f=>f())
 await new Promise(r=>setTimeout(r,800))
 assert.match(textOf(h.render()),/only-b\.txt/)
 release();await h.settle()
 assert.match(textOf(h.render()),/only-b\.txt/);assert.doesNotMatch(textOf(h.render()),/only-a\.txt/)
 h.delay=null
 const bare=join(temp,"race.git");execFileSync("git",["init","-q","--bare",bare]);git(a,"remote","add","origin",bare)
 h.show(a,"sa");await press(h,"重新整理")
 h.answers.push(()=>{h.show(b,"sb");return true})
 h.show(a,"sa");button(h.render(),"推送").onPress();await h.settle()
 assert.equal(git(bare,"branch","--list"),"")
 assert.ok(h.toasts.some(t=>/確認期間改變/.test(t.d||"")))
})
test("專案記憶：隔離、停用不注入、拒存機密、慢回應不串場",async()=>{
 const h=await harness(),a=join(temp,"proj-a"),b=join(temp,"proj-b")
 const inject=async directory=>{const i=await h.instance(directory);const event={system:[],tools:{},messages:[]};await i.hook(event);return event.system.map(s=>s.text).filter(t=>!t.startsWith("# 對話中的圖文呈現")).join("")}
 h.show(a,"sa");await h.commands.remember.run("甲專案用 pnpm");await h.settle()
 assert.match(await inject(a),/甲專案用 pnpm/)
 assert.equal(await inject(b),"")
 let tree=await opened(h,a,"memory")
 assert.match(textOf(tree),/甲專案用 pnpm/)
 assert.doesNotMatch(textOf(await opened(h,b,"memory")),/甲專案/)
 await opened(h,a,"memory")
 all(h.render("memory"),n=>n.kind==="switch")[0].props.onChange({checked:false});await h.settle()
 assert.equal(await inject(a),"")
 field(h.render("memory"),"新增記憶").SetText("password = hunter2hunter2")
 await press(h,"新增",undefined,"memory")
 assert.match(textOf(h.render("memory")),/不予儲存/)
 assert.equal(field(h.render("memory"),"新增記憶").Text(),"password = hunter2hunter2","被拒絕時保留輸入")
 await press(h,"編輯",undefined,"memory")
 field(h.render("memory"),"編輯記憶").SetText("甲專案改用 npm");await press(h,"儲存",undefined,"memory")
 assert.match(textOf(h.render("memory")),/改用 npm/)
 h.answers.push(true);await press(h,"刪除",undefined,"memory")
 assert.match(textOf(h.render("memory")),/尚無記憶/)
 // 甲的回應較慢，切到乙之後才回來
 const fresh=await harness();let release;const gate=new Promise(r=>{release=r})
 await (await fresh.instance(a)).handlers.memoryAdd({text:"只屬於甲"})
 fresh.delay=spec=>spec.directory===a?gate:null
 fresh.show(a,"sa");fresh.render("memory");fresh.deferred.splice(0).forEach(f=>f())
 fresh.show(b,"sb");fresh.render("memory");fresh.deferred.splice(0).forEach(f=>f())
 release();await fresh.settle()
 assert.doesNotMatch(textOf(fresh.render("memory")),/只屬於甲/)
 const down=await harness();down.rpcDown=true
 assert.match(textOf(await opened(down,a,"memory")),/伺服器端外掛沒有回應/)
})
test("計畫模式：切換、切回、草稿不被覆蓋",async()=>{
 const h=await harness();h.show(temp,"plan-session")
 const toolbar=()=>h.slots.plan.render(h.view,{compact:false})?.props||{text:"",onPress:h.menuItems.plan.run}
 h.agent="要求核准";h.draft="尚未寫完的草稿"
 assert.equal(h.slots.plan.render(h.view,{compact:false}),null,"平常不佔工具列");toolbar().onPress()
 assert.equal(h.agent,"plan");assert.equal(h.draft,"尚未寫完的草稿")
 assert.equal(toolbar().text,"依計畫執行");toolbar().onPress()
 assert.equal(h.agent,"要求核准")
 assert.equal(h.draft,"尚未寫完的草稿\n\n請依照上面的計畫執行。完成後列出實際變更、驗證結果與未完成項目。")
 toolbar().onPress();toolbar().onPress()
 assert.equal(h.draft.split("請依照上面的計畫執行").length,2,"不重複附加")
 h.draft="";toolbar().onPress();toolbar().onPress()
 assert.ok(h.draft.startsWith("請依照"))
})
test("通知三種模式、子代理不洗版、不含對話內容",async()=>{
 const stores=new Map()
 const h=await harness({stores})
 const emit=(status,extra={})=>h.sessionsChanged.Fire({id:"n1",serverId:"local",directory:"E:/work/demo",title:"機密對話標題",status,busy:status==="busy",...extra})
 const cycle=(extra)=>{h.toasts.length=0;emit("busy",extra);emit("waiting-permission",extra);emit("busy",extra);emit("waiting-question",extra);emit("busy",extra);emit("idle",extra);return h.toasts.map(t=>t.title)}
 assert.deepEqual(cycle(),[],"預設只在背景：交給內建")
 for(const mode of ["never","background"]){stores.set("notify",mode);h.focus.Fire(false);assert.deepEqual(cycle(),[]);h.focus.Fire(true);assert.deepEqual(cycle(),[])}
 stores.set("notify","always")
 assert.deepEqual(cycle(),["需要您核准","需要您回答","回合完成"])
 assert.ok(!JSON.stringify(h.toasts).includes("機密"))
 assert.deepEqual(cycle({id:"child",parentId:"n1"}),["需要您核准","需要您回答"])
 h.focus.Fire(false);assert.deepEqual(cycle(),[],"背景時由內建通知，避免重複")
 const page=h.pages.settings.render(h.view)
 const control=all(page,n=>n.kind==="segmented")[0].props
 assert.equal(control.items.map(i=>i.label).join(),"從不,只在背景,一律")
 control.onChange({value:"never"});assert.equal(stores.get("notify"),"never")
})
test("切換分支後不顯示舊 PR，即使只自動更新狀態",async()=>{
 const dir=repository("pr-branch"),h=await harness()
 git(dir,"remote","add","origin","https://github.com/me/repo.git");git(dir,"checkout","-qb","feature")
 h.ghMode="pr";await opened(h,dir)
 assert.match(textOf(h.render()),/#7 測試 PR/)
 git(dir,"checkout","-qb","other");h.ghMode="nopr"
 // 回合結束觸發的更新（原本不重查 PR）
 h.sessionsChanged.Fire({id:"s1",serverId:"local",directory:dir,status:"busy"})
 h.sessionsChanged.Fire({id:"s1",serverId:"local",directory:dir,status:"idle"})
 await h.settle()
 const text=textOf(h.render())
 assert.match(text,/other/);assert.doesNotMatch(text,/#7 測試 PR/);assert.match(text,/還沒有 PR/)
})
test("取消暫存：更名後又修改、首次提交前暫存後又修改",async()=>{
 const dir=repository("rename"),h=await harness()
 git(dir,"mv","base.txt","renamed.txt");writeFileSync(join(dir,"renamed.txt"),"one\ntwo\n")
 await opened(h,dir)
 await press(h,"取消暫存","staged:renamed.txt")
 assert.equal(git(dir,"diff","--cached","--name-only"),"")
 assert.equal(readFileSync(join(dir,"renamed.txt"),"utf8"),"one\ntwo\n")
 const fresh=join(temp,"unborn-am");mkdirSync(fresh);git(fresh,"init","-q")
 writeFileSync(join(fresh,"a.txt"),"staged\n");git(fresh,"add","a.txt");writeFileSync(join(fresh,"a.txt"),"newer\n")
 await opened(h,fresh)
 await press(h,"取消暫存","staged:a.txt")
 assert.equal(git(fresh,"ls-files"),"")
 assert.equal(readFileSync(join(fresh,"a.txt"),"utf8"),"newer\n")
})
test("計畫模式：草稿變成工作階段後仍切回原代理；游標移不動時不蓋掉文字",async()=>{
 const h=await harness();h.directory=temp;h.tabId="tab-new"
 const press=()=>(h.slots.plan.render(h.view,{compact:false})?.props.onPress||h.menuItems.plan.run)()
 h.agent="要求核准";press();assert.equal(h.agent,"plan")
 h.routed={id:"created",directory:temp,serverId:"local"}
 h.stuckCaret=true;h.draft="保留這段";h.selection=[0,4];press()
 assert.equal(h.agent,"要求核准")
 assert.ok(h.draft.startsWith("保留這段\n\n請依照"))
})
test("審查資料：子資料夾啟動也涵蓋整個儲存庫的未追蹤與暫存變更",async()=>{
 const dir=repository("review"),sub=join(dir,"sub");mkdirSync(sub)
 writeFileSync(join(dir,"-root new.txt"),"x\n");writeFileSync(join(sub,"中文 new.txt"),"y\n")
 writeFileSync(join(dir,"base.txt"),"UNSTAGED\n")
 const text=await reviewPrompt(sub,"uncommitted")
 for(const needle of ["-root new.txt","sub/中文 new.txt","+UNSTAGED"])assert.ok(text.includes(needle),needle)
 await assert.rejects(reviewPrompt(dir,"base","--output=x"),/找不到分支/)
 assert.ok(!existsSync(join(dir,"x")))
})

// ---- 計畫審閱與成果 ----------------------------------------------------
const WORK=join(temp,"work")
const user=(id,text="請擬計畫")=>({id,type:"user",text})
const reply=(id,agent,content,extra={})=>({id,type:"assistant",agent,content:typeof content==="string"?[{type:"text",text:content}]:content,finish:"stop",time:{created:1,completed:2},...extra})
const shell=(command,exit,output="",extra={})=>({type:"tool",name:"shell",state:{status:"completed",input:{command},content:[{type:"text",text:output||"(no output)"}],metadata:{status:"completed",exit,...extra}}})
const PLAN="## 計畫\n\n1. 修改 app.py\n   - 保留舊介面\n2. 補測試\n\n完成後回報。"
/** 建立一段對話並切到它。 */
function chat(h,id,messages,agent="plan",directory=WORK){
 h.chats[id]={directory,agent,messages}
 const session={id,directory,serverId:"local",busy:false,status:"idle",messagesVersion:1,version:1}
 h.sessions=h.sessions.filter(s=>s.id!==id).concat(session)
 h.routed=session;h.directory=directory
 return session
}
const bump=session=>{session.messagesVersion++;session.version++}
async function footer(h,slot,sessionId,messageId,completed=true){
 const render=()=>h.slots[slot].render(h.view,{sessionId,messageId,completed})
 render();await h.settle()
 return render()
}
async function panel(h,id){h.render(id);await h.settle();return h.render(id)}
async function comment(h,key,text,label){
 await press(h,key==="step:all"?"新增整體留言":"新增留言",key,"plan")
 field(h.render("plan"),label).SetText(text)
 await press(h,"儲存留言",key,"plan")
}

test("計畫列只出現在計畫代理最新完成的回覆；依訊息的代理判斷，不看輸入框",async()=>{
 const h=await harness()
 const s=chat(h,"p1",[user("u0"),reply("a0","plan",PLAN),user("u1"),reply("a1","plan",PLAN)])
 h.agent="build"
 assert.ok(await footer(h,"plan-row","p1","a1"),"最新計畫要顯示")
 assert.equal(await footer(h,"plan-row","p1","a0"),null,"舊訊息不顯示")
 assert.equal(await footer(h,"plan-row","p1","a1",false),null,"未完成不顯示")
 s.busy=true
 assert.equal(await footer(h,"plan-row","p1","a1"),null,"忙碌時不顯示")
 s.busy=false;h.agent="plan"
 h.chats.p1.messages.push(user("u2"),reply("a2","build","一般回覆"));bump(s)
 assert.equal(await footer(h,"plan-row","p1","a2"),null,"一般回覆不顯示")
 assert.equal(await footer(h,"plan-row","p1","a1"),null)
 h.chats.p1.messages.push(user("u3"),reply("a3","plan",PLAN,{finish:undefined,time:{created:1},error:{message:"中斷"}}));bump(s)
 assert.equal(await footer(h,"plan-row","p1","a3"),null,"中斷的計畫不顯示")
})
test("留言新增、編輯、刪除，依工作階段與訊息隔離；新版計畫不套用舊留言",async()=>{
 const h=await harness()
 const s=chat(h,"c1",[user("u0"),reply("a0","plan",PLAN)])
 let tree=await panel(h,"plan")
 assert.match(textOf(tree),/1\. 修改 app\.py\n\s*- 保留舊介面/)
 await comment(h,"step:1","不要改介面","步驟 1 的留言")
 await comment(h,"step:2","加邊界測試","步驟 2 的留言")
 await press(h,"編輯留言","step:2","plan");field(h.render("plan"),"步驟 2 的留言").SetText("加空值測試");await press(h,"儲存留言","step:2","plan")
 await press(h,"刪除留言","step:1","plan")
 assert.doesNotMatch(textOf(h.render("plan")),/不要改介面/)
 assert.match(textOf(h.render("plan")),/加空值測試/)
 assert.ok(button(await footer(h,"plan-row","c1","a0"),"1 則留言"))
 chat(h,"c2",[user("u0"),reply("a0","plan",PLAN)])
 assert.doesNotMatch(textOf(await panel(h,"plan")),/加空值測試/,"其他工作階段看不到")
 assert.ok(button(await footer(h,"plan-row","c2","a0"),"審閱計畫"))
 h.show(WORK,"c1");h.routed=s
 h.chats.c1.messages.push(user("u1"),reply("a1","plan","1. 全新步驟"));bump(s)
 tree=await panel(h,"plan")
 assert.match(textOf(tree),/上一版的留言（未送出，不會自動套用）/)
 assert.ok(button(await footer(h,"plan-row","c1","a1"),"審閱計畫"),"新版沒有留言")
 await press(h,"執行計畫",undefined,"plan")
 assert.ok(!h.sent.at(-1).text.includes("加空值測試"),"舊留言不送出")
})
test("解析不出步驟時顯示整份並可整體留言",async()=>{
 const h=await harness()
 chat(h,"n1",[user("u0"),reply("a0","plan","先讀程式，再改一個函式。")])
 const tree=await panel(h,"plan")
 assert.match(textOf(tree),/解析不出步驟/)
 assert.equal(all(tree,n=>n.kind==="markdown")[0].props.source,"先讀程式，再改一個函式。")
 await comment(h,"step:all","請列步驟","整體留言")
 await press(h,"送回修改",undefined,"plan")
 assert.match(h.sent[0].text,/【整體留言】\n請列步驟/)
})
test("送回修改：保持計畫代理、引用步驟、草稿不動、連點只送一次",async()=>{
 const h=await harness()
 const s=chat(h,"r1",[user("u0"),reply("a0","plan",PLAN)],"build")
 h.agent="build";h.draft="我還沒打完"
 await panel(h,"plan");await comment(h,"step:1","介面不可改","步驟 1 的留言")
 const b=button(h.render("plan"),"送回修改");b.onPress();b.onPress()
 button(h.render("plan"),"執行計畫").onPress();await h.settle()
 assert.equal(h.sent.length,1)
 assert.equal(h.sent[0].agent,"plan");assert.deepEqual(h.switched,["plan"])
 assert.match(h.sent[0].text,/【步驟 1】\n> 修改 app\.py\n>\s+- 保留舊介面\n留言：介面不可改/)
 assert.equal(h.draft,"我還沒打完");assert.equal(h.agent,"plan")
 // 伺服器端也擋重複：同一份計畫直接再呼叫一次
 const server=await h.instance(WORK)
 const again=await server.handlers.planSend({sessionID:"r1",messageID:"a0",mode:"revise",text:"x"})
 assert.equal(again.ok,false);assert.equal(h.sent.length,1)
 const pair=await Promise.all([1,2].map(()=>server.handlers.planSend({sessionID:"r1",messageID:"zz",mode:"revise",text:"x"})))
 assert.match(pair[1].reason,/正在送出/)
})
test("帶留言執行：先切回原代理再送出；沒有留言直接送執行提示",async()=>{
 const h=await harness();const s=chat(h,"e1",[user("u0","hi"),reply("b0","build","好")],"build")
 h.agent="要求核准";h.menuItems.plan.run()
 assert.equal(h.agent,"plan")
 h.chats.e1.agent="plan";h.chats.e1.messages.push(user("u1"),reply("a1","plan",PLAN));bump(s)
 await panel(h,"plan");await comment(h,"step:2","測試用 node --test","步驟 2 的留言")
 h.draft="草稿保留"
 button(await footer(h,"plan-row","e1","a1"),"執行計畫").onPress();await h.settle()
 assert.deepEqual(h.switched,["要求核准"])
 assert.equal(h.sent[0].agent,"要求核准")
 assert.match(h.sent[0].text,/^請依照上面的計畫執行。[\s\S]*【步驟 2】\n> 補測試[\s\S]*留言：測試用 node --test/)
 assert.equal(h.agent,"要求核准");assert.equal(h.draft,"草稿保留")
 const g=await harness();chat(g,"e2",[user("u0"),reply("b0","build","好"),{id:"sw",type:"agent-switched",agent:"plan",previous:"build"},user("u1"),reply("a1","plan",PLAN)])
 button(await footer(g,"plan-row","e2","a1"),"執行計畫").onPress();await g.settle()
 assert.equal(g.sent[0].text,"請依照上面的計畫執行。完成後列出實際變更、驗證結果與未完成項目。")
 assert.equal(g.sent[0].agent,"build","沒有紀錄時用對話歷史中的代理")
})
test("忙碌時不送；送出失敗保留留言並切回 plan，之後可重送",async()=>{
 const h=await harness();const s=chat(h,"f1",[user("u0"),reply("a0","plan",PLAN)])
 await panel(h,"plan");await comment(h,"step:1","保留這則","步驟 1 的留言")
 const stale=button(h.render("plan"),"執行計畫")
 s.status="busy";s.busy=true;stale.onPress();await h.settle()
 assert.equal(h.sent.length,0);assert.ok(h.toasts.some(t=>/進行中/.test(t.title)))
 s.status="idle";s.busy=false
 // 視窗端以為閒置、伺服器端仍在工作中
 h.chats.f1.time={busy:20,idle:10}
 const server=await h.instance(WORK)
 assert.match((await server.handlers.planSend({sessionID:"f1",messageID:"a0",mode:"execute",text:"x"})).reason,/進行中/)
 assert.equal(h.sent.length,0)
 h.chats.f1.time={busy:10,idle:20};bump(s)
 await panel(h,"plan")
 h.failPrompt=true;h.agent="plan";await press(h,"執行計畫",undefined,"plan")
 assert.equal(h.sent.length,0);assert.equal(h.chats.f1.agent,"plan","失敗後切回")
 assert.equal(h.agent,"plan")
 const error=h.toasts.find(t=>t.title==="未送出")
 assert.ok(error&&!error.d.includes("sk-a1B2"),"錯誤訊息遮蔽金鑰")
 assert.match(textOf(await panel(h,"plan")),/保留這則/)
 h.failPrompt=false;await press(h,"執行計畫",undefined,"plan")
 assert.equal(h.sent.length,1);assert.match(h.sent[0].text,/保留這則/)
})
test("伺服器狀態晚一步時延後重讀",async()=>{
 const h=await harness();chat(h,"d1",[user("u0"),reply("a0","plan",PLAN)])
 h.chats.d1.time={busy:20,idle:10}
 assert.equal(await footer(h,"plan-row","d1","a0"),null)
 h.chats.d1.time={busy:10,idle:20}
 h.delayed.splice(0).forEach(f=>f());await h.settle()
 assert.ok(await footer(h,"plan-row","d1","a0"))
})
test("其他專案的 sessionID 一律拒絕",async()=>{
 const h=await harness();chat(h,"mine",[user("u0"),reply("a0","plan",PLAN)])
 h.chats.other={directory:join(temp,"else"),agent:"plan",messages:[user("u0"),reply("a0","plan","1. 別人的")]}
 const server=await h.instance(WORK)
 for(const sessionID of ["other","nope"]){
  const read=await server.handlers.turnLatest({sessionID})
  assert.equal(read.ok,false);assert.ok(!JSON.stringify(read).includes("別人的"))
  assert.equal((await server.handlers.planSend({sessionID,messageID:"a0",mode:"execute",text:"x"})).ok,false)
 }
 assert.equal(h.sent.length+h.switched.length,0)
})
test("檔案清單：超過五個先收合，專案外的檔案不開啟",async()=>{
 const h=await harness(),names=["a","b","c","d","e","f","g"].map(n=>"src/"+n+".ts")
 const files=[...names.map(n=>join(WORK,n)),"D:/other/x.ts"]
 const edit={type:"tool",name:"edit",state:{status:"completed",input:{},content:[],metadata:{files:files.map(file=>({file,additions:1,deletions:0,status:"modified"}))}}}
 chat(h,"g7",[user("u0","改"),reply("a1","build",[edit])],"build")
 const rows=t=>all(t,n=>String(n.props.key).startsWith("file:"))
 let row=await footer(h,"result-row","g7","a1");assert.equal(rows(row).length,5)
 button(row,"再顯示 3 個檔案").onPress()
 row=await footer(h,"result-row","g7","a1");assert.equal(rows(row).length,8)
 rows(row)[6].props.onPress();assert.deepEqual(h.files,[["g7","src/g.ts"]])
 rows(row)[7].props.onPress();assert.equal(h.files.length,1);assert.match(h.toasts.at(-1).title,/專案資料夾外/)
})
const plainly=x=>JSON.parse(JSON.stringify(x))
test("首頁：你不在的時候只列離開後的結果，看過就消失",async()=>{
 const now=Date.now(),stores=new Map([["away",{since:now-60000,seen:{"local|look":now-1000}}]]),h=await harness({stores})
 const s=(id,extra)=>({id,serverId:"local",directory:temp,title:"對話 "+id,busy:false,status:"idle",updated:now-5000,messages:2,version:1,messagesVersion:1,...extra})
 h.sessions=[s("done"),s("old",{updated:now-90000}),s("look"),s("run",{busy:true,status:"busy"}),s("child",{parentId:"done"}),s("empty",{messages:0}),s("quota",{status:"error",lastErrorStatus:429}),s("ask",{status:"waiting-permission",updated:now-90000})]
 h.chats.done={directory:temp,agent:"build",messages:[{id:"u1",type:"user",text:"x"},{id:"a1",type:"assistant",agent:"build",finish:"stop",time:{created:1,completed:2},content:[{type:"tool",name:"write",state:{status:"completed",input:{path:"a.js",content:"1"},content:[{type:"text",text:"Created file successfully: a.js"}]}}]}]}
 const slot=()=>h.slots.away.render(h.view,{}),keys=()=>all(slot(),n=>/^away:/.test(n.props.key||"")).map(n=>n.props.key.slice(11))
 assert.equal(h.slots.away.at,"new-session.composer.after")
 assert.deepEqual(keys(),["ask","quota","done"]);await h.settle()
 assert.match(textOf(slot()),/等你核准[\s\S]*失敗：額度不足或請求太頻繁[\s\S]*完成：改了 1 個檔案/)
 all(slot(),n=>n.props.key==="away:local|done")[0].props.onPress();assert.equal(h.opened.at(-1).sessionId,"done");assert.deepEqual(keys(),["ask","quota"])
 button(slot(),"全部標為已看").onPress();assert.deepEqual(keys(),["ask"],"等待核准的不會被清掉")
 h.sessions=[];assert.equal(slot(),null)
 // 正看著時跑完不算；離開後才跑完才列出。
 const w=s("w",{updated:now});h.sessions=[w];h.routedChanged.Fire(w);h.sessionsChanged.Fire(w);assert.equal(slot(),null)
 h.focus.Fire(false);w.updated=Date.now()+60000;h.sessionsChanged.Fire(w);assert.deepEqual(keys(),["w"])
 h.focus.Fire(true);assert.deepEqual(keys(),["w"])
})
test("頂端列：執行中就列出整個工作階段的改檔，點檔名在右側開啟",async()=>{
 const h=await harness(),edit=(file,additions,deletions)=>({type:"tool",name:"edit",state:{status:"completed",input:{},content:[],metadata:{files:[{file:join(WORK,file),additions,deletions,status:"modified"}]}}})
 const s=chat(h,"live",[user("u0"),reply("a0","build",[edit("a.js",10,1)]),user("u1"),reply("a1","build",[edit("a.js",5,2),edit("src/b.js",7,0),shell("npm test",0,"ok http://localhost:5173/")],{finish:undefined,time:{created:1}})],"build")
 s.busy=true;h.routed=s
 const head=()=>h.slots["changed-files"].render(h.view,{sessionId:"live"})
 assert.equal(head(),null);await h.settle()
 assert.match(textOf(head()),/2 個檔案\n\+22\n−3/)
 const seen=h.deferred.length;head();head();assert.equal(h.deferred.length,seen,"六秒內不重複查詢")
 head().props.onPress();assert.equal(h.toggled[0].id,"changed-files")
 all(h.popovers["changed-files"].render(h.view,{}),n=>n.props.key==="file:src/b.js")[0].props.onPress()
 assert.deepEqual(h.files,[["live","src/b.js"]]);assert.equal(h.closed,1)
 const over=()=>h.popovers["changed-files"].render(h.view,{}),hit=key=>all(over(),n=>n.props.key===key)[0].props.onPress()
 assert.match(textOf(over()),/1 項通過/)
 hit("url:http://localhost:5173/");await h.settle();assert.ok(h.pages2,"沒有開啟："+JSON.stringify(h.external)+JSON.stringify(h.toasts));assert.deepEqual(plainly(h.pages2),[{url:"http://localhost:5173/",sessionId:"live"}])
 h.noBrowser=true;hit("url:http://localhost:5173/");await h.settle();assert.equal(h.external.at(-1),"http://localhost:5173/")
 hit("checks");assert.equal(h.opened.at(-1),"result")
 s.busy=false;h.chats.live.messages.push(user("u2"),reply("a2","build","只是回答"));bump(s)
 head();await h.settle();assert.match(textOf(head()),/2 個檔案/,"之後只聊天也不會消失")
 chat(h,"none",[user("u0"),reply("a0","build","你好")],"build")
 h.slots["changed-files"].render(h.view,{sessionId:"none"});await h.settle();assert.equal(h.slots["changed-files"].render(h.view,{sessionId:"none"}),null)
})
test("成果列與面板：實際驗證、失敗警告、重跑紀錄、沒有驗證、網址與遮蔽",async()=>{
 const h=await harness(),key="sk-"+"a1B2".repeat(8)
 const edit={type:"tool",name:"edit",state:{status:"completed",input:{path:join(WORK,"app.py")},content:[],metadata:{files:[{file:"app.py",additions:2,deletions:1,status:"modified"}]}}}
 const s=chat(h,"g1",[user("u0","改"),reply("a0","build",[edit,
  shell("npm test",1,"1 failing "+key),shell("npm test",0,"all passed"),shell("npx eslint .",2,"bad"),
  shell('echo "npm test"',0),shell("npm run dev",0,"Local: \u001b[36mhttp://localhost:5173/\u001b[0m")],{finish:"tool-calls"}),
  reply("a1","build","全部 100 個測試通過",{snapshot:{files:["app.py","new.txt"]}})],"build")
 const row=await footer(h,"result-row","g1","a1")
 assert.match(textOf(row),/2 個檔案已變更/)
 assert.equal(all(row,n=>n.text==="1 項驗證失敗、1 項驗證通過")[0].props.color,"status-warning")
 const click=(tree,key)=>all(tree,n=>n.props.key===key)[0].props.onPress()
 click(row,"file:app.py");assert.deepEqual(h.files,[["g1","app.py"]],"點檔名用原生檢視器開啟")
 let tree=await panel(h,"result")
 const shown=(t,key)=>textOf(all(t,n=>n.props.key===key)[0])
 assert.match(shown(tree,"file:app.py"),/\+2 -1/);assert.match(shown(tree,"file:new.txt"),/行數不明/)
 click(tree,"file:new.txt");assert.deepEqual(h.files.at(-1),["g1","new.txt"])
 assert.match(textOf(tree),/先前失敗（結束碼 1）：npm test/)
 assert.doesNotMatch(textOf(tree),/all passed|echo|100 個測試/)
 await press(h,"顯示輸出","history:0","result")
 assert.match(textOf(h.render("result")),/1 failing \[已遮蔽\]/);assert.ok(!textOf(h.render("result")).includes(key))
 await press(h,"開啟 http://localhost:5173/",undefined,"result")
 assert.deepEqual(h.external,["http://localhost:5173/"])
 h.diffFiles=[{path:"new.txt",added:3,removed:0}]
 assert.match(shown(h.render("result"),"file:new.txt"),/\+3 -0/)
 assert.deepEqual({...h.diffs[0].spec},{sessionId:"g1",source:"turn",messageId:"u0"})
 await press(h,"查看差異",undefined,"result");assert.equal(all(h.render("result"),n=>n.kind==="diffView").length,1)
 await press(h,"開啟 Git 面板",undefined,"result");assert.equal(h.opened.at(-1),"git")
 h.chats.g1.messages.push(user("u1"),reply("a2","build",[edit]));bump(s)
 assert.match(textOf(await footer(h,"result-row","g1","a2")),/1 個檔案已變更/)
 assert.match(textOf(await panel(h,"result")),/沒有執行驗證/)
 const old=await footer(h,"result-row","g1","a1")
 assert.match(textOf(old),/2 個檔案已變更[\s\S]*跑了 5 個指令（2 個沒成功）/,"舊回覆留一行重點")
 assert.equal(all(old,n=>String(n.props.key).startsWith("file:")).length,0,"舊回覆先收合")
 click(old,"turn:a1")
 const opened=await footer(h,"result-row","g1","a1")
 assert.equal(all(opened,n=>String(n.props.key).startsWith("file:")).length,2)
 assert.equal(all(opened,n=>String(n.props.key).startsWith("command:")).length,5)
 assert.match(textOf(opened),/結束碼 1[\s\S]*結束碼 2/);assert.ok(!textOf(opened).includes("failing"),"不顯示指令輸出")
 click(opened,"file:app.py");assert.deepEqual(h.files.at(-1),["g1","app.py"])
 click(opened,"turn:a1");assert.equal(all(await footer(h,"result-row","g1","a1"),n=>String(n.props.key).startsWith("command:")).length,0)
 h.chats.g1.messages.push(user("u2"),reply("a3","build","只是回答"));bump(s)
 assert.equal(await footer(h,"result-row","g1","a3"),null)
 h.chats.g1.messages.push(user("u3"),reply("a4","plan",[shell("npm test",0)]));bump(s)
 assert.equal(await footer(h,"result-row","g1","a4"),null,"計畫回覆不顯示成果列")
 h.commands["open-result"].run();h.commands["open-plan"].run()
 assert.deepEqual(h.opened.slice(-2),["result","plan"])
})

test("成果面板的自動驗證：勾選、確認確切指令後才啟用",async()=>{
 const dir=join(temp,"verify-ui");mkdirSync(dir)
 writeFileSync(join(dir,"package.json"),JSON.stringify({scripts:{test:"node check.mjs"}}))
 const h=await harness()
 h.chats.s1={directory:dir,agent:"build",messages:[]}
 h.show(dir)
 h.render("result");await h.settle()
 assert.match(textOf(h.render("result")),/未啟用（預設）/)
 await press(h,"驗證設定",undefined,"result")
 assert.ok(button(h.render("result"),"確認指令並啟用").disabled)
 const toggle=()=>all(h.render("result"),n=>n.kind==="switch"&&n.props.label==="執行 npm run test")[0].props
 toggle().onChange({checked:true});await h.settle()
 h.answers.push(false);await press(h,"確認指令並啟用",undefined,"result")
 assert.match(h.confirms.at(-1).body,/npm run test\ntest: node check\.mjs/)
 assert.match(textOf(h.render("result")),/未啟用/)
 h.answers.push(true);await press(h,"確認指令並啟用",undefined,"result")
 assert.match(textOf(h.render("result")),/已啟用（僅本專案）/)
 await press(h,"停用自動驗證",undefined,"result")
 assert.match(textOf(h.render("result")),/未啟用/)
})

test("設定頁的危險動作防護：取消確認就不關閉",async()=>{
 const dir=join(temp,"safety-ui");mkdirSync(dir)
 const h=await harness()
 h.show(dir)
 const page=()=>h.pages.settings.render(h.view)
 page();await h.settle()
 const toggle=()=>all(page(),n=>n.kind==="switch"&&n.props.label==="啟用危險動作防護")[0].props
 assert.equal(toggle().checked,true)
 h.answers.push(false);toggle().onChange({checked:false});await h.settle()
 assert.equal(toggle().checked,true)
 assert.equal(h.confirms.at(-1).destructive,true)
 h.answers.push(true);toggle().onChange({checked:false});await h.settle()
 assert.equal(toggle().checked,false)
})
