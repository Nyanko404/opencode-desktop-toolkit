// 把外掛畫面的節點樹轉成 HTML，只用來產生說明文件的示意圖。
const COLORS={"bg-base":"#1A1A1A","surface-1":"#2A2A2A","surface-hover":"#2E2E2E","surface-selected":"#383838","text-strong":"#F1F1F0","text-chrome":"#E6E6E4","text-base":"#DADAD8",
 "text-weak":"#B8B8B6","text-muted":"#A6A6A4","text-faint":"#8E8E8C","icon-weak":"#A6A6A4","icon-base":"#CFCFCD","text-interactive":"#EE9A7C",accent:"#EE9A7C","status-success":"#7FDBAE","status-warning":"#F5B85F",
 "status-danger":"#FF9B9B","status-info":"#91BFFF","border-base":"#565656","border-weak":"#3C3C3C"}
export const unknown=new Set()
const color=c=>{
 if(!c)return ""
 if(c[0]==="#"||c==="transparent")return c
 if(!COLORS[c])unknown.add("color:"+c)
 return COLORS[c]||"#B8B8B6"
}
const esc=s=>String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;")
const ICONS={
 "outline-magnifier-plus":"M7 2.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9M10.5 10.5 14 14M5 7h4M7 5v4","outline-magnifier-minus":"M7 2.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9M10.5 10.5 14 14M5 7h4",
 copy:"M5.5 5.5h8v8h-8zM3 10.5h-.5v-8h8V3",bookmark:"M4 2.5h8v11L8 10.5 4 13.5z","bullet-list":"M6 4h8M6 8h8M6 12h8M2.5 4h.1M2.5 8h.1M2.5 12h.1",comment:"M2.5 3h11v8H8l-3 2.5V11H2.5z",file:"M4 2h5l3 3v9H4zM9 2v3h3",
 refresh:"M13 8a5 5 0 1 1-1.5-3.6M13 2.5v2.6h-2.6",warning:"M8 2.5 14 13H2zM8 6.5v3M8 11.2v.1","chevron-right":"M6 3.5 10.5 8 6 12.5","chevron-left":"M10 3.5 5.5 8 10 12.5","chevron-down":"M3.5 6 8 10.5 12.5 6","chevron-up":"M3.5 10 8 5.5 12.5 10",
 sliders:"M2 5h6M12 5h2M10 3v4M2 11h2M8 11h6M6 9v4",globe:"M8 2a6 6 0 1 0 0 12A6 6 0 0 0 8 2M2 8h12M8 2c2.2 2 2.2 10 0 12M8 2c-2.2 2-2.2 10 0 12","dot-grid":"M3 3h4v4H3zM9 3h4v4H9zM3 9h4v4H3zM9 9h4v4H9z",
 close:"M4 4l8 8M12 4l-8 8",checklist:"M2.5 4.5 4 6l2-3M2.5 11 4 12.5l2-3M8.5 4.500H14M8.5 11H14",branch:"M4.5 5v6M4.5 11a1.5 1.5 0 1 0 0 .1M4.5 3.500a1.5 1.5 0 1 0 0 .1M11.5 4a1.5 1.5 0 1 0 0 .1M11.5 5.500c0 3-7 2-7 5",
 status:"M2 8h3l2-5 3 10 2-5h2",stats:"M3 13V8M8 13V3M13 13V6",monitor:"M2 3h12v8H2zM6 14h4",mcp:"M5 3v4a3 3 0 0 0 6 0V3M8 10v4","circle-check":"M8 2a6 6 0 1 0 0 12A6 6 0 0 0 8 2M5.5 8l2 2 3.5-4",
 "arrow-left":"M13 8H3M7 4 3 8l4 4","arrow-right":"M3 8h10M9 4l4 4-4 4","arrow-up":"M8 13V3M4 7l4-4 4 4","arrow-down":"M8 3v10M4 9l4 4 4-4","settings-gear":"M8 5.500a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5M8 1.500v2M8 12.500v2M1.5 8h2M12.5 8h2M3.4 3.400l1.4 1.400M11.2 11.200l1.4 1.400M3.4 12.600l1.4-1.400M11.2 4.800l1.4-1.4",
 review:"M3 2.500h10v11H3zM6 6h4M8 4v4M6 11h4","outline-reset":"M3 8a5 5 0 1 0 1.5-3.600M3 2.500v2.600h2.6",extensions:"M3 3h4v4H3zM3 9h4v4H3zM9 9h4v4H9zM11 2v5M8.5 4.500h5","magnifying-glass":"M7 2.500a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9M10.5 10.5 14 14",
 play:"M5 3l8 5-8 5z",brain:"M8 3v10M8 3a2.5 2.5 0 0 0-4 2 2.5 2.5 0 0 0 0 5 2.5 2.5 0 0 0 4 2M8 3a2.5 2.5 0 0 1 4 2 2.5 2.5 0 0 1 0 5 2.5 2.5 0 0 1-4 2",keyboard:"M2 4h12v8H2zM5 9.500h6M5 6.500h.1M8 6.500h.1M11 6.500h.1",
 folder:"M2 4h4l1.5 2H14v7H2z",code:"M6 4 2 8l4 4M10 4l4 4-4 4",clock:"M8 2a6 6 0 1 0 0 12A6 6 0 0 0 8 2M8 5v3l2 2",edit:"M3 13l1-3 7-7 2 2-7 7z",shield:"M8 2l5 2v4c0 3-2 5-5 6-3-1-5-3-5-6V4z",
 terminal:"M2 3h12v10H2zM4.5 6l2 2-2 2M8.5 10h3",github:"M6 14v-2.500c-2 .5-3-1-3-1M10 14v-3c3-.5 4-2 3-5.500l.2-2.5-2 1a8 8 0 0 0-6 0l-2-1L3 5.500C2 9 3 10.5 6 11"}
