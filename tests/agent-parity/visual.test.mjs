import test from "node:test"
import assert from "node:assert/strict"
import {readFileSync} from "node:fs"
import {stripTypeScriptTypes} from "node:module"
import {compile,parseFigure,parseChart,cleanSvg,rangeY,ticks,show,json} from "../../plugins/agent-parity/gui/figure.ts"
import * as figure from "../../plugins/agent-parity/gui/figure.ts"
import {VISUAL_PROMPT} from "../../plugins/agent-parity/server/visual.js"

const body=file=>stripTypeScriptTypes(readFileSync(new URL(file,import.meta.url),"utf8")).replace(/^import .*$/gm,"").replace(/^export /gm,"")
const PNG="iVBORw0KGgoAAAA="
const png=new Function("ticks","show",body("../../plugins/agent-parity/gui/png.ts")+"\nreturn {figureSheet,chartSheet,sheetJob,pageJob,isPng,CLIP}")(ticks,show)
function harness(noEngine=false){
 const h={noEngine,made:[],closed:[],pages:[],delayed:[],copied:[],svgs:[],released:[],redraws:0}
 const ui=new Proxy({},{get:(_,kind)=>(a,b)=>typeof a==="string"?{kind,text:a,props:b||{}}:{kind,props:a||{},children:b}})
 const skin=new Function("ui",body("../../shared/skin.ts")+"\nreturn {frame,look}")(ui)
 const services={Images:{FromSvg:s=>{h.svgs.push(s);return h.refuse?null:"i"+h.svgs.length},State:()=>({status:h.status||"loaded"}),Release:i=>h.released.push(i)},
  System:{CopyText:t=>h.copied.push(t)},Toast:{Success:t=>h.toast=t,Error:(a,b)=>h.toast=a+b},Process:{RunAsync:async o=>{h.ran=o;return {ok:true}}},Layout:{Narrow:()=>false},Sessions:{Routed:()=>({id:h.at||"s",directory:"/p"}),Changed:{Connect:f=>h.move=f}},App:{RouteChanged:{Connect(){}}},Theme:{Changed:{Connect(){}}},
  Timeline:{ActiveMessageChanged:{Connect:f=>h.scrolled=f}},
  Embeds:{Message:{Connect:f=>h.message=f},Changed:{Connect:f=>h.changed=f},Available:()=>!h.noEngine,CreateAsync:async o=>{h.made.push(o);return "e"+h.made.length},State:()=>({status:"ready",loading:false}),Close:i=>h.closed.push(i),CaptureAsync:async()=>"shot",EvalAsync:async(id,code)=>{if(code.includes("__png=")){h.job=code;return 1}if(code.includes(".length"))return (h.png??PNG).length;if(code.includes("__png.slice")){const [a,b]=code.match(/\d+/g).map(Number);return (h.png??PNG).slice(a,b)}if(code.endsWith("===1"))return !(h.blank||[]).includes(id);if(code.includes("zoom=")){h.zoom=code;return 1}return JSON.stringify(h.zoom?[h.shown()*1.25,250]:[h.shown()*1.25,200])}}}
 new Function("ui","frame","look","task",...Object.keys(figure),...Object.keys(png),body("../../plugins/agent-parity/gui/visual.ts")+"\nreturn registerVisual")(ui,skin.frame,skin.look,{delay:(_,f)=>h.delayed.push(f),defer:f=>f(),spawn:f=>f()},...Object.values(figure),...Object.values(png))(
  {GetService:n=>{if(!services[n])throw Error(n);return services[n]},AddCodeBlockAction:a=>h.action=a,AddCodeBlock:s=>{h.spec=s;return {Refresh(){h.redraws++}}}},async(a,b,c)=>{h.pages.push(c)})
 h.run=async()=>{for(let i=0;i<60;i++){await new Promise(r=>setImmediate(r));for(const f of h.delayed.splice(0))f()}}
 h.shown=()=>{for(const [l,c] of h.drawn||[]){const e=all(h.spec.render({Handler:f=>f},{language:l,code:c,sessionId:"s",streaming:false}),n=>n.kind==="embed")[0];if(e)return e.props.h}return 360}
 h.draw=(language,code,streaming=false)=>h.spec.render({Handler:f=>f},{language,code:typeof code==="string"?code:JSON.stringify(code),sessionId:"s",streaming})
 return h
}
const all=(n,t,out=[])=>{if(Array.isArray(n))n.forEach(x=>all(x,t,out));else if(n&&typeof n==="object"){if(t(n))out.push(n);all(n.children,t,out)}return out}
const text=n=>all(n,x=>x.text!==undefined||x.props.source).map(x=>x.text??x.props.source).join("|")
const one=(n,t)=>{const f=all(n,t);assert.equal(f.length,1);return f[0].props}
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-9,a+" ≠ "+b)

