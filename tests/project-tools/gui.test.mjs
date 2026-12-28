// 以假的桌面 API 載入視窗端，伺服器端是真的（只操作暫存資料夾）。
import test from "node:test"
import assert from "node:assert/strict"
import {readFileSync,existsSync} from "node:fs"
import {stripTypeScriptTypes} from "node:module"
import vm from "node:vm"
import {createJobs} from "../../plugins/project-tools/server/index.js"
import {fixture} from "./fixture.mjs"

const tick=(ms=20)=>new Promise(r=>setTimeout(r,ms))
const until=async check=>{for(let i=0;i<500;i++){if(check())return;await tick()}throw Error("等待逾時")}

// 載入真正的共用外觀模組。
function loadSkin(ui){
 const body=stripTypeScriptTypes(readFileSync(new URL("../../shared/skin.ts",import.meta.url),"utf8"),{mode:"strip"}).replace(/^import .*$/gm,"").replace(/^export /gm,"")
 return new Function("ui",body+"\nreturn {look,frame,follow,contrast,channels}")(ui)
}
function harness(t,theme){
 const f=fixture(t,{"a.txt":"// TODO x","package.json":JSON.stringify({scripts:{hi:"node -v"}})})
 const jobs=createJobs(f.root,{mmd:async()=>h.mmd,overrides:{store:f.store}})
 t.after(()=>jobs.dispose())
 const h={f,mmd:[],calls:[],confirms:[],answers:[],toasts:[],panel:null,command:null,opened:[],created:[],closed:[],draft:"原文",memory:new Map()}
 const services={
  Server:{IsLocal:()=>true,RpcAsync:async(id,method,input,options)=>{assert.equal(id,"project-tools");assert.equal(options.directory,f.root);h.calls.push(method==="start"?input.kind:method);return {ok:true,json:{output:await jobs[method](structuredClone(input))}}}},
  Sessions:{Get:()=>({serverId:"s"}),Routed:()=>({id:"ses",serverId:"s"})},
  Dialog:{ConfirmAsync:async spec=>{h.confirms.push(spec);const a=h.answers.shift();return typeof a==="function"?a():!!a}},
  Toast:{Info:x=>h.toasts.push(x),Success:x=>h.toasts.push(x),Error:x=>h.toasts.push(x)},
  Composer:{Active:()=>true,Directory:()=>f.root,Text:()=>h.draft,SetText:v=>{h.draft=v},Focus(){}},
  Layout:{OpenPanel:id=>h.opened.push(id)},System:{OpenExternal:u=>h.opened.push(u)},
  Store:{Memory:(name,initial)=>{if(!h.memory.has(name))h.memory.set(name,initial);return {Get:()=>h.memory.get(name),Set:v=>h.memory.set(name,v)}}},
  Terminal:{Available:()=>true,Attach:()=>null,Create:spec=>{h.created.push(spec);let live=true;return {Id:"pty"+h.created.length,Running:()=>live,Close:()=>{live=false;h.closed.push(1)},Exited:{Connect(){}},TitleChanged:{Connect(){}}}}},
  Workspace:{OpenFile:(...a)=>h.opened.push(a)},
 }
 if(theme)services.Theme=theme
 const ctx={GetService:n=>{assert.ok(services[n],"未提供服務 "+n);return services[n]},CreateSignal:()=>({Version:()=>0,Fire(){}}),
  CreateEditor:()=>{let v="";return {Text:()=>v,SetText:x=>{v=x}}},AddPanel:x=>{h.panel=x},AddCommand:x=>{h.command=x}}
 const node=kind=>(a,b,c)=>typeof a==="string"?{kind,text:a,props:b||{}}:{kind,props:a||{},children:b}
 const ui=new Proxy({},{get:(_,kind)=>node(kind)})
 const code=stripTypeScriptTypes(readFileSync(new URL("../../plugins/project-tools/gui/init.ts",import.meta.url),"utf8"),{mode:"strip"})
  .replace(/^import (\w+) from "([^"]+)"/gm,'const $1=require("$2")').replace(/^import \{([^}]*)\} from "([^"]+)"/gm,'const {$1}=require("$2")').replace(/^export default /m,"module.exports=")
 const module={exports:{}}
 vm.runInNewContext("(function(module,require,task){"+code+"\n})",{structuredClone,console})(module,
  id=>id==="./skin"?loadSkin(ui):id==="@opencode/ui"?ui:{defineWindow:x=>x},{spawn:fn=>{fn()},wait:s=>tick(10)})
 module.exports(ctx)
 const view={Handler:fn=>fn}
 const props={sessionId:"ses",directory:f.root}
 const nodes=(n,out=[])=>{if(Array.isArray(n))n.forEach(x=>nodes(x,out));else if(n&&typeof n==="object"){out.push(n);nodes(n.children,out)}return out}
 h.all=()=>nodes(h.panel.render(view,props))
 h.text=()=>h.all().map(n=>[n.text,n.props.text].filter(Boolean).join(" ")).join("\n")
 h.find=(label,n=0)=>h.all().filter(x=>x.kind==="button"&&x.props.text===label||x.props.label===label&&x.props.onPress)[n]
 h.press=(label,n=0)=>{const x=h.find(label,n);assert.ok(x,"找不到按鈕 "+label+"\n"+h.text());assert.ok(!x.props.disabled,label+" 停用中");x.props.onPress({})}
 h.editor=()=>h.all().find(n=>n.kind==="field").props.editor
 h.close=()=>h.panel.onClose(props)
 h.idle=()=>until(()=>!h.all().some(n=>n.kind==="loader"))
 return h
}

