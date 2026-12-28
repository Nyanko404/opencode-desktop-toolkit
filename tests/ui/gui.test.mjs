// 以假的桌面外掛 API 載入兩個外掛的視窗端；不執行任何程序、不連線。
import test from "node:test"
import assert from "node:assert/strict"
import {readFileSync} from "node:fs"
import {stripTypeScriptTypes} from "node:module"
import {join} from "node:path"
import {fileURLToPath} from "node:url"
import vm from "node:vm"
import {execFileSync} from "node:child_process"

const root=fileURLToPath(new URL("../../plugins",import.meta.url))
// 跨 vm realm 的物件先轉成本地物件再比較。
const plain=x=>JSON.parse(JSON.stringify(x))

async function harness(name,{quota,accounts,quotaFails=false,stats:statsValue,stores={},statsFails=false,defaults=false}={}){
 if(!defaults)stores.monitor??={order:[],hidden:[],animate:true}
 const h={reduced:false,panelState:"closed",spawns:[],events:{},refreshes:0,stores,quotaFails,statsFails,sessionsThrow:false,eventsThrow:false,sample:null,hold:false,samples:[],region:false,stored:[],processes:[],resource:null,
  pending:[],delays:[],intervals:[],commands:{},slots:{},popovers:{},panels:{},themes:{},pills:{},menus:{},mentions:{},dialogs:{},
  sessions:[],routed:null,requests:[],opened:[],popoverCalls:[],openPopover:null,panelsOpened:[],toasts:[],notes:[],detached:[],selects:[],answers:[],inserted:[],
  now:1_000_000_000_000,reply:()=>({ok:false,status:404}),model:null,limit:200000,dir:"E:/w",composerActive:true}
 const signal=()=>{const list=[];return {Connect:f=>list.push(f),Fire:(...a)=>list.forEach(f=>f(...a))}}
 h.changed=signal();h.routedChanged=signal();h.submitted=signal()
 h.theme={id:"clay",name:"",scheme:"dark"};h.themeChanged=signal()
 const output=value=>({ok:true,stdout:JSON.stringify(value)})
 const stats={checked:"12:00:00",value:{total:1,active:"c1",byAccount:{},dates:[],series:[],api:[],cacheModels:[],cacheAll:[],...statsValue}}
 // 可斷線的事件來源，方便確認訂閱有沒有收乾淨。
 const event=type=>h.events[type]||(h.events[type]={list:new Set(),Connect(f){this.list.add(f);return {Disconnect:()=>this.list.delete(f)}},Fire(e){for(const f of this.list)f(e)}})
 const spawn=spec=>{const p={spec,Output:signal(),Exited:signal(),Running:()=>true,Kill(){},Write:()=>true};h.spawns.push(p);return p}
 const services={
  App:{Route:()=>({kind:h.kind||"session"}),RouteChanged:h.appRoute=signal(),ReducedMotion:()=>h.reduced,VisibilityChanged:h.visibility=signal(),ReducedMotionChanged:signal()},
  Store:{Value:(name,fallback)=>({Get:()=>h.stores[name]??fallback,Set:v=>{h.stores[name]=JSON.parse(JSON.stringify(v))}})},
  Process:{Spawn:spawn,RunAsync:async spec=>{
   // 假取樣器：hold 時不回應；h.sample 為 null 時當成失敗。
   if(spec.args.at(-1).endsWith("sysmon.py")){
    h.samples.push(spec)
    if(h.hold)return new Promise(done=>h.release=done)
    return h.sample?output(h.sample(spec.stdin.trim())):{ok:false,code:1,stdout:"",timedOut:false}
   }
   if(spec.args.at(-1).endsWith("insight.py"))return h.statsFails?{ok:false,stdout:""}:output(h.insight||{steps30:0})
   const mode=spec.args[2]
   h.processes.push(mode)
   if(mode==="--stats")return h.statsFails?{ok:false,stdout:""}:output(stats)
   if(mode==="--copilot")return h.statsFails?{ok:false,stdout:""}:output({checked:"12:00:02",value:accounts||[{label:"c1",name:"octo",active:true,used:"40%",amount:"120 / 300",reset:"2027-01-01"}]})
   if(h.quotaFails)return {ok:false,stdout:""}
   return output(quota||{value:["85% / 10%","50% / —"],ttl:[[7200,259200],[90,0]],checked:"Claude 12:00:01  ·  GPT 12:00:01"})
  }},
  Server:{
   RequestAsync:async(method,path,body,options)=>{h.requests.push({method,path,body,options});return h.reply(path)},
   EncodeUri:encodeURIComponent,OnEvent:type=>{if(h.eventsThrow&&type.startsWith("session."))throw Error("no events");return event(type)},
   Resource:path=>({status:"ready",json:h.resource?h.resource(path):[{name:"github",status:{status:"connected"}}]})},
  Sessions:{Routed:()=>h.routed,Get:id=>h.sessions.find(s=>s.id===id)||null,List:()=>{if(h.sessionsThrow)throw Error("x");return h.sessions},Changed:h.changed,RoutedChanged:h.routedChanged},
  Popover:{Open:s=>{h.popoverCalls.push(["open",s]);h.openPopover=s.id},Toggle:s=>{h.popoverCalls.push(["toggle",s]);h.openPopover=h.openPopover===s.id?null:s.id},Close:()=>{h.openPopover=null},IsOpen:id=>h.openPopover===id},
  Dialog:{Open:id=>{h.dialogs.opened=id},Close(){},SelectAsync:async spec=>{h.selects.push(spec);return h.answers.shift()}},
  Layout:{OpenPanel:(...a)=>{h.panelsOpened.push(a);h.panelState="visible"},PanelState:()=>h.panelState,HidePanel:()=>{h.panelState="listed"},RegionOpen:()=>h.region,StoredPanels:()=>h.stored,OpenSettings:x=>h.opened.push({settings:x??""})},
  Tabs:{List:()=>[{id:"tab1",active:true}],Open:x=>h.opened.push(x)},
  Models:{Get:()=>({contextLimit:h.limit})},
  Composer:{Model:()=>h.model,Active:()=>h.composerActive,Directory:()=>h.dir,Agent:()=>"build",SetAgent:()=>true,Focus(){},Submitted:h.submitted,
   AttachNote:n=>{h.notes.push(n);return "n"+h.notes.length},DetachAttachment:id=>h.detached.push(id),InsertText:t=>h.inserted.push(t)},
  Toast:{Info:(t,d)=>h.toasts.push({t,d})},
  Commands:{Run:()=>true},Theme:{IsDark:()=>h.theme.scheme==="dark",SetScheme(x){h.theme.scheme=x;h.themeChanged.Fire(h.theme)},Scheme:()=>h.theme.scheme,Current:()=>h.theme,Changed:h.themeChanged,Resolve:c=>h.colors?.[c]||"#000000zz"},
  Diff:{Summary:()=>({status:"ready",dirty:true,files:2,added:3,removed:1}),Files:()=>[],Mode:()=>"split",SetMode(){}}
 }
 const add=bag=>spec=>{bag[spec.id]=spec;return {Refresh:()=>{h.refreshes++},Withdraw(){}}}
 let timers=0
 const ctx={FocusChanged:h.focus=signal(),GetService:n=>{assert.ok(services[n],"未提供服務 "+n);return services[n]},
  AddTitlebarItem:add(h.titlebar={}),AddSlot:add(h.slots),AddPopover:add(h.popovers),AddPanel:add(h.panels),AddTheme:add(h.themes),AddComposerPill:add(h.pills),
  AddMenuItem:add(h.menus),AddMentionProvider:add(h.mentions),AddCommand:add(h.commands),AddDialog:add(h.dialogs),AddSettingsPage(){}}
 const ui=new Proxy({},{get:(_,kind)=>(a,b)=>typeof a==="string"||typeof a==="number"?{kind,text:String(a),props:b||{}}:{kind,props:a||{},children:b}})
 class FakeDate extends Date{static now(){return h.now}}
 const module={exports:{}}
 const code=stripTypeScriptTypes(readFileSync(join(root,name,"init.ts"),"utf8"),{mode:"strip"})
  .replace(/^import (\w+) from "([^"]+)"/gm,'const $1=require("$2")').replace(/^import (\{[^}]+\}) from "([^"]+)"/gm,'const $1=require("$2")').replace(/^export default /gm,"module.exports=")
 vm.runInNewContext("(function(module,require){"+code+"\nif(typeof splitContext===\"function\")module.splitContext=splitContext\nif(typeof ink===\"function\")module.ink=ink\n})",{Date:FakeDate,console,setInterval:(f,ms)=>{h.intervals.push({f,ms,id:++timers});return timers},clearInterval:id=>{h.intervals=h.intervals.filter(i=>i.id!==id)},
  task:{spawn:f=>{h.pending.push(Promise.resolve(f()))},delay:(s,f)=>h.delays.push({s,f})}})(module,
  id=>id==="@opencode/plugin"?{defineWindow:f=>{f(ctx);return {}}}:id==="./skin"?(h.skin=loadSkin(ui)):ui)
 h.splitContext=module.splitContext;h.ink=module.ink
 h.settle=async()=>{if(h.hold){h.pending.length=0;await new Promise(r=>setImmediate(r));return}while(h.pending.length)await Promise.all(h.pending.splice(0))}
 h.view={dark:true,Handler:f=>f}
 if(name==="usageboard"){assert.equal(h.processes.includes("--quota"),false,"額度等開啟完成才查");h.delays.splice(h.delays.findIndex(d=>d.s===3),1)[0].f()}
 await h.settle()
 return h
}
// 載入真正的共用外觀模組。
function loadSkin(ui){
 const body=stripTypeScriptTypes(readFileSync(join(root,"..","shared","skin.ts"),"utf8"),{mode:"strip"}).replace(/^import .*$/gm,"").replace(/^export /gm,"")
 return new Function("ui",body+"\nreturn {look,frame,follow,contrast,channels}")(ui)
}
function walk(node,fn){if(Array.isArray(node))node.forEach(n=>walk(n,fn));else if(node&&typeof node==="object"){fn(node);walk(node.children,fn)}}
function all(node,match){const found=[];walk(node,n=>{if(match(n))found.push(n)});return found}
const text=node=>all(node,n=>n.text!==undefined||n.props.text!==undefined).map(n=>n.text??n.props.text).join("\n")

