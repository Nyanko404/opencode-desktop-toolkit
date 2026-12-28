/** 用 OpenCode 內建瀏覽器開網頁。本機 HTML 走伺服器端的預覽網址，外部函式庫才不會被擋。 */
import ui from "@opencode/ui"
import {frame,look} from "./skin"

export type Browse={url(sessionId:string,url:string):void,file(sessionId:string,directory:string,path:string):Promise<void>,page(sessionId:string,directory:string,html:string):Promise<void>}
type Files={phase:"idle"|"loading"|"ready"|"error",error:string,files:{path:string,time:number}[],more:boolean}

/** 把連結轉成本機 HTML 路徑；不是就回傳 null。 */
export function htmlPath(href:string,base=""):string|null{
 let s=href.trim().replace(/[?#].*$/,"")
 if(/^file:\/\//i.test(s)){s=s.replace(/^file:\/\/(localhost)?/i,"");if(/^\/[A-Za-z]:/.test(s))s=s.slice(1);try{s=decodeURIComponent(s)}catch{}}
 else if(/^[a-z][a-z0-9+.-]+:/i.test(s))return null
 if(!/\.html?$/i.test(s)||/^[\\/]{2}/.test(s))return null
 return base&&!/^([A-Za-z]:|[\\/])/.test(s)?base.replace(/[\\/]+$/,"")+"/"+s:s
}
/** 網址列輸入：網址、localhost、檔案路徑，其餘當成搜尋。 */
export function destination(text:string):{url?:string,file?:string}{
 const s=text.trim()
 if(/^https?:\/\//i.test(s))return {url:s}
 const file=htmlPath(s)
 if(file&&(/^file:/i.test(s)||/^[A-Za-z]:/.test(s)||/[\\/]/.test(s)&&!/^[\w-]+(\.[\w-]+)+\//.test(s)||!/[\\/]/.test(s)))return {file}
 if(/^:\d+/.test(s))return {url:"http://localhost"+s}
 if(/^(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(s))return {url:"http://"+s}
 if(/^[^\s/]+\.[^\s/.]{2,}(:\d+)?(\/\S*)?$/.test(s))return {url:"https://"+s}
 return {url:"https://www.google.com/search?q="+encodeURIComponent(s)}
}

export function registerBrowse(env:{ctx:WindowContext,raw:WindowContext,redraw:()=>void,changed:{Version():number},kit:any}):Browse{
 const {ctx,raw,redraw,changed,kit}=env,{page,heading,note,empty,button,line}=kit
 const Server=ctx.GetService("Server"),Sessions=ctx.GetService("Sessions"),System=ctx.GetService("System"),T=ctx.GetService("Toast"),Layout=ctx.GetService("Layout")
 const contract:any=(()=>{try{return (ctx.GetService("Contracts") as any).Use("browser")}catch{return null}})()
 const lists=new Map<string,Files>(),address=ctx.CreateEditor()
 async function call(directory:string,method:string,input:object){
  const r=await Server.RpcAsync("agent-parity",method,input,{directory,timeout:15}),out=r.ok?(r.json?.output??r.json?.data??r.json):undefined
  if(!out)throw Error("伺服器端外掛沒有回應。")
  return out
 }
 function url(sessionId:string,target:string){
  try{const b=contract?.Get();if(b&&b.canOpen(sessionId)){b.open(sessionId,target);return}}catch{}
  // 內建瀏覽器不能用時才開外部瀏覽器。
  System.OpenExternal(target)
 }
 const through=async(sessionId:string,directory:string,method:string,input:object)=>{
  try{const r=await call(directory,method,input);if(r.ok)url(sessionId,r.url);else T.Error("無法開啟網頁",r.reason)}catch(e){T.Error("無法開啟網頁",e instanceof Error?e.message:String(e))}
 }
 const api:Browse={url,file:(s,d,path)=>through(s,d,"previewOpen",{path}),page:(s,d,html)=>through(s,d,"previewPage",{html})}

 raw.AddLinkHandler({id:"html",priority:20,match:l=>!!htmlPath(l.href)&&!!Sessions.Routed()?.directory,open:l=>{
  const s=Sessions.Routed();if(!s)return
  const path=htmlPath(l.href,l.base);if(path)task.spawn(()=>api.file(l.sessionId||s.id,s.directory,path))
 }})

 async function load(directory:string){
  const st=lists.get(directory)||{phase:"idle",error:"",files:[],more:false} as Files
  lists.set(directory,st);if(st.phase!=="ready")st.phase="loading"
  redraw()
  try{const r=await call(directory,"previewList",{});st.files=r.files;st.more=!!r.more;st.phase="ready"}catch(e){st.phase="error";st.error=e instanceof Error?e.message:String(e)}
  redraw()
 }
 function go(sessionId:string,directory:string){
  const text=address.Text().trim();if(!text)return
  const to=destination(text)
  if(to.file)task.spawn(()=>api.file(sessionId,directory,to.file!));else url(sessionId,to.url!)
 }
 ctx.AddPanel({id:"web",title:"網頁",icon:"globe",width:560,description:"開網址，或正確顯示專案裡的 HTML",render:(v,p)=>{
  changed.Version()
  const id=p.sessionId,dir=p.directory
  if(!id||!dir)return empty("網頁","請先開啟一個工作階段。")
  const st=lists.get(dir)
  if(!st)task.defer(()=>task.spawn(()=>load(dir)))
  const l=look()
  return page([heading("網頁"),
   frame({direction:"row",w:"full",align:"center",gap:8},[
    ui.field({editor:address,placeholder:"網址、localhost:3000、HTML 檔案路徑或搜尋文字",grow:1,w:1,label:"網址",onSubmit:v.Handler(()=>go(id,dir))}),
    button(v,"開啟",()=>go(id,dir),false,"primary")]),
   line([ui.text("專案裡的 HTML",{size:12,color:l.weak,grow:1,w:1}),ui.iconButton({icon:"outline-reset",label:"重新整理清單",size:"small",variant:"ghost",onPress:v.Handler(()=>{task.spawn(()=>load(dir))})})]),
   (!st||st.phase==="loading")&&note("讀取中…"),st?.phase==="error"&&note(st.error),
   st?.phase==="ready"&&!st.files.length&&note("這個專案還沒有 HTML 檔案。請 AI 做網頁後按重新整理。"),
   ...(st?.files||[]).map(f=>frame({key:"f:"+f.path,direction:"row",w:"full",align:"center",gap:8,px:10,py:8,radius:8,fill:l.card,hover:l.tile,role:"button",focusable:true,cursor:"pointer",label:"開啟 "+f.path,onPress:v.Handler(()=>{task.spawn(()=>api.file(id,dir,f.path))})},[
    ui.icon("globe",{size:16,color:l.blue}),
    ui.frame({grow:1,w:1,gap:1},[ui.text(f.path.split("/").pop()!,{size:13,color:l.text,truncate:true}),f.path.includes("/")&&ui.text(f.path.split("/").slice(0,-1).join("/"),{size:11,color:l.weak,truncate:true})]),
    ui.icon("chevron-right",{size:14,color:l.weak})])),
   st?.more&&note("只列出最近改過的 40 個。")])
 }})
 ctx.AddCommand({id:"open-web",title:"開啟網頁面板",group:"代理工具箱",run:()=>{if(Sessions.Routed())Layout.OpenPanel("web");else T.Info("請先開啟一個工作階段")}})
 return api
}
