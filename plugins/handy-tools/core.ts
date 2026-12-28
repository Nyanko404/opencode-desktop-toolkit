// 純邏輯：排程、清單、匯入匯出與文字工具。不使用任何外掛 API。
export type Cond="time"|"mmd"
export type Status="wait"|"sending"|"sent"|"missed"|"failed"
export type Later={id:string,server:string,sessionId:string,title:string,text:string,cond:Cond,due?:number,seen?:boolean,now?:boolean,status:Status,note?:string,created:number}
export type Snippet={id:string,kind:"prompt"|"code",name:string,text:string,tags:string[]}
export type Mark={id:string,server:string,sessionId:string,messageId:string,title:string,note:string,at:number}
export type Timer={phase:"work"|"rest",end:number,done?:boolean}

/** 超過這段時間才輪到的定時項目視為錯過，不自動補送。 */
export const GRACE=120000

/** 決定一筆待辦現在要做什麼。startup 表示程式剛啟動。mmd 為 null 代表這次沒有查到狀態。 */
export function decide(item:Later,now:number,mmd:boolean|null,startup=false):"send"|"miss"|"seen"|"none"{
 if(item.status!=="wait")return "none"
 if(item.now)return "send"
 if(item.cond==="time"){
  const late=now-(item.due||0)
  if(late<0)return "none"
  return startup||late>GRACE?"miss":"send"
 }
 if(mmd===null)return "none"
 if(mmd)return item.seen?"none":"seen"
 return item.seen?(startup?"miss":"send"):"none"
}
export const isMmd=(tasklist:string)=>/^"(MikuMikuDance|MMD)\.exe",/im.test(tasklist)

/** 接受「30」（分鐘後）、「14:30」（今天，已過則明天）或「2026-12-25 09:00」。 */
export function parseWhen(input:string,now:number):number|null{
 const s=input.trim()
 let m
 if(/^\d{1,5}$/.test(s))return +s>0?now+ +s*60000:null
 if(m=/^(\d{1,2}):(\d{2})$/.exec(s)){
  if(+m[1]>23||+m[2]>59)return null
  const d=new Date(now);d.setHours(+m[1],+m[2],0,0)
  if(d.getTime()<=now)d.setDate(d.getDate()+1)
  return d.getTime()
 }
 if(m=/^(\d{4})-(\d{1,2})-(\d{1,2})[ T](\d{1,2}):(\d{2})$/.exec(s)){
  const d=new Date(+m[1],+m[2]-1,+m[3],+m[4],+m[5])
  if(d.getMonth()!==+m[2]-1||d.getDate()!==+m[3]||+m[4]>23||+m[5]>59||d.getTime()<=now)return null
  return d.getTime()
 }
 return null
}
export function left(ms:number){
 const s=Math.max(0,Math.ceil(ms/1000)),h=Math.floor(s/3600),m=Math.floor(s%3600/60),p=(n:number)=>String(n).padStart(2,"0")
 return (h?h+":"+p(m):m)+":"+p(s%60)
}
export const stamp=(ms:number)=>{const d=new Date(ms),p=(n:number)=>String(n).padStart(2,"0");return d.getFullYear()+"-"+p(d.getMonth()+1)+"-"+p(d.getDate())+" "+p(d.getHours())+":"+p(d.getMinutes())}

