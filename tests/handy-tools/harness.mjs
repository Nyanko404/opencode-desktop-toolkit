// 以假的桌面外掛 API 載入 app 端與視窗端；core.ts 直接用真的。
import {readFileSync} from "node:fs"
import {stripTypeScriptTypes} from "node:module"
import * as core from "../../plugins/handy-tools/core.ts"

function load(name,plugin,globals){
 let code=stripTypeScriptTypes(readFileSync(new URL("../../plugins/handy-tools/"+name,import.meta.url),"utf8"))
 code=code.replace(/^import \* as (\w+) from "([^"]+)"/gm,'const $1=require("$2")').replace(/^import (\w+) from "([^"]+)"/gm,'const $1=require("$2")')
  .replace(/^import \{([^}]*)\} from "([^"]+)"/gm,'const {$1}=require("$2")').replace(/^export default /gm,"")
 const ui=new Proxy({},{get:(_,kind)=>(a,b)=>typeof a==="string"?{kind,text:a,props:b||{}}:{kind,props:a||{},children:b}})
 const modules={"@opencode/plugin":plugin,"@opencode/ui":ui,"./core":core,"./skin":loadSkin(ui),"./rail":name==="init.ts"?loadRail(ui,globals.task):{}}
 new Function("require",...Object.keys(globals),code)(n=>modules[n],...Object.values(globals))
}
function loadRail(ui,task){
 const body=stripTypeScriptTypes(readFileSync(new URL("../../plugins/handy-tools/rail.ts",import.meta.url),"utf8")).replace(/^import .*$/gm,"").replace(/^export /gm,"")
 return new Function("ui","frame","look","task",body+"\nreturn {registerRail,stops,plain,reach}")(ui,...(({frame,look})=>[frame,look])(loadSkin(ui)),task)
}
// 載入真正的共用外觀模組。
function loadSkin(ui){
 const body=stripTypeScriptTypes(readFileSync(new URL("../../shared/skin.ts",import.meta.url),"utf8"),{mode:"strip"}).replace(/^import .*$/gm,"").replace(/^export /gm,"")
 return new Function("ui",body+"\nreturn {look,frame,follow,contrast,channels}")(ui)
}
const signal=()=>{const list=[];return {Connect:f=>list.push(f),Fire:(...a)=>list.forEach(f=>f(...a)),Version:()=>0}}
/** 模擬跨重啟保存的 Store。 */
export function storage(data=new Map()){
 const signals=new Map()
 return {data,Value(name,initial){
  if(!signals.has(name))signals.set(name,signal())
  return {Get:()=>structuredClone(data.has(name)?data.get(name):initial),
   Set:v=>{data.set(name,structuredClone(v));signals.get(name).Fire(v)},Changed:signals.get(name),Version:()=>0}
 }}
}
const settle=async()=>{for(let i=0;i<30;i++)await new Promise(r=>setImmediate(r))}

export async function appHarness({store=storage(),now=1_000_000_000_000,sessions=["ses_a"],tasklist="",post}={}){
 const h={store,now,sessions,tasklist,requests:[],runs:[],toasts:[],notices:[],timers:new Map(),seq:0}
 const services={Store:store,
  Server:{EncodeUri:encodeURIComponent,RequestAsync:async(method,path,body,options)=>{
   h.requests.push({method,path,body,options})
   if(method==="GET")return h.sessions.some(s=>path.endsWith("/"+s))?{ok:true,status:200}:{ok:false,status:404}
   return post?post(h,body):{ok:true,status:200}
  }},
  Process:{RunAsync:async spec=>{h.runs.push(spec);return h.tasklist===null?{ok:false}:{ok:true,stdout:h.tasklist}}},
  Toast:{Info:(t,d)=>h.toasts.push(t)},Notifications:{Notify:n=>h.notices.push(n)}}
 const disposing=signal()
 const clock=class extends Date{static now(){return h.now}}
 load("app.ts",{defineApp:f=>{f({GetService:n=>services[n],Disposing:disposing});return {}}},
  {setTimeout:(f,ms)=>{h.timers.set(++h.seq,{f,at:h.now+ms});return h.seq},clearTimeout:id=>h.timers.delete(id),Date:clock})
 h.later=()=>store.data.get("later")||[]
 /** 推進假時鐘，依序執行到期的計時器。 */
 h.advance=async ms=>{
  const end=h.now+ms
  await settle()
  for(let guard=0;guard<10000;guard++){
   const next=[...h.timers].sort((a,b)=>a[1].at-b[1].at)[0]
   if(!next||next[1].at>end)break
   h.timers.delete(next[0]);h.now=Math.max(h.now,next[1].at);next[1].f();await settle()
  }
  h.now=end
 }
 h.posts=()=>h.requests.filter(r=>r.method==="POST")
 h.dispose=()=>disposing.Fire("quit")
 await settle()
 return h
}

