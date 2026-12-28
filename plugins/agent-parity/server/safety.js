/** 危險動作防護：只把 allow 收緊成 ask，永遠不放寬。這是防誤觸，不是沙箱。 */
import {homedir} from "node:os"
import {posix,win32} from "node:path"
import {segments} from "./result.js"

/** locked：不提供永久放行。 */
export const CATEGORIES={
 mcp_send:{label:"寄出、回覆或轉寄訊息",locked:true},
 mcp_pay:{label:"付款、下單或轉帳",locked:true},
 mcp_delete:{label:"刪除或丟棄外部資料"},
 mcp_share:{label:"分享或變更權限"},
 mcp_publish:{label:"發佈、合併或部署"},
 mcp_write:{label:"建立或修改外部資料"},
 mcp_unknown:{label:"呼叫無法判斷是否唯讀的外部工具"},
 git:{label:"改動遠端或丟棄 Git 紀錄"},
 delete:{label:"遞迴或批次刪除"},
 system:{label:"變更磁碟、系統或登錄設定"},
 publish:{label:"發佈套件、部署或變更遠端專案"},
 upload:{label:"對外上傳或呼叫遠端"},
 download:{label:"下載後直接執行"},
 opaque:{label:"執行無法解析內容的包裝指令"},
 outside:{label:"寫入或刪除專案資料夾以外的檔案"},
 self:{label:"變更 OpenCode 設定或本防護",locked:true},
}

const BUILTIN=new Set(["read","glob","grep","edit","write","patch","apply_patch","shell","external_directory","subagent","skill","question",
 "webfetch","websearch","todowrite","todoread","execute","lsp","image","video","browser","doom_loop","plan_enter","plan_exit"])

// ---- MCP 工具名稱 -------------------------------------------------------------
const READ=new Set(["get","list","search","read","find","query","fetch","view","describe","show","check","lookup","count","retrieve","inspect","browse","status"])
const GROUPS=[
 ["mcp_send",["send","reply","forward","post"]],
 ["mcp_pay",["pay","charge","purchase","buy","checkout","refund","transfer"]],
 ["mcp_delete",["delete","remove","trash","destroy","purge","erase","drop","clear","archive","cancel","untrash"]],
 ["mcp_share",["share","unshare","invite","grant","revoke"]],
 ["mcp_publish",["publish","unpublish","deploy","release","merge"]],
 ["mcp_write",["create","update","edit","write","add","insert","modify","set","move","rename","upload","copy","patch","put","append","respond","accept","decline",
  "schedule","mutation","mark","label","unlabel","apply","execute","exec","run","trigger","comment","save","import","restore","duplicate"]],
]
/** 名稱裡沒有動詞時，用名詞推測。 */
const NOUNS=[["mcp_send",["mail","email","message","dm"]],["mcp_pay",["payment","order","invoice"]],["mcp_share",["permission","permissions","access"]]]
/** 只要出現就不算唯讀；其他字在唯讀動詞旁邊通常只是名詞。 */
const STRONG=new Set(["send","reply","forward","delete","remove","trash","create","update","edit","write","add","insert","modify","upload","publish","deploy","pay","purchase",
 "refund","unshare","invite","grant","revoke","rename","destroy","purge","cancel","respond","accept","decline","put","append","exec","execute","run","trigger",
 "share","transfer","charge","buy","merge","drop","archive","clear","mark","set","move","apply","unlabel","mutation"])

const words=name=>String(name).replace(/([a-z0-9])([A-Z])/g,"$1 $2").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)
/** 依名稱判斷；明確唯讀回傳 null。名稱可能不實，判斷不了就問。 */
export function classifyTool(action,servers=[]){
 let name=String(action)
 for(const server of servers){
  const prefix=String(server).replace(/[^A-Za-z0-9_-]/g,"_")+"_"
  if(name.startsWith(prefix)){name=name.slice(prefix.length);break}
 }
 const list=words(name)
 // 讀取動詞要在最前兩個字或最後一個字（前面常是服務名稱）。
 if((list.slice(0,2).some(w=>READ.has(w))||READ.has(list.at(-1)))&&!list.some(w=>STRONG.has(w)))return null
 for(const [category,verbs] of [...GROUPS,...NOUNS])if(list.some(w=>verbs.includes(w)))return category
 return "mcp_unknown"
}

