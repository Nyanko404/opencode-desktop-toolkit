import test from "node:test"
import assert from "node:assert/strict"
import {parseStatus,parseRemote,maskUrl,ghProblem,checks,transition,shouldToast,planAppend,PLAN_PROMPT} from "../../plugins/agent-parity/gui/core.ts"
import {secretKind,projectKey,memoryBlock,isReviewTurn,REVIEW_MARKER,LIMITS} from "../../plugins/agent-parity/server/index.js"

test("porcelain v2 -z：空白、中文、橫線開頭、更名、衝突",()=>{
 const oid="0".repeat(40)
 const text=["# branch.oid "+oid,"# branch.head main","# branch.upstream origin/main","# branch.ab +2 -1",
  `1 M. N... 100644 100644 100644 ${oid} ${oid} 中 文 檔.txt`,
  `1 .M N... 100644 100644 100644 ${oid} ${oid} -dash.txt`,
  `2 R. N... 100644 100644 100644 ${oid} ${oid} R100 new name.txt`,"old name.txt",
  `u UU N... 100644 100644 100644 100644 ${oid} ${oid} ${oid} both edited.txt`,"? -untracked file",""].join("\0")
 const s=parseStatus(text)
 assert.deepEqual([s.branch,s.upstream,s.ahead,s.behind],["main","origin/main",2,1])
 assert.deepEqual(s.staged.map(c=>[c.path,c.orig,c.code]),[["中 文 檔.txt",undefined,"M"],["new name.txt","old name.txt","R"]])
 assert.equal(s.unstaged[0].path,"-dash.txt")
 assert.equal(s.conflicts[0].path,"both edited.txt")
 assert.equal(s.untracked[0].path,"-untracked file")
 assert.ok(parseStatus("# branch.oid (initial)\0# branch.head main\0").unborn)
 assert.ok(parseStatus("# branch.head (detached)\0").detached)
})
test("遠端網址解析與遮蔽",()=>{
 for(const url of ["https://github.com/me/repo.git","git@github.com:me/repo.git","ssh://git@github.com/me/repo"])
  assert.deepEqual(parseRemote(url),{host:"github.com",owner:"me",name:"repo"},url)
 assert.equal(parseRemote("C:\\tmp\\remote.git"),null)
 assert.equal(parseRemote("/tmp/a/b/remote.git"),null)
 assert.equal(maskUrl("https://user:tok@github.com/a/b"),"https://github.com/a/b")
})
test("gh 錯誤分類與檢查狀態",()=>{
 assert.equal(ghProblem({error:"not found",stderr:""}),"missing")
 assert.equal(ghProblem({code:4,stderr:""}),"auth")
 assert.equal(ghProblem({code:1,stderr:"no pull requests found for branch"}),"nopr")
 assert.equal(ghProblem({code:1,stderr:"none of the git remotes configured point to a known GitHub host"}),"nogithub")
 assert.deepEqual(checks([{name:"a",status:"COMPLETED",conclusion:"SUCCESS"},{context:"b",state:"PENDING"},{name:"c",status:"QUEUED"},{name:"d",status:"COMPLETED",conclusion:"SKIPPED"},{name:"e",conclusion:"TIMED_OUT"}]).map(c=>c.state),["pass","pending","pending","skip","fail"])
})
test("通知轉換與三種模式",()=>{
 assert.equal(transition("busy","idle",false),"done")
 assert.equal(transition("busy","idle",true),null)
 assert.equal(transition("busy","waiting-permission",true),"permission")
 assert.equal(transition("busy","waiting-question",false),"question")
 assert.equal(transition(undefined,"idle",false),null)
 assert.equal(transition("busy","error",false),null)
 for(const [mode,focused,expected] of [["never",true,false],["never",false,false],["background",true,false],["background",false,false],["always",true,true],["always",false,false]])
  assert.equal(shouldToast(mode,focused),expected,mode+focused)
})
test("計畫草稿只附加、不重複",()=>{
 assert.equal(planAppend(""),PLAN_PROMPT)
 assert.equal(planAppend("我的草稿"),"\n\n"+PLAN_PROMPT)
 assert.equal(planAppend("x "+PLAN_PROMPT),"")
})
test("疑似機密拒存，一般文字可存",()=>{
 const samples=["sk-"+"a1B2".repeat(8),"ghp_"+"A1b2".repeat(9),"AKIA"+"ABCDEFGH12345678","AIza"+"Sy0123456789abcdefghijklmnopqrstu",
  "-----BEGIN RSA PRIVATE KEY-----","password = hunter2hunter2","API_KEY: abcdef123456","密碼是 abcd1234efgh","https://u:p4ss@example.com/x","Authorization: Bearer "+"abc123".repeat(5),
  "eyJhbGciOiJI.eyJzdWIiOiIx.SflKxwRJSMeK","q7Hn2LpX9aBcD4eFgH6iJkL8mNoP0rStUv"]
 for(const s of samples)assert.ok(secretKind(s),s)
 for(const s of ["測試指令是 npm test","回覆一律用繁體中文","token 上限是 8000","API key 放在環境變數裡","主要分支為 main，PR 要兩人審查","commit a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2"])
  assert.equal(secretKind(s),null,s)
})
test("專案鍵：worktree 共用、不同資料夾分開",()=>{
 const at=(directory,id,root)=>projectKey({directory,project:{id,directory:root,canonical:root}},"win32")
 assert.equal(at("E:\\a\\wt","p1","E:\\a"),at("E:\\a","p1","E:\\a"))
 assert.notEqual(at("E:\\a","p1","E:\\a"),at("E:\\b","p2","E:\\b"))
 assert.notEqual(at("E:\\a","global","/"),at("E:\\b","global","/"))
})
test("注入長度上限與停用",()=>{
 assert.equal(memoryBlock([{text:"x",enabled:false}]).text,"")
 const many=Array.from({length:10},(_,i)=>({text:"項目"+i+"。".repeat(900),enabled:true}))
 const block=memoryBlock(many)
 assert.ok(block.text.length<=LIMITS.inject&&block.skipped>0)
 assert.match(block.text,/使用者提供/)
})
test("審查回合判定只看最後一則使用者訊息",()=>{
 const user=text=>({role:"user",content:[{type:"text",text}]})
 assert.ok(isReviewTurn([user(REVIEW_MARKER),{role:"assistant",content:[]},{role:"tool",content:[]}]))
 assert.ok(!isReviewTurn([user(REVIEW_MARKER),{role:"assistant",content:[]},user("修掉它")]))
})