const session=(id,extra={})=>({id,serverId:"local",directory:"E:/w",title:"對話 "+id,busy:false,status:"idle",
 usage:{input:1000,output:500,reasoning:0,cacheRead:500,cacheWrite:0},usageProviderId:"p",usageModelId:"m",...extra})
const usage=(measured,buckets,limit=100000,wrap=false)=>{
 const info={window:{measured,limit},buckets:Object.entries(buckets).map(([id,tokens])=>({id,tokens,count:1,items:[]}))}
 return {ok:true,status:200,json:wrap?{data:info}:info}
}
const route=(h,s)=>{if(!h.sessions.includes(s))h.sessions.push(s);h.routed=s;h.routedChanged.Fire(s)}
const popover=h=>h.popovers.usage.render(h.view,{})
const ringTip=(h,s)=>h.slots["usage-ring"].render(h.view,{sessionId:s?.id,server:s?.serverId,compact:true}).children[0]
const ring=(h,s)=>ringTip(h,s).children[0]
const percentage=tree=>all(tree,n=>n.kind==="progressCircle")[0].props.percentage
// 三個分項的數值（依浮窗顯示順序）。
const parts=tree=>["指令與工具","對話","剩餘"].map(name=>{
 const row=all(tree,n=>Array.isArray(n.children)&&n.children.some(c=>c?.text===name))[0]
 return row&&row.children.at(-1).text
})

