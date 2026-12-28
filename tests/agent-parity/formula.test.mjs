import test from "node:test"
import assert from "node:assert/strict"
import {readFileSync} from "node:fs"
import {stripTypeScriptTypes} from "node:module"
import {VISUAL_PROMPT} from "../../plugins/agent-parity/server/visual.js"

const body=stripTypeScriptTypes(readFileSync(new URL("../../plugins/agent-parity/gui/formula.ts",import.meta.url),"utf8")).replace(/^import .*$/gm,"").replace(/^export /gm,"")
const S=String.raw,han=/[\u3400-\u9fff\uff01-\uff60\u3000-\u303f]/
function harness(refuse){
 const h={blocks:[],copied:[]},ui=new Proxy({},{get:(_,kind)=>(a,b)=>typeof a==="string"?{kind,text:a,...b}:{kind,...a,children:b}})
 const made=new Function("ui","look","console",body+"\nreturn {splitFormula,registerFormula}")(ui,()=>({weak:"w"}),{warn(){}})
 made.registerFormula({GetService:n=>n==="System"?{CopyText:t=>h.copied.push(t)}:{Success(){}},AddCodeBlock:x=>{if(x.languages.includes(refuse))throw Error("no");h.blocks.push(x)}})
 h.split=made.splitFormula
 h.draw=(language,code,streaming=false)=>h.blocks.find(b=>b.languages.includes(language))?.render({Handler:f=>f},{language,code,streaming})
 return h
}
const peak=S`\underbrace{\frac{3\pi}{\omega_d}-\frac{\pi}{\omega_d}}_{\text{第二峰時間減第一峰時間}}
=\boxed{\frac{4\pi}{\sqrt{39}}\approx2.01\ \mathrm{s}}`

test("公式裡的中文換成編號，說明列在下方",()=>{
 const h=harness()
 for(const language of ["","latex","math","tex","katex"]){
  const t=h.draw(language,peak),source=t.children[0].children[0].children[0].source
  assert.doesNotMatch(source,han);assert.match(source,/^\$\$\n[\s\S]+_\{\\text\{\(1\)\}\}[\s\S]+\n\$\$$/);assert.match(source,/\\boxed/)
  assert.equal(t.children[1].children[0].text,"(1) 第二峰時間減第一峰時間")
 }
 h.draw("",peak).children[0].children[1].onPress();assert.deepEqual(h.copied,[peak])
})
test("重複的說明共用編號；全形標點改半形",()=>{
 const {split}=harness(),f=split(S`\frac{距離}{時間}，v=\frac{距離}{2}`)
 assert.equal(f.tex,S`\frac{\text{(1)}}{\text{(2)}},v=\frac{\text{(1)}}{2}`);assert.deepEqual(f.notes,["距離","時間"])
 assert.deepEqual(split(S`\text{a：b}，\frac12`),{tex:S`\text{a:b},\frac12`,notes:[]})
 assert.match(split(S`\begin{cases}1,&\text{若 }x>0\end{cases}`,"math").tex,/\\text\{\(1\)\}\\ x/)
})
test("不是公式、沒有中文或還在輸出時保留原樣",()=>{
 const h=harness()
 for(const code of ['const a="中文"',"專案\n├─ src",S`# 用 \frac 寫分數`,S`\documentclass{article} 中文 \frac12`,S`\frac12`,S`s=S"\frac 中文 $x$"`,""])assert.equal(h.draw("",code),null,code)
 assert.equal(h.draw("latex",S`\frac12`),null);assert.equal(h.draw("",peak,true),null)
})
test("轉換後不會再觸發轉換",()=>{const {split}=harness();assert.equal(split(split(peak).tex,"latex"),null)})
test("其中一種註冊被拒絕時另一種仍可用",()=>{assert.equal(harness("").blocks.length,1);assert.equal(harness("latex").blocks.length,1)})
test("提示告訴模型中文不要放進公式",()=>assert.match(VISUAL_PROMPT,/\$\$ 內不可有中文[^\n]*\\text\{\}/))
