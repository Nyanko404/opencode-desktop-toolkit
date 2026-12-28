// 每個用到的服務都要有對應的權限宣告，漏掉會讓整個外掛在 OpenCode 裡停擺。
import test from "node:test"
import assert from "node:assert/strict"
import {readFileSync,readdirSync} from "node:fs"
import {fileURLToPath} from "node:url"
const gui=process.env.GUI||fileURLToPath(new URL("../../plugins/agent-parity/gui",import.meta.url))
const need={Browser:"embeds",Embeds:"embeds",Process:"process",Secrets:"secrets",Terminal:"terminal",Microphone:"microphone",Network:"network",Shaders:"shaders"}
test("用到的服務都有宣告權限",()=>{
 const declared=JSON.parse(readFileSync(gui+"/plugin.toml","utf8").match(/^capabilities\s*=\s*(\[.*\])/m)[1])
 for(const file of readdirSync(gui).filter(n=>n.endsWith(".ts")))
  for(const [,name] of readFileSync(gui+"/"+file,"utf8").matchAll(/GetService\("(\w+)"\)/g))
   if(need[name])assert.ok(declared.includes(need[name]),file+" 用到 "+name+"，缺少 "+need[name])
})