test("脈絡端點成功：分類、data 包裝、id 編碼、三段合計一致",async()=>{
 const h=await harness("usageboard"),s=session("a/1")
 h.reply=()=>usage(6000,{baseline:1000,mcp:500,chat:3000,reasoning:200,mystery:300},10000,true)
 route(h,s);await h.settle()
 assert.equal(h.requests.at(-1).path,"/api/experimental/session/a%2F1/context/usage")
 assert.deepEqual(plain(parts(popover(h))),["1800","4200","4000"])
 assert.deepEqual(plain(parts(ringTip(h,s).children[1])),["1800","4200","4000"],"滑過去就有完整卡片")
 assert.doesNotMatch(text(ring(h,s)),/%/,"平常只留圓圈")
 assert.equal(percentage(ring(h,s)),60)
 const frame=ring(h,s)
 assert.equal(frame.props.role,"button")
 assert.match(frame.props.label,/60% 已用/)
 // 分項總和大於或小於 measured 都按比例換算。
 h.reply=()=>usage(1000,{skills:900,chat:2100},10000)
 route(h,s);await h.settle()
 assert.deepEqual(plain(parts(popover(h))),["300","700","9000"])
 const widths=all(popover(h),n=>n.props.h===8&&/%$/.test(n.props.w)).map(n=>parseFloat(n.props.w))
 assert.deepEqual(plain(widths),[3,7])
 h.reply=()=>usage(1000,{baseline:30,chat:70},10000)
 route(h,s);await h.settle()
 assert.deepEqual(plain(parts(popover(h))),["300","700","9000"])
 // 只有未知分類時歸「對話」，不超過 measured。
 h.reply=()=>usage(100,{new_bucket:999},1000)
 route(h,s);await h.settle()
 assert.deepEqual(plain(parts(popover(h))),["0","100","900"])
})
test("分項全為 0 時只顯示總量，不分類也不標估算",async()=>{
 const h=await harness("usageboard"),s=session("a")
 for(const buckets of [{},{chat:0,mcp:0}]){
  h.reply=()=>usage(500,buckets,1000);route(h,s);await h.settle()
  const tree=popover(h)
  assert.match(text(tree),/500 \/ 1000 Token/);assert.match(text(tree),/50%/)
  assert.doesNotMatch(text(tree),/指令與工具|估算/)
  assert.deepEqual(plain(all(tree,n=>n.props.h===8&&/%$/.test(n.props.w)).map(n=>n.props.w)),["50%"])
 }
})
test("端點失敗或格式不符時退回估算，不顯示三項分類",async()=>{
 const h=await harness("usageboard"),s=session("a")
 for(const bad of [{ok:false,status:404},{ok:true,json:{data:{}}},{ok:true,json:{window:{measured:1,limit:0},buckets:[]}},usage(5,{chat:-1})]){
  h.reply=()=>bad;route(h,s);await h.settle()
  const body=text(popover(h))
  assert.match(body,/估算/);assert.doesNotMatch(body,/指令與工具/)
  assert.equal(percentage(ring(h,s)),1)
  assert.match(ring(h,s).props.label,/1% 已用（估算）/)
 }
 h.reply=()=>{throw Error("offline")};route(h,s);await h.settle()
 assert.match(text(popover(h)),/估算/)
})
test("沒有對話用量時是空環，不顯示假的 0%",async()=>{
 const h=await harness("usageboard"),s=session("a",{usage:undefined})
 for(const reply of [{ok:false},usage(0,{},1000)]){
  h.reply=()=>reply;route(h,s);await h.settle()
  assert.equal(percentage(ring(h,s)),0)
  assert.doesNotMatch(ring(h,s).props.label+text(popover(h)),/(^|\D)0%/)
  assert.match(text(popover(h)),/尚無對話用量/)
 }
 assert.equal(percentage(ring(h,null)),0)
})
test("切換對話時舊回應不覆蓋新對話；同一對話以最後一次請求為準",async()=>{
 const h=await harness("usageboard"),a=session("a"),b=session("b"),release=[]
 h.reply=()=>new Promise(r=>release.push(r))
 route(h,a);route(h,b)
 release[1](usage(2000,{chat:2000},10000));await new Promise(r=>setImmediate(r))
 release[0](usage(9000,{chat:9000},10000));await h.settle()
 assert.equal(percentage(ring(h,b)),20)
 assert.match(text(popover(h)),/2000 \/ 1 萬/)
 assert.equal(percentage(ring(h,a)),90);assert.match(text(ring(h,a)),/90%/,"快滿時顯示數字");assert.equal(all(ring(h,a),n=>n.kind==="progressCircle")[0].props.progress,"status-warning")
 release.length=0
 route(h,a);route(h,a)
 release[1](usage(3000,{chat:3000},10000));await new Promise(r=>setImmediate(r))
 release[0](usage(8000,{chat:8000},10000));await h.settle()
 assert.equal(percentage(ring(h,a)),30)
})
test("只在開啟浮窗、切換對話、回覆完成時讀脈絡",async()=>{
 const h=await harness("usageboard"),s=session("a")
 route(h,s);await h.settle()
 const count=()=>h.requests.length
 let n=count()
 h.changed.Fire(s);await h.settle();assert.equal(count(),n,"閒置變更不讀取")
 h.changed.Fire({...s,busy:true});h.changed.Fire(s);await h.settle();assert.equal(count(),++n)
 ring(h,s).props.onPress();await h.settle();assert.equal(count(),++n)
 const spec=h.popoverCalls.at(-1)
 assert.deepEqual(plain(spec),["toggle",{id:"usage",anchorKey:"usage-ring",triggerKey:"usage-ring",side:"top",align:"end"}])
 assert.equal(h.popovers.usage.width,320)
 assert.ok(popover(h).props.fill&&popover(h).props.border&&popover(h).props.shadow,"浮窗要與背景區隔")
 ring(h,s).props.onPress();await h.settle();assert.equal(count(),n,"關閉時不讀取")
 assert.deepEqual(plain(h.intervals.map(i=>i.ms).sort((x,y)=>x-y)),[300000],"沒有新增輪詢")
})
test("context-usage 指令開啟浮窗；沒有輸入框時用 toast",async()=>{
 const h=await harness("usageboard")
 assert.equal(h.commands["context-usage"].slash.name,"context-usage")
 h.commands["context-usage"].run();await h.settle()
 assert.equal(h.openPopover,"usage")
 h.composerActive=false;h.commands["context-usage"].run()
 assert.equal(h.toasts.at(-1).d,"尚無對話用量")
 for(const id of ["activity","api-usage","cache-trends"])assert.ok(h.commands[id])
 assert.ok(h.dialogs.activity&&h.dialogs.copilots)
})
test("沒有新回覆不統計；視窗縮小時全部暫停，打開只補讀過期的",async()=>{
 const h=await harness("usageboard"),s=session("a"),beat=h.intervals.find(i=>i.ms===300000).f,count=()=>h.processes.length
 const end=async()=>{h.changed.Fire({...s,busy:true});h.changed.Fire(s);for(const d of h.delays.splice(0))if(d.s===2)d.f();await h.settle()}
 let n=count();assert.equal(n,3);for(let i=0;i<5;i++){h.now+=300000;beat()}await h.settle();assert.equal(count(),n,"25 分鐘閒置不查")
 h.changed.Fire(s);assert.equal(h.delays.some(d=>d.s===2),false,"標題等變更不統計");await end();assert.equal(count(),++n)
 h.visibility.Fire(false);await end();h.now+=7200000;beat();await h.settle();assert.equal(count(),n,"縮小時不查")
 h.visibility.Fire(true);await h.settle();assert.equal(count(),n+3);h.visibility.Fire(false);h.visibility.Fire(true);await h.settle();assert.equal(count(),n+3)
})
test("額度視窗到期後幾秒內自動重查",async()=>{
 const h=await harness("usageboard"),count=()=>h.processes.filter(x=>x==="--quota").length,n=count()
 h.delays.find(d=>d.s===90).f();assert.equal(count(),n)
 h.delays.at(-1).f();await h.settle();assert.equal(h.delays.some(d=>d.s===5),true);assert.equal(count(),n+1)
})
test("metrics.py：重置後尚未使用顯示 100%，缺資料仍是「—」（假資料）",()=>{
 const script=`
import sys,time,importlib.util
s=importlib.util.spec_from_file_location("m",sys.argv[1]);m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
w=dict(utilization=1,resets_at=time.time()+9999);m.shutil.which=lambda *_:"x"
for limits in [dict(five_hour=None,seven_day=w),dict(five_hour=dict(utilization=0,resets_at=None),seven_day=w),dict(seven_day=w),dict(five_hour=None,seven_day=None),dict(five_hour=dict(utilization=40,resets_at=None),seven_day=w)]:
 m.query_cli=lambda *_:dict(rate_limits=limits)
 print(ascii(m.active_quota(m.active_claude)[0][0][0]))
`
 const out=execFileSync("python",["-I","-B","-c",script,join(root,"usageboard","metrics.py")],{encoding:"utf8"}).trim().split(/\r?\n/)
 assert.deepEqual(out.map(x=>/100/.test(x)),[true,true,false,false,false]);assert.ok(out.slice(2).every(x=>x.includes("2014")))
})
test("倒數、低額度警告、Copilot 已用與底部按鈕",async()=>{
 const h=await harness("usageboard")
 let tree=popover(h),body=text(tree)
 assert.match(body,/2 小時後/);assert.match(body,/3 天後/);assert.match(body,/1 分鐘後/)
 assert.equal(body.split("偏低").length,2,"只有 10% 那格警告")
 assert.equal(all(tree,n=>n.text==="10%")[0].props.color,"status-warning")
 assert.match(body,/無法取得/)
 assert.match(body,/本月剩餘 60%（180 \/ 300）/);assert.match(body,/重設日期  2027-01-01/)
 assert.match(body,/更新  Claude 12:00:01/)
 h.now+=3600_000
 body=text(popover(h));assert.match(body,/1 小時後/)
 // 視窗到期後由既有計時器清掉舊值。
 h.delays.find(d=>d.s===90).f()
 assert.match(text(popover(h)),/已重設/)
 all(popover(h),n=>n.props.text==="全部 Token 統計")[0].props.onPress()
 assert.equal(h.dialogs.opened,"activity")
 all(popover(h),n=>n.props.label==="GitHub Copilot 帳號詳情")[0].props.onPress()
 assert.equal(h.dialogs.opened,"copilots")
})
test("額度取不到時寫「無法取得」",async()=>{
 const h=await harness("usageboard",{quotaFails:true,accounts:[{label:"c1",active:true,used:"HTTP 401"}]})
 const body=text(popover(h))
 assert.equal(body.split("無法取得").length-1,5)
 assert.doesNotMatch(body,/偏低|小時後/)
})
test("側邊欄：等待數 0 與多筆（含子工作）、點開正確對話",async()=>{
 const h=await harness("usageboard")
 const slot=()=>h.slots.account.render(h.view,{})
 assert.ok(!h.slots.quota)
 assert.doesNotMatch(text(slot()),/等你處理/)
 assert.equal(all(slot(),n=>/^帳號 1 · 剩餘 /.test(n.props.help||"")).length,1)
 const child=session("c",{status:"waiting-question",parentId:"p",directory:"E:/x",serverId:"remote"})
 h.sessions=[session("p",{status:"busy"}),session("q",{status:"waiting-permission"}),child,child]
 assert.match(text(slot()),/2 個等你處理/)
 const list=h.popovers.waiting.render(h.view,{})
 assert.match(text(list),/等你核准/);assert.match(text(list),/等你回答/)
 assert.equal(list.children.length,2)
 list.children[1].props.onPress()
 assert.deepEqual(plain(h.opened.at(-1)),{server:"remote",sessionId:"c",directory:"E:/x",focus:true})
 assert.equal(all(slot(),n=>n.props.icon==="settings-gear").length,0,"設定鈕改由工作台常駐列提供")
 const none=await harness("usageboard",{accounts:[]})
 assert.doesNotMatch(text(none.slots.account.render(none.view,{})),/Copilot/)
})
test("工作台：flows 依 id 指向正確，plan 與舊指令保留",async()=>{
 const h=await harness("workbench")
 for(const [id,title,start] of [["work-review","審查變更","唯讀審查"],["work-test","執行測試","找出專案既有測試"],["work-search","網路研究","載入 web-research"]]){
  h.commands[id].run()
  assert.equal(h.notes.at(-1).title,"工作方式 · "+title)
  assert.ok(h.notes.at(-1).text.startsWith(start))
 }
 h.answers.push("test");h.commands["work-mode"].run();await h.settle()
 assert.equal(h.notes.at(-1).title,"工作方式 · 執行測試")
 assert.ok(h.selects.at(-1).options.some(o=>o.value==="plan"))
 for(const id of ["work-plan","pick-mcp","tools-menu"])assert.ok(h.commands[id],id)
 assert.ok(!h.commands["context-usage"],"由 usageboard 提供")
 for(const id of ["mcp-status","light-dark","diff-view","task-info","actions"])assert.ok(h.commands[id],id)
 assert.deepEqual(plain(Object.keys(h.menus)).sort(),["handy","source","tools"])
 assert.deepEqual(plain(Object.keys(h.dialogs)),["tools"])
 assert.deepEqual(plain(Object.keys(h.slots)),["preferences"])
 h.commands.actions.run();await h.settle()
 const labels=h.selects.at(-1).options.map(o=>o.label)
 assert.equal(labels.filter(l=>l==="選擇 MCP").length,1)
 assert.ok(labels.includes("工具與外掛程式")&&labels.includes("切換深淺色"))
})
test("工作台：task-info 開面板，膠囊保留展開列",async()=>{
 const h=await harness("workbench")
 h.commands["task-info"].run()
 assert.deepEqual(plain(h.panelsOpened.at(-1)),["task-info"])
 const s=session("a");h.sessions=[s];h.routed=s
 assert.doesNotMatch(text(h.panels["task-info"].render(h.view,{sessionId:"a"})),/上下文/)
 const view=h.pills.changes.show({sessionId:"a"})
 assert.deepEqual(plain(view.rows.map(r=>r.label)),["審查變更","執行測試","並排差異","合併差異"])
 assert.equal(h.pills.changes.run,undefined)
})
test("工作台：@mcp: 提及與清除本則指定",async()=>{
 const h=await harness("workbench")
 const found=h.mentions.sources.query("@mcp:git")
 assert.equal(found[0].id,"github");assert.match(found[0].note,/MCP 伺服器 ID：github/)
 h.reply=()=>({ok:true,json:[{name:"github",status:{status:"connected"}}]})
 h.answers.push("id.github");h.menus.source.run();await h.settle()
 assert.equal(h.notes.at(-1).title,"工具偏好 · GitHub")
 h.answers.push("auto");h.menus.source.run();await h.settle()
 assert.deepEqual(plain(h.detached),["n1"])
})
test("兩個主題都註冊，graphite 未變",async()=>{
 const h=await harness("workbench")
 assert.equal(h.themes.clay.name,"Clay · 陶土")
 assert.equal(h.themes.clay.dark.palette.neutral,"#1A1A1A")
 assert.equal(h.themes.clay.light.palette.primary,"#A8482A")
 assert.deepEqual(plain(h.themes.graphite),{id:"graphite",name:"Graphite · 石墨",
  dark:{palette:{neutral:"#202020",ink:"#F1F1F0",primary:"#EDEDED",accent:"#9DC9FF",interactive:"#92C2FF",success:"#67CF9D",warning:"#F5B85F",error:"#FF8181",info:"#88BAFF",diffAdd:"#48B88A",diffDelete:"#EB7777"}},
  light:{palette:{neutral:"#FAFAF9",ink:"#202123",primary:"#202123",accent:"#255EA6",interactive:"#245FA7",success:"#147951",warning:"#996211",error:"#BE3842",info:"#326EC1",diffAdd:"#168461",diffDelete:"#BC404B"}}})
})
// 以下使用 context_endpoint.py 從隔離引擎存下的實際回應（假模型資料）。
const fixture=name=>{const f=JSON.parse(readFileSync(fileURLToPath(new URL("./fixtures/"+name,import.meta.url)),"utf8"));return {ok:f.status>=200&&f.status<300,status:f.status,json:f.body}}
test("實際端點回應：splitContext 與圓環、分段顏色",async()=>{
 const h=await harness("usageboard"),s=session("a"),reply=fixture("context-usage.json")
 assert.deepEqual(plain(h.splitContext(reply.json)),{used:12000,limit:200000,split:true,instr:11996,chat:4})
 h.reply=()=>reply;route(h,s);await h.settle()
 assert.equal(percentage(ring(h,s)),6)
 assert.equal(all(ring(h,s),n=>n.kind==="progressCircle")[0].props.progress,"icon-weak")
 const tree=popover(h)
 assert.doesNotMatch(text(tree),/估算/)
 assert.deepEqual(plain(parts(tree)),["1.2 萬","4","18.8 萬"])
 assert.deepEqual(plain(all(tree,n=>n.props.h===8&&/%$/.test(n.props.w)).map(n=>n.props.fill)),[h.skin.look().parts.instr,h.skin.look().parts.chat])
 assert.deepEqual(plain(all(tree,n=>n.props.w===9&&n.props.h===9).map(n=>n.props.fill)),[h.skin.look().parts.instr,h.skin.look().parts.chat,h.skin.look().parts.free])
})
test("實際端點回應：新對話與不存在的 id 顯示空環或退回估算",async()=>{
 const h=await harness("usageboard")
 const fresh=fixture("context-usage-new.json")
 assert.equal(fresh.json.data.window.measured,0)
 assert.ok(fresh.json.data.estimatedTotal>0)
 assert.equal(h.splitContext(fresh.json),undefined,"limit 為 0 視為不可用")
 const missing=fixture("context-usage-missing.json")
 assert.equal(missing.status,404)
 for(const reply of [fresh,missing]){
  h.reply=()=>reply
  const empty=session("new",{usage:undefined})
  h.sessions=[];route(h,empty);await h.settle()
  assert.equal(percentage(ring(h,empty)),0)
  assert.match(text(popover(h)),/尚無對話用量/)
  assert.doesNotMatch(text(popover(h)),/286/)
  const used=session("old")
  h.sessions=[];route(h,used);await h.settle()
  assert.match(text(popover(h)),/估算/)
  assert.doesNotMatch(text(popover(h)),/指令與工具/)
 }
})