test("首頁分組清單、指令開面板、不新增常駐按鈕",t=>{
 const h=harness(t)
 for(const title of ["專案快照","腳本啟動器","連接埠","網頁檢查","待辦掃描","金鑰外洩掃描","空間分析","重複檔案","專案健檢","相依套件","環境檢查"])assert.ok(h.find(title),title)
 assert.equal(h.command.slash.name,"project-tools");h.command.run();assert.deepEqual(h.opened,["project-tools"])
})

test("每個工具頁都能畫出；連點只送一次",async t=>{
 const h=harness(t)
 for(const title of ["腳本啟動器","連接埠","網頁檢查","待辦掃描","金鑰外洩掃描","空間分析","重複檔案","專案健檢","相依套件","環境檢查"]){h.press(title);h.all();h.press("返回")}
 assert.deepEqual(h.calls,[],"進入工具不自動掃描")
 h.press("待辦掃描")
 const button=h.find("掃描");button.props.onPress({});button.props.onPress({});button.props.onPress({})
 await h.idle()
 assert.equal(h.calls.filter(c=>c==="todos").length,1)
 assert.match(h.text(),/共 1 筆/)
 h.press("第 1 行");assert.equal(h.opened.at(-1)[2].startLine,1)
})

test("快照流程：建立、比較、確認後還原；連點只出現一個確認框",async t=>{
 const h=harness(t)
 h.press("專案快照");await h.idle()
 h.editor().SetText("改版前");h.press("建立快照");await until(()=>/改版前/.test(h.text())&&!h.all().some(n=>n.kind==="loader"))
 h.f.write("a.txt","changed")
 h.press("與目前比較");await h.idle();assert.match(h.text(),/修改 1/)
 let release;h.answers.push(()=>new Promise(r=>{release=r}))
 const button=h.find("全部還原");button.props.onPress({});button.props.onPress({})
 await tick();assert.equal(h.confirms.length,1);release(false);await tick()
 assert.equal(h.f.read("a.txt"),"changed","取消確認就不動")
 h.answers.push(true);h.press("全部還原");await until(()=>h.f.read("a.txt")==="// TODO x");await h.idle()
 h.answers.push(true);h.press("刪除");await h.idle();await tick(100)
 assert.equal(h.confirms.at(-1).destructive,true)
})

test("大檔略過時，提示、清單與建立前說明都寫明沒有備份",async t=>{
 const h=harness(t)
 h.f.write("big.bin",Buffer.alloc(20*1024*1024+1))
 h.press("專案快照");await h.idle()
 assert.match(h.text(),/大檔沒有備份，還原時不會動到它們/)
 h.editor().SetText("有大檔");h.press("建立快照");await until(()=>/有大檔/.test(h.text())&&!h.all().some(n=>n.kind==="loader"))
 assert.deepEqual(h.toasts,["快照已建立，但有 1 個大檔沒有備份"])
 assert.match(h.text(),/上次建立有 1 個大檔沒有備份，還原時不會動到它們/)
 assert.match(h.text(),/big\.bin　20\.0 MB：超過單檔 20 MB/)
 assert.match(h.text(),/有 1 個大檔沒有備份，還原時不會動到它們/)
})

test("MMD 先詢問；相依連網先說明；腳本啟動與停止；草稿不送出；關閉面板取消",async t=>{
 const h=harness(t)
 h.mmd=["MikuMikuDance.exe"];h.press("待辦掃描");h.press("掃描");await h.idle()
 assert.match(h.confirms[0].title,/MMD/);assert.equal(h.calls.filter(c=>c==="todos").length,1,"拒絕後不再執行")
 h.answers.push(true);h.press("掃描");await h.idle();assert.match(h.text(),/共 1 筆/);h.mmd=[];h.press("返回")
 h.press("相依套件");h.press("檢查更新（連網）");await tick();assert.match(h.confirms.at(-1).body,/名稱與版本送到/);assert.ok(!h.calls.includes("dependenciesUpdates"));h.press("返回")
 h.press("腳本啟動器");h.press("讀取可執行項目");await h.idle()
 assert.match(h.text(),/npm-cli\.js"? run hi/);assert.equal(h.created.length,0)
 const run=h.find("執行");run.props.onPress({});run.props.onPress({})
 await until(()=>h.created.length===1);await tick(100);assert.equal(h.created.length,1)
 assert.match(h.created[0].args[0],/run\.js$/);assert.match(h.panel.tabTitle(),/1 執行中/)
 h.close();assert.match(h.toasts.at(-1),/仍在執行/);assert.equal(h.closed.length,0)
 h.press("停止");await until(()=>h.closed.length===1);assert.ok(h.calls.includes("killRun"));h.press("返回")
 h.press("專案健檢");h.press("檢查");await h.idle();h.press("把建議附加到輸入框")
 assert.ok(h.draft.startsWith("原文\n\n請協助"));h.press("返回")
 h.press("網頁檢查");h.editor().SetText("http://example.com/");h.press("檢查");await h.idle();assert.match(h.text(),/只允許/)
})
