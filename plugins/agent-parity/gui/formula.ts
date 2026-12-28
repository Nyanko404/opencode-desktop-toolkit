/** 獨立公式裡只要有中文，OpenCode 的公式引擎就缺字型、整塊退回原始碼。這裡把中文換成編號再交給原生排版，說明列在公式下方。 */
import ui from "@opencode/ui"
import {look} from "./skin"

// 與公式引擎要求中文字型的範圍一致。
const WIDE=/[\u2600-\u265f\u2664-\u266c\u2670-\u2712\u2714-\u271f\u2721-\u27bf\u2b00-\u2bff\u3000-\u30ff\u31f0-\u31ff\u3400-\u9fff\uac00-\ud7af\uf900-\ufaff\uff01-\uff60\uffe0-\uffee]/
const RUN=new RegExp(WIDE.source+"+","g")
const TEXT=/\\(?:text|textbf|textit|textrm|textsf|textnormal|mbox|hbox|mathrm|mathbf|operatorname\*?)\s*\{([^{}]*)\}/g
const PLAIN:Record<string,string>={"，":",","。":".","、":",","；":";","：":":","（":"(","）":")","＝":"=","＋":"+","－":"-","＜":"<","＞":">","／":"/","　":" ","！":"!","？":"?","％":"\\%","｜":"|","［":"[","］":"]"}

export type Formula={tex:string,notes:string[]}
/** 沒有中文、或看起來不是公式時回 null，保留原本的顯示。 */
export function splitFormula(code:string,language=""):Formula|null{
 const source=code.trim().replace(/^(?:\$\$|\\\[)\s*/,"").replace(/\s*(?:\$\$|\\\])$/,"").trim()
 if(!source||source.length>4000||!WIDE.test(source)||source.includes("$"))return null
 if(/\\(?:documentclass|usepackage|section|subsection|item|includegraphics|newcommand|def)\b|\\begin\s*\{(?:document|itemize|enumerate|figure|table|equation|align|tikzpicture)\*?\}|(?:^|[^\\])%/.test(source))return null
 // 沒標語言的區塊要很像公式才處理，免得動到一般文字或程式碼。
 if(!language&&(!/\\(?:frac|dfrac|tfrac|sqrt|underbrace|overbrace|boxed|sum|int|lim|begin|approx|cdot|times|left|mathrm|vec|omega|pi|theta|alpha|beta|Delta)(?![a-zA-Z])/.test(source)||/^\s*(?:#|\/\/|import |const |def |>>>|[-*] )/m.test(source.replace(TEXT,""))))return null
 const notes:string[]=[]
 const mark=(words:string)=>{const note=words.trim();let at=notes.indexOf(note);if(at<0)at=notes.push(note)-1;return "\\text{("+(at+1)+")}"}
 const plain=(s:string)=>s.replace(/[，。、；：（）＝＋－＜＞／　！？％｜［］]/g,c=>PLAIN[c])
 const tex=source
  .replace(TEXT,(all,words:string)=>!WIDE.test(words)?all:WIDE.test(plain(words))?(/^\s/.test(words)?"\\ ":"")+mark(words)+(/\s$/.test(words)?"\\ ":""):all.replace(words,()=>plain(words)))
  .replace(/[，。、；：（）＝＋－＜＞／　！？％｜［］]/g,c=>PLAIN[c])
  .replace(RUN,mark)
  // 空白行會讓公式提早結束。
  .replace(/\n\s*\n+/g,"\n")
 return {tex,notes}
}

export function registerFormula(ctx:WindowContext){
 const System=ctx.GetService("System"),Toast=ctx.GetService("Toast")
 const made=new Map<string,Formula|null>()
 const read=(language:string,code:string)=>{
  const key=language+"|"+code
  if(!made.has(key)){made.set(key,splitFormula(code,language));if(made.size>120)made.delete(made.keys().next().value!)}
  return made.get(key)!
 }
 const draw=(v:View,p:CodeBlockProps)=>{
  // 換完就沒有中文，所以排版失敗也不會重複進來。
  const found=p.streaming?null:read(p.language,p.code)
  if(!found)return null
  const l=look()
  return ui.frame({key:"formula",w:"full",my:6,gap:4},[
   ui.frame({direction:"row",w:"full",align:"center",gap:4},[
    ui.frame({grow:1,w:1},[ui.markdown({source:"$$\n"+found.tex+"\n$$",w:"full"})]),
    ui.iconButton({key:"copy",icon:"copy",label:"複製公式原始碼",size:"small",variant:"ghost",onPress:v.Handler(()=>{System.CopyText(p.code);Toast.Success("已複製公式原始碼")})})]),
   ...found.notes.map((note,i)=>ui.frame({key:"n"+i,w:"full",align:"center"},[ui.text("("+(i+1)+") "+note,{size:13,color:l.weak,wrap:true})]))])
 }
 // 分開註冊：其中一種被拒絕時，另一種仍可用。
 for(const [id,languages] of [["formula",["latex","tex","math","katex"]],["formula-plain",[""]]] as const)
  try{ctx.AddCodeBlock({id,languages:[...languages],render:draw})}catch(e){console.warn("公式排版未啟用："+id,e)}
}