export function uiHarness({store=storage(),theme}={}){
 const h={store,draft:"",selection:{start:0,stop:0},stuck:false,confirms:[],answers:[],toasts:[],commands:{},panels:{},menus:{},copied:[],saved:[],ran:[],known:["session.search","session.exportMarkdown"],pending:[],
  routed:{id:"ses_a",title:"對話甲",directory:"C:/p",serverId:"local"},files:{},n:0}
 const editor=(initial="")=>{let t=initial;return {Text:()=>t,SetText:v=>{t=v}}}
 const services={Store:store,
  Sessions:{RoutedChanged:signal(),Routed:()=>h.routed,Get:id=>id&&h.routed?.id===id?h.routed:null,List:()=>[h.routed].filter(Boolean)},
  Composer:{Directory:()=>"C:/p",Active:()=>true,Text:()=>h.draft,Selection:()=>({...h.selection}),SetSelection:(a,b)=>{if(h.stuck)return false;h.selection={start:a,stop:b};return true},
   InsertText:t=>{h.draft=h.draft.slice(0,h.selection.start)+t+h.draft.slice(h.selection.stop)},SetText:()=>{throw Error("不可覆蓋草稿")},Focus(){}},
  Dialog:{Open:id=>{h.dialog=id},Close:()=>{h.dialog=null},ConfirmAsync:async s=>{h.confirms.push(s);return h.answers.length?h.answers.shift():true},PromptAsync:async()=>h.answers.length?h.answers.shift():null,SelectAsync:async()=>h.answers.shift()},
  Toast:{Info:t=>h.toasts.push(t),Success:t=>h.toasts.push(t),Error:(t,d)=>h.toasts.push(t+" "+(d||""))},
  System:{RandomId:()=>"id-"+(++h.n)+"-0000",CopyText:t=>h.copied.push(t)},
  Layout:{OpenPanel:id=>h.opened=id,Narrow:()=>false,RegionOpen:()=>!!h.side,SideWidth:()=>h.side||0},Tabs:{Open:s=>h.tab=s},Commands:{Run:id=>{h.ran.push(id);return h.known.includes(id)}},
  App:{Route:()=>h.routed?{kind:"session",sessionId:h.routed.id}:{kind:"home"},RouteChanged:signal()},
  Timeline:{Turns:()=>h.turns||[],ActiveMessage:()=>h.active||null,Changed:signal(),ActiveMessageChanged:signal(),ScrollToMessage:(...a)=>{(h.jumps??=[]).push(a);return !!h.canJump}},
  Workspace:{SaveDownloadAsync:async(name,content)=>{h.saved.push({name,content});return {path:"D/"+name}},PickFileAsync:async()=>null,ReadFileAsync:async()=>({})}}
 if(theme)services.Theme=theme
 const ctx={GetService:n=>{if(!services[n])throw Error("未提供服務 "+n);return services[n]},CreateSignal:signal,CreateEditor:editor,
  AddDialog:s=>(h.dialogs??={})[s.id]=s,AddSlot:s=>{(h.slots??={})[s.id]=s;return {Refresh(){h.refreshed=(h.refreshed||0)+1}}},AddPanel:s=>h.panels[s.id]=s,AddCommand:s=>h.commands[s.id]=s,AddMenuItem:s=>h.menus[s.id]=s}
 h.delayed=[]
 load("init.ts",{defineWindow:f=>{f(ctx);return {}}},{task:{spawn:f=>{h.pending.push(Promise.resolve(f()))},delay:(s,f)=>s===.1?f():h.delayed.push(f),defer:f=>f()}})
 h.services=services
 const view={Handler:f=>f}
 h.render=()=>h.panels.tools.render(view,{sessionId:h.routed.id,directory:h.routed.directory,width:300})
 h.rail=(width=1900,height=1000)=>h.slots["message-rail"].render(view,{width,height,sessionId:h.routed?.id})
 h.settle=async()=>{await settle();await Promise.all(h.pending.splice(0));await settle()}
 return h
}
export function all(node,test,found=[]){
 if(Array.isArray(node))node.forEach(n=>all(n,test,found))
 else if(node&&typeof node==="object"){if(test(node))found.push(node);all(node.children,test,found)}
 return found
}
export const textOf=tree=>all(tree,n=>n.text!==undefined||n.props.content!==undefined).map(n=>n.text??n.props.content).join("\n")
export const button=(tree,text,key)=>{
 const scope=key?all(tree,n=>n.props.key===key)[0]:tree
 const found=all(scope,n=>n.kind==="button"&&n.props.text===text)[0]
 if(!found)throw Error("找不到按鈕 "+text+"\n"+textOf(tree))
 return found.props
}
export const field=(tree,label)=>all(tree,n=>n.kind==="field"&&n.props.label===label)[0].props.editor
export async function press(h,text,key){button(h.render(),text,key).onPress();await h.settle()}
