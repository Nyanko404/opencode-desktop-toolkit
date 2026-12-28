/** 危險動作防護的設定區塊（在代理工具箱設定頁）。開關只能由這裡的按鈕改。 */
type Category={id:string,label:string,locked:boolean,allowed:boolean}
type Data={ok:boolean,reason?:string,enabled:boolean,categories:Category[],log:{category:string,time:number,tool:string}[]}

// 執行環境的 toLocaleString 會變成 UTC 格式，自己組本地時間。
const stamp=(ms:number)=>{const d=new Date(ms),p=(n:number)=>String(n).padStart(2,"0");return d.getFullYear()+"-"+p(d.getMonth()+1)+"-"+p(d.getDate())+" "+p(d.getHours())+":"+p(d.getMinutes())}
export function registerSafety(env:{ctx:WindowContext,ui:any,redraw:()=>void,kit:any,directory:()=>string}){
 const {ctx,ui,redraw,kit,directory}=env
 const {heading,note,button,line}=kit
 const Server=ctx.GetService("Server"),D=ctx.GetService("Dialog"),T=ctx.GetService("Toast")
 let data:Data|null=null,phase:"idle"|"loading"|"ready"|"error"="idle"

 async function request(method:string,input:object){
  const dir=directory()
  try{
   if(!dir)throw Error("請先開啟專案中的對話。")
   const r=await Server.RpcAsync("agent-parity",method,input,{directory:dir,timeout:15})
   const out=r.ok?(r.json?.output??r.json?.data??r.json):undefined
   if(!out?.ok||!Array.isArray(out.categories))throw Error(out?.reason||"伺服器端外掛沒有回應。")
   data=out;phase="ready"
  }catch(e){
   phase="error"
   T.Error("危險動作防護",e instanceof Error?e.message:String(e))
  }
  redraw()
 }
 async function toggle(enabled:boolean){
  if(!enabled&&!await D.ConfirmAsync({title:"關閉危險動作防護？",
   body:"關閉後，寄信、刪除、git push、遞迴刪除、專案外寫入等動作只照 OpenCode 原本的權限設定；若你已全部允許，代理會直接執行，不再詢問。所有專案一起生效。",
   confirmLabel:"關閉防護",cancelLabel:"取消",destructive:true})){redraw();return}
  await request("safetySet",{enabled,confirm:!enabled})
 }
 async function allow(category:Category,allowed:boolean){
  if(allowed&&!await D.ConfirmAsync({title:"不再攔「"+category.label+"」？",body:"之後這類動作只照 OpenCode 原本的權限設定，所有專案一起生效。可隨時改回。",
   confirmLabel:"放行",cancelLabel:"取消",destructive:true})){redraw();return}
  await request("safetySet",{category:category.id,allowed})
 }

 let showRules=false
 function section(v:View):any[]{
  if(phase==="idle"){phase="loading";task.defer(()=>task.spawn(()=>request("safetyGet",{})))}
  const current=data
  return [
   heading("危險動作防護"),
   note("預設開啟，所有專案適用。寄信、刪除、git push、遞迴刪除、發佈部署、專案外寫入等動作一律改為詢問，即使你選了全部允許。\n按「永遠允許」對這些動作不會生效，下次仍會問；要永久放行請用下面的個別規則（寄信與付款類不提供）。\n這是防誤觸，不是沙箱：腳本內部做的事看不到。"),
   !current&&(phase==="error"?button(v,"重新讀取防護設定",()=>{phase="idle";redraw()}):note("讀取防護設定…")),
   !!current&&line([ui.switch({checked:current.enabled,label:"啟用危險動作防護",onChange:v.Handler((event:any)=>{task.spawn(()=>toggle(event.checked??!current.enabled))})}),
    ui.text(current.enabled?"防護中":"已關閉",{size:12,color:current.enabled?"status-success":"status-danger"})]),
   !!current&&line([button(v,showRules?"收合個別規則":"個別規則",()=>{showRules=!showRules;redraw()})]),
   ...(current&&showRules?current.categories.map(c=>line([
    ui.text(c.label+(c.allowed?"（已放行）":""),{key:"rule:"+c.id,size:12,grow:1,w:1,wrap:true}),
    c.locked?ui.text("一律詢問",{size:12,color:"text-weak"}):button(v,c.allowed?"改回詢問":"放行",()=>allow(c,!c.allowed),false,undefined,c.id)
   ])):[]),
   !!current&&ui.text("最近攔下的動作（只記類別、時間、工具名）",{size:12,color:"text-weak"}),
   !!current&&!current.log.length&&note("目前沒有紀錄。"),
   ...(current?current.log.slice(0,10).map((entry,i)=>ui.text(stamp(entry.time)+"　"+(current.categories.find(c=>c.id===entry.category)?.label||entry.category)+"　"+entry.tool,{key:"log:"+i,size:12,wrap:true})):[]),
   !!current&&line([button(v,"重新整理紀錄",()=>request("safetyGet",{}))])
  ]
 }
 return {section}
}
