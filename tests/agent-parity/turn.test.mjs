import test from "node:test"
import assert from "node:assert/strict"
import {readFileSync} from "node:fs"
import {stripTypeScriptTypes} from "node:module"
import {verdicts,verifyKind,summarize,segments,digests} from "../../plugins/agent-parity/server/result.js"
import {mask} from "../../plugins/agent-parity/server/index.js"
// plan.ts 會匯入只有 OpenCode 內才有的介面模組，這裡只取純函式。
const {parsePlan}=await import("data:text/javascript,"+encodeURIComponent(stripTypeScriptTypes(readFileSync(new URL("../../plugins/agent-parity/gui/plan.ts",import.meta.url),"utf8")).replace(/^import .*$/gm,"")))

test("計畫步驟：編號、巢狀、程式區塊、項目清單、無清單",()=>{
 const steps=parsePlan("# 標題\n背景：\n- 這不是步驟\n\n1. 第一步\n   - 子項目\n\n     第二段\n   ```sh\n1. 區塊內不是步驟\n   ```\n2) 第二步\n續行\n\n## 風險\n其他說明")
 assert.equal(steps.length,2)
 assert.match(steps[0],/^第一步\n {3}- 子項目[\s\S]*區塊內不是步驟/)
 assert.equal(steps[1],"第二步\n續行")
 assert.deepEqual(parsePlan("- a\n  1. 子\n* b\n"),["a\n  1. 子","b"],"編號只在子層時，以外層項目為步驟")
 assert.deepEqual(parsePlan("- a\n  - 子\n* b\n"),["a\n  - 子","b"])
 assert.deepEqual(parsePlan("只有段落。\n\n另一段。"),[])
 assert.deepEqual(parsePlan("```\n1. x\n```"),[])
})
const states=(command,exit)=>verdicts(command,exit).map(v=>v.kind+":"+v.state)
test("驗證辨識：指令種類",()=>{
 for(const [command,kind] of [["npm test","test"],["pnpm run test:unit","test"],["yarn vitest run","test"],["npx jest","test"],["python -m pytest -v","test"],["node --test tests/a.mjs","test"],
  ["cargo test","test"],["go test ./...","test"],["npx tsc --noEmit","typecheck"],["npm run typecheck","typecheck"],["npm run lint","lint"],["npm run build","build"],["cargo build","build"],["CI=1 timeout 60 npm test","test"]])
  assert.deepEqual(states(command,0),[kind+":pass"],command)
 for(const command of ['echo "npm test"',"echo npm test","grep vitest package.json","cat jest.config.js","npm install jest","git commit -m 'npm test && build'","node app.js","tsc --version","jest --listTests","# npm test","cat <<'EOF'\nnpm test\nEOF"])
  assert.deepEqual(states(command,0),[],command)
 assert.equal(verifyKind(["ls"]),null)
 assert.equal(segments('a "b && c" && d').length,2)
})
test("驗證判定：結束碼不確定就不能算通過",()=>{
 assert.deepEqual(states("npm test",1),["test:fail"])
 assert.deepEqual(states("npm test",null),["test:unknown"])
 assert.deepEqual(states("npm test | tail -5",0),["test:unknown"])
 assert.deepEqual(states("npm test 2>&1 | tee log",1),["test:unknown"])
 assert.deepEqual(states("set -o pipefail; npm test | tail -5",0),["test:pass"])
 assert.deepEqual(states("npm test 2>&1",0),["test:pass"])
 assert.deepEqual(states("cd web && npm test",0),["test:pass"])
 assert.deepEqual(states("cd web && npm test",1),["test:fail"])
 assert.deepEqual(states("npm run lint && npm test",0),["lint:pass","test:pass"])
 assert.deepEqual(states("npm run lint && npm test",1),["lint:unknown","test:unknown"])
 assert.deepEqual(states("npm test || true",0),["test:unknown"])
 assert.deepEqual(states("npm test || echo failed",0),["test:unknown"])
 assert.deepEqual(states("npm test; echo done",0),["test:unknown"])
 assert.deepEqual(states("npm test\necho $?",0),["test:unknown"])
 assert.deepEqual(states("npm test &",0),["test:unknown"])
 assert.deepEqual(states("! npm test",0),["test:unknown"])
 assert.deepEqual(states("if true; then npm test; fi",0),["test:unknown"])
 assert.deepEqual(states("npm test;",0),["test:pass"])
 assert.deepEqual(states("echo start; npm test",0),["test:pass"])
})
const call=(command,state)=>({type:"tool",name:"shell",state:{input:{command},content:[{type:"text",text:"x"}],...state}})
const done=(command,exit)=>call(command,{status:"completed",metadata:{status:"completed",exit}})
const turn=(parts,extra=[])=>summarize([{type:"user",id:"u"},{type:"assistant",id:"a",agent:"build",content:parts,time:{completed:1},finish:"stop"},...extra],{directory:"C:\\w",mask})
test("失敗後重跑以最後一次為準並保留紀錄；沒有結束碼標不明；背景結果用實際通知",()=>{
 const t=turn([done("npm test",1),done("npm test",0),done("npm run build",0),done("npm run build",2),
  call("npm run lint",{status:"error",error:{message:"denied"},content:undefined}),
  call("cargo test",{status:"completed",metadata:{status:"running",shellID:"sh_1"}}),
  call("go test",{status:"completed",metadata:{status:"running",shellID:"sh_2"}})],
  [{type:"synthetic",text:"(exit code 0)",metadata:{source:"shell",shellID:"sh_1",state:"completed",exit:0}},{type:"assistant",id:"b",agent:"build",content:[],time:{completed:2},finish:"stop"}])
 const by=Object.fromEntries(t.checks.map(c=>[c.segment,c]))
 assert.equal(by["npm test"].state,"pass");assert.equal(by["npm test"].history.length,1)
 assert.equal(by["npm run build"].state,"fail");assert.equal(by["npm run build"].history.length,0)
 assert.equal(by["npm run lint"].state,"unknown")
 assert.equal(by["cargo test"].state,"pass");assert.equal(by["go test"].state,"unknown")
 assert.deepEqual(t.messageIds,["a","b"]);assert.equal(t.finalMessageId,"b")
})
test("回合資料截短並遮蔽金鑰；檔案路徑取工作目錄相對路徑",()=>{
 const key="ghp_"+"A1b2".repeat(9)
 const t=turn([call("npm test "+"x".repeat(900)+" --token="+key,{status:"completed",content:[{type:"text",text:"y".repeat(5000)+key}],metadata:{status:"completed",exit:0}}),
  {type:"tool",name:"write",state:{status:"completed",input:{path:"C:\\w\\sub\\n.txt"},content:[],metadata:{}}}])
 assert.ok(!JSON.stringify(t).includes(key))
 assert.ok(t.checks[0].command.length<=501&&t.checks[0].output.length<=2001)
 assert.equal(t.files[0].path,"sub/n.txt")
 const write=(path,content,text)=>({type:"tool",name:"write",state:{status:"completed",input:{path,content},content:[{type:"text",text}],metadata:{truncated:false}}})
 const w=turn([write("a.js","1\n2\n3\n","Created file successfully: a.js"),write("a.js","1\r\n2","Wrote file successfully: a.js"),write("e.js","","Created file successfully: e.js"),write("o.js","x","Wrote file successfully: o.js")])
 assert.deepEqual(w.files.map(f=>[f.path,f.additions,f.deletions,f.status]),[["a.js",5,0,"added"],["e.js",0,0,"added"],["o.js",1,0,"modified"]])
 assert.ok(!mask("-----BEGIN RSA PRIVATE KEY-----\nMIIabc\n-----END RSA PRIVATE KEY-----").includes("MIIabc"))
})