test("運算式",()=>{
 const run=(s,v={})=>compile(s,Object.keys(v))(v)
 near(run("2x^2-3x+1",{x:3}),10);near(run("-x^2",{x:3}),-9);near(run("2^-1"),.5);near(run("2^3^2"),512);near(run("3(x+1)(x-1)",{x:2}),9)
 near(run("sin(pi/2)+max(1,2,3)"),4);near(run("x^(1/3)",{x:-8}),-2);near(run("1/2x",{x:4}),2);near(run("a*b",{a:2,b:3}),6);near(run("x**2",{x:3}),9)
 for(const bad of ["","2+","(1","constructor","alert(1)","a;b","x=>x","__proto__","("+"(".repeat(200)])assert.throws(()=>run(bad,{x:1}),undefined,bad)
})
test("座標範圍、刻度與數字",()=>{
 assert.deepEqual(ticks(-5,5,5),[-4,-2,0,2,4]);assert.equal(show(1/3),"0.333");assert.equal(show(NaN),"無定義");assert.equal(show(1e-17),"0")
 const [low,high]=rangeY(parseFigure('{"x":[-5,5],"curves":[{"expr":"1/x"}]}'),{});assert.ok(low>-20&&high<20)
})
test("LaTeX 反斜線補回、結尾逗號容錯",()=>{
 assert.equal(json('{"a":"$\\frac{1}{2}\\times\\alpha$",}').a,"$\\frac{1}{2}\\times\\alpha$")
 assert.equal(json('{"a":"$\\\\frac12$"}').a,"$\\frac12$")
})
const parabola={title:"拋物線",x:[-5,5],params:[{name:"a",min:-3,max:3,step:.1,value:1}],curves:[{expr:"a*x^2",label:"y=ax²"}],points:[{x:0,y:"a",label:"P",step:2}],values:[{label:"a²",expr:"a^2"}],steps:[{text:"先看 $a=1$"},{text:"再看 $a=2$",set:{a:2}}]}
test("互動圖：滑桿、逐步、滑過讀數、重設",()=>{
 const h=harness();let t=h.draw("figure",parabola)
 assert.match(text(t),/拋物線/);assert.match(text(t),/步驟 1／2/);assert.match(text(t),/先看/)
 const points=()=>all(h.draw("figure",parabola),n=>n.kind==="canvas")[0].props.shapes.filter(s=>s.kind==="circle").length
 assert.equal(points(),0,"第 2 步的點還沒出現")
 one(t,n=>n.kind==="slider").onChange({numberValue:3});assert.match(text(h.draw("figure",parabola)),/a = 3/);assert.match(text(h.draw("figure",parabola)),/a²\|9/)
 one(h.draw("figure",parabola),n=>n.text===undefined&&n.kind==="button"&&n.props.text==="下一步").onPress()
 t=h.draw("figure",parabola);assert.match(text(t),/a = 2/);assert.match(text(t),/再看/);assert.equal(points(),1)
 one(t,n=>n.kind==="canvas").onPointerMove({nx:.8});assert.match(text(h.draw("figure",parabola)),/x = 3　y=ax² = 18/)
 one(t,n=>n.kind==="canvas").onHover({entered:false});assert.match(text(h.draw("figure",parabola)),/滑過圖面/)
 one(t,n=>n.props.label==="重設").onPress();assert.match(text(h.draw("figure",parabola)),/a = 1[\s\S]*步驟 1／2/)
})
test("播放會自己停，並回到原值",()=>{
 const h=harness();one(h.draw("figure",parabola),n=>n.props.key==="play:a").onPress()
 let n=0;while(h.delayed.length&&n<500){h.delayed.shift()();n++}
 assert.ok(n>50&&n<200);assert.match(text(h.draw("figure",parabola)),/a = 1\|/)
})
test("幾何圖與斷點；畫布座標都是有限值",()=>{
 const h=harness(),t=h.draw("figure",{equal:true,axes:false,x:[-2,2],params:[{name:"r",min:0,max:2,value:1}],circles:[{center:[0,0],r:"r",fill:true}],polygons:[{points:[[0,0],["r",0],[0,1]]}],lines:[{from:[0,0],to:["r",1],arrow:true}],curves:[{expr:"1/x"},{expr:"sqrt(x)"}]})
 const shapes=one(t,n=>n.kind==="canvas").shapes
 assert.ok(shapes.filter(s=>s.kind==="polyline").length>=5,"1/x 分成兩段")
 assert.doesNotMatch(JSON.stringify(shapes),/null/)
})
test("統計圖：開關數列、長條切換、滑過讀數",()=>{
 const h=harness(),c={title:"營收",labels:["一月","二月"],unit:"萬",series:[{name:"甲",values:[1,2]},{name:"乙",values:[3,4]}]}
 let t=h.draw("chart",c);assert.equal(one(t,n=>n.kind==="chart").series.length,2)
 one(t,n=>n.kind==="chart").onHover({index:1});assert.match(text(h.draw("chart",c)),/二月　甲 2萬　乙 4萬/)
 one(t,n=>n.props.key==="k0").onPress();assert.deepEqual(one(h.draw("chart",c),n=>n.kind==="chart").series.map(s=>s.name),["乙"])
 one(t,n=>n.props.key==="k1").onPress();assert.equal(one(h.draw("chart",c),n=>n.kind==="chart").series.length,1,"至少留一條")
 const b={...c,type:"bar"};one(h.draw("chart",b),n=>n.props.key==="k1").onPress();assert.equal(one(h.draw("chart",b),n=>n.kind==="chart").series[0].name,"乙")
})
test("SVG：清掉腳本與外部連結、跟著主題變色、可看原始碼",()=>{
 const h=harness(),svg='<svg viewBox="0 0 100 50" onload="x()"><script>alert(1)</script><image href="file:///c:/a.png"/><image href="https://a.b/c.png"/><use href="#a"/><path style="fill:url(https://x)" stroke="currentColor" d="M0 0L9 9"/></svg>'
 const t=h.draw("svg",svg),out=h.svgs[0]
 assert.doesNotMatch(out,/script|onload|file:|https:\/\/|currentColor/);assert.match(out,/href="#a"/);assert.match(out,/xmlns="http:\/\/www.w3.org\/2000\/svg"/)
 assert.equal(all(t,n=>n.kind==="image").length,1);h.draw("svg",svg);assert.equal(h.svgs.length,1,"同一張圖只解析一次")
 one(t,n=>n.props.label==="看原始碼").onPress();assert.equal(one(h.draw("svg",svg),n=>n.kind==="code").content,svg)
 assert.equal(cleanSvg('<!DOCTYPE svg [<!ENTITY a "b">]><svg viewBox="0 0 1 1"></svg>',"#fff"),null);assert.equal(cleanSvg("<svg></svg>","#fff"),null)
})
test("半成品先顯示提示；壞掉的內容退回原始碼",()=>{
 const h=harness()
 for(const [l,c] of [["svg","<svg viewBox='0 0 1 1'><path"],["figure",'{"curves":['],["chart",'{"series"']]){assert.match(text(h.draw(l,c,true)),/正在畫圖/);assert.equal(h.draw(l,c),null)}
 h.refuse=true;assert.equal(h.draw("svg",'<svg viewBox="0 0 9 9"></svg>'),null)
})
test("給模型的範例本身畫得出來",()=>{
 const from=k=>VISUAL_PROMPT.slice(VISUAL_PROMPT.indexOf(k)),pick=k=>k==='{"type"'?from(k).split("\n")[0]:from(k).split("\n  只寫")[0]
 assert.equal(parseChart(pick('{"type"').replace("line 或 bar","line")).series.length,1)
 const f=parseFigure(pick('{"title":"","x"'));assert.equal(f.items.length,5);assert.equal(f.steps.length,1)
 assert.ok(VISUAL_PROMPT.length<1800,String(VISUAL_PROMPT.length))
})

