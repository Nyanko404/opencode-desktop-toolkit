// 產生 docs/images 的示意圖：載入真正的外掛畫面程式，配上假資料，再用無頭瀏覽器截圖。
// 用法：node tools/preview/build.mjs [圖名…]。不連線、不讀使用者的任何資料。
import {readFileSync,writeFileSync,mkdtempSync,rmSync,mkdirSync,existsSync} from "node:fs"
import {execFileSync} from "node:child_process"
import {createRequire} from "node:module"
import {stripTypeScriptTypes} from "node:module"
import {tmpdir} from "node:os"
import {join} from "node:path"
import {fileURLToPath,pathToFileURL} from "node:url"
import vm from "node:vm"
import {html,unknown,esc_ as esc,symbol} from "./html.mjs"

const root=fileURLToPath(new URL("../../",import.meta.url)),out=join(root,"docs","images"),work=mkdtempSync(join(tmpdir(),"toolkit-preview-"))
mkdirSync(out,{recursive:true})
const only=process.argv.slice(2),pages=[]
const cleanup=[]
/** 借用測試裡的假桌面 API：把測試檔複製一份，測試本身不執行，只取出需要的函式。 */
async function borrow(file,names){
 const path=join(root,"tests",file),copy=path.replace(/[^\\/]+$/,x=>".preview-"+x)
 const code=readFileSync(path,"utf8").replace(/^import test(,\{after\})? from "node:test"/m,(_,a)=>"const test=()=>{}"+(a?",after=()=>{}":""))
 writeFileSync(copy,code+"\nexport {"+names+"}\n")
 try{return await import(pathToFileURL(copy).href)}finally{rmSync(copy,{force:true})}
}
const shot=(name,width,body,{pad=24,bg="#1A1A1A"}={})=>pages.push({name,width,body:`<div style="padding:${pad}px;background:${bg}">${body}</div>`})
const card=(body,style="")=>`<div style="border:1px solid #3C3C3C;border-radius:12px;background:#1F1F1F;overflow:hidden;${style}">${body}</div>`
const titled=(icon,title,body,style)=>card(`<div style="display:flex;gap:8px;align-items:center;padding:10px 14px;border-bottom:1px solid #3C3C3C;font-size:13px;font-weight:600">${symbol(icon,15)}${title}</div>${body}`,style)
/** 原生的選擇視窗（外掛只給標題與選項）。 */
const picker=(spec,limit=9)=>card(`<div style="padding:16px 18px"><div style="font-weight:600;font-size:16px;margin-bottom:6px">${esc(spec.title)}</div>${spec.body?`<div style="font-size:12px;color:#B8B8B6;margin-bottom:8px">${esc(spec.body)}</div>`:""}
 <div style="border:1px solid #4A4A4A;border-radius:7px;padding:7px 10px;font-size:13px;color:#8E8E8C;margin-bottom:8px">${esc(spec.placeholder||"搜尋")}</div>
 ${spec.options.slice(0,limit).map((o,i)=>`<div style="padding:7px 10px;border-radius:7px;${i?"":"background:#383838"}"><div style="font-size:13px">${esc(o.label)}</div>${o.description?`<div style="font-size:12px;color:#A6A6A4;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(o.description)}</div>`:""}</div>`).join("")}</div>`)

// ── usageboard ──
const G=await borrow("ui/gui.test.mjs","harness,ready,panel,card,open,tick,flush,session,usage,all,view")
const wave=(i,n=7)=>Math.abs(Math.sin(i*1.7)+Math.cos(i*.6))*.5+(i%n<5?.35:0)
const dates=Array.from({length:371},(_,i)=>new Date(Date.UTC(2026,11,24)-(370-i)*864e5).toISOString().slice(0,10))
const daily=dates.map((_,i)=>i<120||i%11===0?0:Math.round(wave(i)*5_200_000))
const weekly=Array.from({length:53},(_,w)=>daily.slice(w*7,w*7+7).reduce((a,b)=>a+b,0))
let sum=0
const total=daily.reduce((a,b)=>a+b,0)
const stats={asOf:"2026-12-24",cacheAll:dates.slice(-30).map((d,i)=>[d,Math.round(180000+wave(i)*260000),Math.round(2_100_000+wave(i+3)*2_400_000),Math.round(60000*wave(i)),12]),
 outDays:dates.slice(-30).map((d,i)=>[d,Math.round(22000+wave(i)*36000),Math.round(9000*wave(i+2))]),
 models:[["anthropic / claude-sonnet",total*.52],["openai / gpt-5",total*.27],["copilot / gpt-5-mini",total*.14],["groq / llama",total*.07]],
 total,peak:Math.max(...daily),completedTurns:128,durationMs:128*74000,duration:74,best:19,run:12,month:daily.slice(-30).reduce((a,b)=>a+b,0),year:total,dates,series:[daily,weekly,daily.map(v=>sum+=v)],
 apiTotal:total*.07,other:total*.93,byAccount:{c1:4_200_000},api:[["groq",{count:36,reported:0,total:total*.07}]]}
const insight={steps30:640,hour:15,hours:Array.from({length:24},(_,i)=>i<8||i>22?0:Math.round(wave(i)*620000)),today:{total:4_860_000,before:3_920_000,asked:14,steps:63,output:41800,calls:118,failed:3,sessions:4,turn:412000},
 tools:[["read",412,3,180],["bash",236,14,4200],["edit",198,6,240],["grep",121,0,310],["webfetch",34,2,1900]],pace:[["anthropic / claude-sonnet",68.4,212],["openai / gpt-5",54.1,96],["groq / llama",186.2,31]]}
const quota={value:["72% / 58%","84% / 46%"],ttl:[[7200,259200],[11400,388800]],checked:"Claude 15:20:01  ·  GPT 15:20:01",login:[true,true]}
const accounts=[{label:"c1",name:"示範帳號",active:true,used:"31%",amount:"62 / 200",reset:"2027-01-01"}]
async function board(){
 const h=await G.ready({stats,quota,accounts}),a=G.session("a",{title:"重構登入流程"})
 h.insight=insight
 h.sessions=[a,G.session("b",{title:"補上單元測試",status:"waiting-permission"})];h.routed=a
 const full={mmd:false,cpu:[100,1000],mem:[14.2*2**30,32*2**30],gpu:[37,5120,12288]}
 h.sample=m=>m==="full"?full:{mmd:false}
 h.reply=path=>path.includes("/context/")?G.usage(86400,{baseline:21400,chat:65000},200000):path==="/api/mcp"?{ok:true,json:{data:["github","context7","notion"].map(name=>({name,status:{status:"connected"}}))}}
  :path==="/api/integration"?{ok:true,json:{data:["Anthropic","OpenAI"].map((name,i)=>({id:"p"+i,name,connections:[{type:"credential",label:"x"}]}))}}:{ok:false,status:404}
 G.open(h);h.changed.Fire(a);await G.tick(h);await G.tick(h)
 h.calm=html(G.card(h,"context",{width:380}))
 a.busy=true;a.status="busy";h.changed.Fire(a);await G.tick(h)
 let cpu=100
 for(let i=0;i<14;i++){
  const at=cpu+=20+Math.round(30*wave(i)),n=i
  h.sample=()=>({...full,cpu:[at,1000+(n+1)*100],gpu:[25+Math.round(30*wave(n)),5120+n*30,12288]})
  h.events["session.text.delta"].Fire({data:{sessionID:"a",delta:"字".repeat(40+Math.round(60*wave(i)))}});await G.tick(h)
 }
 return h
}
const B=await board()
const account=html(B.slots.account.render(G.view(true,false),{}))
const monitor=ids=>ids.map(id=>id==="context"?B.calm:html(G.card(B,id,{width:380}))).join("")
shot("usageboard-sidebar",500,card(account,"width:300px;margin:auto"))
shot("usageboard-monitor",860,`<div style="display:grid;grid-template-columns:1fr 1fr;gap:14px;align-items:start"><div style="display:grid;gap:12px">${monitor(["status","speed","context","tools","models"])}</div><div style="display:grid;gap:12px">${monitor(["quota","copilot","tokens","system","services"])}</div></div>`)

// ── agent-parity ──
const P=await borrow("agent-parity/gui.test.mjs","harness,opened,panel,press,field,chat,user,reply,shell,footer,repository,git,WORK,temp,comment")
cleanup.push(P.temp)
{
 const dir=P.repository("demo"),h=await P.harness()
 P.git(dir,"checkout","-qb","feature/login")
 for(const [f,t] of [["login.ts","export function login(){\n  return true\n}\n"],["README.md","# 示範專案\n"]])writeFileSync(join(dir,f),t)
 P.git(dir,"add","login.ts");writeFileSync(join(dir,"base.txt"),"one\ntwo\n")
 await P.opened(h,dir)
 P.field(h.render(),"提交訊息").SetText("新增登入流程")
 shot("agent-parity-git",500,titled("branch","Git",html(h.render())))
}
const edit=(file,additions,deletions)=>({type:"tool",name:"edit",state:{status:"completed",input:{path:join(P.WORK,file)},content:[],metadata:{files:[{file,additions,deletions,status:"modified"}]}}})
{
 const h=await P.harness(),plan="## 登入流程重構\n\n1. 把驗證邏輯移到 auth.ts\n   - 保留舊的函式名稱\n2. 補上逾時處理\n3. 新增單元測試\n\n完成後回報測試結果。"
 P.chat(h,"p",[P.user("u0"),P.reply("a0","plan",plan)])
 await P.panel(h,"plan");await P.comment(h,"step:2","逾時請設成 10 秒，並顯示重試按鈕。","步驟 2 的留言")
 shot("agent-parity-plan",500,titled("checklist","計畫",html(h.render("plan"))))
 P.chat(h,"r",[P.user("u1","改"),P.reply("a1","build",[edit("src/auth.ts",48,12),edit("src/login.ts",9,31),edit("tests/auth.test.ts",64,0),P.shell("npm test",0,"42 passed"),P.shell("npx tsc --noEmit",0,"")],{snapshot:{files:["src/auth.ts","src/login.ts","tests/auth.test.ts"]}})],"build")
 const row=await P.footer(h,"result-row","r","a1")
 shot("agent-parity-result",500,titled("circle-check","成果",html(await P.panel(h,"result"))))
 shot("agent-parity-row",640,html(row))
}
const V=await borrow("agent-parity/visual.test.mjs","harness")
const figure={title:"拋物線 y = ax² + b",x:[-4,4],y:[-3,9],params:[{name:"a",min:-2,max:2,step:.1,value:1},{name:"b",min:-3,max:3,step:.5,value:-1}],curves:[{expr:"a*x^2+b",label:"y=ax²+b",color:"orange"}],points:[{x:0,y:"b",label:"頂點"}],values:[{label:"頂點高度",expr:"b"}],steps:[{text:"先看 $a=1$：開口向上，頂點在 $(0,b)$。"},{text:"把 $a$ 改成負的，開口就朝下。",set:{a:-1}}]}
const bars={type:"bar",title:"各月執行次數",labels:["一月","二月","三月","四月","五月","六月"],unit:"次",series:[{name:"建置",values:[32,41,38,52,60,57]},{name:"測試",values:[58,66,71,90,104,112]}]}
const v=V.harness(),drawn=html(v.draw("figure",figure))
shot("agent-parity-figure",620,drawn)
shot("agent-parity-chart",620,html(V.harness().draw("chart",bars)))

// ── handy-tools ──
const H=await import(pathToFileURL(join(root,"tests/handy-tools/harness.mjs")).href)
{
 const h=H.uiHarness()
 shot("handy-tools-panel",500,titled("sliders","實用工具",html(h.render())))
}
const talks=["幫我看登入流程哪裡可以簡化","逾時要怎麼處理比較好？","把驗證邏輯移到 auth.ts","補上單元測試","測試為什麼失敗？","整理這次的變更摘要"]
const rail=(()=>{
 const h=H.uiHarness();h.canJump=true
 const turn=(role,messageId,text)=>({id:messageId,messageId,role,text,timestamp:0,steps:0,completed:true})
 h.turns=talks.flatMap((t,i)=>[turn("user","u"+i,t),turn("assistant","a"+i,"可以。重點是把等待時間集中在一個地方管理，失敗時顯示原因和重試按鈕。")])
 h.services.Sessions.RoutedChanged.Fire()
 H.all(h.rail(1200,460),n=>n.props.key==="tick:u1"||String(n.props.key).startsWith("tick:"))[1].props.onHover({entered:true})
 return html(h.rail(1200,460))
})()
shot("handy-tools-rail",620,card(`<div style="position:relative;height:230px;overflow:hidden"><div style="position:absolute;left:-240px;top:-115px;width:1200px;height:460px">${rail}</div></div>`))

// ── project-tools ──
const T=await borrow("project-tools/gui.test.mjs","harness")
{
 const t={after:f=>cleanup.push(f)}
 const show=h=>html(h.panel.render({Handler:f=>f},{sessionId:"ses",directory:h.f.root}))
 const h=T.harness(t);shot("project-tools-home",500,titled("dot-grid","專案工具",show(h)))
 const s=T.harness(t)
 s.f.write("a.txt","");for(const [f,x] of [["src/auth.ts","// TODO 補上逾時處理\nexport const a=1\n// FIXME 重試次數寫死\n"],["src/login.ts","// TODO 移除舊的登入函式\n"],["tests/auth.test.ts","// HACK 暫時略過\n"]])s.f.write(f,x)
 s.press("待辦掃描");s.press("掃描");await s.idle()
 shot("project-tools-todos",500,titled("dot-grid","專案工具",show(s)))
}

// ── workbench ──
{
 const h=await G.harness("workbench",{stores:{}}),s=G.session("a",{title:"重構登入流程",directory:"D:/demo"})
 h.sessions=[s,G.session("b",{title:"補上單元測試",directory:"D:/demo"})];h.routed=s;h.dir="D:/demo"
 const status={github:"connected",context7:"connected",tavily:"connected",notion:"connected",drive:"connected",gmail:"needs_auth",canva:"disabled"}
 h.resource=()=>Object.entries(status).map(([name,status])=>({name,status:{status}}))
 shot("workbench-tools",560,card(html(h.dialogs.tools.render(G.view(true,false),{}))))
 h.commands.actions.run();await G.flush(h)
 shot("workbench-actions",560,picker(h.selects.at(-1),10))
}

// ── main-model ──
const M=await borrow("ui/main-model.test.mjs","boot")
{
 const claude={providerId:"p",modelId:"b",name:"Claude Sonnet",providerName:"Anthropic"},h=await M.boot({choice:{providerId:"p",modelId:"b",variant:"high"},list:[claude,{...claude,modelId:"g",name:"GPT-5",providerName:"OpenAI"}]})
 h.go({kind:"settings",settingsPage:"roles"});h.card();await Promise.all(h.jobs)
 const node=h.card();node.props={...node.props,pin:undefined}
 shot("main-model",node.props.w+48||700,html(node))
}

// ── workbench-open-project、project-sessions ──
const ui=new Proxy({},{get:(_,kind)=>(a,b)=>typeof a==="string"||typeof a==="number"?{kind,text:String(a),props:b||{}}:{kind,props:a||{},children:b}})
{
 const code=stripTypeScriptTypes(readFileSync(join(root,"plugins/workbench-open-project/init.ts"),"utf8")).replace(/^import .*$/gm,"").replace("export default plugin.defineWindow(","setup=(")
 let command,spec
 const S={Workspace:{OpenInApps:()=>["Visual Studio Code","Cursor","Windows Terminal","檔案總管"].map((name,i)=>({id:"a"+i,name}))},Composer:{Directory:()=>"D:/demo"},Dialog:{SelectAsync:async s=>{spec=s}},Toast:{Info(){}}}
 new Function("ctx","task","let setup;"+code+"\nsetup(ctx)")({GetService:n=>S[n],AddCommand:c=>command=c},{spawn:f=>f()})
 command.run();shot("open-project",500,picker(spec))
}
{
 const module={exports:{}},words=JSON.parse(readFileSync(join(root,"plugins/project-sessions/locales/en.json"),"utf8"))
 vm.runInNewContext("(function(module,require){"+readFileSync(join(root,"plugins/project-sessions/view.js"),"utf8")+"\n})",{})(module,()=>ui)
 const I18n={T:(k,v)=>words[k].replace("{{project}}",v?.project),Date:ms=>new Date(ms).toLocaleDateString("en-US",{month:"short",day:"numeric",timeZone:"UTC"})}
 const items=["重構登入流程","補上單元測試","整理部署文件","比較兩種快取做法"].map((title,i)=>({key:"s"+i,id:"s"+i,title,directory:"D:\\demo\\shop",updated:Date.UTC(2026,11,24-i*2)}))
 const tree=module.exports.render(I18n,{view:"sessions",query:"",selected:0,sessionsStatus:"ready",rev:1,project:{name:"shop",subtitle:"D:\\demo\\shop",canCreate:true}},items,{Text:()=>""},{})
 shot("project-sessions",560,card(`<div style="height:440px;display:flex">${html(tree)}</div>`))
}

// ── 首頁總覽：把真正的外掛畫面放進簡化的 OpenCode 視窗 ──
{
 const line=(t,on)=>`<div style="padding:7px 10px;border-radius:7px;font-size:13px;${on?"background:#383838":"color:#B8B8B6"}">${t}</div>`
 const side=`<div style="width:262px;flex:none;background:#161616;border-right:1px solid #333;display:flex;flex-direction:column;justify-content:space-between"><div style="padding:14px 10px"><div style="font-size:12px;color:#8E8E8C;padding:0 10px 8px">示範專案</div>${talks.slice(0,1).concat("補上單元測試","整理部署文件").map((t,i)=>line(i?t:"重構登入流程",!i)).join("")}</div>${account}</div>`
 const chat=`<div style="flex:1;min-width:0;padding:22px 26px;display:flex;flex-direction:column;gap:16px"><div style="align-self:flex-end;background:#2E2E2E;border-radius:12px;padding:10px 14px;font-size:14px">畫出拋物線，讓我自己調參數</div><div style="font-size:14px">可以直接拉下面的滑桿，看開口和頂點怎麼變：</div>${drawn}</div>`
 const right=`<div style="width:400px;flex:none;border-left:1px solid #333;padding:14px;display:grid;gap:12px;align-content:start;background:#1C1C1C"><div style="font-size:13px;font-weight:600;display:flex;gap:8px;align-items:center">${symbol("stats",15)}監控</div>${monitor(["status","speed","quota","system"])}</div>`
 shot("overview",1360,`<div style="display:flex;height:850px;border:1px solid #3C3C3C;border-radius:12px;overflow:hidden;background:#1A1A1A">${side}${chat}${right}</div>`,{pad:16,bg:"#101010"})
}

// ── 截圖 ──
const browser=["C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe","C:/Program Files/Microsoft/Edge/Application/msedge.exe","C:/Program Files/Google/Chrome/Application/chrome.exe","/usr/bin/google-chrome","/usr/bin/chromium"].find(existsSync)
if(!browser)throw Error("找不到 Edge 或 Chrome")
const run=(...args)=>execFileSync(browser,["--headless=new","--disable-gpu","--no-first-run","--hide-scrollbars","--disable-extensions","--user-data-dir="+join(work,"profile"),...args],{encoding:"utf8",stdio:["ignore","pipe","ignore"],windowsHide:true,timeout:60000})
// 暫存資料夾的路徑一律換成示範路徑。
const demo=text=>[P.WORK,P.temp].reduce((t,d)=>[d,d.replace(/\\/g,"/")].reduce((x,y)=>x.split(esc(y)).join("D:/demo"),t),text)
try{
for(const p of pages.filter(p=>!only.length||only.includes(p.name))){
 const page=`<!doctype html><meta charset="utf-8"><style>*{box-sizing:border-box}body{margin:0;width:${p.width}px;background:#1A1A1A;color:#F1F1F0;font-family:"Segoe UI","Microsoft JhengHei",sans-serif}code{background:#333;border-radius:4px;padding:0 4px;font-family:Consolas,monospace}</style><body>${demo(p.body)}<script>document.title=Math.ceil(document.body.getBoundingClientRect().height)</script>`
 if(/[\\/]Users[\\/]|AppData|Temp[\\/]/i.test(page))throw Error(p.name+"：畫面裡有本機路徑，停止產圖 "+page.match(/.{40}(Users[\\/]|AppData|Temp[\\/]).{60}/i)?.[0])
 const file=join(work,p.name+".html");writeFileSync(file,page)
 const url=pathToFileURL(file).href
 const height=+run("--window-size="+p.width+",800","--dump-dom",url).match(/<title>(\d+)/)[1]
 run(`--window-size=${Math.max(500,p.width)},${height}`,"--force-device-scale-factor=2","--screenshot="+join(out,p.name+".png"),url)
 console.log(p.name,p.width+"×"+height)
}
}finally{
if(unknown.size)console.log("沒有對應的樣式：",[...unknown].join("、"))
for(const c of cleanup)try{typeof c==="function"?await c():rmSync(c,{recursive:true,force:true})}catch{}
rmSync(work,{recursive:true,force:true,maxRetries:5,retryDelay:300})
}
