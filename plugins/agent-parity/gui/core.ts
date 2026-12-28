/** 視窗端的純函式，方便單元測試。 */
export type Change={path:string,orig?:string,code:string}
export type Status={branch:string,detached:boolean,unborn:boolean,upstream:string,ahead:number,behind:number,staged:Change[],unstaged:Change[],untracked:Change[],conflicts:Change[]}

/** 解析 `git status --porcelain=v2 -z --branch`。 */
export function parseStatus(text:string):Status{
 const s:Status={branch:"",detached:false,unborn:false,upstream:"",ahead:0,behind:0,staged:[],unstaged:[],untracked:[],conflicts:[]}
 const parts=text.split("\0")
 for(let i=0;i<parts.length;i++){
  const line=parts[i]
  if(!line)continue
  if(line.startsWith("# ")){
   const [,name,...rest]=line.split(" ")
   const value=rest.join(" ")
   if(name==="branch.head"){s.detached=value==="(detached)";s.branch=s.detached?"":value}
   else if(name==="branch.oid")s.unborn=value==="(initial)"
   else if(name==="branch.upstream")s.upstream=value
   else if(name==="branch.ab"){const m=/\+(\d+) -(\d+)/.exec(value);if(m){s.ahead=Number(m[1]);s.behind=Number(m[2])}}
   continue
  }
  const kind=line[0]
  if(kind==="?"){s.untracked.push({path:line.slice(2),code:"?"});continue}
  // 路徑可能含空白：固定欄位數之後全部都是路徑。
  const fields=line.split(" ")
  const skip=kind==="1"?8:kind==="2"?9:kind==="u"?10:0
  if(!skip)continue
  const path=fields.slice(skip).join(" ")
  const orig=kind==="2"?parts[++i]:undefined
  const xy=fields[1]
  if(kind==="u"){s.conflicts.push({path,code:xy});continue}
  if(xy[0]!==".")s.staged.push({path,orig,code:xy[0]})
  if(xy[1]!==".")s.unstaged.push({path,code:xy[1]})
 }
 return s
}

export type Repo={host:string,owner:string,name:string}
/** 只辨認一般的託管網址；本機路徑回傳 null。 */
export function parseRemote(url:string):Repo|null{
 const m=/^(?:https?|ssh|git):\/\/(?:[^@\/]+@)?([^\/:]+)(?::\d+)?\/([^\/]+)\/([^\/]+?)(?:\.git)?\/?$/.exec(url)
  ||/^(?:[^@\/\\]+@)([^:\/\\]+):([^\/]+)\/([^\/]+?)(?:\.git)?\/?$/.exec(url)
 return m?{host:m[1],owner:m[2],name:m[3]}:null
}
/** 顯示前移除網址中的帳號與密碼。 */
export function maskUrl(url:string){return url.replace(/^([a-z][a-z0-9+.-]*:\/\/)[^\/]*@/i,"$1")}

export type GhProblem="missing"|"auth"|"nopr"|"nogithub"|"error"
export function ghProblem(r:{error?:string,code?:number,stderr:string,timedOut?:boolean}):GhProblem{
 if(r.error&&r.code===undefined&&!r.timedOut)return "missing"
 if(r.code===4||/gh auth login|not logged in|authentication (failed|required)|HTTP 401/i.test(r.stderr))return "auth"
 if(/no pull requests found/i.test(r.stderr))return "nopr"
 if(/known GitHub host|no git remotes|not a github repository/i.test(r.stderr))return "nogithub"
 return "error"
}
export const ghMessages:Record<GhProblem,string>={
 missing:"找不到 gh（GitHub CLI）。安裝後即可建立 PR 與查看檢查狀態。",
 auth:"gh 尚未登入。請在終端機自行執行 gh auth login。",
 nopr:"目前分支還沒有 PR。",
 nogithub:"遠端不是 gh 認得的 GitHub 儲存庫。",
 error:"gh 查詢失敗。"
}

export type Check={name:string,state:"pass"|"fail"|"pending"|"skip"}
export function checks(rollup:any[]):Check[]{
 return (rollup||[]).map(c=>{
  const raw=String(c.conclusion||(c.status&&c.status!=="COMPLETED"?c.status:c.state)||c.status||"").toUpperCase()
  const state=raw==="SUCCESS"?"pass":raw==="NEUTRAL"||raw==="SKIPPED"?"skip":["FAILURE","ERROR","CANCELLED","TIMED_OUT","ACTION_REQUIRED","STARTUP_FAILURE"].includes(raw)?"fail":"pending"
  return {name:String(c.name||c.context||"檢查"),state}
 })
}

export type NotifyMode="never"|"background"|"always"
export type Notice="done"|"permission"|"question"
/** 依工作階段狀態轉換決定事件；子代理完成不通知。 */
export function transition(before:string|undefined,after:string|undefined,child:boolean):Notice|null{
 if(before===after||before===undefined)return null
 if(after==="waiting-permission")return "permission"
 if(after==="waiting-question")return "question"
 if(after==="idle"&&before==="busy"&&!child)return "done"
 return null
}
/** 背景通知由 OpenCode 內建負責，這裡只在「一律」且視窗在前景時補上應用程式內提示。 */
export function shouldToast(mode:NotifyMode,focused:boolean){return mode==="always"&&focused}

export const PLAN_PROMPT="請依照上面的計畫執行。完成後列出實際變更、驗證結果與未完成項目。"
/** 回傳要附加到草稿後面的文字；已經有同一句就不重複。 */
export function planAppend(draft:string){
 if(draft.includes(PLAN_PROMPT))return ""
 return (draft.trim()?(draft.endsWith("\n")?"\n":"\n\n"):"")+PLAN_PROMPT
}