// ── 側邊欄常駐內容 ──
const view=(dark=true,reducedMotion=false)=>({dark,reducedMotion,Handler:f=>f})
const times=(body,what)=>body.split(what).length-1

test("側邊欄常駐：額度列、Copilot、全部 Token、快速操作、設定各出現一次且點擊行為不變",async()=>{
 const u=await harness("usageboard"),w=await harness("workbench")
 const quota=u.slots.account.render(u.view,{}),prefs=w.slots.preferences.render(w.view,{})
 assert.equal(u.slots.account.at,"sidebar.footer");assert.equal(w.slots.preferences.at,"sidebar.footer");assert.equal(w.slots.preferences.order,99)
 const body=text(quota)+"\n"+text(prefs)
 for(const item of ["剩餘","5 小時","7 天","Claude","GPT","85%","10%","50%","—","Copilot","60%","180 / 300","全部 Token","快速操作","設定"])
  assert.equal(times(body,item),1,item)
 assert.equal(all(quota,n=>n.props.label==="透過本機 CLI 重新查詢額度").length,1)
 assert.equal(all(quota,n=>n.props.text==="octo").length,0,"不再有重複的帳號名稱鈕")
 assert.equal(all([quota,prefs],n=>n.kind==="icon"&&n.text==="settings-gear").length,1)
 const before=u.processes.length
 all(quota,n=>n.props.label==="透過本機 CLI 重新查詢額度")[0].props.onPress();await u.settle()
 assert.deepEqual(plain(u.processes.slice(before).sort()),["--copilot","--quota","--stats"])
 all(quota,n=>n.props.label==="GitHub Copilot 目前帳號")[0].props.onPress();await u.settle()
 assert.equal(u.dialogs.opened,"copilots")
 all(quota,n=>n.props.label==="全部 Token 統計")[0].props.onPress();await u.settle()
 assert.equal(u.dialogs.opened,"activity")
 all(prefs,n=>n.props.label==="快速操作")[0].props.onPress();await w.settle()
 assert.equal(w.selects.at(-1).title,"快速操作")
 all(prefs,n=>n.props.label==="設定")[0].props.onPress()
 assert.deepEqual(plain(w.opened.at(-1)),{settings:""})
})

test("左下角：剩餘條長度等於額度、偏低只警示該格、查詢失敗與 HTTP 錯誤照樣看得到",async()=>{
 const u=await harness("usageboard"),tree=()=>u.slots.account.render(u.view,{})
 const bars=t=>all(t,n=>n.kind==="frame"&&n.props.h===3&&typeof n.props.w==="string"&&n.props.w.endsWith("%")).map(n=>n.props.w)
 assert.deepEqual(plain(bars(tree())),["85%","10%","50%","60%"])
 assert.equal(all(tree(),n=>n.props.label==="偏低").length,1)
 const f=await harness("usageboard",{quotaFails:true,accounts:[{label:"c1",active:true,used:"HTTP 401"}]}),t=f.slots.account.render(f.view,{})
 assert.equal(times(text(t),"未取得"),4);assert.equal(bars(t).length,0);assert.match(text(t),/HTTP 401/);assert.doesNotMatch(text(t),/已用 HTTP/)
})

test("左下角：預設展開，可收成一列並記住",async()=>{
 const h=await harness("usageboard"),tree=x=>x.slots.account.render(x.view,{}),press=(x,key)=>all(tree(x),n=>n.props.key===key)[0].props.onPress()
 const full=text(tree(h));assert.match(full,/5 小時[\s\S]*Copilot[\s\S]*全部 Token/)
 press(h,"footer-fold");assert.equal(text(tree(h)),"stats\nClaude\n85%\nGPT\n50%\nchevron-right")
 assert.equal(all(tree(h),n=>n.text==="85%"&&n.props.color==="status-warning").length,1,"每週剩 10%，收合時仍要警示")
 const again=await harness("usageboard",{stores:JSON.parse(JSON.stringify(h.stores))});assert.equal(text(tree(again)),"stats\nClaude\n85%\nGPT\n50%\nchevron-right")
 press(h,"footer-expand");assert.equal(text(tree(h)),full)
})

// ── 監控面板 ──
const ids=["status","speed","context","pulse","quota","activity","tokens","cache","models","pace","tools","system","copilot","api","services"]
const day="2026-12-24"
const rich={asOf:day,cacheAll:[["2026-12-23",100,50,0,0],[day,200,80,0,0]],outDays:[["2026-12-23",40,5],[day,60,0]],models:[["p / a",750],["p / b",250]],total:1000,peak:700,completedTurns:1,durationMs:65000,duration:65,best:2,run:2,month:1000,year:1000,dates:Array(371).fill(day),series:[Array(371).fill(1),Array(53).fill(1),Array(371).fill(1)],apiTotal:0,other:1000,byAccount:{c1:400},api:[["groq",{count:6,reported:0,total:0}]]}
const insight={steps30:9,hour:14,hours:Array.from({length:24},(_,i)=>i===9?600:i===14?100:0),today:{total:700,before:300,asked:3,steps:9,output:60,calls:8,failed:2,sessions:2,turn:65000},tools:[["bash",10,2,1500],["read",4,0,null]],pace:[["p / a",42.5,7]]}
const full={mmd:false,cpu:[100,1000],mem:[8*2**30,16*2**30],gpu:[30,2048,8192]}
const services=path=>path==="/api/mcp"?{ok:true,json:{data:[{name:"github",status:{status:"connected"}}]}}
 :path==="/api/integration"?{ok:true,json:{data:[{id:"p",name:"Provider P",connections:[{type:"credential",label:"秘密標籤"}]},{id:"q",name:"Q",connections:[]}]}}
 :{ok:false,status:404}
const open=h=>h.commands.monitor.run()
const panel=(h,{width=420,height=800,dark=true,reduced=false}={})=>h.panels.monitor.render(view(dark,reduced),{width,height,sessionId:h.routed?.id||"",active:true})
const card=(h,id,options)=>all(panel(h,options),n=>n.props.key==="card-"+id)[0]
const cardText=(h,id)=>text(card(h,id))
const flush=async h=>{await h.settle();await new Promise(r=>setImmediate(r));await h.settle()}
// 跑掉排定的立即工作，再讓每秒計時器走一次。
async function tick(h,ms=1000){
 h.now+=ms
 for(const d of h.delays.filter(d=>d.s===0)){h.delays.splice(h.delays.indexOf(d),1);d.f()}
 await flush(h)
 for(const i of h.intervals.filter(i=>i.ms===1000))i.f()
 await flush(h)
}
const live=h=>h.intervals.filter(i=>i.ms===1000).length
const deltaListeners=h=>(h.events["session.text.delta"]?.list.size||0)+(h.events["session.reasoning.delta"]?.list.size||0)
async function ready(options={}){
 const h=await harness("usageboard",{stats:rich,...options})
 h.sample=mode=>mode==="full"?full:{mmd:false}
 h.reply=services;h.insight=insight
 return h
}

