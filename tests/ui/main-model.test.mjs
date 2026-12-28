import test from "node:test"
import assert from "node:assert/strict"
import {readFileSync} from "node:fs"
import {stripTypeScriptTypes} from "node:module"
const code=stripTypeScriptTypes(readFileSync(new URL("../../plugins/main-model/init.ts",import.meta.url),"utf8")).replace(/^import .*$/gm,"").replace("export default plugin.defineWindow(","setup=(").replace(/^export /gm,"")
const signal=()=>{const l=[];return {Connect:f=>l.push(f),Fire:(...a)=>l.forEach(f=>f(...a))}}
const A={providerId:"p",modelId:"a",name:"A",providerName:"P"},B={...A,modelId:"b",name:"B"}
async function boot({choice=null,kind="draft",list=[A,B],active=true}={}){
 const h={choice,route:{kind,directory:"E:/w"},list,active,model:{...A},sets:[],timers:[],slots:{},pages:{},commands:{},route$:signal(),sent:signal(),changed:signal()}
 const add=b=>s=>{b[s.id]=s;return {Refresh(){}}}
 const S={App:{Route:()=>h.route,RouteChanged:h.route$},Composer:{Active:()=>h.active,Model:()=>h.model,SetModel:(p,m,v)=>{h.sets.push([p,m,v]);h.model={providerId:p,modelId:m,variant:v,name:m}},Submitted:h.sent},
  Models:{List:()=>h.list,Changed:h.changed},Toast:{Info(){}},Store:{Value:()=>({Get:()=>h.choice,Set:v=>{h.choice=v}})},
  Server:{RequestAsync:async()=>({ok:true,json:{data:[{providerID:"p",id:"b",variants:[{id:"high"},{id:"low"}]}]}})}}
 const ctx={GetService:n=>S[n],AddSlot:add(h.slots),AddSettingsPage:add(h.pages),AddCommand:add(h.commands),Disposing:signal()}
 const ui=new Proxy({},{get:(_,kind)=>(a,b)=>typeof a==="string"?{kind,text:a,props:b||{}}:{kind,props:a,children:b}})
 const jobs=[]
 h.variantsOf=new Function("ui","ctx","follow","frame","setTimeout","clearTimeout","task","let setup;"+code+"\nsetup(ctx);return variantsOf")(ui,ctx,x=>x,ui.frame,f=>{h.timers.push(f);return h.timers.length},i=>{h.timers[i-1]=null},{spawn:f=>jobs.push(f())})
 h.jobs=jobs
 h.tick=()=>{const t=h.timers;h.timers=[];t.forEach(f=>f?.())}
 h.go=r=>{h.route={directory:"E:/w",...r};h.route$.Fire(h.route)}
 h.find=(n,k)=>{if(!n)return;if(n.props?.key===k)return n;for(const c of n.children||[]){const f=c&&h.find(c,k);if(f)return f}}
 h.card=(width=2048,height=1113)=>h.slots["roles-card"].render({Handler:f=>f},{width,height})
 return h
}
const pick={providerId:"p",modelId:"b",variant:"high"}
test("每個新對話套用一次；手動改過不蓋掉；既有對話不動",async()=>{
 const h=await boot({choice:pick});assert.deepEqual(h.sets,[["p","b","high"]]);h.tick()
 h.model={...A};h.go({kind:"settings",settingsPage:"roles"});h.go({kind:"draft"});h.tick();assert.equal(h.sets.length,1,"手動選擇保留")
 h.go({kind:"session"});h.tick();assert.equal(h.sets.length,1);h.go({kind:"draft"});assert.equal(h.sets.length,2)
 h.sent.Fire({});h.model={...A};h.go({kind:"draft"});assert.equal(h.sets.length,3)
})
test("輸入框還沒好會重試；原生還原舊模型時再套一次；沒設定或模型不存在就不動",async()=>{
 const h=await boot({choice:pick,active:false});assert.equal(h.sets.length,0);h.active=true;h.tick();assert.equal(h.sets.length,1);h.model={...A};h.tick();assert.equal(h.sets.length,2)
 assert.equal((await boot()).sets.length,0)
 const k=await boot({choice:pick,list:[A]});for(let i=0;i<30;i++)k.tick();assert.equal(k.sets.length,0);assert.equal(k.timers.filter(Boolean).length,0)
})
test("角色頁顯示卡片，可選模型、強度與重設；其他頁不顯示",async()=>{
 const h=await boot();assert.equal(h.jobs.length,0);assert.equal(h.card(),null);h.go({kind:"settings",settingsPage:"extensions"});assert.equal(h.card(),null)
 for(const page of ["agent-parity","agent-parity:settings","agent-parity/settings","usageboard:usage"]){h.go({kind:"settings",settingsPage:page});assert.equal(h.card(),null,page)}
 h.go({kind:"settings",settingsPage:"roles"});assert.equal(h.card().props.pin.left,922);assert.equal(h.jobs.length,1,"打開設定頁才查強度");await Promise.all(h.jobs);assert.equal(h.card(900),null)
 h.find(h.card(),"model").props.onChange({value:'["p","b"]'});assert.deepEqual(h.choice,{providerId:"p",modelId:"b"})
 h.find(h.card(),"variant").props.onChange({value:"high"});assert.deepEqual(h.choice,pick)
 h.find(h.card(),"reset").props.onPress();assert.equal(h.choice,null)
 assert.ok(h.find(h.pages["main-model"].render({Handler:f=>f}),"model"));assert.deepEqual(h.variantsOf({x:1}),{})
})
