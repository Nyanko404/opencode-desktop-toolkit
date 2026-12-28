/** 把圖卡轉成 PNG：互動圖與統計圖先組成 SVG，再由瀏覽器引擎轉成點陣圖。這裡只有純計算與要在網頁裡執行的字串。 */
import {ticks,show} from "./figure"
import type {Chart} from "./figure"

export type Label={text:string,x:number,y:number,color:string,size:number}
export type Sheet={svg:string,width:number,height:number}
const esc=(s:unknown)=>String(s).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"})[c]!).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,"")
const FONT="Segoe UI, Microsoft JhengHei, sans-serif"
const word=(t:Label,anchor="start",bold=false)=>`<text x="${t.x}" y="${t.y+t.size}" fill="${t.color}" font-size="${t.size}" text-anchor="${anchor}"${bold?' font-weight="600"':""}>${esc(t.text)}</text>`
const sheet=(width:number,height:number,ground:string,body:string):Sheet=>({width,height,svg:`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="${FONT}"><rect width="${width}" height="${height}" fill="${ground}"/>${body}</svg>`})

function shape(o:any){
 const line=`fill="none" stroke="${o.color}" stroke-width="${o.width||1}"${o.dash?` stroke-dasharray="${o.dash.join(" ")}"`:""} stroke-linecap="${o.cap||"butt"}" stroke-linejoin="${o.join||"miter"}"`
 const points=(o.points||[]).map((q:number[])=>q.map(n=>+n.toFixed(2)).join(",")).join(" ")
 if(o.kind==="line")return `<line x1="${o.from[0]}" y1="${o.from[1]}" x2="${o.to[0]}" y2="${o.to[1]}" ${line}/>`
 if(o.kind==="polyline")return `<${o.closed?"polygon":"polyline"} points="${points}" ${line}/>`
 if(o.kind==="polygon")return `<polygon points="${points}" fill="${o.fill}"/>`
 if(o.kind==="circle")return `<circle cx="${o.center[0]}" cy="${o.center[1]}" r="${o.radius}" fill="${o.fill}"${o.stroke?` stroke="${o.stroke}" stroke-width="${o.strokeWidth||1}"`:""}/>`
 return ""
}
export function figureSheet(f:{title:string,ops:any[],labels:Label[],width:number,height:number,notes:string[]},c:{ground:string,tile:string,text:string,weak:string}):Sheet{
 const top=f.title?44:16,end=top+f.height,W=f.width+32,rows=f.notes.filter(Boolean)
 return sheet(W,end+16+(rows.length?rows.length*20+4:0),c.ground,
  (f.title?word({text:f.title,x:16,y:13,color:c.text,size:15},"start",true):"")
  +`<svg x="16" y="${top}" width="${f.width}" height="${f.height}"><rect width="${f.width}" height="${f.height}" rx="8" fill="${c.tile}"/>${f.ops.map(shape).join("")}${f.labels.map(t=>word(t)).join("")}</svg>`
  +rows.map((text,i)=>word({text,x:16,y:end+10+i*20,color:c.weak,size:12})).join(""))
}
export function chartSheet(c:Chart,shown:{name:string,values:number[],color:string}[],k:{ground:string,track:string,text:string,weak:string}):Sheet{
 const flat=c.type==="bar"&&c.horizontal,count=Math.max(1,...shown.map(s=>s.values.length)),W=704,top=(c.title?44:16)+26,H=flat?Math.max(180,count*28):280
 const all=shown.flatMap(s=>s.values).filter(isFinite);let low=Math.min(0,...all),high=Math.max(0,...all);if(high-low<1e-9)high=low+1
 // 折線圖的數值都離 0 很遠時不硬拉到 0，線才看得出變化。
 if(c.type==="line"&&all.length){const a=Math.min(...all),b=Math.max(...all);if(a>0&&a>(b-a)*2){low=a-(b-a||1)*.15;high=b+(b-a||1)*.15}}
 const left=flat?120:64,right=W-24,bottom=top+H,cut=(s:string,n:number)=>s.length>n?s.slice(0,n-1)+"…":s
 let out=c.title?word({text:c.title,x:16,y:13,color:k.text,size:15},"start",true):"",x=16
 for(const s of shown){out+=`<rect x="${x}" y="${top-23}" width="9" height="9" rx="4.5" fill="${s.color}"/>`+word({text:s.name,x:x+15,y:top-26,color:k.text,size:12});x+=36+s.name.length*12}
 const v=(n:number)=>flat?left+(n-low)/(high-low)*(right-left):bottom-(n-low)/(high-low)*H
 for(const t of ticks(low,high,flat?6:5)){
  const at=v(t)
  out+=flat?`<line x1="${at}" y1="${top}" x2="${at}" y2="${bottom}" stroke="${k.track}"/>`+word({text:show(t)+c.unit,x:at,y:bottom+6,color:k.weak,size:11},"middle"):`<line x1="${left}" y1="${at}" x2="${right}" y2="${at}" stroke="${k.track}"/>`+word({text:show(t)+c.unit,x:left-8,y:at-7,color:k.weak,size:11},"end")
 }
 const each=(flat?H:right-left)/count,skip=flat?1:Math.max(1,Math.ceil(count*46/(right-left)))
 const spot=(i:number)=>c.type==="line"?left+(count>1?i/(count-1)*(right-left):(right-left)/2):left+each*(i+.5)
 for(let i=0;i<count;i++){
  const text=c.labels[i]||String(i+1)
  if(flat)out+=word({text:cut(text,9),x:left-10,y:top+each*(i+.5)-8,color:k.text,size:12},"end")
  else if(i%skip===0)out+=word({text:cut(text,Math.max(4,Math.floor(each*skip/11))),x:spot(i),y:bottom+6,color:k.weak,size:11},"middle")
 }
 for(const s of shown){
  if(c.type==="line"){
   const points=s.values.map((n,i)=>[spot(i),v(n)]).filter(q=>isFinite(q[1]))
   out+=shape({kind:"polyline",points,color:s.color,width:2.5,join:"round",cap:"round"});if(points.length<=40)for(const q of points)out+=shape({kind:"circle",center:q,radius:3,fill:s.color})
  }else s.values.forEach((n,i)=>{
   if(!isFinite(n))return
   const a=Math.min(v(0),v(n)),long=Math.max(1,Math.abs(v(n)-v(0))),thick=Math.min(44,each*.66)
   out+=flat?`<rect x="${a}" y="${top+each*(i+.5)-thick/2}" width="${long}" height="${thick}" rx="3" fill="${s.color}"/>`:`<rect x="${spot(i)-thick/2}" y="${a}" width="${thick}" height="${long}" rx="3" fill="${s.color}"/>`
  })
 }
 return sheet(W,bottom+34,k.ground,out)
}