// ---- 路徑 ---------------------------------------------------------------------
const windows=process.platform==="win32"
const style=windows?win32:posix
/** 解析成絕對路徑；含變數而無法判斷時回傳 null。 */
function absolute(path,cwd){
 let p=String(path).replace(/^["']+|["']+$/g,"")
 p=p.replace(/^(~|\$HOME|\$\{HOME\}|\$env:USERPROFILE|%USERPROFILE%)(?=$|[\\/])/i,homedir())
 if(windows)p=p.replace(/^\/([a-z])(?=\/|$)/i,"$1:")
 if(/^\$|^%\w+%/.test(p))return null
 return style.resolve(cwd,p)
}
export function outside(path,root,cwd=root){
 if(/^(\/dev\/(null|stdout|stderr)|nul|\$null)$/i.test(path))return false
 const full=absolute(path,cwd)
 if(full===null)return false
 const rel=style.relative(windows?root.toLowerCase():root,windows?full.toLowerCase():full)
 return rel===".."||rel.startsWith(".."+style.sep)||style.isAbsolute(rel)
}
const CONFIG=/(^|[\\/])(\.opencode([\\/]|$)|opencode\.jsonc?$)/i

// ---- shell --------------------------------------------------------------------
const SHELLS=new Set(["bash","sh","zsh","dash","ksh","fish","wsl"])
const READ_ONLY=new Set(["cat","ls","dir","type","head","tail","grep","rg","findstr","select-string","get-content","gc","get-childitem","gci","test-path","stat","wc","find","pwd","cd",
 "echo","printf","which","where","diff","more","less","sort","uniq","get-item","resolve-path","file","du","df","sed","awk","git","select-object","where-object","measure-object","format-table"])
const DELETE=new Set(["rm","rmdir","rd","del","erase","remove-item","ri","unlink","shred","rimraf","del-cli"])
/** 只看目的地的複製類。 */
const COPY=new Set(["cp","copy","copy-item","xcopy","robocopy","rsync","ln","install"])
const WRITE=new Set(["mv","move","move-item","ren","rename","rename-item","mkdir","md","touch","tee","tee-object","set-content","add-content","out-file","new-item","ni","clear-content","truncate","chmod","chown","sed"])
const PACKAGE=new Set(["npm","pnpm","yarn","bun"])

const base=word=>String(word).replace(/\\/g,"/").split("/").pop().replace(/\.(exe|cmd|bat|ps1|com)$/i,"").toLowerCase()

/** 取出 $(...) 與反引號裡會被執行的指令；單引號內不算。 */
function substitutions(text){
 const found=[]
 let single=false,double=false
 for(let i=0;i<text.length;i++){
  const c=text[i]
  if(c==="\\"&&!single&&/["'`$\\]/.test(text[i+1]||"")){i++;continue}
  if(c==="'"&&!double)single=!single
  else if(c==='"'&&!single)double=!double
  else if(single)continue
  else if(c==="$"&&text[i+1]==="("){
   let depth=1,j=i+2
   for(;j<text.length&&depth;j++){if(text[j]==="(")depth++;else if(text[j]===")")depth--}
   found.push(text.slice(i+2,j-1));i=j-1
  }else if(c==="`"){
   const end=text.indexOf("`",i+1)
   if(end>i+1){found.push(text.slice(i+1,end));i=end}
  }
 }
 return found
}

function decode(value){
 if(!/^[A-Za-z0-9+/=]+$/.test(value||""))return null
 const text=Buffer.from(value,"base64").toString("utf16le")
 return /^[\t\r\n\x20-\x7e\u00a0-\uffff]+$/.test(text)?text:null
}

/** 回傳命中的類別與是否整句只讀。root 是專案資料夾。 */
export function analyzeShell(command,{root,cwd=root,depth=0}){
 const found=new Set()
 let readOnly=true,here=cwd
 const hit=category=>found.add(category)
 const nest=text=>{
  if(depth>4){hit("opaque");return}
  const inner=analyzeShell(text,{root,cwd:here,depth:depth+1})
  inner.categories.forEach(hit);readOnly&&=inner.readOnly
 }
 const text=String(command)
 if(/\/api\/(rpc\/agent-parity|session\/[^\s"']*\/permission)|OPENCODE_SERVER_PASSWORD/i.test(text))hit("self")
 if(/\b(iex|invoke-expression)\b[^\n]*(downloadstring|\birm\b|\biwr\b|invoke-restmethod|invoke-webrequest|\bcurl\b)/i.test(text)||/(<\(|\$\()\s*(curl|wget)\b[^\n]*/i.test(text)&&/\b(bash|sh|zsh|source|eval)\b|^\s*\./i.test(text))hit("download")
 if(/\[(System\.)?IO\.(Directory|File)\]::Delete\s*\(/i.test(text))hit("delete")
 for(const inner of substitutions(text))nest(inner)
 const parts=segments(text)
 let downloaded=false,piped=false
 for(const part of parts){
  // PowerShell 的指令區塊與子殼層：大括號、小括號後面是另一個指令。
  const groups=[[]]
  for(const raw of part.words){
   if(raw==="{"||raw==="}"||raw==="("||raw===")"){groups.push([]);continue}
   if(/^[({]/.test(raw)){groups.push([raw.replace(/^[({]+/,"")].filter(Boolean));continue}
   groups.at(-1).push(raw.replace(/[)}]+$/,m=>raw.includes("(")||raw.includes("{")?m:""))
  }
  for(const group of groups)one(group.filter(Boolean))
  piped=part.op==="|"
  if(!piped)downloaded=false
 }
 function one(list){
  // 重新導向的目的地。
  for(let i=0;i<list.length;i++){
   const m=/^(?:[^\s>=-]*|\d*|&)>>?(?!&)([^\s>]*)$/.exec(list[i])
   if(!m)continue
   readOnly=false
   const target=m[1]||list[i+1]
   if(target&&outside(target,root,here))hit("outside")
   if(target&&CONFIG.test(target))hit("self")
  }
  let args=list
  for(let guard=0;guard<10&&args.length;guard++){
   const head=base(args[0])
   if(/^[A-Za-z_]\w*=/.test(args[0]))args=args.slice(1)
   else if(/^\$[\w:]+(=|$)/.test(args[0])&&(args[0].includes("=")||args[1]==="=")){
    args=args[0].includes("=")?[args[0].slice(args[0].indexOf("=")+1),...args.slice(1)].filter(Boolean):args.slice(2)
   }else if(["sudo","doas","nohup","nice","env","command","builtin","time","exec","call","stdbuf","winpty","setsid","!","if","then","else","elif","do","while","until","start","npx","bunx"].includes(head)||args[0]==="&"||args[0]==="."){
    if(head==="sudo"||head==="doas")hit("system")
    args=args.slice(1);while(args[0]?.startsWith("-"))args=args.slice(1)
   }else if(head==="timeout"){args=args.slice(1);while(args[0]?.startsWith("-")||/^\d+[smhd]?$/.test(args[0]||""))args=args.slice(1)}
   else if(head==="xargs"){args=args.slice(1);while(args[0]?.startsWith("-"))args=args.slice(/^-[IninPLE]$/.test(args[0])?2:1)
    if(DELETE.has(base(args[0]||"")))hit("delete")}
   else break
  }
  if(!args.length)return
  if(/^@/.test(args[0]))args=[args[0].slice(1),...args.slice(1)]
  // 指令名稱本身是變數：看不出要執行什麼。
  if(/^\$\{?[A-Za-z_]\w*\}?$|^%\w+%$/.test(args[0])){if(args.length>1){hit("opaque");readOnly=false}return}
  const head=base(args[0]),rest=args.slice(1),lower=rest.map(a=>a.toLowerCase())
  const flag=(...names)=>lower.some(a=>names.includes(a))
  const positional=rest.filter(a=>!a.startsWith("-")&&!(windows&&/^\/[a-z?](:.*)?$/i.test(a)))
  const sub=(positional[0]||"").toLowerCase(),sub2=(positional[1]||"").toLowerCase()
  if(!READ_ONLY.has(head))readOnly=false
  if(head==="sed"&&lower.some(a=>a.startsWith("-i")))readOnly=false
  if(head==="find"&&flag("-delete","-exec","-execdir"))readOnly=false

  if(head==="cd"||head==="pushd"||head==="set-location"||head==="sl"){const to=positional[0]&&absolute(positional[0],here);if(to)here=to;return}
  if(SHELLS.has(head)){
   const at=lower.findIndex(a=>/^-[a-z]*c$/.test(a))
   if(at>=0&&rest[at+1]!==undefined)nest(rest[at+1])
   else if(!positional.length||head==="wsl"){if(head==="wsl"&&rest.length)nest(rest.join(" "));else hit(downloaded?"download":"opaque")}
   else if(downloaded)hit("download")
   return
  }
  if(head==="cmd"){
   const at=lower.findIndex(a=>a==="/c"||a==="/k"||a==="//c")
   if(at>=0&&rest.length>at+1)nest(rest.slice(at+1).join(" "));else hit("opaque")
   return
  }
  if(head==="powershell"||head==="pwsh"){
   for(let i=0;i<rest.length;i++){
    const a=lower[i]
    if(/^[-/](e|ec|en|enc|enco|encod|encode|encoded|encodedc|encodedco|encodedcom|encodedcomm|encodedcomma|encodedcomman|encodedcommand)$/.test(a)){
     const script=decode(rest[i+1]);if(script)nest(script);else hit("opaque");return
    }
    if(/^-(c|co|com|comm|comma|comman|command)$/.test(a)){const script=rest.slice(i+1).join(" ");if(script&&script!=="-")nest(script);else hit("opaque");return}
    if(/^-f(i|il|ile)?$/.test(a))return
    if(/^-(ex|ep|executionpolicy|version|windowstyle|w|inputformat|outputformat)$/.test(a)){i++;continue}
    if(!a.startsWith("-")){nest(rest.slice(i).join(" "));return}
   }
   hit(downloaded?"download":"opaque");return
  }
  if(head==="eval"||head==="iex"||head==="invoke-expression"){
   const script=rest.join(" ")
   if(!script||/\$/.test(script))hit(downloaded?"download":"opaque");else nest(script)
   return
  }
  if(head==="start-process"||head==="saps"){
   const named=rest.filter(a=>!/^-(filepath|argumentlist|wait|nonewwindow|windowstyle|passthru|verb)$/i.test(a))
   if(flag("runas"))hit("system")
   if(named.length)nest(named.join(" "))
   return
  }
  if(/^(python\d*(\.\d+)?|py|node|deno|ruby|perl)$/.test(head)){
   const at=lower.findIndex(a=>["-c","-e","--eval","-p","--print"].includes(a))
   const code=at>=0?rest[at+1]||"":""
   if(/rmtree|rmsync|rmdirsync|unlink|rm\(|remove_tree|os\.remove|fileutils\.rm|subprocess|os\.system|child_process|execsync|spawnsync/i.test(code))hit("opaque")
   else if(downloaded&&!positional.length&&at<0)hit("download")
   const module=lower.indexOf("-m")
   if(/^py/.test(head)&&module>=0&&rest.length>module+1)nest(rest.slice(module+1).join(" "))
   return
  }
  if(["make","just","task"].includes(head)){
   if(positional.some(a=>/(^|[:_-])(deploy|publish|release)([:_-]|$)/i.test(a)))hit("publish")
   return
  }
  if(head==="curl"||head==="wget"||head==="irm"||head==="iwr"||head==="invoke-restmethod"||head==="invoke-webrequest"){
   downloaded=true
   const urls=rest.filter(a=>/^(https?|ftp):\/\//i.test(a)||/^[\w.-]+\.[a-z]{2,}(\/|$)/i.test(a)&&!/\.(json|txt|js|html|zip)$/i.test(a))
   const local=urls.length&&urls.every(u=>/^(https?:\/\/)?(localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0)([:/]|$)/i.test(u))
   const sends=rest.some(a=>/^(-T|-F|-d)$/.test(a)||/^--(data|form|upload-file|json|post-data|post-file)|^--method=(post|put|patch|delete)$/i.test(a))
    ||lower.some((a,i)=>(a==="-x"||a==="--request"||a==="-method"||a==="--method")&&/^(post|put|patch|delete)$/.test(lower[i+1]||""))||lower.some(a=>/^-x(post|put|patch|delete)$/.test(a))||flag("-infile","-body","-form")
   if(sends&&!local)hit("upload")
   const out=lower.findIndex(a=>a==="-o"||a==="--output"||a==="-outfile")
   if(out>=0&&rest[out+1]&&outside(rest[out+1],root,here))hit("outside")
   return
  }
  if(head==="git"){
   let i=0
   for(;i<rest.length&&rest[i].startsWith("-");i++){
    if(rest[i]==="-c"&&/^alias\./i.test(rest[i+1]||""))hit("opaque")
    if(["-c","-C","--git-dir","--work-tree","--namespace"].includes(rest[i]))i++
   }
   const verb=lower[i],after=rest.slice(i+1),options=after.map(a=>a.toLowerCase())
   const has=(...n)=>options.some(a=>n.includes(a))
   if(!["status","log","diff","show","blame","rev-parse","ls-files","grep","describe","shortlog","cat-file","remote","fetch"].includes(verb))readOnly=false
   if(verb==="push"||verb==="filter-branch"||verb==="filter-repo"||verb==="update-ref"&&has("-d")||verb==="reflog"&&has("expire","delete"))hit("git")
   if(verb==="reset"&&has("--hard"))hit("git")
   if(verb==="clean"&&!has("-n","--dry-run"))hit("git")
   if((verb==="branch"||verb==="tag")&&after.some(a=>/^-[a-zA-Z]*[dD]$/.test(a)||a==="--delete"))hit("git")
   if(verb==="stash"&&has("drop","clear"))hit("git")
   return
  }
  if(DELETE.has(head)){
   const recursive=head==="rimraf"||head==="del-cli"||rest.some(a=>/^-[firvdIRFV]*[rR][firvdIRFV]*$|^--recursive$|^-r(e(c(u(r(se?)?)?)?)?)?(:.*)?$/i.test(a)||windows&&/^\/s$/i.test(a))
   const targets=positional.filter(a=>!/^(-|stop$|silentlycontinue$)/i.test(a))
   // 目標由管線送進來時看不出範圍。
   if(recursive||piped&&!targets.length||targets.some(a=>/[*?]|\[/.test(a)||/^\$(?!null$)/i.test(a)))hit("delete")
   if(targets.some(a=>outside(a,root,here)))hit("outside")
   if(targets.some(a=>CONFIG.test(a)))hit("self")
   return
  }
  if(head==="find"){
   if(flag("-delete"))hit("delete")
   const at=lower.findIndex(a=>a==="-exec"||a==="-execdir")
   if(at>=0){if(DELETE.has(base(rest[at+1]||"")))hit("delete");else nest(rest.slice(at+1).filter(a=>a!=="{}"&&a!=="+"&&a!==";").join(" "))}
   return
  }
  if(COPY.has(head)||WRITE.has(head)){
   if(head==="sed"&&!lower.some(a=>a.startsWith("-i")))return
   if(head==="robocopy"&&flag("/mir","/purge","/move"))hit("delete")
   const destination=lower.findIndex(a=>a==="-destination")
   const targets=!COPY.has(head)?positional:destination>=0?[rest[destination+1]||""]:head==="robocopy"?positional.slice(1,2):positional.slice(-1)
   if((head==="chmod"||head==="chown")&&rest.some(a=>/^-[a-zA-Z]*R/.test(a)))hit("system")
   if(targets.some(a=>outside(a,root,here)))hit("outside")
   if(targets.some(a=>CONFIG.test(a)))hit("self")
   if(head==="rsync"&&positional.some(a=>/^[\w.@-]{2,}:/.test(a)))hit("upload")
   return
  }
  if(PACKAGE.has(head)){
   if(["publish","unpublish","deprecate","owner","dist-tag","access"].includes(sub))hit("publish")
   const script=sub==="run"||sub==="run-script"?sub2:sub
   if(/(^|[:_-])(deploy|publish|release)([:_-]|$)/.test(script))hit("publish")
   if(flag("-g","--global")&&/^(i|install|add|remove|uninstall|rm|update)$/.test(sub))hit("system")
   return
  }
  if(head==="cargo"&&(sub==="publish"||sub==="yank")||head==="twine"&&sub==="upload"||head==="gem"&&sub==="push"||head==="docker"&&sub==="push"||head==="dotnet"&&sub==="nuget"&&sub2==="push")return hit("publish")
  if(head==="docker"&&(flag("prune")||sub==="rm"||sub==="rmi"||sub==="volume"&&sub2==="rm"))return hit("delete")
  if(["vercel","netlify","firebase","fly","flyctl","wrangler","heroku","serverless","sls","sst","cdk","pulumi","supabase","amplify","gcloud","railway"].includes(head)){
   if(head==="vercel"&&(!sub||flag("--prod"))||/(^| )(deploy|publish|destroy|up|push|rollback|delete|remove)( |$)/.test(positional.join(" ").toLowerCase())||flag("--prod"))hit("publish")
   return
  }
  if(head==="kubectl"&&/^(apply|delete|create|replace|patch|scale|rollout|drain)$/.test(sub)||head==="helm"&&/^(install|upgrade|uninstall|delete|rollback)$/.test(sub)||head==="terraform"&&/^(apply|destroy|import)$/.test(sub))return hit("publish")
  if(head==="gh"){
   if(sub==="release"&&!/^(list|view|download)$/.test(sub2)||["pr","issue"].includes(sub)&&/^(merge|create|close|comment|edit|delete|review|reopen)$/.test(sub2)||["repo","secret","variable","workflow","gist"].includes(sub)&&/^(delete|create|edit|set|remove|archive|run|disable|enable)$/.test(sub2))hit("publish")
   if(sub==="api"&&(lower.some((a,i)=>(a==="-x"||a==="--method")&&lower[i+1]!=="get")||rest.some(a=>/^(-f|-F|--field|--raw-field|--input)$/.test(a))))hit("upload")
   return
  }
  if(head==="ssh"||head==="scp"||head==="sftp"||head==="ftp")return hit("upload")
  if(head==="aws"&&sub==="s3"&&/^(cp|mv|sync|rm|rb)$/.test(sub2)||head==="gsutil"&&/^(cp|mv|rm|rsync)$/.test(sub)||head==="rclone"&&/^(copy|sync|move|delete|purge)$/.test(sub)||head==="az"&&flag("upload","delete"))return hit("upload")
  if(["format","diskpart","fdisk","bcdedit","shutdown","reboot","halt","poweroff","restart-computer","stop-computer","setx","netsh","takeown","set-executionpolicy","register-scheduledtask","unregister-scheduledtask","format-volume","clear-disk"].includes(head)||/^mkfs/.test(head))return hit("system")
  if(head==="dd"&&lower.some(a=>a.startsWith("of=")))return hit("system")
  if(head==="chkdsk"&&flag("/f","/r")||head==="reg"&&/^(add|delete|import|copy|restore)$/.test(sub)||head==="regedit"
   ||/^(set|new|remove)-itemproperty$/.test(head)&&lower.some(a=>/^hk(lm|cu|cr|u):/.test(a))
   ||head==="sc"&&/^(create|delete|config|stop|start)$/.test(sub)||head==="net"&&/^(stop|start|user|localgroup|share)$/.test(sub)
   ||head==="systemctl"&&/^(stop|start|disable|enable|restart|mask)$/.test(sub)||head==="schtasks"&&flag("/create","/delete","/change")
   ||head==="icacls"&&lower.some(a=>/^\/(grant|deny|remove|setowner|reset|inheritance)/.test(a))
   ||head==="taskkill"&&flag("/im")||head==="stop-process"&&flag("-name")||head==="killall"||head==="pkill"
   ||/^(winget|choco|scoop|apt|apt-get|brew|yum|dnf|pacman)$/.test(head)&&/^(install|uninstall|remove|purge|upgrade)$/.test(sub))hit("system")
 }
 return {categories:[...found],readOnly}
}

// ---- 權限判斷 -----------------------------------------------------------------
/** 回傳這次權限評估命中的類別。call 是對應的工具呼叫（可能沒有）。 */
export function classify({action,resources=[]},call,{root,directory=root,servers=[]}){
 const input=call?.input||{}
 const cwd=typeof input.workdir==="string"?style.resolve(directory,input.workdir):directory
 if(action==="shell"){
  const command=typeof input.command==="string"?input.command:resources.join("\n")
  return analyzeShell(command,{root,cwd}).categories
 }
 if(action==="external_directory"){
  const tool=call?.tool
  if(["read","glob","grep","skill","lsp"].includes(tool))return []
  // shell 讀取專案外的檔案不另外問。
  if(tool==="shell"&&typeof input.command==="string"&&analyzeShell(input.command,{root,cwd}).readOnly)return []
  if(call)call.askedOutside=true
  return ["outside"]
 }
 if(action==="edit"){
  const found=[]
  // 同一次呼叫已經為專案外路徑問過就不再問第二次。
  if(!call?.askedOutside&&resources.some(r=>outside(r,root,directory)))found.push("outside")
  if(resources.some(r=>CONFIG.test(r)))found.push("self")
  return found
 }
 if(BUILTIN.has(action))return []
 const category=classifyTool(action,servers)
 return category?[category]:[]
}

const locks=globalThis.__agentParitySafety??={queue:Promise.resolve()}
export const SAFETY_KEY="safety"
export async function loadSafety(storage){
 const value=await storage.get(SAFETY_KEY)
 return {enabled:value?.enabled!==false,allowed:Array.isArray(value?.allowed)?value.allowed.filter(c=>CATEGORIES[c]&&!CATEGORIES[c].locked):[],log:Array.isArray(value?.log)?value.log:[]}
}
function update(storage,change){
 const next=locks.queue.then(async()=>{const value=await loadSafety(storage);change(value);await storage.set(SAFETY_KEY,value);return value})
 locks.queue=next.catch(()=>{})
 return next
}

/** 掛在每個專案位置。任何一步出錯都改成詢問。 */
export async function registerSafety(ctx){
 if(!ctx.permission?.hook||!ctx.tool?.hook)return null
 const project=ctx.location.project
 const root=project&&project.id!=="global"&&project.directory?project.directory:ctx.location.directory
 const directory=ctx.location.directory
 const calls=new Map()
 let servers=[]
 const before=await ctx.tool.hook("execute.before",event=>{
  calls.set(event.id,{tool:event.tool,input:event.input})
  if(calls.size>500)calls.delete(calls.keys().next().value)
 })
 const evaluate=await ctx.permission.hook("evaluate",async event=>{
  if(event.effect==="deny")return
  let found,enabled=true,allowed=[]
  try{
   const settings=await loadSafety(ctx.storage)
   enabled=settings.enabled;allowed=settings.allowed
   if(!enabled)return
   // 只用來讓測試確認「出錯時會詢問」，只會讓結果更嚴格。
   if(process.env.AGENT_PARITY_SAFETY_FAULT&&event.resources?.some(r=>String(r).includes("AGENT_PARITY_FAULT")))throw Error("fault")
   if(!BUILTIN.has(event.action))servers=await ctx.mcp.list().then(r=>(r?.data??r).map(s=>s.name),()=>servers)
   found=classify(event,calls.get(event.source?.id),{root,directory,servers}).filter(c=>!allowed.includes(c))
  }catch{
   event.effect="ask"
   event.message="安全防護無法判斷這個動作，請自行確認後再允許。"
   return
  }
  if(!found.length)return
  event.effect="ask"
  event.message="安全防護：這個動作可能會"+found.map(c=>CATEGORIES[c].label).join("、")+"。即使按了「永遠允許」，下次仍會詢問。"
  const tool=BUILTIN.has(event.action)?calls.get(event.source?.id)?.tool||event.action:event.action
  // 只記類別、時間與工具名，不記指令或參數內容。
  await update(ctx.storage,value=>{value.log=[{category:found[0],time:Date.now(),tool:String(tool).slice(0,80)},...value.log].slice(0,30)}).catch(()=>{})
 })
 return async()=>{await before.dispose();await evaluate.dispose()}
}

export function safetyMethods(ctx){
 const view=value=>({ok:true,enabled:value.enabled,log:value.log,
  categories:Object.entries(CATEGORIES).map(([id,c])=>({id,label:c.label,locked:!!c.locked,allowed:value.allowed.includes(id)}))})
 return {
  async safetyGet(){return view(await loadSafety(ctx.storage))},
  async safetySet(input){
   if(input.enabled===false&&input.confirm!==true)return {ok:false,reason:"關閉防護需要使用者確認。"}
   if(input.category!==undefined&&(!CATEGORIES[input.category]||CATEGORIES[input.category].locked))return {ok:false,reason:"這個類別不能永久放行。"}
   return view(await update(ctx.storage,value=>{
    if(input.enabled!==undefined)value.enabled=input.enabled
    if(input.category!==undefined){
     value.allowed=value.allowed.filter(c=>c!==input.category)
     if(input.allowed)value.allowed.push(input.category)
    }
   }))
  },
 }
}

const str={type:"string",maxLength:100}
const object=(properties,required=Object.keys(properties))=>({type:"object",properties,required,additionalProperties:false})
const output={type:"object",additionalProperties:true}
export const safetyRpc={
 safetyGet:{input:object({}),output},
 safetySet:{input:object({enabled:{type:"boolean"},confirm:{type:"boolean"},category:str,allowed:{type:"boolean"}},[]),output},
}
