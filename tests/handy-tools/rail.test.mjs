import test from "node:test"
import assert from "node:assert/strict"
import {uiHarness,all,textOf} from "./harness.mjs"
const turn=(role,messageId,text)=>({id:messageId,messageId,role,text,timestamp:0,steps:0,completed:true})
function talk(n=4){
 const h=uiHarness();h.canJump=true
 h.turns=Array.from({length:n},(_,i)=>[turn("user","u"+i,"問題"+i),turn("assistant","a"+i,""),turn("assistant","b"+i,"## 回答**"+i+"**")]).flat()
 h.services.Sessions.RoutedChanged.Fire();return h
}
const key=(tree,k)=>all(tree,n=>n.props.key===k)[0]
const ticks=tree=>all(tree,n=>String(n.props.key).startsWith("tick:"))
const widths=tree=>all(tree,n=>n.props.key==="bar").map(n=>n.props.w)
const drain=h=>h.delayed.splice(0).forEach(f=>f())

test("每則提問一格，滑過變長並預覽，點了跳轉",()=>{
 const h=talk()
 assert.equal(ticks(h.rail()).length,4);assert.equal(key(h.rail(),"rail-card"),undefined)
 ticks(h.rail())[1].props.onHover({entered:true})
 assert.deepEqual(widths(h.rail()),[20,28,20,14])
 assert.ok(all(h.rail(),n=>n.props.key==="bar").every(n=>n.props.layout),"長度變化有動畫")
 const card=key(h.rail(),"rail-card");assert.match(card.props.enter,/slide-right/)
 assert.equal(textOf(card),"問題1\n回答1")
 ticks(h.rail())[1].props.onPress();key(h.rail(),"rail-open").props.onPress()
 assert.deepEqual(h.jumps,[["ses_a","u1",{highlight:true}],["ses_a","u1",{highlight:true}]])
 drain(h);assert.deepEqual(widths(h.rail()),[7,7,7,7],"跳轉後刻度縮回原狀");assert.equal(key(h.rail(),"rail-card"),undefined)
 ticks(h.rail())[2].props.onHover({entered:true});assert.equal(widths(h.rail())[2],28,"再移上去仍會展開")
})
test("從刻度移到卡片不會收掉，離開後才收",()=>{
 const h=talk()
 ticks(h.rail())[0].props.onHover({entered:true});ticks(h.rail())[0].props.onHover({entered:false})
 key(h.rail(),"rail-card").props.onHover({entered:true});drain(h)
 assert.ok(key(h.rail(),"rail-card"))
 key(h.rail(),"rail-card").props.onHover({entered:false});drain(h)
 assert.equal(key(h.rail(),"rail-card"),undefined)
})
test("書籤鈕加入與移除，不會跳轉",()=>{
 const h=talk();ticks(h.rail())[2].props.onHover({entered:true})
 key(h.rail(),"rail-mark").props.onPress()
 assert.equal(h.store.data.get("marks")[0].messageId,"u2");assert.equal(h.store.data.get("marks")[0].note,"問題2")
 assert.equal(key(h.rail(),"rail-mark").props.icon,"bookmark-on")
 key(h.rail(),"rail-mark").props.onPress()
 assert.equal(h.store.data.get("marks").length,0);assert.equal(h.jumps,undefined)
})
test("提問太少、會蓋到文字、不在對話或關閉時不顯示",()=>{
 assert.equal(talk(1).rail(),null)
 const h=talk();assert.equal(h.rail(1060),null);assert.equal(h.rail(1900,300),null)
 h.side=734;assert.equal(h.rail(2048).props.pin.left,252,"開著右側面板仍顯示，且離側邊欄有距離");h.side=1100;assert.equal(h.rail(2048),null);h.side=0
 h.commands["message-rail"].run();assert.equal(h.rail(),null);h.commands["message-rail"].run();assert.ok(h.rail())
 h.routed=null;h.services.App.RouteChanged.Fire();assert.equal(h.rail(),null)
})
test("長對話可捲動，卡片留在畫面內；輸出中不重畫",()=>{
 const h=talk(150),rail=key(h.rail(),"ticks")
 assert.ok(rail.props.scrollY&&rail.props.h<=600)
 rail.props.onScroll({y:900});ticks(h.rail())[149].props.onHover({entered:true})
 const root=h.rail(),top=root.props.pin.top+key(root,"rail-card").props.pin.top
 assert.ok(top>=56&&top<=830,String(top))
 ticks(root)[149].props.onHover({entered:false});drain(h)
 const before=h.refreshed;for(let i=0;i<20;i++)h.services.Timeline.Changed.Fire();drain(h)
 assert.equal(h.refreshed,before)
})

test("平常與點完後全部是同一種灰色，捲動也不變",()=>{
 const h=talk(),fills=()=>all(h.rail(),n=>n.props.key==="bar").map(n=>n.props.fill),gray=fills()[0]
 const same=why=>{assert.deepEqual(fills(),[gray,gray,gray,gray],why);assert.deepEqual(widths(h.rail()),[7,7,7,7],why)}
 same("平常")
 ticks(h.rail())[2].props.onHover({entered:true});assert.notEqual(fills()[2],gray,"滑過會亮")
 ticks(h.rail())[2].props.onPress();h.active="u2";h.services.Timeline.ActiveMessageChanged.Fire("u2");drain(h);same("點完")
})