const has=(t,kind)=>all(t,n=>n.kind===kind).length
test("含中文的 SVG 由瀏覽器引擎畫成靜態圖後關閉；純英文不動用",async()=>{
 const h=harness(),svg='<svg viewBox="0 0 100 50"><rect width="100" height="50" fill="#111"/><text x="5" y="20">中文</text></svg>'
 h.draw("svg",svg);await h.run()
 const t=h.draw("svg",svg);assert.equal(h.made.length,1);assert.match(h.made[0].html,/default-src 'none'/);assert.deepEqual(h.closed,["e1"])
 assert.equal(all(t,n=>n.kind==="image")[0].props.image,"shot");assert.ok(!all(t,n=>n.props.fill==="#FFFFFF").length,"有自己的底色就不墊白底")
 h.draw("svg",'<svg viewBox="0 0 9 9"><text>abc</text></svg>');await h.run();assert.equal(h.made.length,1)
})
test("沒有瀏覽器引擎時 SVG 仍畫得出來",()=>{const h=harness(true);assert.equal(has(h.draw("svg",'<svg viewBox="0 0 9 9"><text>中</text></svg>'),"image"),1)})
test("互動網頁：自動執行、依內容調高、重開、離開對話就停",async()=>{
 const h=harness(),code='<button onclick="1">下一步</button>'
 assert.equal(has(h.draw("html-live",code,true),"embed"),0);assert.equal(h.made.length,0,"輸出中不執行")
 h.drawn=[["html-live",code]];h.draw("html-live",code);await h.run();let t=h.draw("html-live",code)
 const e=one(t,n=>n.kind==="embed");assert.equal(e.embed,"e1");assert.match(h.zoom,/zoom=1\.25;/,"補上 125% 螢幕縮放");assert.equal(e.h,201);assert.match(h.made[0].html,/--accent:/)
 one(t,n=>n.props.label==="在瀏覽器開啟").onPress();assert.equal(h.pages.length,1)
 h.at="other";h.move();assert.deepEqual(h.closed,["e1"]);h.at="s"
 h.draw("html-live",code);await h.run();assert.equal(one(h.draw("html-live",code),n=>n.kind==="embed").embed,"e2")
})
test("同時最多四個網頁在跑，最久沒看到的先停並保留畫面，可再執行",async()=>{
 const h=harness();for(const n of [1,2,3,4,5]){h.draw("html-live","<p>"+n+"</p>");await h.run()}
 assert.deepEqual(h.closed,["e1"]);const t=h.draw("html-live","<p>1</p>");assert.equal(all(t,n=>n.kind==="image")[0].props.image,"shot");assert.equal(h.made.length,5)
 all(t,n=>n.props.key==="run")[0].props.onPress();await h.run();assert.equal(has(h.draw("html-live","<p>1</p>"),"embed"),1)
})
test("一般 html 程式碼維持原樣，按了才執行",async()=>{
 const h=harness();assert.equal(h.draw("html","<p>x</p>"),null)
 h.action.run({language:"html",code:"<p>x</p>",sessionId:"s"});h.draw("html","<p>x</p>");await h.run();assert.equal(has(h.draw("html","<p>x</p>"),"embed"),1)
})