test("監控：指令與浮窗連結開啟面板，八張卡一開始都是載入中",async()=>{
 const h=await ready()
 assert.equal(h.commands.monitor.slash.name,"monitor");assert.equal(h.panels.monitor.title,"監控")
 assert.equal(live(h),0,"沒開面板前沒有計時器");assert.equal(h.samples.length,0)
 all(popover(h),n=>n.props.text==="開啟監控")[0].props.onPress()
 assert.deepEqual(plain(h.panelsOpened.at(-1)),["monitor"])
 for(const id of ids)assert.match(cardText(h,id),/載入中/,id)
 open(h);panel(h);assert.equal(live(h),1)
})

test("監控：每張卡有資料時的內容",async()=>{
 const h=await ready(),s=session("a",{busy:true,status:"busy"})
 h.sessions=[s,session("w",{status:"waiting-permission"}),session("e",{status:"error"})];h.routed=s
 h.reply=path=>path.includes("/context/")?usage(6000,{baseline:1000,chat:5000},10000):services(path)
 open(h);h.changed.Fire(s);await tick(h);await tick(h)
 h.sample=mode=>({...full,cpu:[150,1200]});await tick(h,10000)
 h.events["session.text.delta"].Fire({data:{sessionID:"a",delta:"中".repeat(50)}});await tick(h)
 assert.match(cardText(h,"speed"),/10\nToken／秒（估算）[\s\S]*本回合耗時\n\d+ 秒/)
 assert.match(cardText(h,"status"),/執行中[\s\S]*等你核准/)
 assert.match(cardText(h,"speed"),/Token／秒（估算）/);assert.match(cardText(h,"speed"),/本回合耗時/)
 assert.match(cardText(h,"context"),/60%[\s\S]*指令與工具\n1000/)
 assert.match(cardText(h,"quota"),/Claude · 5 小時\n剩 85%[\s\S]*剩 10%（偏低）[\s\S]*後重設/)
 assert.match(cardText(h,"tokens"),/今日 輸入 \/ 輸出\n200 \/ 60[\s\S]*近 7 天 輸入 \/ 輸出\n300 \/ 100/)
 assert.match(cardText(h,"models"),/p \/ a\n75% · 750/)
 assert.match(cardText(h,"system"),/CPU\n75%[\s\S]*8\.0 \/ 16\.0 GB（50%）[\s\S]*GPU\n30%/)
 assert.match(cardText(h,"services"),/MCP\n1 \/ 1 正常\ngithub\n供應商\n1 \/ 1 正常\nProvider P$/)
 assert.deepEqual(all(card(h,"services"),n=>n.props.help).map(n=>n.props.help),["github：✓ 已連線","Provider P：✓ 已設定"])
 assert.doesNotMatch(cardText(h,"services"),/秘密標籤|\nQ\n/)
 all(card(h,"status"),n=>/^開啟 對話 w/.test(n.props.label||""))[0].props.onPress()
 assert.equal(h.opened.at(-1).sessionId,"w")
 // 回合結束後短暫顯示完成提示，之後自行消失。
 s.busy=true;h.changed.Fire(s);s.busy=false;s.status="idle";h.changed.Fire(s);await tick(h)
 assert.match(cardText(h,"status"),/剛完成：對話 a/)
 await tick(h,7000);assert.doesNotMatch(cardText(h,"status"),/剛完成/)
})

test("監控：每張卡的無資料狀態，不以 0 代替",async()=>{
 const empty={value:["— / —","— / —"],ttl:[[0,0],[0,0]],checked:"x"}
 const h=await harness("usageboard",{quota:empty,accounts:[],stats:{asOf:day}})
 h.sample=()=>({mmd:false,cpu:null,mem:null,gpu:null});h.reply=()=>({ok:true,json:{data:[]}})
 open(h);await tick(h);await tick(h)
 for(const id of ids){
  if(["copilot","api","models","pace","tools","services"].includes(id)){assert.equal(card(h,id),undefined,id+" 自動不顯示");continue}
  assert.match(cardText(h,id),/尚無資料/,id)
  assert.doesNotMatch(cardText(h,id),/0%|\b0\b/,id)
 }
})

test("監控：每張卡的錯誤狀態與重試",async()=>{
 // 連啟動時的第一次查詢就失敗。
 const e=await harness("usageboard",{quotaFails:true,statsFails:true})
 e.sessionsThrow=true;e.eventsThrow=true;e.reply=()=>({ok:false,status:500})
 e.routed=session("a",{usage:undefined})
 open(e);await tick(e);await tick(e)
 for(const id of ids){
  assert.match(cardText(e,id),/無法取得/,id)
  assert.equal(all(card(e,id),n=>n.props.text==="重試").length,1,id)
 }
 const before=e.processes.length
 all(card(e,"quota"),n=>n.props.text==="重試")[0].props.onPress();await flush(e)
 assert.deepEqual(plain(e.processes.slice(before)),["--quota"])
})

test("監控：每張卡的資料過期狀態與更新時間",async()=>{
 const h=await ready(),s=session("a",{busy:true,status:"busy"})
 h.sessions=[s];h.routed=s
 h.reply=path=>path.includes("/context/")?usage(6000,{chat:6000},10000):services(path)
 open(h);await tick(h);await tick(h)
 h.events["session.text.delta"].Fire({data:{sessionID:"a",delta:"abcdefgh"}});await tick(h)
 // 之後全部來源失敗或停止回應。
 h.sessionsThrow=true;h.quotaFails=true;h.statsFails=true;h.sample=null
 h.reply=path=>path.includes("/context/")?usage(6000,{chat:6000},10000):{ok:false,status:500}
 h.commands.monitor.run()
 all(popover(h),n=>n.props.label==="重新整理")[0].props.onPress();await flush(h)
 await tick(h,610000);await tick(h,11000)
 for(const id of ids)assert.match(cardText(h,id),/資料過期 · 更新於 \d\d:\d\d:\d\d/,id)
})

test("監控：隱藏的卡片不取樣，全部隱藏有說明",async()=>{
 const h=await ready({stores:{monitor:{order:[],hidden:["system","services","speed","context"],animate:true}}})
 h.routed=session("a")
 const before=h.requests.length
 open(h);await tick(h);await tick(h,5000);await tick(h,5000)
 assert.deepEqual(plain(h.samples.map(s=>s.stdin)),["procs\n"],"系統卡片隱藏時只偵測 MMD，30 秒一次")
 assert.equal(h.requests.length,before,"沒有服務與脈絡請求")
 assert.equal(deltaListeners(h),0)
 assert.equal(card(h,"system"),undefined)
 const all_=await ready({stores:{monitor:{order:[],hidden:ids,animate:true}}})
 open(all_);assert.match(text(panel(all_)),/所有卡片都已隱藏/)
})

test("監控：關閉、切走、視窗隱藏後沒有計時器、訂閱與取樣程序；重複開關不累積",async()=>{
 const h=await ready()
 for(let i=0;i<5;i++){
  open(h);panel(h);panel(h);await tick(h)
  assert.equal(live(h),1);assert.equal(deltaListeners(h),2);assert.equal(h.samples.length,i+1)
  h.panels.monitor.onClose({})
  assert.equal(live(h),0);assert.equal(deltaListeners(h),0);assert.equal(h.spawns.length,0)
 }
 open(h);await tick(h);h.panelState="listed";await tick(h)
 assert.equal(live(h),0,"切到其他分頁後下一次就停止");assert.equal(h.spawns.length,0)
 open(h);await tick(h);h.visibility.Fire(false)
 assert.equal(live(h),0);assert.equal(h.spawns.length,0)
 panel(h);assert.equal(live(h),0,"視窗隱藏時重畫不會啟動")
 h.visibility.Fire(true);assert.equal(live(h),1)
 assert.deepEqual(plain(h.intervals.filter(i=>i.ms!==1000).map(i=>i.ms).sort((a,b)=>a-b)),[300000])
})

test("監控：取樣一次性執行、同時只跑一個、關閉後丟棄、失敗附原因",async()=>{
 const h=await ready();h.hold=true
 open(h);await tick(h);await tick(h,30000)
 assert.equal(h.samples.length,1)
 assert.deepEqual(plain([h.samples[0].stdin,h.samples[0].timeout,h.samples[0].keepStdin??false]),["full\n",10,false])
 h.panelState="closed";await tick(h);assert.equal(live(h),0)
 h.release({ok:false,timedOut:true,stdout:""});h.hold=false;await flush(h)
 h.panelState="visible";h.sample=null;assert.match(cardText(h,"system"),/載入中/)
 await tick(h);await tick(h)
 assert.match(cardText(h,"system"),/無法取得系統資源資料\n原因：結束碼 1/)
 const ok=await ready();open(ok);await tick(ok)
 assert.equal(ok.samples.length,1);await tick(ok,1000);assert.equal(ok.samples.length,2,"約 1 秒補一次給 CPU")
 await tick(ok,9000);assert.equal(ok.samples.length,2);await tick(ok,1000);assert.equal(ok.samples.length,3)
})

