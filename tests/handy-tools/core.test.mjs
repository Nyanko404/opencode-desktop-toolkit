import test from "node:test"
import assert from "node:assert/strict"
import * as core from "../../plugins/handy-tools/core.ts"

test("時間輸入與錯過判定",()=>{
 const now=new Date(2026,11,24,10,0).getTime()
 assert.equal(core.parseWhen("30",now),now+1800000)
 assert.equal(core.parseWhen("09:00",now),new Date(2026,11,25,9,0).getTime())
 assert.equal(core.parseWhen("2026-12-24 11:30",now),new Date(2026,11,24,11,30).getTime())
 for(const bad of ["","0","25:00","2026-02-30 10:00","2020-01-01 00:00","明天"])assert.equal(core.parseWhen(bad,now),null,bad)
 const item={status:"wait",cond:"time",due:now}
 assert.equal(core.decide(item,now-1,null),"none")
 assert.equal(core.decide(item,now+1000,null),"send")
 assert.equal(core.decide(item,now+core.GRACE+1,null),"miss")
 assert.equal(core.decide(item,now+1,null,true),"miss")
 assert.equal(core.decide({...item,status:"sent"},now+1,null),"none")
})
test("MMD 條件",()=>{
 const item={status:"wait",cond:"mmd"}
 assert.ok(core.isMmd('"MikuMikuDance.exe","1","Console","1","1 K"'))
 assert.ok(core.isMmd('"MMD.exe","1"'))
 assert.ok(!core.isMmd('"notMMD.exe","1"'))
 assert.equal(core.decide(item,0,false),"none","沒看過執行中就不送")
 assert.equal(core.decide(item,0,true),"seen")
 assert.equal(core.decide({...item,seen:true},0,true),"none")
 assert.equal(core.decide({...item,seen:true},0,null),"none","查詢失敗不動作")
 assert.equal(core.decide({...item,seen:true},0,false),"send")
 assert.equal(core.decide({...item,seen:true},0,false,true),"miss")
})
test("變數填入",()=>{
 assert.deepEqual(core.variables("{{a}} {{ 名稱 }} {{a}}"),["a","名稱"])
 assert.equal(core.fill("{{a}}+{{ a }}/{{b}}",{a:"$&1"}),"$&1+$&1/{{b}}")
 assert.equal(core.fill("{{constructor}}",{}),"{{constructor}}")
})
test("匯入驗證與同名處理",()=>{
 const good=core.exportSnippets(core.BUILTIN)
 assert.equal(core.parseImport(good).length,4)
 const bad=["x","{}","[]",JSON.stringify({type:"handy-tools-snippets",version:1,items:[]}),
  JSON.stringify({type:"handy-tools-snippets",version:1,items:[{kind:"shell",name:"a",text:"b",tags:[]}]}),
  JSON.stringify({type:"handy-tools-snippets",version:1,items:[{kind:"code",name:"a",text:"x".repeat(20001),tags:[]}]}),
  " ".repeat(core.MAX_IMPORT+1)]
 for(const raw of bad)assert.throws(()=>core.parseImport(raw),raw.slice(0,40))
 const proto=core.parseImport('{"type":"handy-tools-snippets","version":1,"items":[{"kind":"code","name":"p","text":"t","tags":[],"__proto__":{"x":1},"id":"evil"}]}')
 assert.deepEqual(Object.keys(proto[0]).sort(),["kind","name","tags","text"])
 let n=0
 const one=[{kind:"prompt",name:"解釋程式",text:"new",tags:[]}],id=()=>"n"+ ++n
 assert.equal(core.mergeImport(core.BUILTIN,one,"skip",id).length,4)
 assert.equal(core.mergeImport(core.BUILTIN,one,"replace",id)[0].text,"new")
 assert.equal(core.mergeImport(core.BUILTIN,one,"keep",id)[4].name,"解釋程式 (2)")
})
test("文字小工具",()=>{
 assert.equal(core.formatJson('{"a":1}'),'{\n  "a": 1\n}')
 assert.throws(()=>core.formatJson("{"))
 assert.equal(core.diffLines("a\nb\nc","a\nc\nd"),"  a\n- b\n  c\n+ d")
 assert.throws(()=>core.diffLines("\n".repeat(2000),""))
 assert.deepEqual({...core.counts("你好 hello world")},{chars:14,noSpace:12,words:4,lines:1,tokens:5})
 for(const s of ["","a","ab","abc","中文 %20 😀\n"]){
  assert.equal(core.base64Encode(s),Buffer.from(s).toString("base64"),s)
  assert.equal(core.base64Decode(core.base64Encode(s)),s)
 }
 assert.throws(()=>core.base64Decode("@@@"))
 assert.match(core.convertTime("1700000000"),/2023-11-14T22:13:20/)
 assert.match(core.convertTime("1700000000000"),/秒：1700000000/)
 assert.throws(()=>core.convertTime("abc"))
 assert.equal(core.color("#f00").hsl,"hsl(0, 100%, 50%)")
 assert.equal(core.color("rgb(51, 102, 255)").hex,"#3366ff")
 assert.equal(core.contrast("#000","#fff"),21)
 assert.throws(()=>core.color("red"))
})