const icon=(name,size=16,c)=>{
 if(String(name).startsWith("file:"))name="file"
 if(!ICONS[name])unknown.add("icon:"+name)
 return `<svg width="${size}" height="${size}" viewBox="0 0 16 16" fill="none" stroke="${c||"currentColor"}" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" style="flex:none">${ICONS[name]?`<path d="${ICONS[name]}"/>`:`<circle cx="8" cy="8" r="4.5"/>`}</svg>`
}
const px=v=>typeof v==="number"?v+"px":v
const FLEX={start:"flex-start",end:"flex-end",center:"center",between:"space-between",around:"space-around",stretch:"stretch",baseline:"baseline"}
const WEIGHT={regular:400,normal:400,medium:500,semibold:600,bold:700}
/** 每種元件共用的版面屬性。 */
function box(p,row){
 const s=[]
 const size=(k,v,min)=>{
  if(v===undefined)return
  if(v==="full")s.push(`${k}:100%`)
  else if(v==="fit"||v==="auto"||v==="hug")s.push(`${k}:fit-content`)
  else s.push(`${k}:${px(v)}`)
 }
 size("width",p.w);size("height",p.h)
 if(p.grow&&p.w===1)s.push("flex:1 1 0","min-width:0","width:auto")
 else if(p.grow)s.push(`flex:${p.grow} 1 ${p.w===undefined?"auto":"0"}`,"min-width:0")
 else if(p.shrink===false||typeof p.w==="number")s.push("flex-shrink:0")
 for(const [k,c] of [["minW","min-width"],["minH","min-height"],["maxW","max-width"],["maxH","max-height"]])if(p[k]!==undefined)s.push(c+":"+px(p[k]))
 for(const [k,c] of [["pad","padding"],["m","margin"]])if(p[k]!==undefined)s.push(c+":"+px(p[k]))
 for(const [k,c] of [["p","padding"],["m","margin"]]){
  if(p[k+"x"]!==undefined)s.push(`${c}-left:${px(p[k+"x"])}`,`${c}-right:${px(p[k+"x"])}`)
  if(p[k+"y"]!==undefined)s.push(`${c}-top:${px(p[k+"y"])}`,`${c}-bottom:${px(p[k+"y"])}`)
  for(const [a,b] of [["t","top"],["r","right"],["b","bottom"],["l","left"]])if(p[k+a]!==undefined)s.push(`${c}-${b}:${px(p[k+a])}`)
 }
 if(p.opacity!==undefined)s.push("opacity:"+p.opacity)
 if(p.pin){s.push("position:absolute");for(const k of ["left","right","top","bottom"])if(p.pin[k]!==undefined)s.push(k+":"+px(p.pin[k]))}
 if(p.aspect)s.push("aspect-ratio:"+p.aspect)
 if(p.alignSelf)s.push("align-self:"+(FLEX[p.alignSelf]||p.alignSelf))
 return s
}
const kids=c=>(Array.isArray(c)?c:c===undefined||c===null||c===false?[]:[c]).map(html).join("")
function frame(p,children,forced){
 const row=(p.direction||forced)==="row",s=box(p,row)
 s.push("display:"+(p.cols?"grid":"flex"))
 if(p.cols)s.push(`grid-template-columns:repeat(${p.cols},minmax(0,1fr))`)
 else s.push("flex-direction:"+(row?"row":"column"))
 if(p.wrap)s.push("flex-wrap:wrap")
 if(p.gap!==undefined)s.push("gap:"+px(p.gap))
 if(p.center)s.push("align-items:center","justify-content:center")
 if(p.align)s.push("align-items:"+(FLEX[p.align]||p.align));else if(!p.center)s.push("align-items:"+(row?"center":"flex-start"))
 if(p.justify)s.push("justify-content:"+(FLEX[p.justify]||p.justify))
 if(p.fill)s.push("background:"+color(p.fill))
 if(p.border)s.push(`border:${p.borderWidth??1}px solid ${color(p.border)}`)
 if(p.radius!==undefined)s.push("border-radius:"+(Array.isArray(p.radius)?p.radius.map(px).join(" "):px(p.radius)))
 if(p.clip||p.scrollY)s.push("overflow:hidden")
 if(!p.pin)s.push("position:relative")
 return `<div style="${s.join(";")}">${kids(children)}</div>`
}
function text(t,p){
 const s=box(p),size=p.size||14
 s.push(`font-size:${size}px`,`line-height:${p.lineHeight?p.lineHeight+"px":1.45}`)
 if(p.weight)s.push("font-weight:"+(WEIGHT[p.weight]||p.weight))
 if(p.color)s.push("color:"+color(p.color))
 if(p.mono||p.font==="mono")s.push("font-family:Consolas,monospace")
 if(p.tabular)s.push("font-variant-numeric:tabular-nums")
 if(p.textAlign)s.push("text-align:"+p.textAlign)
 if(p.maxLines)s.push("display:-webkit-box","-webkit-box-orient:vertical","-webkit-line-clamp:"+p.maxLines,"overflow:hidden")
 if(p.truncate)s.push("white-space:nowrap","overflow:hidden","text-overflow:ellipsis","min-width:0","max-width:100%")
 else if(p.wrap||p.maxLines)s.push("white-space:pre-wrap","overflow-wrap:anywhere","min-width:0")
 else s.push("white-space:pre")
 return `<span style="${s.join(";")}">${esc(t)}</span>`
}
function button(p){
 const v=p.variant||"neutral",ghost=v.startsWith("ghost"),small=p.size==="small",s=box(p)
 s.push("display:inline-flex","align-items:center","justify-content:center","gap:5px",`font-size:${small?12:13}px`,"line-height:1","border-radius:6px","white-space:nowrap",
  `height:${small?24:p.size==="large"?36:30}px`,`padding:0 ${p.text?(small?8:11):small?4:7}px`,"flex-shrink:0",`border:1px solid ${ghost||v==="primary"?"transparent":"#4A4A4A"}`,
  `background:${v==="primary"?"#EDEDEB":ghost?"transparent":"#313131"}`,`color:${v==="primary"?"#1A1A1A":v==="danger"?"#FF9B9B":ghost?"#C6C6C4":"#EDEDEB"}`)
 if(p.disabled)s.push("opacity:.45")
 return `<span style="${s.join(";")}">${p.icon?icon(p.icon,14):""}${p.text?esc(p.text):""}</span>`
}
function field(p){
 const v=p.value??p.editor?.Text?.()??"",tall=p.multiline||p.rows>1||p.minRows>1,s=box({w:"full",...p})
 s.push("display:flex","gap:8px",`align-items:${tall?"flex-start":"center"}`,`min-height:${tall?64:32}px`,"padding:6px 10px","border:1px solid #4A4A4A","border-radius:7px","background:#222","font-size:13px",`color:${v?"#EDEDEB":"#8E8E8C"}`,"flex-shrink:0")
 return `<div style="${s.join(";")}">${p.icon?icon(p.icon,14):""}<span style="white-space:pre-wrap">${esc(v||p.placeholder||p.label||"")}</span></div>`
}
function shape(o){
 const c=o.kind==="line"||o.kind==="polyline"||o.kind==="arc"
 const fill=o.fill?color(o.fill):"none",stroke=color(o.stroke||o.color)||"none",w=o.strokeWidth??o.width??(o.stroke||o.color?1:0)
 const a=`fill="${c&&!o.fill?"none":fill}" stroke="${stroke}" stroke-width="${w}" stroke-linecap="${o.cap||"butt"}" stroke-linejoin="${o.join||"miter"}"${o.dash?` stroke-dasharray="${o.dash}"`:""}`
 if(o.kind==="line")return `<path d="M${o.from}L${o.to}" ${a}/>`
 if(o.kind==="polyline"||o.kind==="polygon")return `<path d="M${o.points.map(q=>q.join(",")).join("L")}${o.closed||o.kind==="polygon"?"Z":""}" ${a}/>`
 if(o.kind==="rect")return `<rect x="${o.rect[0]}" y="${o.rect[1]}" width="${o.rect[2]}" height="${o.rect[3]}" rx="${Array.isArray(o.radius)?o.radius[0]:o.radius||0}" ${a}/>`
 if(o.kind==="circle")return `<circle cx="${o.center[0]}" cy="${o.center[1]}" r="${o.radius}" ${a}/>`
 if(o.kind==="arc"){
  const at=d=>[o.center[0]+o.radius*Math.cos(d),o.center[1]+o.radius*Math.sin(d)],span=o.endAngle-o.startAngle
  if(Math.abs(span)>=Math.PI*2-1e-6)return `<circle cx="${o.center[0]}" cy="${o.center[1]}" r="${o.radius}" ${a}/>`
  return `<path d="M${at(o.startAngle)}A${o.radius},${o.radius} 0 ${Math.abs(span)>Math.PI?1:0} ${span>0?1:0} ${at(o.endAngle)}" ${a}/>`
 }
 return `<path d="${o.d}" ${a}/>`
}
function canvas(p,children){
 const b=p.viewBox.length===2?[0,0,...p.viewBox]:p.viewBox,s=box(p)
 s.push("position:relative","display:flex","flex-direction:column","align-items:center","justify-content:center")
 return `<div style="${s.join(";")}"><svg viewBox="${b.join(" ")}" style="position:absolute;inset:0;width:100%;height:100%">${(p.shapes||[]).map(shape).join("")}</svg>${kids(children)}</div>`
}
function chart(p){
 const H=p.height||120,spark=p.kind==="sparkline",W=600,left=spark?2:44,low=spark?2:20,all=p.series.flatMap(s=>s.values)
 const min=p.range?p.range[0]:Math.min(0,...all),max=p.range?p.range[1]:Math.max(...all)*1.08||1,n=Math.max(...p.series.map(s=>s.values.length))
 const y=v=>6+(H-low-8)*(1-(v-min)/(max-min||1)),bar=p.kind==="bar",slot=(W-left-4)/n,x=i=>bar?left+slot*(i+.5):left+(W-left-6)*(n>1?i/(n-1):.5)
 const short=v=>v>=1e4?+(v/1e4).toFixed(1)+"萬":String(+v.toFixed(1))
 let out=""
 if(!spark)for(let i=0;i<=4;i++){const v=min+(max-min)*i/4;out+=`<path d="M${left},${y(v)}H${W-4}" stroke="#3C3C3C"/><text x="${left-6}" y="${y(v)+4}" text-anchor="end">${short(v)}</text>`}
 p.series.forEach((s,k)=>{const c=color(s.color)||"#EE9A7C",bw=slot*.7/p.series.length
  out+=bar?s.values.map((v,i)=>`<rect x="${x(i)-slot*.35+k*bw}" y="${y(v)}" width="${bw-2}" height="${y(min)-y(v)}" rx="2" fill="${c}"/>`).join("")
   :`<path d="M${s.values.map((v,i)=>x(i)+","+y(v)).join("L")}" fill="none" stroke="${c}" stroke-width="2" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>`})
 const step=Math.ceil(n/8);if(!spark&&p.labels)p.labels.forEach((l,i)=>{if(i%step===0)out+=`<text x="${x(i)}" y="${H-4}" text-anchor="middle">${esc(l)}</text>`})
 return `<svg viewBox="0 0 ${W} ${H}" ${spark?'preserveAspectRatio="none"':""} style="width:100%;${spark?`height:${H}px`:""};flex:none" fill="#A6A6A4" font-size="12">${out}</svg>`
}
const inline=s=>esc(s).replace(/`([^`]+)`/g,'<code>$1</code>').replace(/\*\*([^*]+)\*\*/g,"<b>$1</b>").replace(/\$([^$]+)\$/g,"<i>$1</i>")
const markdown=s=>s.split("\n").filter(l=>l.trim()).map(l=>{
 const h=l.match(/^#+ (.*)/),i=l.match(/^(\s*)([-*]|\d+\.) (.*)/)
 return h?`<div style="font-weight:600;font-size:15px;margin:6px 0">${inline(h[1])}</div>`:i?`<div style="padding-left:${i[1].length*8+4}px">${i[2]==="-"||i[2]==="*"?"•":i[2]} ${inline(i[3])}</div>`:`<div>${inline(l)}</div>`}).join("")
function diff(patch){
 return `<div style="width:100%;font:12px/1.6 Consolas,monospace;border:1px solid #4A4A4A;border-radius:7px;overflow:hidden">`+patch.split("\n").filter(l=>!/^(diff|index|---|\+\+\+|new file|\\)/.test(l)&&l).map(l=>
  `<div style="white-space:pre;padding:0 8px;background:${l[0]==="+"?"#1F3A2E":l[0]==="-"?"#472A2A":l[0]==="@"?"#2A2A2A":"#1E1E1E"}">${esc(l)}</div>`).join("")+"</div>"
}
/** 節點 → HTML。 */
export function html(n){
 if(n===null||n===undefined||n===false||n===true)return ""
 if(Array.isArray(n))return n.map(html).join("")
 if(typeof n!=="object")return text(n,{})
 const {kind,props:p={},children}=n
 switch(kind){
  case "frame":return frame(p,children)
  case "col":case "scroll":case "listbox":return frame(p,children)
  case "row":case "option":return frame(p,children,"row")
  case "tooltip":return kids(children)
  case "text":return text(n.text??p.text??"",p)
  case "metric":return text(p.text??p.value,p)
  case "icon":return icon(n.text||p.name,p.size,color(p.color))
  case "button":return button({...p,text:p.text??n.text})
  case "iconButton":return button({variant:"ghost",...p,text:undefined})
  case "badge":return `<span style="font-size:11px;padding:2px 7px;border-radius:20px;background:#3A3A3A;color:${p.variant==="warning"?"#F5B85F":"#DADAD8"};white-space:nowrap;flex:none">${esc(p.text)}</span>`
  case "divider":return `<div style="width:100%;height:1px;background:#3C3C3C;flex:none;${p.my?`margin:${p.my}px 0`:""}"></div>`
  case "loader":return icon("refresh",p.size||14)
  case "field":return field(p)
  case "canvas":return canvas(p,children)
  case "chart":return chart(p)
  case "code":return `<pre style="${box({w:"full",...p}).join(";")};margin:0;padding:8px 10px;background:#1E1E1E;border:1px solid #3C3C3C;border-radius:7px;font:12px/1.550 Consolas,monospace;white-space:pre-wrap">${esc(p.content??p.code??n.text??"")}</pre>`
  case "markdown":return `<div style="${box({w:"full",...p}).join(";")};font-size:13px;line-height:1.650">${markdown(p.content??p.source??n.text??"")}</div>`
  case "diffView":return diff(p.diff?.patch||p.patch||"")
  case "progressBar":return `<div style="${box({w:"full",...p}).join(";")};height:${p.height||5}px;border-radius:9px;background:#454545;overflow:hidden"><div style="height:100%;width:${p.percentage??100*p.value/(p.max||1)}%;background:${color(p.progress||p.color)||"#EE9A7C"}"></div></div>`
  case "progressCircle":{const s=p.size||20,r=s/2-2,c=2*Math.PI*r;return `<svg width="${s}" height="${s}" style="transform:rotate(-90deg);flex:none"><circle cx="${s/2}" cy="${s/2}" r="${r}" fill="none" stroke="#454545" stroke-width="2.5"/><circle cx="${s/2}" cy="${s/2}" r="${r}" fill="none" stroke="${color(p.progress)}" stroke-width="2.5" stroke-dasharray="${c*p.percentage/100} ${c}"/></svg>`}
  case "switch":return `<span style="display:inline-flex;gap:8px;align-items:center;font-size:13px;flex:none"><span style="width:30px;height:17px;border-radius:20px;background:${p.checked?"#EE9A7C":"#555"};position:relative"><span style="position:absolute;top:2px;${p.checked?"right":"left"}:2px;width:13px;height:13px;border-radius:9px;background:#fff"></span></span>${p.text?esc(p.text):""}</span>`
  case "slider":{const q=100*(p.value-p.min)/(p.max-p.min);return `<div style="${box({w:"full",...p}).join(";")};height:16px;position:relative"><div style="position:absolute;top:6px;width:100%;height:4px;border-radius:4px;background:linear-gradient(90deg,#EE9A7C ${q}%,#454545 ${q}%)"></div><div style="position:absolute;top:1px;left:calc(${q}% - 7px);width:14px;height:14px;border-radius:9px;background:#fff"></div></div>`}
  case "select":{const o=(p.options||[]).find(o=>o.value===p.value);return `<span style="${box(p).join(";")};display:inline-flex;gap:10px;align-items:center;justify-content:space-between;height:30px;padding:0 10px;border:1px solid #4A4A4A;border-radius:7px;font-size:13px;white-space:nowrap">${esc(o?.label||p.placeholder||p.label)}${icon("chevron-down",12)}</span>`}
  case "segmented":return `<span style="display:inline-flex;border:1px solid #4A4A4A;border-radius:7px;padding:2px;font-size:12px">${p.items.map(i=>`<span style="padding:4px 10px;border-radius:5px;${i.value===p.value?"background:#454545":""}">${esc(i.label)}</span>`).join("")}</span>`
  case "virtualList":return frame({w:"full",gap:p.gap},Array.from({length:p.count},(_,i)=>p.renderRow(i)))
  case "dialogHeader":return `<div style="width:100%;display:flex;justify-content:space-between;align-items:center;padding:18px 24px 10px;font-weight:600;font-size:16px">${esc(p.title)}${icon("close",15)}</div>`
 }
 unknown.add("kind:"+kind)
 return kids(children)
}
export const esc_=esc
export const symbol=icon