test("監控：右側面板打開才在背景補分頁，關掉過的對話不再加",async()=>{
 const h=await harness("usageboard")
 const draw=()=>{h.slots["monitor-tab"].render(h.view,{sessionId:"a"});for(const d of h.delays.splice(0))if(d.s===0)d.f()}
 draw();assert.equal(h.panelsOpened.length,0,"面板沒開不打開")
 h.region=true;draw();assert.deepEqual(plain(h.panelsOpened),[["monitor",{sessionId:"a",background:true}]])
 h.stored=["usageboard:monitor"];draw();assert.equal(h.panelsOpened.length,1)
 h.stored=[];h.panels.monitor.onClose({sessionId:"a"});draw();assert.equal(h.panelsOpened.length,1)
})

const motionProps=tree=>all(tree,n=>n.props.enter||n.props.exit||n.props.layout||n.kind==="loader"||n.props.animate===true)

test("監控：偵測到 MMD 進入省電模式、30 秒取樣、停用動畫",async()=>{
 const h=await ready();h.sessions=[session("a",{busy:true,status:"busy"})]
 h.sample=()=>({...full,mmd:true})
 open(h);await tick(h);await tick(h)
 assert.equal(all(panel(h),n=>n.kind==="badge")[0].props.text,"省電模式")
 assert.equal(motionProps(panel(h)).length,0)
 const count=h.samples.length
 for(let i=0;i<5;i++)await tick(h,5000)
 assert.equal(h.samples.length,count,"30 秒內不再取樣")
 await tick(h,6000);assert.equal(h.samples.length,count+1)
})

test("監控：減少動態與動畫開關只拿掉動畫，資訊仍完整",async()=>{
 const h=await ready();h.sessions=[session("a",{busy:true,status:"busy"})]
 open(h);await tick(h);await tick(h)
 assert.ok(motionProps(panel(h)).length>0)
 // 靜態版以圖示取代轉圈，其餘文字必須一字不差。
 const moving=text(panel(h)),still=text(panel(h,{reduced:true})).replace("status-active\n","")
 assert.equal(motionProps(panel(h,{reduced:true})).length,0)
 assert.equal(still,moving)
 h.reduced=true;assert.equal(motionProps(panel(h)).length,0,"App.ReducedMotion 也算");h.reduced=false
 all(panel(h),n=>n.props.label==="切換動畫")[0].props.onPress()
 assert.equal(h.stores.monitor.animate,false)
 assert.equal(motionProps(panel(h)).length,0);assert.match(text(panel(h)),/動畫：關/)
 assert.equal(popover(h).props.enter,undefined)
 for(const part of all(panel(h),n=>n.props.enter))assert.fail(part.props.enter)
})

test("監控：卡片顯示與順序會保存，重開沿用",async()=>{
 const h=await ready()
 const keys=x=>all(panel(x),n=>/^card-/.test(n.props.key||"")).map(n=>n.props.key.slice(5))
 assert.deepEqual(plain(keys(h)),ids)
 all(panel(h),n=>n.props.label==="自訂監控卡片")[0].props.onPress()
 assert.equal(all(panel(h),n=>n.props.label==="上移執行狀態")[0].props.disabled,true)
 all(panel(h),n=>n.props.label==="下移執行狀態")[0].props.onPress()
 all(panel(h),n=>n.props.label==="隱藏模型使用占比")[0].props.onPress()
 const expected=["speed","status",...ids.slice(2).filter(x=>x!=="models")]
 assert.deepEqual(plain(keys(h)),expected)
 const again=await ready({stores:JSON.parse(JSON.stringify(h.stores))})
 assert.deepEqual(plain(keys(again)),expected)
})

test("監控：系統資源顯示 CPU、內顯與獨顯的名稱",async()=>{
 const h=await ready();h.sample=()=>({...full,cpuName:"Intel Core i5-14400",gpuName:"NVIDIA GeForce RTX 5060",igpu:{name:"Intel UHD Graphics 730",load:7.4,used:7684096,limit:34163048448}})
 open(h);await tick(h);await tick(h)
 for(const x of [/Intel Core i5-14400/,/NVIDIA GeForce RTX 5060/,/內顯/,/Intel UHD Graphics 730/,/7%/,/已用 7 MB \/ 上限 31\.8 GB/])assert.match(cardText(h,"system"),x)
})

test("監控：沒有 GPU 時不顯示 GPU 列",async()=>{
 const h=await ready();h.sample=()=>({...full,gpu:null})
 open(h);await tick(h);await tick(h)
 assert.match(cardText(h,"system"),/記憶體/);assert.doesNotMatch(cardText(h,"system"),/GPU|顯示記憶體/)
})

test("監控：寬版兩或三欄，新卡片內容正確",async()=>{
 const h=await ready({defaults:true})
 const rows=width=>plain(all(panel(h,{width,height:1070}),n=>/^row-/.test(n.props.key||"")).map(r=>all(r,x=>/^card-/.test(x.props.key||"")).map(x=>x.props.key.slice(5))))
 assert.equal(rows(639).length,0)
 assert.deepEqual(rows(1090),[["pulse","quota"],["activity"],["tokens","cache","models"],["pace","tools","system"],["copilot","api"]])
 assert.deepEqual(rows(800),[["pulse"],["quota"],["activity"],["tokens","cache"],["models","pace"],["tools","system"],["copilot","api"]])
 h.sample=()=>({...full,load:37.4});open(h);await tick(h);await tick(h)
 for(const width of [420,1090]){
  const has=(id,re)=>assert.match(text(card(h,id,{width})),re,id+width)
  has("pulse",/700\n今日 Token[\s\S]*昨日\n300[\s\S]*平均每輪\n1 分 5 秒[\s\S]*工具呼叫\n8\n2 次失敗\n工具成功率\n75%[\s\S]*最忙 9–10 點，用了 600/)
  has("quota",/剩 85%/);has("activity",/累計\n1000[\s\S]*最長任務\n1 分 5 秒/);has("cache",/30\.2%[\s\S]*快取讀取\n130\n一般輸入\n300/)
  has("pace",/42\.5 Token／秒/);has("tools",/bash · 平均 1\.5 秒\n10 次，2 失敗/);has("copilot",/octo · 使用中\n剩餘 60%\n180 \/ 300 · 本機 400 Token/);has("api",/0%\nAPI 金鑰\n0\n其他登入方式\n1000\nGroq\n/);assert.equal(all(card(h,"api",{width}),n=>n.props.key==="api-groq")[0].props.help,"Groq（groq）· 6 筆金鑰 · 尚無紀錄");assert.equal(all(card(h,"api",{width}),n=>n.props.w===7&&n.props.h===7).length,6);has("system",/CPU\n37%/)
 }
 // 85% 的外環：曲線起點在頂端，終點落在同一個圓上的 306 度。
 const arc=all(card(h,"quota",{width:1090}),n=>n.kind==="canvas")[0].props.shapes.find(s=>s.kind==="path"),nums=arc.d.match(/-?[\d.]+/g).map(Number)
 assert.deepEqual(nums.slice(0,2),[44,4]);assert.equal(arc.d.match(/C/g).length,4)
 const end=2*Math.PI*.85-Math.PI/2;assert.ok(Math.abs(nums.at(-2)-44-40*Math.cos(end))<.01&&Math.abs(nums.at(-1)-44-40*Math.sin(end))<.01)
 // 提示元件不會把寬度傳給內容，所以裡面只能放固定色塊，不能放文字。
 for(const tip of all(panel(h,{width:1090}),n=>n.kind==="tooltip"))assert.equal(text(tip.children[0]),"")
 const w={width:1090},outer=panel(h,{width:1090,height:900})
 assert.equal(outer.props.scrollY,true);assert.equal(outer.props.maxH,900,"外框不超過面板高度才能捲動");assert.equal(outer.children[0].props.shrink,false)
 assert.equal(all(card(h,"pulse",w),n=>n.kind==="canvas")[0].props.shapes.length,25);assert.equal(all(card(h,"quota",w),n=>n.kind==="canvas").length,2)
 for(const s of all(panel(h,w),n=>n.kind==="canvas").flatMap(n=>n.props.shapes))assert.ok([s.from,s.to,...(s.points||[])].filter(Boolean).flat().every(Number.isFinite))
 all(card(h,"cache",w),n=>n.props.key==="more-cache")[0].props.onPress();assert.equal(h.dialogs.opened,"activity")
})

test("insight.py：時段、回合、工具與速度（自製資料庫）",()=>{
 const script=`
import sys,json,sqlite3,datetime as dt,importlib.util
spec=importlib.util.spec_from_file_location('m',sys.argv[1]);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
db=sqlite3.connect(':memory:');db.execute('create table session_message(id,session_id,seq,type,time_created,data)')
now=dt.datetime(2026,12,24,15);T=lambda h,d=24:int(dt.datetime(2026,12,d,h).timestamp()*1000)
def step(t,tokens,end,tools=(),streamed=None):return dict(model=dict(providerID='p',id='a'),tokens=tokens,time=dict(created=t,completed=t+end,**({'streamed':t+streamed} if streamed else {})),content=[dict(type='text',text='秘密')]+[dict(type='tool',name=n,state=dict(status=s),time=dict(created=t,ran=t+100,completed=t+600)) for n,s in tools])
rows=[('s','user',T(9),{}),('s','assistant',T(9),step(T(9),dict(input=100,output=20,cache=dict(read=80)),4000,[('bash','completed'),('bash','error')],2000)),('s','assistant',T(9)+5000,step(T(9)+5000,dict(input=10,output=30),3000)),('s','user',T(14),{}),('s','assistant',T(14),step(T(14),dict(output=5),9000,[('read','running')])),('y','assistant',T(9,23),step(T(9,23),dict(input=7),1000)),('y','assistant',T(20),step(T(20),dict(input=999),1000))]
for i,(s,k,t,d) in enumerate(rows):db.execute('insert into session_message values(?,?,?,?,?,?)',(str(i),s,i,k,t,json.dumps(d)))
db.execute("insert into session_message values('bad','s',99,'assistant',?,'{')",(T(9),))
print(json.dumps(m.insight(db,now)))`
 const raw=execFileSync("python",["-I","-B","-c",script,join(root,"usageboard","insight.py")],{encoding:"utf8"}),o=JSON.parse(raw)
 assert.equal(o.hours[9],240);assert.equal(o.hours[14],5);assert.equal(o.hours[20],0,"未來時間不計")
 assert.deepEqual(o.today,{total:245,before:7,asked:2,steps:3,output:55,calls:2,failed:1,sessions:1,turn:8500})
 assert.deepEqual(o.tools,[["bash",2,1,500]]);assert.deepEqual(o.pace,[["p / a",10,2]],"有工具又沒有串流時間的步驟不算速度")
 assert.doesNotMatch(raw,/秘密/)
})

