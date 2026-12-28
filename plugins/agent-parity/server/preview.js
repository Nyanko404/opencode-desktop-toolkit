/** 只給本機用的網頁預覽服務：讓 HTML 以正常網址開啟，外部函式庫與相對路徑才會運作。用到才啟動。 */
import {createServer} from "node:http"
import {realpath,stat,readdir} from "node:fs/promises"
import {createReadStream} from "node:fs"
import {homedir} from "node:os"
import {randomBytes} from "node:crypto"
import {resolve,relative,dirname,extname,isAbsolute,sep,join,parse} from "node:path"

export const PAGE_LIMIT=2000000
const TYPES={html:"text/html; charset=utf-8",htm:"text/html; charset=utf-8",css:"text/css; charset=utf-8",js:"text/javascript; charset=utf-8",mjs:"text/javascript; charset=utf-8",
 svg:"image/svg+xml",png:"image/png",jpg:"image/jpeg",jpeg:"image/jpeg",gif:"image/gif",webp:"image/webp",avif:"image/avif",ico:"image/x-icon",bmp:"image/bmp",
 woff:"font/woff",woff2:"font/woff2",ttf:"font/ttf",otf:"font/otf",mp3:"audio/mpeg",wav:"audio/wav",ogg:"audio/ogg",m4a:"audio/mp4",mp4:"video/mp4",webm:"video/webm",
 wasm:"application/wasm",glb:"model/gltf-binary",gltf:"model/gltf+json",map:"application/json"}
// 資料檔可能含私人內容，只開放和網頁放在同一個資料夾（含子資料夾）的。
const DATA={json:"application/json; charset=utf-8",geojson:"application/json; charset=utf-8",csv:"text/csv; charset=utf-8",tsv:"text/plain; charset=utf-8",txt:"text/plain; charset=utf-8",md:"text/plain; charset=utf-8",xml:"application/xml",pdf:"application/pdf",bin:"application/octet-stream",hdr:"application/octet-stream",obj:"text/plain; charset=utf-8",mtl:"text/plain; charset=utf-8"}
const SKIP=new Set(["node_modules","bower_components","vendor","__pycache__","target","coverage"])
const inside=(root,path)=>{const r=relative(root,path);return r===""||(!isAbsolute(r)&&r!==".."&&!r.startsWith(".."+sep))}
const hidden=path=>path.split(/[\\/]/).some(p=>p.startsWith("."))
const isPage=path=>/\.html?$/i.test(path)

