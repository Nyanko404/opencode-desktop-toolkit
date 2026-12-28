import plugin from "@opencode/plugin"
import ui from "@opencode/ui"
import {follow,frame} from "./skin"

type Choice={providerId:string,modelId:string,variant?:string}
const keyOf=(m:{providerId:string,modelId:string})=>JSON.stringify([m.providerId,m.modelId])
// 模型清單的回應裡，每個模型可選的強度；格式不符時當作沒有。
export function variantsOf(json:any):Record<string,string[]>{
 const out:Record<string,string[]>={},list=Array.isArray(json)?json:json?.data
 if(!Array.isArray(list))return out
 for(const m of list){
  const provider=m?.providerID??m?.providerId,id=m?.id??m?.modelID,v=m?.variants
  if(typeof provider!=="string"||typeof id!=="string"||!v)continue
  const names=(Array.isArray(v)?v.map((x:any)=>typeof x==="string"?x:x?.id):Object.keys(v)).filter((x:any)=>typeof x==="string"&&x)
  if(names.length)out[keyOf({providerId:provider,modelId:id})]=names
 }
 return out
}

export default plugin.defineWindow(raw=>{
 const ctx=follow(raw)
 const app=ctx.GetService("App"),composer=ctx.GetService("Composer"),models=ctx.GetService("Models"),server=ctx.GetService("Server"),toast=ctx.GetService("Toast")
 const choice=ctx.GetService("Store").Value<Choice|null>("choice",null)
 let variants:Record<string,string[]>={},asked=false
 async function loadVariants(){
  try{const r=await server.RequestAsync("GET","/api/model");if(r.ok)variants=variantsOf(r.json)}catch{}
  redraw()
 }
 const listed=(c:Choice)=>models.List().some(m=>keyOf(m)===keyOf(c))

 // ── 新對話套用主模型 ──
 // 每個新對話只套用一次，之後手動改的模型不會被蓋掉。
 let done="",timer:number|undefined
 const isDraft=()=>{const k=app.Route().kind;return k==="draft"||k==="home"}
 const place=()=>"draft:"+(app.Route().directory||"")
 const same=(c:Choice)=>{const m=composer.Model();return !!m&&keyOf(m)===keyOf(c)&&(!c.variant||m.variant===c.variant)}
 const halt=()=>{if(timer!==undefined){clearTimeout(timer);timer=undefined}}
 function apply(left=20){
  halt()
  const c=choice.Get()
  if(!c||!isDraft()||done===place())return
  // 剛開啟時輸入框或模型清單可能還沒好，稍後再試。
  if(!composer.Active()||!listed(c)){if(left>0)timer=setTimeout(()=>apply(left-1),250);return}
  done=place()
  const before=composer.Model()
  if(!same(c))composer.SetModel(c.providerId,c.modelId,c.variant)
  // 原生可能晚一步還原舊模型；只有還原成原本那個才再套一次。
  timer=setTimeout(()=>{
   timer=undefined
   const now=composer.Model()
   if(isDraft()&&!same(c)&&before&&now&&keyOf(now)===keyOf(before)&&now.variant===before.variant)composer.SetModel(c.providerId,c.modelId,c.variant)
  },400)
 }
 app.RouteChanged.Connect(r=>{if(r.kind==="session")done="";apply();redraw()})
 composer.Submitted.Connect(()=>{done="";halt()})
 models.Changed.Connect(()=>{apply();redraw()})
 ctx.Disposing.Connect(halt)

 // ── 選擇主模型 ──
 function save(c:Choice|null){choice.Set(c);done="";apply();redraw()}
 function row(v:View){
  // 打開設定頁才查可選的強度。
  if(!asked){asked=true;task.spawn(loadVariants)}
  const c=choice.Get(),list=[...models.List()].sort((a,b)=>(a.providerName||a.providerId).localeCompare(b.providerName||b.providerId)||a.name.localeCompare(b.name))
  const options=[{value:"",label:"沿用上次選擇"},...list.map(m=>({value:keyOf(m),label:(m.providerName||m.providerId)+" / "+m.name}))]
  if(c&&!listed(c))options.push({value:keyOf(c),label:c.modelId+"（目前無法使用）"})
  const names=c?[...new Set([...(variants[keyOf(c)]||[]),...(c.variant?[c.variant]:[])])]:[]
  return ui.frame({key:"main-model-row",direction:"row",w:"full",align:"center",gap:12},[
   ui.frame({grow:1,w:1,gap:2},[ui.text("主模型",{size:13,weight:"medium"}),ui.text("每次新對話預設使用的模型",{size:13,color:"text-weak"})]),
   c&&ui.button({key:"reset",text:"重設",variant:"ghost-muted",onPress:v.Handler(()=>save(null))}),
   ui.select({key:"model",label:"主模型",maxW:300,value:c?keyOf(c):"",options,onChange:v.Handler(e=>{
    if(!e.value){save(null);return}
    const m=models.List().find(x=>keyOf(x)===e.value)
    if(m)save({providerId:m.providerId,modelId:m.modelId})
   })}),
   c&&names.length>0&&ui.select({key:"variant",label:"主模型強度",value:c.variant||"",options:[{value:"",label:"預設強度"},...names.map(n=>({value:n,label:n}))],onChange:v.Handler(e=>save({providerId:c.providerId,modelId:c.modelId,...(e.value?{variant:e.value}:{})}))})])
 }
 // 「角色」頁不開放外掛加內容，所以疊在「背景」卡片下方；視窗太小會蓋到東西時不顯示，改用偏好設定裡的同一項。
 // 名稱裡剛好有 agent 的外掛頁（例如 agent-parity）不算。
 const onRoles=()=>{const r=app.Route(),page=r.settingsPage||"";return r.kind==="settings"&&/role|agent/i.test(page)&&!/agent-/i.test(page)}
 const overlay=ctx.AddSlot({id:"roles-card",at:"window.overlay",render:(v,p)=>{
  const w=p.width||0,h=p.height||0
  if(!onRoles()||w<1300||h<680)return null
  return ui.frame({key:"main-model",pin:{top:526,left:Math.round((w+226)/2-215.5)},w:720,gap:14},[
   ui.text("新對話",{size:13,weight:"medium"}),
   frame({w:"full",px:20,py:20,radius:8,fill:"surface-1",border:"border-weak",borderWidth:1},[row(v)])])
 }})
 const section=ctx.AddSettingsPage({id:"main-model",title:"主模型",page:"general",entries:[{id:"main-model",title:"主模型",description:"每次新對話預設使用的模型"}],render:v=>frame({w:"full",px:20,py:20,radius:8,fill:"surface-1",border:"border-weak",borderWidth:1},[row(v)])})
 function redraw(){overlay.Refresh();section.Refresh()}
 ctx.AddCommand({id:"use-current",title:"把目前模型設為主模型",group:"模型",run:()=>{
  const m=composer.Model()
  if(!m){toast.Info("目前沒有選擇模型");return}
  save({providerId:m.providerId,modelId:m.modelId,...(m.variant?{variant:m.variant}:{})});toast.Info("已設為主模型",m.name+(m.variant?" "+m.variant:""))
 }})
 apply()
})