test("監控：服務有問題時排在最上面，停用的不算問題",async()=>{
 const h=await ready();h.reply=path=>path==="/api/mcp"?{ok:true,json:{data:[{name:"好的",status:{status:"connected"}},{name:"停用的",status:{status:"disabled"}},{name:"壞的",status:{status:"failed"}}]}}:services(path)
 open(h);await tick(h);await tick(h)
 assert.match(cardText(h,"services"),/MCP\n1 \/ 3 正常\n壞的\n! 連線失敗\n好的\n停用的\n供應商/)
})

test("監控：資料沒變就不重畫",async()=>{
 const h=await ready();h.sample=()=>({mmd:false,cpu:null,mem:[2**30,2**31],gpu:null})
 open(h);await tick(h);await tick(h);await tick(h)
 const n=h.refreshes
 for(let i=0;i<4;i++)await tick(h,1000)
 assert.equal(h.refreshes,n)
})

test("監控卡片文字與底色對比至少 4.5:1（每套主題的明暗都一樣）",async t=>{
 const h=await harness("usageboard")
 const light=hex=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255).map(c=>c<=0.04045?c/12.92:((c+0.055)/1.055)**2.4).reduce((s,c,i)=>s+c*[0.2126,0.7152,0.0722][i],0)
 const ratio=(a,b)=>{const [x,y]=[light(a),light(b)].sort((p,q)=>q-p);return (x+0.05)/(y+0.05)}
 // 底色、卡片、文字、次要、強調、成功、警告、錯誤、資訊、框線；後兩套故意挑難看清楚的。
 const sets={warmLight:["#F5F1EC","#FFFDF9","#262524","#5B534F","#AF485B","#3E6B34","#8A5A12","#B3372F","#2F6483","#2B2523"],warmDark:["#1B1918","#252220","#F2ECE5","#B5ABA3","#E2879A","#8FCB86","#E5B567","#F08A80","#8DBBD8","#5A504C"],
  neon:["#000000","#0A0A0A","#00FF66","#008833","#FF00FF","#00FF00","#FFFF00","#FF0000","#0000FF","#111111"],pastel:["#FFFFFF","#FFFFFF","#555555","#BBBBBB","#FFC0CB","#B8F0B8","#FFF0A0","#FFB0B0","#B0D0FF","#EEEEEE"]}
 const names=["bg-base","surface-1","text-strong","text-weak","accent","status-success","status-warning","status-danger","status-info","border-base"]
 for(const [id,list] of Object.entries(sets)){
  h.colors=Object.fromEntries(names.map((n,i)=>[n,list[i]]));h.theme={id,name:"",scheme:"dark"};h.themeChanged.Fire(h.theme)
  const c=h.skin.look();assert.equal(c.hot,list[4],id+" 使用主題色")
  for(const bg of [c.card,c.tile])for(const name of ["text","weak","ok","warn","bad","run","blue"]){const r=ratio(c[name],bg);assert.ok(r>=4.5,id+" "+name+" "+bg+" "+r.toFixed(2))}
  assert.ok(ratio(c.text,c.track)>=4.5,id+" 按下時的主要文字 "+ratio(c.text,c.track).toFixed(2))
  assert.ok(ratio(c.weak,c.track)>=4.5,id+" 按下時的次要文字 "+ratio(c.weak,c.track).toFixed(2))
 }
})
test("換主題時每個畫面都重畫",async()=>{
 const h=await harness("usageboard"),n=h.refreshes
 h.theme={id:"other",name:"",scheme:"light"};h.themeChanged.Fire(h.theme)
 assert.ok(h.refreshes-n>=Object.keys(h.slots).length+Object.keys(h.panels).length+Object.keys(h.popovers).length)
})

test("metrics.py：每日輸出與推理取自同一次掃描，沒回報的不補 0（自製記憶體資料庫）",()=>{
 const script=`
import sys,json,sqlite3,datetime as dt,importlib.util
spec=importlib.util.spec_from_file_location('m',sys.argv[1]);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
db=sqlite3.connect(':memory:')
db.executescript('create table credential(id,label,integration_id,value,active);create table session_message(session_id,seq,type,time_created,data)')
ts=int(dt.datetime(2026,12,24,12).timestamp()*1000)
for i,tokens in enumerate([{'input':10,'output':4,'reasoning':1},{'input':5,'output':6},{'input':7},None]):
    db.execute('insert into session_message values(?,?,?,?,?)',('s',i,'assistant',ts,json.dumps({'tokens':tokens} if tokens else {})))
print(json.dumps(m.stats(db,dt.date(2026,12,24))['outDays']))`
 const out=execFileSync("python",["-I","-B","-c",script,join(root,"usageboard","metrics.py")],{encoding:"utf8"})
 assert.deepEqual(JSON.parse(out),[["2026-12-24",10,1]])
})

// ── 分支對話 ──
const rows=[{id:"u1",type:"user"},{id:"a1",type:"assistant",time:{completed:1}},{id:"i1",type:"idle"},{id:"u2",type:"user"},{id:"a2",type:"assistant",time:{completed:2}},{id:"i2",type:"idle"}]
async function forking({messages=rows,fork={ok:true,status:200,json:{data:{id:"new"}}},read,list=[]}={}){
 const h=await harness("workbench"),s=session("src",{title:"原題"})
 h.sessions=[s];h.routed=s
 h.reply=path=>path.includes("/message")?read||{ok:true,json:{data:[...messages].reverse(),cursor:{}}}
  :path.endsWith("/fork")?fork:path.startsWith("/api/session?")?{ok:true,json:{data:list}}:{ok:true,status:204}
 return {h,s,posts:()=>h.requests.filter(r=>r.method==="POST")}
}
const run=async h=>{h.commands.branch.run();await flush(h)}

test("分支：/branch 只呼叫 fork 與改名，從最新已完成回覆分出並開啟，連點只建立一個",async()=>{
 const {h,posts}=await forking({list:[{id:"x",title:"原題 分支 2"}]})
 assert.equal(h.commands.branch.slash.name,"branch")
 h.commands.branch.run();h.commands.branch.run();await flush(h)
 assert.equal(posts().length,1);assert.equal(posts()[0].path,"/api/session/src/fork")
 assert.deepEqual(plain(posts()[0].body),{before:"i2"})
 assert.deepEqual(plain(h.requests.find(r=>r.method==="PATCH").body),{title:"原題 分支 3"})
 assert.ok(h.requests.every(r=>!/prompt|generate|command|compact/.test(r.path)),"沒有任何會呼叫模型的端點")
 assert.equal(h.opened.at(-1).sessionId,"new")
 assert.match(h.toasts.find(t=>t.t.startsWith("已建立")).d,/不會分開專案檔案/)
 assert.doesNotMatch(JSON.stringify([h.toasts,h.selects]),/compare/)
 assert.equal(h.stores.branches.new,2)
})

test("分支：執行中先提醒，取消就不建立；確認後只複製到已完成的回覆",async()=>{
 const messages=[...rows.slice(0,3),{id:"u2",type:"user"},{id:"a2",type:"assistant",time:{completed:2}}]
 const {h,s,posts}=await forking({messages});s.busy=true
 h.answers.push("no");await run(h)
 assert.equal(posts().length,0);assert.match(h.selects.at(-1).body,/不會分開專案檔案/)
 h.answers.push("go");await run(h)
 assert.deepEqual(plain(posts()[0].body),{before:"i1"},"進行中的那一輪不複製")
})

test("分支：最後一則就是回覆時省略 before；沒有已完成回覆時說明原因",async()=>{
 const last=await forking({messages:rows.slice(0,5)});await run(last.h)
 assert.deepEqual(plain(last.posts()[0].body),{})
 const none=await forking({messages:[{id:"u1",type:"user"}]});await run(none.h)
 assert.equal(none.posts().length,0);assert.match(none.h.toasts.at(-1).d,/沒有已完成的回覆/)
 const draft=await forking();draft.h.routed=null;await run(draft.h)
 assert.match(draft.h.toasts.at(-1).t,/請先開啟/)
})