export const BUILTIN:Snippet[]=[
 {id:"b1",kind:"prompt",name:"解釋程式",tags:["內建"],text:"請用繁體中文解釋下面這段程式的用途、流程與可能的問題：\n{{程式}}"},
 {id:"b2",kind:"prompt",name:"審查變更",tags:["內建"],text:"請審查目前未提交的變更，只列出實際的錯誤與風險，依嚴重度排序，先不要修改檔案。"},
 {id:"b3",kind:"prompt",name:"找出根本原因",tags:["內建"],text:"遇到錯誤：{{錯誤訊息}}\n請先找出根本原因並說明證據，再提出最小的修正。"},
 {id:"b4",kind:"prompt",name:"補測試",tags:["內建"],text:"請替 {{檔案或功能}} 補上測試，涵蓋正常、邊界與失敗情況，並執行一次。"}
]
export const variables=(text:string)=>[...new Set([...text.matchAll(/\{\{\s*([^{}\n]{1,40}?)\s*\}\}/g)].map(m=>m[1]))]
export const fill=(text:string,values:Record<string,string>)=>text.replace(/\{\{\s*([^{}\n]{1,40}?)\s*\}\}/g,(all,name)=>Object.prototype.hasOwnProperty.call(values,name)?values[name]:all)
export const matches=(query:string,...parts:string[])=>parts.join("\n").toLowerCase().includes(query.trim().toLowerCase())
export const tagsOf=(text:string)=>[...new Set(text.split(/[,，\s]+/).filter(Boolean))].slice(0,10).map(t=>t.slice(0,30))

export const MAX_IMPORT=200000
export const exportSnippets=(list:Snippet[])=>JSON.stringify({type:"handy-tools-snippets",version:1,items:list.map(({kind,name,text,tags})=>({kind,name,text,tags}))},null,1)
/** 驗證匯入內容；任何不合格式的項目都讓整批失敗。 */
export function parseImport(raw:string):Omit<Snippet,"id">[]{
 if(raw.length>MAX_IMPORT)throw Error("內容超過 200,000 字元上限。")
 let data:any
 try{data=JSON.parse(raw)}catch{throw Error("不是有效的 JSON。")}
 if(data?.type!=="handy-tools-snippets"||data.version!==1||!Array.isArray(data.items))throw Error("不是「實用工具」匯出的格式。")
 if(!data.items.length||data.items.length>500)throw Error("項目數量必須在 1 到 500 之間。")
 return data.items.map((x:any,i:number)=>{
  if(!x||(x.kind!=="prompt"&&x.kind!=="code")||typeof x.name!=="string"||!x.name.trim()||x.name.length>100||typeof x.text!=="string"||!x.text||x.text.length>20000
   ||!Array.isArray(x.tags)||x.tags.length>10||x.tags.some((t:any)=>typeof t!=="string"||t.length>30))throw Error("第 "+(i+1)+" 筆格式不正確。")
  return {kind:x.kind,name:x.name.trim(),text:x.text,tags:[...x.tags]}
 })
}
export type Conflict="replace"|"keep"|"skip"
export function mergeImport(list:Snippet[],items:Omit<Snippet,"id">[],mode:Conflict,id:()=>string){
 const out=[...list]
 for(const item of items){
  const at=out.findIndex(x=>x.kind===item.kind&&x.name===item.name)
  if(at<0)out.push({id:id(),...item})
  else if(mode==="replace")out[at]={id:out[at].id,...item}
  else if(mode==="keep"){
   let n=2
   while(out.some(x=>x.kind===item.kind&&x.name===item.name+" ("+n+")"))n++
   out.push({id:id(),...item,name:item.name+" ("+n+")"})
  }
 }
 return out
}

