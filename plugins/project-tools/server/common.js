/** 走訪、排除規則與路徑防護。不跟隨符號連結與 junction。 */
import {lstat,readdir,realpath} from "node:fs/promises"
import {createReadStream,existsSync} from "node:fs"
import {createHash} from "node:crypto"
import {execFile} from "node:child_process"
import {homedir,tmpdir} from "node:os"
import {join,resolve,parse,isAbsolute,sep,delimiter} from "node:path"

export const EXCLUDED_DIRS=new Set([".git","node_modules","dist","build","out","target",".next",".nuxt",".output","coverage","__pycache__",".venv","venv",".cache",".turbo",".pytest_cache",".mypy_cache",".ruff_cache"])
const CREDENTIAL=/^(\.env(\..*)?|.*\.env|.*\.(pem|key|pfx|p12|keystore|jks|kdbx)|id_(rsa|dsa|ecdsa|ed25519)(\..*)?|auth\.json|service\.json|service[-_]account.*\.json|credentials(\.(json|ya?ml|toml|ini|txt|xml|db))?|client_secret.*\.json|secrets?\.(json|ya?ml|toml|env|txt)|\.npmrc|\.pypirc|\.netrc|_netrc)$/i
export const isCredential=name=>CREDENTIAL.test(name)

/** 使用者看得懂的失敗。 */
export class Fail extends Error{}

export async function assertRoot(directory){
 const root=await realpath(resolve(directory))
 const same=(a,b)=>a.toLowerCase()===b.toLowerCase()
 if(same(root,parse(root).root)||same(root,resolve(homedir())))throw new Fail("不處理整個磁碟或使用者主目錄，請開啟專案資料夾。")
 return root
}

/** lstat 加上 realpath 比對：連結與 junction 一律視為連結。 */
export async function isLink(full,parentReal,name,info){
 if(info.isSymbolicLink())return true
 if(!info.isDirectory())return false
 return (await realpath(full)).toLowerCase()!==join(parentReal,name).toLowerCase()
}

/**
 * 依序產生檔案 {rel,full,size,mtime}。略過的項目交給 onSkip(rel,reason,isDir,size)。
 * all=true 時不套用排除規則（空間分析用），但仍不跟隨連結。
 */
export async function*walk(root,{signal,all=false,onSkip=()=>{},onDir=()=>{}}={}){
 const stack=[""]
 while(stack.length){
  signal?.throwIfAborted()
  const dir=stack.pop(),base=dir?join(root,dir):root
  let names,real
  try{names=await readdir(base);real=await realpath(base)}catch{onSkip(dir||".","無法讀取",true);continue}
  for(const name of names.sort()){
   signal?.throwIfAborted()
   const rel=dir?dir+"/"+name:name,full=join(base,name)
   let info,link
   try{info=await lstat(full);link=await isLink(full,real,name,info)}catch{onSkip(rel,"無法讀取",true);continue}
   if(link){onSkip(rel,"符號連結或 junction",true);continue}
   if(info.isDirectory()){
    if(!all&&EXCLUDED_DIRS.has(name.toLowerCase())){onSkip(rel,"相依套件、建置輸出或版本庫",true);continue}
    onDir(rel);stack.push(rel)
   }else if(info.isFile()){
    if(!all&&isCredential(name)){onSkip(rel,"憑證或環境變數檔",false,info.size);continue}
    yield {rel,full,size:info.size,mtime:info.mtimeMs}
   }else onSkip(rel,"特殊檔案",false)
  }
 }
}

/** 相對路徑轉成根目錄內的實際路徑；任何一層是連結就拒絕。 */
export async function safeTarget(root,rel){
 const parts=String(rel).split("/")
 if(!rel||isAbsolute(rel)||parts.some(p=>!p||p==="."||p===".."||/[\\:]/.test(p)))throw new Fail("路徑不合法："+rel)
 let current=root
 for(const part of parts){
  const next=join(current,part)
  let info
  try{info=await lstat(next)}catch(error){if(error.code==="ENOENT"||error.code==="ENOTDIR"){current=next;continue}throw error}
  if(await isLink(next,await realpath(current),part,info))throw new Fail("路徑經過符號連結或 junction，拒絕處理："+rel)
  current=next
 }
 return current
}

export function sha256File(path,signal){
 return new Promise((done,fail)=>{
  const hash=createHash("sha256")
  createReadStream(path,{signal}).on("error",fail).on("data",chunk=>hash.update(chunk)).on("end",()=>done(hash.digest("hex")))
 })
}
export const sha256=data=>createHash("sha256").update(data).digest("hex")

/** 只從 PATH 的絕對路徑找 exe，避免執行到專案資料夾裡的同名程式。 */
export function which(name,root,env=process.env){
 const inside=root?resolve(root).toLowerCase()+sep:null
 for(const entry of String(env.PATH||env.Path||"").split(delimiter)){
  const dir=entry.replace(/^"|"$/g,"")
  if(!dir||!isAbsolute(dir))continue
  if(inside&&(resolve(dir).toLowerCase()+sep).startsWith(inside))continue
  const path=join(dir,process.platform==="win32"?name+".exe":name)
  if(existsSync(path))return path
 }
 return null
}

/** 參數陣列執行，工作目錄固定在專案外。 */
export function exec(program,args,{signal,timeout=15000,input,env,encoding="buffer"}={}){
 return new Promise(done=>{
  const child=execFile(program,args,{cwd:tmpdir(),windowsHide:true,timeout,signal,encoding,maxBuffer:32*1024*1024,env:env||process.env},(error,stdout,stderr)=>
   done({ok:!error,code:error?error.code:0,stdout:decode(stdout),stderr:decode(stderr)}))
  child.stdin?.on("error",()=>{});child.stdin?.end(input??"")
 })
}
function decode(data){
 if(typeof data==="string")return data
 const text=new TextDecoder("utf-8").decode(data)
 if(!text.includes("�"))return text
 try{return new TextDecoder("big5").decode(data)}catch{return text}
}