// 結果放在 window.__png：空字串＝進行中，"!" 開頭＝失敗。
const RASTER=`const raster=(svg,w,h,ground)=>new Promise((done,fail)=>{const i=new Image;i.onerror=()=>fail(Error("圖片無法轉換"));i.onload=()=>{try{const k=Math.min(2,8000/Math.max(w,h)),c=document.createElement("canvas");c.width=Math.max(1,Math.round(w*k));c.height=Math.max(1,Math.round(h*k));const g=c.getContext("2d");g.fillStyle=ground;g.fillRect(0,0,c.width,c.height);g.drawImage(i,0,0,c.width,c.height);done(c.toDataURL("image/png").split(",")[1])}catch(e){fail(e)}};i.src="data:image/svg+xml;charset=utf-8,"+encodeURIComponent(svg)});`
const job=(code:string)=>`(()=>{window.__png="";(async()=>{${RASTER}${code}})().then(r=>{window.__png=r},e=>{window.__png="!"+(e&&e.message||e)});return 1})()`
export const sheetJob=(s:Sheet,ground:string)=>job(`return raster(${JSON.stringify(s.svg)},${s.width},${s.height},${JSON.stringify(ground)})`)
/** 互動網頁目前的樣子：複製一份網頁內容（含畫布與輸入值），連同超出畫面的部分一起畫成圖。 */
export const pageJob=(ground:string)=>job(`const r=document.documentElement,w=innerWidth,h=Math.max(innerHeight,Math.ceil(r.getBoundingClientRect().height)),copy=r.cloneNode(true),from=[...r.querySelectorAll("*")],to=[...copy.querySelectorAll("*")];
for(let n=0;n<from.length;n++){const a=from[n],b=to[n];if(a.tagName==="CANVAS"){const i=document.createElement("img"),c=getComputedStyle(a);i.src=a.toDataURL();i.className=a.className;i.id=a.id;i.style.cssText=a.style.cssText;i.style.width=c.width;i.style.height=c.height;b.replaceWith(i)}
else if(a.tagName==="IMG"&&/^(https?|blob):/.test(a.currentSrc||a.src)){try{const f=await (await fetch(a.currentSrc||a.src)).blob();b.removeAttribute("srcset");b.src=await new Promise(d=>{const q=new FileReader;q.onload=()=>d(q.result);q.readAsDataURL(f)})}catch{}}
else if(a.tagName==="INPUT"){b.setAttribute("value",a.value);a.checked?b.setAttribute("checked",""):b.removeAttribute("checked")}
else if(a.tagName==="TEXTAREA")b.textContent=a.value
else if(a.tagName==="OPTION")a.selected?b.setAttribute("selected",""):b.removeAttribute("selected")}
copy.querySelectorAll("script,noscript,link,meta").forEach(e=>e.remove());
return raster('<svg xmlns="http://www.w3.org/2000/svg" width="'+w+'" height="'+h+'"><foreignObject width="100%" height="100%">'+new XMLSerializer().serializeToString(copy)+'</foreignObject></svg>',w,h,${JSON.stringify(ground)})`)

/** 只接受 PNG 的 base64。 */
export const isPng=(s:string)=>s.startsWith("iVBORw0KGgo")&&s.length<4e7&&/^[A-Za-z0-9+/]+=*$/.test(s)
/** 系統沒有提供外掛放圖片到剪貼簿的功能，改由 Windows 內建的 PowerShell 放；圖片從標準輸入傳入，不寫檔案。 */
export const CLIP=["-NoProfile","-NonInteractive","-Sta","-Command","$ErrorActionPreference='Stop';Add-Type -AssemblyName System.Windows.Forms,System.Drawing;$b=[Convert]::FromBase64String([Console]::In.ReadToEnd());$m=New-Object IO.MemoryStream(,$b);$i=[Drawing.Image]::FromStream($m);$d=New-Object Windows.Forms.DataObject;$d.SetData('PNG',$false,$m);$d.SetImage($i);[Windows.Forms.Clipboard]::SetDataObject($d,$true,10,100)"]