test("重點列：每回合各自統計，時間不含等背景通知的空檔，純聊天不列，金鑰遮蔽",()=>{
 const key="ghp_"+"A1b2".repeat(9),opts={directory:"C:\\w",mask}
 const user=(id,at)=>({type:"user",id,time:{created:at}}),say=(id,from,to,content=[],finish="stop")=>({type:"assistant",id,agent:"build",content,time:{created:from,completed:to},finish})
 const read={type:"tool",name:"read",state:{status:"completed",input:{}}}
 const list=digests([user("u1",1000),say("a1",1100,5000,[done("git status",0),done("grep x --token="+key,1),read],"tool-calls"),say("a2",5000,11000,[call("sleep 9",{status:"completed",metadata:{status:"running",shellID:"s1"}})]),
  {type:"synthetic",text:"ok",time:{created:611000},metadata:{source:"shell",shellID:"s1",state:"completed",exit:0}},say("a3",611000,613000),
  user("u2",700000),say("b1",700100,701000),
  user("u3",800000),say("c1",800100,809000,[read,read])],opts)
 assert.deepEqual(list.map(d=>d.finalMessageId),["a3","c1"])
 assert.deepEqual(list[0].messageIds,["a1","a2","a3"])
 assert.equal(list[0].ms,12000);assert.equal(list[1].ms,9000)
 assert.deepEqual([list[0].commandCount,list[0].failed,list[0].commands.map(c=>c.state)],[3,1,["pass","fail","pass"]])
 assert.equal(list[1].tools.read,2);assert.ok(!JSON.stringify(list).includes(key))
 assert.equal(digests([say("x",1,2,[read])],opts).length,0)
 assert.equal(digests([{type:"user",id:"u"},{...say("y",1,2,[read]),time:{completed:2}}],opts)[0].ms,null,"沒有時間就不猜")
})