test("分支：原對話已刪除、訊息不存在、建立失敗、連線中斷都有說明，之後可重試",async()=>{
 const cases=[
  [{read:{ok:false,status:404,json:{_tag:"SessionNotFoundError"}}},/原對話已刪除/],
  [{fork:{ok:false,status:404,json:{_tag:"MessageNotFoundError"}}},/訊息/],
  [{fork:{ok:false,status:500}},/HTTP 500/]
 ]
 for(const [options,expected] of cases){
  const {h}=await forking(options);await run(h)
  assert.match(h.toasts.at(-1).d,expected);assert.equal(h.opened.length,0)
  await run(h);assert.doesNotMatch(h.toasts.at(-1).t,/正在建立/)
 }
 const {h}=await forking();h.reply=()=>{throw Error("offline")};await run(h)
 assert.match(h.toasts.at(-1).d,/連線中斷或逾時/)
})

test("分支總覽：列出來源與同源分支、可切換與回到來源；沒有分支時不顯示",async()=>{
 const h=await harness("workbench",{stores:{branches:{b1:2}}})
 const child=(id,title,parent)=>({id,title,time:{created:1},fork:{sessionID:parent,boundary:{type:"before",messageID:"m"}}})
 const list=[{id:"src",title:"來源對話",time:{created:1}},child("b1","來源對話 分支 1","src"),child("b2","分支的分支","b1"),{id:"other",title:"無關"}]
 h.resource=()=>({data:list})
 const show=id=>{const s=session(id,{title:undefined});h.sessions=[s];h.routed=s;return h.panels["task-info"].render(h.view,{sessionId:id})}
 let tree=show("b1"),body=text(tree)
 assert.match(body,/分支\n/);assert.match(body,/來源對話/);assert.match(body,/分支的分支/);assert.match(body,/目前 · 來源對話 分支 1/)
 assert.match(body,/從第 2 則回覆分出/);assert.match(body,/從指定訊息前分出/);assert.match(body,/不會分開專案檔案/);assert.doesNotMatch(body,/無關/)
 all(tree,n=>n.props.text==="回到來源")[0].props.onPress()
 assert.equal(h.opened.at(-1).sessionId,"src")
 all(tree,n=>n.props.label==="切換到 分支的分支")[0].props.onPress()
 assert.equal(h.opened.at(-1).sessionId,"b2")
 assert.doesNotMatch(text(show("other")),/分支|回到來源/)
 list.shift()
 assert.match(text(show("b1")),/來源對話已刪除/)
})

test("工作台：輸入框不加圖示，實用工具在「+」選單，分支交給原生",async()=>{
 const {h}=await forking()
 assert.equal(h.slots["handy-entry"],undefined);assert.equal(h.slots["branch-here"],undefined)
 const handy={onPress:h.menus.handy.run}
 assert.equal(h.menus.handy.menu,"composer.add")
 h.panelsOpened.length=0;handy.onPress()
 assert.deepEqual(plain(h.panelsOpened.map(a=>a[0])),["handy-tools:tools"])
 h.routed=null;h.sessions=[];h.panelsOpened.length=0
 handy.onPress();assert.equal(h.panelsOpened.length,0);assert.equal(h.toasts.at(-1).t,"請先開始一個對話")
})

test("監控：與原生重複的四張卡片預設隱藏，仍可從自訂打開",async()=>{
 const h=await harness("usageboard",{defaults:true}),v=JSON.stringify(h.panels.monitor.render(h.view,{sessionId:"s",width:420}))
 for(const t of ["額度","Token 趨勢","模型使用占比","系統資源"])assert.ok(v.includes('"card-'+{額度:"quota","Token 趨勢":"tokens",模型使用占比:"models",系統資源:"system"}[t]+'"'),t)
 for(const id of ["status","speed","context","services"])assert.ok(!v.includes('"card-'+id+'"'),id)
})

test("監控：開關一直都在，沒有對話時在內容區右上角，對話中在標題列",async()=>{
 const h=await harness("usageboard",{defaults:true}),base=h.intervals.length
 const side=()=>h.slots["home-monitor"].render(h.view,{width:1900,height:1100})
 const corner=()=>h.slots["home-switch"].render(h.view,{width:1900,height:1100}),head=()=>h.slots["chat-switch"].render(h.view,{sessionId:"s"}).props
 assert.equal(h.slots["home-switch"].at,"window.overlay");assert.equal(h.slots["chat-switch"].at,"session.header")
 // 一開始對話還沒載入完，標題列的按鈕也要在。
 assert.equal(h.routed,null);assert.equal(head().pressed,false);assert.equal(corner(),null);assert.equal(side(),null)
 h.kind="draft";h.appRoute.Fire({kind:"draft"})
 assert.ok(corner().props.pin);assert.equal(side(),null);assert.equal(h.intervals.length,base)
 all(corner(),n=>n.kind==="button"&&n.props.key==="home-switch")[0].props.onPress();assert.equal(h.intervals.length,base+1);await h.settle()
 assert.equal(h.intervals.length,base+1,"首頁開著時持續更新")
 assert.equal(corner(),null,"面板開著時由面板右上角同一顆關閉")
 assert.equal(side().props.w,420);assert.ok(all(side(),n=>n.props.key==="card-quota").length)
 all(side(),n=>n.props.key==="home-wide")[0].props.onPress();assert.equal(side().props.w,860);assert.ok(all(side(),n=>/^row-/.test(n.props.key||"")).length)
 assert.equal(h.panelsOpened.length,0)
 h.kind="session";h.appRoute.Fire({kind:"session"});assert.equal(side(),null);assert.equal(corner(),null);assert.equal(h.intervals.length,base)
 h.stores.monitorClosed=["s"];route(h,session("s"));head().onPress()
 assert.equal(h.panelsOpened.length,1);assert.equal(head().pressed,true);assert.deepEqual(plain(h.stores.monitorClosed),[])
 head().onPress();assert.equal(head().pressed,false);assert.equal(h.intervals.length,base)
 h.kind="home";h.appRoute.Fire({kind:"home"});assert.ok(side());all(side(),n=>n.props.key==="home-close")[0].props.onPress()
 assert.equal(side(),null);assert.ok(corner());assert.equal(h.intervals.length,base)
 h.commands.monitor.run();assert.ok(side(),"左下角的開啟監控在首頁也有效")
})

test("Token 一律用萬與億；Copilot 各處都是同一個剩餘值",async()=>{
 const src=readFileSync(join(root,"usageboard","init.ts"),"utf8"),compact=new Function("return "+src.match(/const compact=(.*)/)[1].replace("n:number","n"))()
 for(const [n,want] of [[0,"0"],[9999,"9999"],[10000,"1 萬"],[12900768,"1290.1 萬"],[99994999,"9999.5 萬"],[99999999,"1 億"],[268020000,"2.7 億"]])assert.equal(compact(n),want)
 assert.doesNotMatch(src,/聊天已用|本月已用|copilotUsed|\bkilo\(/)
})

test("有登入才顯示：Claude、GPT、Copilot、API；暫時失敗不會消失",async()=>{
 const foot=h=>text(h.slots.account.render(h.view,{})),q=login=>({value:["85% / 10%","— / —"],ttl:[[7200,259200],[0,0]],login,checked:"x"})
 const one=await harness("usageboard",{quota:q([true,false]),accounts:[]})
 assert.match(foot(one),/Claude/);assert.doesNotMatch(foot(one),/GPT|Copilot/);assert.doesNotMatch(text(popover(one)),/GPT|Copilot/)
 open(one);await tick(one);assert.match(cardText(one,"quota"),/Claude/);assert.doesNotMatch(cardText(one,"quota"),/GPT/);assert.equal(card(one,"api"),undefined)
 const none=await harness("usageboard",{quota:q([false,false]),accounts:[]})
 assert.doesNotMatch(foot(none),/Claude|GPT|Copilot|5 小時/);assert.match(foot(none),/全部 Token/)
 open(none);await tick(none);assert.equal(card(none,"quota"),undefined)
 const down=await harness("usageboard",{quotaFails:true,accounts:[],stores:{signedIn:{Claude:true,GPT:false}}})
 assert.match(foot(down),/Claude[\s\S]*未取得/);assert.doesNotMatch(foot(down),/GPT/)
})
test("metrics.py：登入判斷（假指令，不連網）",()=>{
 const script=`
import importlib.util,sys,types
s=importlib.util.spec_from_file_location("m",sys.argv[1]);m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
no=[("—",0),("—",0)];m.claude_exe=m.codex_exe=lambda:"x"
def run(out,err=b""):m.subprocess.run=lambda *a,**k:types.SimpleNamespace(stdout=out,stderr=err)
r=[m.signed_in("GPT",[("5%",1),("—",0)])]
run(b'{"loggedIn":false}');r.append(m.signed_in("Claude",no))
run(b'{"loggedIn":true}');r.append(m.signed_in("Claude",no))
run(b"",b"Not logged in");r.append(m.signed_in("GPT",no))
run(b"Logged in using ChatGPT");r.append(m.signed_in("GPT",no))
run(b"Logged in using an API key");r.append(m.signed_in("GPT",no))
run(b"garbage");r.append(m.signed_in("Claude",no))
def gone():raise FileNotFoundError
m.codex_exe=gone;r.append(m.signed_in("GPT",no))
print("".join("01"[x] for x in r))`
 assert.equal(execFileSync("python",["-I","-B","-c",script,join(root,"usageboard","metrics.py")],{encoding:"utf8"}).trim(),"10101010")
})