// ---- 文字小工具 ----
export const formatJson=(s:string,compact=false)=>JSON.stringify(JSON.parse(s),null,compact?0:2)
export function diffLines(a:string,b:string){
 const x=a.split(/\r?\n/),y=b.split(/\r?\n/)
 if(x.length>1500||y.length>1500)throw Error("每邊最多 1500 行。")
 const t=Array.from({length:x.length+1},()=>new Uint16Array(y.length+1))
 for(let i=x.length-1;i>=0;i--)for(let j=y.length-1;j>=0;j--)t[i][j]=x[i]===y[j]?t[i+1][j+1]+1:Math.max(t[i+1][j],t[i][j+1])
 const out:string[]=[]
 let i=0,j=0
 while(i<x.length||j<y.length){
  if(i<x.length&&j<y.length&&x[i]===y[j]){out.push("  "+x[i]);i++;j++}
  else if(i<x.length&&(j===y.length||t[i+1][j]>=t[i][j+1]))out.push("- "+x[i++])
  else out.push("+ "+y[j++])
 }
 return out.join("\n")
}
const CJK=/[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff\uac00-\ud7af]/g
export function counts(s:string){
 const cjk=(s.match(CJK)||[]).length,rest=s.replace(CJK," ")
 const chars=[...s].length
 return {chars,noSpace:[...s.replace(/\s/g,"")].length,words:cjk+(rest.match(/[^\s]+/g)||[]).length,lines:s?s.split("\n").length:0,
  tokens:Math.ceil(cjk+(chars-cjk)/4)}
}
export function convertTime(s:string){
 const v=s.trim()
 let ms:number
 if(/^-?\d+(\.\d+)?$/.test(v))ms=Math.abs(+v)<1e11?+v*1000:+v
 else ms=Date.parse(v)
 const d=new Date(ms)
 if(!v||Number.isNaN(d.getTime()))throw Error("無法辨識的時間。")
 return "本地："+stamp(ms)+"\nUTC："+d.toISOString()+"\n秒："+Math.floor(ms/1000)+"\n毫秒："+ms
}
const B64="ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"
export function base64Encode(s:string){
 const bytes=[...encodeURIComponent(s).matchAll(/%([0-9A-F]{2})|./g)].map(m=>m[1]?parseInt(m[1],16):m[0].charCodeAt(0))
 let out=""
 for(let i=0;i<bytes.length;i+=3){
  const n=bytes[i]<<16|(bytes[i+1]||0)<<8|(bytes[i+2]||0),k=Math.min(3,bytes.length-i)
  for(let j=0;j<4;j++)out+=j<=k?B64[n>>18-6*j&63]:"="
 }
 return out
}
export function base64Decode(s:string){
 const clean=s.replace(/\s/g,"").replace(/-/g,"+").replace(/_/g,"/").replace(/=+$/,"")
 if(!/^[A-Za-z0-9+/]*$/.test(clean)||clean.length%4===1)throw Error("不是有效的 Base64。")
 let bits=0,n=0,out=""
 for(const c of clean){
  bits=(bits<<6|B64.indexOf(c))&0xffffff;n+=6
  if(n>=8){n-=8;out+="%"+(bits>>n&255).toString(16).padStart(2,"0")}
 }
 try{return decodeURIComponent(out)}catch{throw Error("解碼結果不是 UTF-8 文字。")}
}
export function color(s:string){
 const v=s.trim()
 let m,rgb:number[]
 if(m=/^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(v)){
  const h=m[1].length===3?[...m[1]].map(c=>c+c).join(""):m[1]
  rgb=[0,2,4].map(i=>parseInt(h.slice(i,i+2),16))
 }else if(m=/^rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)$/i.exec(v))rgb=m.slice(1).map(Number)
 else throw Error("請輸入 #RGB、#RRGGBB 或 rgb(r, g, b)。")
 if(rgb.some(n=>n>255))throw Error("RGB 數值需在 0 到 255。")
 const [r,g,b]=rgb.map(n=>n/255),max=Math.max(r,g,b),min=Math.min(r,g,b),d=max-min,l=(max+min)/2
 const h=!d?0:max===r?((g-b)/d+6)%6:max===g?(b-r)/d+2:(r-g)/d+4
 const lum=[r,g,b].map(c=>c<=.04045?c/12.92:((c+.055)/1.055)**2.4)
 return {hex:"#"+rgb.map(n=>n.toString(16).padStart(2,"0")).join(""),rgb:"rgb("+rgb.join(", ")+")",
  hsl:"hsl("+Math.round(h*60)+", "+Math.round(d?d/(1-Math.abs(2*l-1))*100:0)+"%, "+Math.round(l*100)+"%)",
  luminance:.2126*lum[0]+.7152*lum[1]+.0722*lum[2]}
}
export function contrast(a:string,b:string){
 const [x,y]=[color(a).luminance,color(b).luminance].sort((p,q)=>q-p)
 return Math.round((x+.05)/(y+.05)*100)/100
}
