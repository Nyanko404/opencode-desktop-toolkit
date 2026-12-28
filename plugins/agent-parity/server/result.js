/** 代理工具箱的回合資料：改過的檔案、實際執行過的驗證、本機網址。只讀訊息，不採信模型文字。 */

export const TURN_LIMITS={plan:20000,command:500,output:2000,files:300,checks:40,history:5,urls:10,commands:60,turns:30}
export const millis=v=>v===undefined||v===null?0:Number(v?.epochMilliseconds??v?.epochMillis??new Date(v).getTime())||0

/** 把 shell 指令切成「以什麼運算子結尾」的片段。引號內的運算子不切。 */
export function segments(command){
 const lines=[]
 let until=null
 for(const line of String(command).replace(/\\\r?\n/g," ").split(/\r?\n/)){
  if(until!==null){if(line.trim()===until)until=null;continue}
  const heredoc=/<<-?\s*(['"]?)([A-Za-z_]\w*)\1/.exec(line)
  if(heredoc)until=heredoc[2]
  lines.push(line)
 }
 const text=lines.join("\n")
 const out=[]
 let words=[],word="",has=false,quote=""
 const push=()=>{if(has)words.push(word);word="";has=false}
 const end=operator=>{push();if(words.length)out.push({words,op:operator});else if(out.length&&operator&&!out[out.length-1].op)out[out.length-1].op=operator;words=[]}
 for(let i=0;i<text.length;i++){
  const c=text[i],next=text[i+1]
  if(quote){
   if(c===quote)quote=""
   else if(c==="\\"&&quote==='"'&&next!==undefined&&'"\\$`'.includes(next))word+=text[++i]
   else word+=c
   continue
  }
  if(c==='"'||c==="'"){quote=c;has=true}
  else if(c==="\\"&&next!==undefined&&/[\s"'\\;&|]/.test(next)){word+=text[++i];has=true}
  else if(c==="#"&&!has){while(i+1<text.length&&text[i+1]!=="\n")i++}
  else if(c===" "||c==="\t"||c==="\r")push()
  else if(c==="&"&&(next===">"||text[i-1]===">"||text[i-1]==="<")){word+=c;has=true}
  else if(c==="&"&&next==="&"){end("&&");i++}
  else if(c==="|"&&next==="|"){end("||");i++}
  else if(c==="|"){end("|");if(next==="&")i++}
  else if(c===";"||c==="\n"||c==="&")end(c)
  else{word+=c;has=true}
 }
 end("")
 return out
}

/** 去掉環境變數指定與 npx、timeout 這類外層包裝，回傳真正的程式與參數。 */
function unwrap(words){
 let list=words.map((w,i)=>i===0?w.replace(/^[({]+/,""):w).filter(Boolean)
 if(list.length)list[list.length-1]=list[list.length-1].replace(/[)}]+$/,"")
 list=list.filter(Boolean)
 for(let guard=0;guard<8&&list.length;guard++){
  const head=list[0].replace(/\\/g,"/").split("/").pop().replace(/\.(exe|cmd|bat|ps1)$/i,"").toLowerCase()
  if(/^[A-Za-z_]\w*=/.test(list[0]))list=list.slice(1)
  else if(["time","env","command","nice","nohup","npx","bunx","cross-env","!","if","then","else","elif","do","while","until"].includes(head)){list=list.slice(1);while(list[0]?.startsWith("-"))list=list.slice(1)}
  else if(head==="timeout"){list=list.slice(1);while(list[0]?.startsWith("-")||/^\d+[smhd]?$/.test(list[0]||""))list=list.slice(1)}
  else if(["pnpm","yarn"].includes(head)&&["exec","dlx"].includes(list[1]))list=list.slice(2)
  else if(["uv","poetry","pipenv"].includes(head)&&list[1]==="run")list=list.slice(2)
  else if(/^(python\d*(\.\d+)?|py)$/.test(head)&&list.includes("-m"))list=list.slice(list.indexOf("-m")+1)
  else return [head,...list.slice(1)]
 }
 return list
}

const SCRIPT=[["test",/^(test|tests|t)([:_-].*)?$/],["typecheck",/^(typecheck|type-check|check-types|tsc)([:_-].*)?$/],["lint",/^lint([:_-].*)?$/],["build",/^build([:_-].*)?$/]]

/** 回傳驗證種類；不是驗證指令回傳 null。echo "npm test"、grep vitest 之類不算。 */
export function verifyKind(words){
 const [program,...args]=unwrap(words)
 if(!program)return null
 if(args.some(a=>/^(--version|--help|-h|--init|--showConfig|--collect-only|--listTests|--list|--no-run)$/.test(a)))return null
 const rest=args.filter(a=>!a.startsWith("-")),sub=rest[0]||""
 if(["npm","pnpm","yarn","bun"].includes(program)){
  const name=sub==="run"||sub==="run-script"?rest[1]||"":sub
  const found=SCRIPT.find(([,pattern])=>pattern.test(name))
  if(found)return found[0]
  return ["vitest","jest","eslint","tsc"].includes(name)?verifyKind([name,...args.slice(args.indexOf(name)+1)]):null
 }
 if(["vitest","jest","pytest","py.test","ctest","unittest"].includes(program))return "test"
 if(program==="node")return args.includes("--test")?"test":null
 if(program==="tsc"||program==="vue-tsc")return args.includes("-v")?null:args.includes("-b")||args.includes("--build")?"build":"typecheck"
 if(program==="mypy"||program==="pyright")return "typecheck"
 if(["eslint","flake8","stylelint","golangci-lint"].includes(program))return "lint"
 if(program==="ruff")return sub==="check"?"lint":null
 if(program==="biome")return sub==="check"||sub==="lint"||sub==="ci"?"lint":null
 if(program==="cargo")return sub==="test"||sub==="nextest"?"test":sub==="check"?"typecheck":sub==="clippy"?"lint":sub==="build"?"build":null
 if(program==="go")return sub==="test"?"test":sub==="vet"?"lint":sub==="build"?"build":null
 if(program==="deno")return sub==="test"?"test":sub==="lint"?"lint":sub==="check"?"typecheck":null
 if(["make","mvn","mvnw","gradle","gradlew","dotnet"].includes(program))
  return rest.includes("test")?"test":rest.includes("lint")?"lint":rest.some(a=>["build","package","compile","assemble"].includes(a))||program==="make"&&!rest.length?"build":null
 if(program==="vite"||program==="next")return sub==="build"?"build":null
 return null
}

const NEUTRAL=new Set(["cd","export","set","echo","printf","true","pushd","popd"])
/**
 * 找出指令中的驗證片段，並依整個指令的結束碼判定。
 * 只有結束碼確定反映該片段時才給通過或失敗，其他一律「不明」。
 */
export function verdicts(command,exit){
 const parts=segments(command)
 const pipefail=/\bset\s+-[a-z]*o\s+pipefail\b/.test(command)
 const control=parts.some(p=>/^(if|for|while|until|case|function|then|do|else)$/.test(p.words[0]))
 const lists=[[[]]],ops=[[]],background=new Set()
 for(const part of parts){
  const list=lists.at(-1)
  list.at(-1).push(part)
  if(part.op==="|")continue
  if(part.op==="&&"||part.op==="||"){ops.at(-1).push(part.op);list.push([])}
  else if(part.op){if(part.op==="&")background.add(lists.length-1);lists.push([[]]);ops.push([])}
 }
 const clean=lists.map((list,i)=>({pipes:list.filter(p=>p.length),ops:ops[i],background:background.has(i)})).filter(l=>l.pipes.length)
 const found=[]
 clean.forEach((list,listIndex)=>list.pipes.forEach((pipe,pipeIndex)=>pipe.forEach((part,index)=>{
  const kind=verifyKind(part.words)
  if(!kind)return
  const context=list.pipes.slice(0,pipeIndex).flat().filter(p=>p.words[0]==="cd").map(p=>p.words.join(" "))
  let state="unknown"
  const last=listIndex===clean.length-1
  if(exit!==null&&!control&&!list.background&&last&&part.words[0]!=="!"&&(index===pipe.length-1||pipefail)){
   const onlyAnd=list.ops.every(o=>o==="&&"),onlyOr=list.ops.every(o=>o==="||")
   if(exit===0){if(onlyAnd)state="pass"}
   else if(!(pipefail&&pipe.length>1)){
    const others=list.pipes.filter(p=>p!==pipe).flat().every(p=>NEUTRAL.has(p.words[0]))
    if(list.pipes.length===1||onlyAnd&&others||onlyOr&&pipeIndex===0)state="fail"
   }
  }
  found.push({kind,state,segment:part.words.join(" "),key:[...context,part.words.join(" ")].join(" && ")})
 })))
 return found
}

const textOfContent=content=>(Array.isArray(content)?content:[]).filter(c=>c?.type==="text").map(c=>c.text).join("\n")
const plain=text=>String(text).replace(/\u001b\[[0-9;?]*[A-Za-z]/g,"")
const tail=(text,size)=>text.length>size?"…"+text.slice(-size):text
const head=(text,size)=>text.length>size?text.slice(0,size)+"…":text

/** 最後一則使用者訊息之後算同一回合；背景工作的通知（synthetic）不算新回合。 */
export function latestTurn(messages){
 let start=-1
 for(let i=messages.length-1;i>=0;i--)if(messages[i].type==="user"){start=i;break}
 const rest=messages.slice(start+1)
 return {user:start>=0?messages[start]:null,assistants:rest.filter(m=>m.type==="assistant"),messages:rest}
}

/** 進入計畫模式前的代理：最後一次切到 plan 之前的那個。 */
export function agentBeforePlan(messages){
 for(let i=messages.length-1;i>=0;i--){
  const m=messages[i]
  const previous=m.type==="agent-switched"?(m.agent==="plan"?m.previous:undefined):m.type==="assistant"&&m.agent!=="plan"?m.agent:undefined
  if(previous&&previous!=="plan"&&previous!=="compaction")return previous
 }
 return null
}

function localPath(path,directory){
 const file=String(path).replace(/\\/g,"/"),root=String(directory).replace(/\\/g,"/").replace(/\/+$/,"")+"/"
 return file.toLowerCase().startsWith(root.toLowerCase())?file.slice(root.length):file
}

/** 整個工作階段的概覽：改過的檔案（行數逐次累加）、本機網址、每項驗證的最後結果。執行中也可以讀。 */
export function overview(messages,options){
 const all=summarize(messages.filter(m=>m.type!=="user"),options)
 return {files:all?.files||[],urls:all?.urls||[],checks:(all?.checks||[]).map(c=>({kind:c.kind,state:c.state}))}
}
const lineCount=text=>text===""?0:text.replace(/\r?\n$/,"").split("\n").length

/** 從提問到回覆完成的時間；回覆結束後等背景工作通知的空檔不算。 */
function elapsed(user,messages){
 let start=millis(user?.time?.created),end=start,resting=false
 if(!start)return null
 for(const m of messages){
  const created=millis(m.time?.created)
  if(m.type==="synthetic"&&resting&&created>end){start+=created-end;end=created;resting=false}
  if(m.type!=="assistant")continue
  end=Math.max(end,millis(m.time?.completed));resting=!!m.time?.completed&&m.finish!=="tool-calls"
 }
 return end>start?end-start:null
}
/** 每個回合的重點（最近幾回合），給每則回覆下方的重點列用；不帶指令輸出。 */
export function digests(messages,options){
 const starts=messages.flatMap((m,i)=>m.type==="user"?[i]:[]),out=[]
 for(const [n,start] of [...starts.entries()].slice(-TURN_LIMITS.turns)){
  const t=summarize(messages.slice(start,starts[n+1]),{...options,all:messages})
  if(!t||!t.completed||!(t.files.length||t.commands.length||Object.values(t.tools).some(Boolean)))continue
  const {messageIds,finalMessageId,agent,completed,ms,tools}=t
  out.push({messageIds,finalMessageId,agent,completed,ms,tools,fileCount:t.files.length,files:t.files.slice(0,60),commandCount:t.commandCount,failed:t.failed,commands:t.commands.map(c=>({...c,command:head(c.command,300)})),checks:t.checks.map(c=>({kind:c.kind,state:c.state}))})
 }
 return out
}

/** 整理最新回合。mask 用來遮蔽像金鑰的字串，一定要在截短之前執行。 */
export function summarize(messages,{directory,mask,all=messages}){
 const {user,assistants,messages:turnMessages}=latestTurn(messages)
 const final=assistants.at(-1)
 if(!final)return null
 const background=new Map()
 for(const m of all)if(m.type==="synthetic"&&m.metadata?.source==="shell")background.set(m.metadata.shellID,m)
 const files=new Map(),checks=new Map(),urls=new Set(),commands=[],tools={read:0,search:0,web:0,other:0}
 const file=name=>{
  const path=localPath(name,directory)
  let entry=files.get(path)
  if(!entry){entry={path,additions:null,deletions:null,status:null};files.set(path,entry)}
  return entry
 }
 const findUrls=text=>{
  for(const m of text.matchAll(/https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\])(?::\d{1,5})?(?![\w.@-])(?:\/[^\s"'<>`)\]]*)?/g))
   if(urls.size<TURN_LIMITS.urls)urls.add(mask(m[0].replace(/[.,;:]+$/,"").replace("0.0.0.0","localhost").replace("[::]","localhost")))
 }
 for(const m of assistants){
  for(const name of m.snapshot?.files||[])file(name)
  for(const part of m.content||[]){
   if(part.type!=="tool")continue
   const state=part.state||{},input=typeof state.input==="object"&&state.input?state.input:{}
   if(["write","edit","patch","apply_patch"].includes(part.name)&&state.status==="completed"){
    const changes=Array.isArray(state.metadata?.files)?state.metadata.files:[]
    for(const change of changes){
     if(!change?.file)continue
     const entry=file(change.file)
     if(Number.isFinite(change.additions)){entry.additions=(entry.additions||0)+change.additions;entry.deletions=(entry.deletions||0)+(change.deletions||0)}
     if(change.status&&entry.status!=="added")entry.status=change.status
    }
    if(!changes.length&&typeof input.path==="string"){
     const entry=file(input.path)
     // 寫檔工具不回報行數，用實際寫入的內容計算。
     if(part.name==="write"&&typeof input.content==="string"){
      entry.additions=(entry.additions||0)+lineCount(input.content);entry.deletions=entry.deletions||0
      if(entry.status!=="added")entry.status=/^Created /.test(textOfContent(state.content))?"added":"modified"
     }
    }
   }
   if(part.name!=="shell"&&part.name!=="bash"){
    if(!["write","edit","patch","apply_patch"].includes(part.name))tools[part.name==="read"?"read":["grep","glob","list"].includes(part.name)?"search":/^web(fetch|search)/.test(part.name)?"web":"other"]++
    continue
   }
   const command=typeof input.command==="string"?input.command:""
   if(!command)continue
   let exit=null,output=textOfContent((state.content||[]).filter(c=>!/^Exit code: -?\d+$/.test(c?.text||"")))||state.error?.message||""
   const meta=state.metadata||{}
   if(state.status==="completed"){
    if(meta.status==="completed"&&Number.isInteger(meta.exit))exit=meta.exit
    else if(meta.shellID){
     const done=background.get(meta.shellID)
     if(done){
      output=done.text||""
      if(done.metadata.state==="completed"&&Number.isInteger(done.metadata.exit))exit=done.metadata.exit
     }
    }
   }
   commands.push({command:head(mask(command),TURN_LIMITS.command),exit,state:state.status==="error"||(exit!==null&&exit!==0)?"fail":exit===0?"pass":"unknown"})
   output=plain(output)
   findUrls(output)
   const shown=tail(mask(output),TURN_LIMITS.output)
   for(const v of verdicts(command,exit)){
    const key=v.key+"\n"+(input.workdir||"")
    const before=checks.get(key)
    const history=before?[...before.history,...(before.state==="fail"?[{exit:before.exit,output:before.output,command:before.command}]:[])].slice(-TURN_LIMITS.history):[]
    checks.delete(key)
    checks.set(key,{kind:v.kind,state:v.state,exit,command:head(mask(command),TURN_LIMITS.command),segment:head(mask(v.segment),TURN_LIMITS.command),output:shown,history})
   }
  }
 }
 const textOf=m=>(m.content||[]).filter(c=>c.type==="text").map(c=>c.text).join("\n").trim()
 const agent=final.agent||null
 const completed=!!final.time?.completed&&!final.error&&!["tool-calls","error","content-filter"].includes(final.finish)
 const planText=agent==="plan"&&completed?textOf(final)||assistants.map(textOf).filter(Boolean).join("\n\n"):""
 // 中途被打斷的背景通知之後可能接著新的回覆，回合內的訊息 id 全部列出。
 return {
  userMessageId:user?.id||null,
  messageIds:assistants.map(m=>m.id),
  finalMessageId:final.id,
  agent,completed,
  planText:head(mask(planText),TURN_LIMITS.plan),
  files:[...files.values()].slice(0,TURN_LIMITS.files),
  checks:[...checks.values()].slice(-TURN_LIMITS.checks),
  urls:[...urls],
  commands:commands.slice(-TURN_LIMITS.commands),commandCount:commands.length,failed:commands.filter(c=>c.state==="fail").length,
  tools,ms:elapsed(user,turnMessages),
  synthetic:turnMessages.some(m=>m.type==="synthetic")
 }
}
