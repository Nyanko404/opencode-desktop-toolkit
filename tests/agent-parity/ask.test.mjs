import test from "node:test"
import assert from "node:assert/strict"
import {readFileSync,mkdtempSync,writeFileSync,rmSync} from "node:fs"
import {tmpdir} from "node:os"
import {join} from "node:path"
import {stripTypeScriptTypes} from "node:module"
import {askMessage,askMethods} from "../../plugins/agent-parity/server/ask.js"

const body=file=>stripTypeScriptTypes(readFileSync(new URL("../../plugins/agent-parity/gui/"+file,import.meta.url),"utf8")).replace(/^import .*$/gm,"").replace(/^export /gm,"")
const signal=()=>{const all=[];return {Connect:f=>all.push(f),Fire:()=>all.forEach(f=>f())}}
const ui=new Proxy({},{get:(_,kind)=>(a,b)=>typeof a==="string"?{kind,text:a,...b}:{kind,...a,children:b}})
const all=(n,t,out=[])=>{if(Array.isArray(n))n.forEach(x=>all(x,t,out));else if(n&&typeof n==="object"){if(t(n))out.push(n);all(n.children,t,out)}return out}
const frame=(p,c)=>({kind:"frame",...p,children:c}),look=()=>({})
const C=(id,comment="改成置中",x={})=>({id,file:"src/night-shift-racing.html",startLine:10,stopLine:10,comment,...x})
function harness(){
 const h={list:[],route:{id:"s1",serverId:"local",directory:"/p"},sent:[],toasts:[],timers:[],removed:[],now:1e6,agent:"build",direct:true,reply:{ok:true}}
 const services={Comments:{List:()=>h.list,Remove:id=>{h.removed.push(id);h.list=h.list.filter(c=>c.id!==id);h.changed.Fire()},Changed:h.changed=signal()},
  Sessions:{Routed:()=>h.route,RoutedChanged:h.routed=signal()},Composer:{Agent:()=>h.agent},Store:{Value:()=>({Get:()=>h.direct,Set:x=>h.direct=x})},
  Toast:{Info:t=>h.toasts.push(t),Success:t=>h.toasts.push(t),Error:(t,d)=>h.toasts.push(t+d)},
  Server:{RpcAsync:async(_,method,input)=>{h.sent.push(input);return {ok:!!h.reply,json:{output:h.reply}}}}}
 const task={delay:(_,f)=>h.timers.push(f),spawn:f=>{h.run=f()}}
 new Function("ui","frame","look","task","Date",body("ask.ts")+"\nreturn registerAsk")(ui,frame,look,task,{now:()=>h.now})({GetService:n=>services[n],AddSlot:s=>{h.slot=s;return {Refresh(){}}}},{})
 h.add=(...c)=>{h.list=[...h.list,...c];h.changed.Fire()}
 h.tick=async(n=1)=>{for(;n--;){for(const f of h.timers.splice(0))f();await h.run}}
 h.card=()=>h.slot.render({Handler:f=>f},{sessionId:h.route?.id})
 h.press=async text=>{all(h.card(),n=>n.text===text)[0].onPress();await h.run}
 h.now+=5000
 return h
}
test("留言後倒數三秒送出，送出後從輸入框拿掉",async()=>{
 const h=harness();h.add(C("a"));assert.match(all(h.card(),n=>n.kind==="text")[0].text,/3 秒後叫 AI 修改 night-shift-racing\.html 第 10 行/)
 await h.tick(2);assert.equal(h.sent.length,0);await h.tick()
 assert.deepEqual(h.sent,[{sessionID:"s1",items:[{file:"src/night-shift-racing.html",startLine:10,stopLine:10,comment:"改成置中"}]}]);assert.deepEqual(h.removed,["a"]);assert.equal(h.card(),null)
 await h.tick(4);assert.equal(h.sent.length,1)
})
test("立即修改只送一次；先留著不送出",async()=>{
 const h=harness();h.add(C("a"));await h.press("立即修改");await h.tick(4);assert.equal(h.sent.length,1)
 h.add(C("b"));await h.press("先留著");await h.tick(4);assert.equal(h.sent.length,1);assert.deepEqual(h.list.map(c=>c.id),["b"])
})
test("倒數中再留言會一起送；刪掉的不送",async()=>{
 const h=harness();h.add(C("a"));await h.tick(2);h.add(C("b","改紅色"));await h.tick(2);assert.equal(h.sent.length,0);await h.tick();assert.deepEqual(h.sent[0].items.map(c=>c.comment),["改成置中","改紅色"])
 h.add(C("c"));h.list=[];h.changed.Fire();await h.tick(4);assert.equal(h.sent.length,1)
})
test("舊留言、還原草稿、切換對話、計畫模式與關閉設定都不會自動送",async()=>{
 const h=harness();h.route={...h.route,id:"s2"};h.list=[C("old")];h.routed.Fire();h.add(C("late"));await h.tick(4)
 h.now+=5000;h.add(C("x"),C("y"));await h.tick(4)
 h.add(C("z"));h.route={...h.route,id:"s3"};h.routed.Fire();await h.tick(4)
 h.now+=5000;h.agent="plan";h.add(C("p"));await h.tick(4);h.agent="build";h.direct=false;h.add(C("q"));await h.tick(4)
 h.route=null;h.routed.Fire();h.add(C("r"));await h.tick(4);assert.equal(h.sent.length,0)
})
test("送出失敗時留言還在",async()=>{for(const reply of [null,{ok:false,reason:"不行。"}]){const h=harness();h.reply=reply;h.add(C("a"));await h.tick(3);assert.deepEqual(h.removed,[]);assert.match(h.toasts[0],/沒有送出/);assert.equal(h.card(),null)}})

test("伺服器端附上目前內容；隱藏檔與專案外不讀；忙碌時排隊",async()=>{
 const root=mkdtempSync(join(tmpdir(),"ask-"))
 try{
  writeFileSync(join(root,"a.css"),"one\ntwo `x`\nthree\n");writeFileSync(join(root,".env"),"KEY=1")
  const text=await askMessage(root,[{file:"a.css",startLine:2,stopLine:3,comment:"改藍"},{file:".env",startLine:1,stopLine:1,comment:"b"},{file:"../x",startLine:1,stopLine:1,comment:"c"},{file:"a.css",startLine:1,stopLine:1,comment:"d",side:"old"}])
  assert.match(text,/`a\.css` 第 2–3 行：\n```\ntwo `x`\nthree\n```\n要求：改藍/);assert.doesNotMatch(text,/KEY=1/);assert.match(text,/變更前的第 1 行：\n要求：d/)
  for(const busy of [false,true]){
   const sent=[],methods=askMethods({location:{directory:root},session:{get:async()=>({location:{directory:root},time:busy?{busy:2,idle:1}:{busy:1,idle:2}}),context:async()=>[],prompt:async x=>sent.push(x)}})
   assert.deepEqual(await methods.askEdit({sessionID:"s",items:[C("a")]}),{ok:true,queued:busy});assert.equal(sent[0].delivery,busy?"queue":undefined)
   assert.equal((await methods.askEdit({sessionID:"s",items:[C("a"," ")]})).ok,false)
  }
  assert.equal((await askMethods({location:{directory:"/other"},session:{get:async()=>({location:{directory:root}})}}).askEdit({sessionID:"s",items:[C("a")]})).ok,false)
 }finally{rmSync(root,{recursive:true,force:true})}
})