test("網頁回報內容變高就跟著長高，只長不縮，亂傳的內容不理",async()=>{
 const h=harness(),code="<p>x</p>",tall=()=>one(h.draw("html-live",code),n=>n.kind==="embed").h
 h.drawn=[["html-live",code]];h.draw("html-live",code);await h.run();assert.equal(tall(),201)
 h.message("e1",{size:"[200,400]"});assert.equal(tall(),403)
 for(const bad of [{size:"[200,100]"},{size:"x"},null,{size:"[0,9]"},{size:"[1,null]"}])h.message("e1",bad)
 h.message("e9",{size:"[200,900]"});assert.equal(tall(),403)
 h.message("e1",{size:"[1,99999]"});assert.equal(tall(),720)
})
test("互動圖貼近圖形範圍並跟著寬度縮放；滑桿不重複名稱",()=>{
 const h=harness(),t=h.draw("figure",{equal:true,axes:false,x:[-50,50],params:[{name:"h",min:1,max:3,value:3}],lines:[{from:[0,0],to:[4,0]},{from:[4,0],to:[4,"h"]}]})
 const plot=all(t,n=>n.props.key==="plot")[0].props;assert.equal(plot.w,"full");assert.ok(plot.aspect>1)
 const xs=one(t,n=>n.kind==="canvas").shapes.filter(s=>s.kind==="line").flatMap(s=>[s.from[0],s.to[0]])
 assert.ok(Math.max(...xs)-Math.min(...xs)>672*.5,"圖形要佔滿一半以上寬度")
 assert.equal(all(t,n=>n.kind==="slider")[0].props.label,undefined);assert.equal(all(t,n=>n.props.label==="播放 h").length,1)
})