export function previewService(directory,home=homedir()){
 let server,starting,port=0
 const sites=new Map(),docs=new Map()
 const token=()=>randomBytes(16).toString("hex")
 async function answer(req,res){
  const end=(code,text="")=>{res.writeHead(code,{"content-type":"text/plain; charset=utf-8","cache-control":"no-store"});res.end(text)}
  // 只接受本機網址，避免外部網站借用網域名稱連進來。
  if(req.headers.host!=="127.0.0.1:"+port)return end(403)
  if(req.method!=="GET"&&req.method!=="HEAD")return end(405)
  let parts
  try{parts=decodeURIComponent(new URL(req.url,"http://127.0.0.1").pathname).slice(1).split("/")}catch{return end(400)}
  const headers={"cache-control":"no-store","x-content-type-options":"nosniff","referrer-policy":"no-referrer","cross-origin-resource-policy":"same-origin"}
  const id=parts.shift(),doc=docs.get(id)
  if(doc!==undefined){
   if(parts.join("/")!=="")return end(404)
   res.writeHead(200,{...headers,"content-type":TYPES.html});return res.end(req.method==="HEAD"?undefined:doc)
  }
  const site=sites.get(id),rest=parts.join("/")
  if(!site||/[\0\\:]/.test(rest)||hidden(rest))return end(404)
  try{
   let path=await realpath(resolve(site.root,rest)),info=await stat(path)
   if(info.isDirectory()){
    if(!rest.endsWith("/")&&rest){res.writeHead(302,{...headers,location:"/"+id+"/"+rest.split("/").map(encodeURIComponent).join("/")+"/"});return res.end()}
    path=await realpath(join(path,"index.html"));info=await stat(path)
   }
   if(!info.isFile()||!inside(site.root,path)||hidden(relative(site.root,path)))return end(404)
   const ext=extname(path).slice(1).toLowerCase(),type=TYPES[ext]||(site.folders.some(f=>inside(f,path))?DATA[ext]:undefined)
   if(!type)return end(404)
   const base={...headers,"content-type":type,"accept-ranges":"bytes"},range=/^bytes=(\d*)-(\d*)$/.exec(req.headers.range||"")
   let start=0,stop=info.size-1,code=200
   // 影片與音訊拖曳時間軸需要分段讀取。
   if(range&&(range[1]||range[2])&&info.size){
    if(range[1]){start=+range[1];if(range[2])stop=Math.min(stop,+range[2])}else start=Math.max(0,info.size-+range[2])
    if(start>stop){res.writeHead(416,{...headers,"content-range":"bytes */"+info.size});return res.end()}
    code=206;base["content-range"]="bytes "+start+"-"+stop+"/"+info.size
   }
   res.writeHead(code,{...base,"content-length":info.size?stop-start+1:0})
   if(req.method==="HEAD"||!info.size)return res.end()
   const stream=createReadStream(path,{start,end:stop})
   stream.on("error",()=>res.destroy());res.on("close",()=>stream.destroy());stream.pipe(res)
  }catch{if(!res.headersSent)end(404,"找不到檔案");else res.destroy()}
 }
 const start=()=>starting??=new Promise((done,fail)=>{
  server=createServer((q,r)=>{answer(q,r).catch(()=>r.destroy())})
  server.on("error",e=>{starting=undefined;fail(e)})
  server.listen(0,"127.0.0.1",()=>{port=server.address().port;server.unref?.();done()})
 })
 async function open(input){
  const text=String(input||"").trim()
  if(!text||/^[\\/]{2}/.test(text)||!isPage(text))return {ok:false,reason:"只能開啟本機的 HTML 檔案。"}
  let path
  try{path=await realpath(resolve(directory,text));if(!(await stat(path)).isFile()||!isPage(path))throw 0}catch{return {ok:false,reason:"找不到這個檔案："+text}}
  const folder=dirname(path)
  let work;try{work=await realpath(directory)}catch{work=folder}
  // 工作資料夾是家目錄或磁碟根目錄時範圍太大，只開放網頁所在的資料夾。
  const broad=work===parse(work).root||inside(work,home),root=!broad&&inside(work,path)&&!hidden(relative(work,path))?work:folder
  await start()
  let found=[...sites].find(([,s])=>s.root===root)
  if(!found){found=[token(),{root,folders:[]}];sites.set(...found)}
  if(!found[1].folders.includes(folder))found[1].folders.push(folder)
  return {ok:true,url:"http://127.0.0.1:"+port+"/"+found[0]+"/"+relative(root,path).split(sep).map(encodeURIComponent).join("/")}
 }
 async function page(html){
  await start();const id=token();docs.set(id,html)
  if(docs.size>12)docs.delete(docs.keys().next().value)
  return {ok:true,url:"http://127.0.0.1:"+port+"/"+id+"/"}
 }
 /** 專案裡的網頁，最近改過的在前。範圍太大的資料夾只看第一層。 */
 async function list(){
  let work;try{work=await realpath(directory)}catch{return {ok:true,files:[]}}
  const deep=work===parse(work).root||inside(work,home)?0:5,out=[];let left=4000
  const walk=async(dir,depth)=>{
   let rows;try{rows=await readdir(dir,{withFileTypes:true})}catch{return}
   for(const r of rows){
    if(left--<=0)return
    if(r.name.startsWith(".")||r.isSymbolicLink())continue
    const path=join(dir,r.name)
    if(r.isDirectory()){if(depth<deep&&!SKIP.has(r.name))await walk(path,depth+1)}
    else if(r.isFile()&&isPage(r.name)){try{out.push({path:relative(work,path).replace(/\\/g,"/"),time:(await stat(path)).mtimeMs})}catch{}}
   }
  }
  await walk(work,0)
  return {ok:true,files:out.sort((a,b)=>b.time-a.time).slice(0,40),more:out.length>40}
 }
 return {open,page,list,dispose(){sites.clear();docs.clear();server?.close();server?.closeAllConnections?.();server=starting=undefined}}
}

const output={type:"object",additionalProperties:true}
const object=(properties)=>({type:"object",properties,required:Object.keys(properties),additionalProperties:false})
export const previewRpc={
 previewOpen:{input:object({path:{type:"string",maxLength:2000}}),output},
 previewPage:{input:object({html:{type:"string",maxLength:PAGE_LIMIT}}),output},
 previewList:{input:object({}),output},
}
export const previewMethods=service=>({previewOpen:i=>service.open(i.path),previewPage:i=>service.page(i.html),previewList:()=>service.list()})
