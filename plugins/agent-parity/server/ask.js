/** 把程式碼旁的留言組成一則修改要求送進對話。 */
import {realpath,stat,readFile} from "node:fs/promises"
import {resolve,relative,isAbsolute,sep} from "node:path"
import {isBusy} from "./plan.js"

const list=value=>Array.isArray(value)?value:Array.isArray(value?.data)?value.data:[]
const same=(a,b)=>{const n=p=>{const s=String(p||"").replace(/\\/g,"/").replace(/\/+$/,"");return process.platform==="win32"?s.toLowerCase():s};return !!a&&!!b&&n(a)===n(b)}
/** 附上目前內容，行號事後移動時模型仍找得到位置。隱藏檔（如 .env）與專案外的檔案不讀。 */
async function lines(root,file,from,to){
 if(file.split(/[\\/]/).some(p=>p.startsWith(".")))return ""
 try{
  const base=await realpath(root),path=await realpath(resolve(base,file)),r=relative(base,path)
  if(!r||isAbsolute(r)||r===".."||r.startsWith(".."+sep)||r.split(sep).some(p=>p.startsWith(".")))return ""
  const info=await stat(path)
  if(!info.isFile()||info.size>1000000)return ""
  return (await readFile(path,"utf8")).split(/\r?\n/).slice(from-1,Math.min(to,from+39)).join("\n").slice(0,4000)
 }catch{return ""}
}
export async function askMessage(root,items){
 const parts=[]
 for(const c of items){
  const from=Math.max(1,c.startLine),to=Math.max(from,c.stopLine),old=c.side==="old"
  const code=old?"":await lines(root,c.file,from,to),fence="`".repeat(Math.max(3,...[...code.matchAll(/`+/g)].map(m=>m[0].length+1)))
  parts.push("檔案 `"+c.file+"` "+(old?"變更前的":"")+"第 "+from+(to>from?"–"+to:"")+" 行："+(code?"\n"+fence+"\n"+code+"\n"+fence:"")+"\n要求："+c.comment.trim())
 }
 return "請直接修改程式碼，只處理下列標註的地方與必要的連帶修改。\n\n"+parts.join("\n\n")
}
export function askMethods(ctx){
 const sending=new Set(),refuse=reason=>({ok:false,reason})
 return {async askEdit({sessionID,items}){
  if(!items.length||items.some(c=>!c.comment.trim()))return refuse("留言沒有內容。")
  if(sending.has(sessionID))return refuse("正在送出，請稍候。")
  sending.add(sessionID)
  try{
   let session=await ctx.session.get({sessionID});session=session?.data??session
   if(!session||!same(session.location?.directory,ctx.location.directory))return refuse("這個工作階段不屬於目前的工作目錄。")
   const text=await askMessage(session.location.directory,items),busy=isBusy(session,list(await ctx.session.context({sessionID})))
   // 對話還在跑就排在後面，不打斷。
   await ctx.session.prompt({sessionID,text,...(busy?{delivery:"queue"}:{})})
   return {ok:true,queued:busy}
  }catch(e){return refuse("送出失敗："+String(e?.message||e).slice(0,300))}
  finally{sending.delete(sessionID)}
 }}
}
