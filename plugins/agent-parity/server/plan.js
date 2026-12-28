/** 代理工具箱的伺服器端：讀取最新回合、把審閱結果送進對話。只由視窗端的按鈕呼叫。 */
import {summarize,overview,digests,millis as at,latestTurn,agentBeforePlan} from "./result.js"

export const SEND_LIMIT=40000

const list=value=>Array.isArray(value)?value:Array.isArray(value?.data)?value.data:[]
const samePath=(a,b,platform=process.platform)=>{
 const norm=p=>{const s=String(p).replace(/\\/g,"/").replace(/(.)\/+$/,"$1");return platform==="win32"?s.toLowerCase():s}
 return !!a&&!!b&&norm(a)===norm(b)
}
/** 工作中：最後一次開始比最後一次閒置新，或回合還在呼叫工具。 */
export function isBusy(session,messages){
 const time=session?.time||{}
 if(at(time.busy)>at(time.idle))return true
 const last=latestTurn(messages).assistants.at(-1)
 return !!last&&!last.time?.completed&&!last.error
}

export function planMethods(ctx,mask){
 const sending=new Set(),sent=new Set()
 /** 工作階段必須屬於呼叫端的工作目錄。 */
 async function owned(sessionID){
  let session
  try{session=await ctx.session.get({sessionID})}catch{return null}
  session=session?.data??session
  return session&&samePath(session.location?.directory,ctx.location.directory)?session:null
 }
 const read=async sessionID=>list(await ctx.session.context({sessionID}))
 const refuse=reason=>({ok:false,reason})

 async function turnLatest(input){
  const session=await owned(input.sessionID)
  if(!session)return refuse("這個工作階段不屬於目前的工作目錄。")
  const messages=await read(input.sessionID)
  const options={directory:session.location.directory,mask},busy=isBusy(session,messages)
  // 執行中會定期來讀，只給概覽就好，重點列等回合結束再整理。
  return {ok:true,busy,turn:summarize(messages,options),overview:overview(messages,options),digests:busy?null:digests(messages,options)}
 }

 /** 要切回的代理必須存在；接受 id 或顯示名稱。 */
 async function findAgent(wanted){
  if(!wanted)return null
  const agents=list(await ctx.agent.list({})),key=String(wanted).toLowerCase()
  const found=agents.find(a=>a.id===wanted)||agents.find(a=>String(a.id).toLowerCase()===key||String(a.name||"").toLowerCase()===key)
  return found?found.id:null
 }

 async function deliver(input){
  const {sessionID,messageID,mode}=input,text=input.text.trim()
  if(mode!=="revise"&&mode!=="execute")return refuse("不支援的送出方式。")
  if(!text)return refuse("沒有可送出的內容。")
  if(text.length>SEND_LIMIT)return refuse("內容超過 "+SEND_LIMIT+" 字，請精簡留言。")
  const session=await owned(sessionID)
  if(!session)return refuse("這個工作階段不屬於目前的工作目錄。")
  const key=sessionID+"|"+messageID
  if(sent.has(key))return refuse("這份計畫已經送出過。")
  const messages=await read(sessionID)
  if(isBusy(session,messages))return refuse("對話正在進行中，請等回覆完成再送出。")
  const turn=summarize(messages,{directory:session.location.directory,mask})
  if(!turn||!turn.messageIds.includes(messageID)||turn.agent!=="plan"||!turn.completed)return refuse("這份計畫已不是最新版本，未送出。")
  let target="plan"
  if(mode==="execute"){
   target=await findAgent(input.agent)||await findAgent(agentBeforePlan(messages))||await findAgent("build")
   if(!target||target==="plan")return refuse("找不到可以執行計畫的代理。")
  }
  const before=session.agent
  if(before!==target)await ctx.session.switchAgent({sessionID,agent:target})
  try{
   await ctx.session.prompt({sessionID,text})
  }catch(e){
   if(before&&before!==target)await ctx.session.switchAgent({sessionID,agent:before}).catch(()=>{})
   return refuse("送出失敗："+mask(String(e?.message||e)).slice(0,300))
  }
  sent.add(key)
  if(sent.size>200)sent.delete(sent.values().next().value)
  return {ok:true,agent:target}
 }
 /** 同一個工作階段一次只送一件，連點不會送兩次。 */
 async function planSend(input){
  if(sending.has(input.sessionID))return refuse("正在送出，請稍候。")
  sending.add(input.sessionID)
  try{return await deliver(input)}
  finally{sending.delete(input.sessionID)}
 }
 return {turnLatest,planSend}
}
