// 各外掛的 skin.ts 必須和 shared/skin.ts 相同。
import test from "node:test"
import assert from "node:assert/strict"
import {readFileSync} from "node:fs"
const read=p=>readFileSync(new URL(p,import.meta.url),"utf8")
test("共用外觀檔一致",()=>{
 for(const p of ["main-model","usageboard","workbench","handy-tools","agent-parity/gui","project-tools/gui"])assert.equal(read("../plugins/"+p+"/skin.ts"),read("../shared/skin.ts"),p)
})