test("網頁內容被引擎清空時自動重新載入，連續發生就停下",async()=>{
 const h=harness(),code="<p>y</p>",id=()=>all(h.draw("html-live",code),n=>n.kind==="embed")[0]?.props.embed
 h.drawn=[["html-live",code]];h.draw("html-live",code);await h.run();assert.equal(id(),"e1")
 h.changed("e1");await h.run();assert.equal(id(),"e1","內容還在就不動")
 for(const n of [1,2,3]){h.blank=["e"+n];h.scrolled();await h.run();assert.equal(id(),"e"+(n+1))}
 h.blank=["e4"];h.changed("e4");await h.run();assert.equal(id(),undefined);assert.equal(all(h.draw("html-live",code),n=>n.props.key==="run").length,1)
})

test("四種圖卡都能複製 PNG；看原始碼時才複製原始碼",async()=>{
 const button=(t,label)=>all(t,n=>n.props.label===label)[0]?.props
 for(const [language,code] of [["svg",'<svg viewBox="0 0 10 10"><rect width="5" height="5"/></svg>'],["figure",parabola],["chart",{type:"bar",title:"量",labels:["甲"],series:[{name:"a<b",values:[1]}]}],["html-live","<p>z</p>"]]){
  const h=harness();h.drawn=[[language,code]];h.draw(language,code);await h.run()
  button(h.draw(language,code),"複製 PNG").onPress();await h.run()
  assert.equal(h.toast,"已複製 PNG 圖片",language);assert.equal(h.ran.stdin,PNG);assert.equal(h.ran.program,"powershell.exe");new Function(h.job)
  if(language!=="html-live"){assert.equal(h.closed.length,1);assert.equal(all(h.draw(language,code),n=>n.props.key==="helper").length,0)}else assert.equal(h.closed.length,0)
  if(language==="chart")assert.match(h.job,/a&lt;b/)
  button(h.draw(language,code),"看原始碼").onPress();assert.equal(button(h.draw(language,code),"複製 PNG"),undefined);button(h.draw(language,code),"複製原始碼").onPress();assert.equal(h.copied.length,1)
 }
 const h=harness();h.png="!SecurityError: tainted";h.draw("chart",{type:"bar",labels:["甲"],series:[{name:"a",values:[1]}]})
 button(h.draw("chart",{type:"bar",labels:["甲"],series:[{name:"a",values:[1]}]}),"複製 PNG").onPress();await h.run();assert.match(h.toast,/外部圖片/);assert.equal(h.ran,undefined)
})
