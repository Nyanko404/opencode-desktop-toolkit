/** 互動圖的資料解析與計算。運算式由這裡的解析器計算，不執行任何程式碼。 */
export type Vars=Record<string,number>
export type Expr=(vars:Vars)=>number
export type Param={name:string,label:string,min:number,max:number,step:number,value:number}
export type Item={kind:"curve"|"point"|"line"|"circle"|"polygon",label:string,color:string,dash:boolean,arrow:boolean,fill:boolean,step:number,at:Expr[],from:number,to:number}
export type Step={text:string,set:Vars}
export type Figure={title:string,x:[number,number],y?:[number,number],equal:boolean,axes:boolean,xLabel:string,yLabel:string,params:Param[],items:Item[],values:{label:string,expr:Expr}[],steps:Step[]}
export type Chart={title:string,type:"line"|"bar",labels:string[],series:{name:string,values:number[]}[],horizontal:boolean,unit:string}

const FN:Record<string,(...a:number[])=>number>={sin:Math.sin,cos:Math.cos,tan:Math.tan,asin:Math.asin,acos:Math.acos,atan:Math.atan,atan2:Math.atan2,sinh:Math.sinh,cosh:Math.cosh,tanh:Math.tanh,
 sqrt:Math.sqrt,cbrt:Math.cbrt,abs:Math.abs,exp:Math.exp,ln:Math.log,log:Math.log10,log10:Math.log10,log2:Math.log2,floor:Math.floor,ceil:Math.ceil,round:Math.round,sign:Math.sign,min:Math.min,max:Math.max,mod:(a,b)=>((a%b)+b)%b,
 step:a=>a>=0?1:0}
const CONST:Vars={pi:Math.PI,"π":Math.PI,e:Math.E,tau:Math.PI*2}
/** 支援四則、次方、函式、省略乘號（2x、3(x+1)）。看不懂就丟出錯誤。 */
export function compile(source:unknown,names:string[]):Expr{
 if(typeof source==="number"){if(!isFinite(source))throw Error("數字無效");return ()=>source}
 if(typeof source!=="string"||!source.trim()||source.length>400)throw Error("運算式無效")
 const tokens=source.replace(/\*\*/g,"^").replace(/[×·]/g,"*").replace(/÷/g,"/").replace(/−/g,"-").match(/\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+|[A-Za-z_π\u0370-\u03ff][A-Za-z0-9_\u0370-\u03ff]*|\S/g)||[]
 let i=0,depth=0
 const known=(t:string)=>names.includes(t)||Object.hasOwn(CONST,t)||Object.hasOwn(FN,t)
 const starts=(t:string|undefined)=>!!t&&(/^[\d.]/.test(t)||t==="("||known(t))
 function sum():Expr{
  if(++depth>60)throw Error("運算式太深")
  let left=product()
  while(tokens[i]==="+"||tokens[i]==="-"){const op=tokens[i++],a=left,b=product();left=op==="+"?v=>a(v)+b(v):v=>a(v)-b(v)}
  depth--;return left
 }
 function product():Expr{
  let left=unary()
  for(;;){
   const t=tokens[i],a=left
   if(t==="*"||t==="/"){i++;const b=unary();left=t==="*"?v=>a(v)*b(v):v=>a(v)/b(v)}
   else if(starts(t)){const b=power();left=v=>a(v)*b(v)}
   else return left
  }
 }
 function unary():Expr{
  let sign=1
  while(tokens[i]==="-"||tokens[i]==="+")if(tokens[i++]==="-")sign=-sign
  const a=power()
  return sign<0?v=>-a(v):a
 }
 function power():Expr{
  const a=atom()
  if(tokens[i]!=="^")return a
  i++;if(++depth>60)throw Error("運算式太深")
  const b=unary();depth--
  return v=>{const x=a(v),y=b(v),inverse=1/y;return x<0&&Math.abs(inverse-Math.round(inverse))<1e-9&&Math.abs(Math.round(inverse)%2)===1&&Math.abs(inverse)>1?-Math.pow(-x,y):Math.pow(x,y)}
 }
 function atom():Expr{
  const t=tokens[i++]
  if(t===undefined)throw Error("運算式不完整")
  if(/^[\d.]/.test(t)){const n=Number(t);if(!isFinite(n))throw Error("數字無效");return ()=>n}
  if(t==="("){const a=sum();if(tokens[i++]!==")")throw Error("括號沒有關閉");return a}
  if(names.includes(t))return v=>v[t]
  if(Object.hasOwn(FN,t)&&tokens[i]==="("){
   i++;const args=[sum()]
   while(tokens[i]===","){i++;args.push(sum())}
   if(tokens[i++]!==")")throw Error("括號沒有關閉")
   const f=FN[t];return v=>f(...args.map(a=>a(v)))
  }
  if(Object.hasOwn(CONST,t)){const n=CONST[t];return ()=>n}
  throw Error("看不懂 "+t)
 }
 const out=sum()
 if(i<tokens.length)throw Error("看不懂 "+tokens[i])
 return out
}

const text=(v:unknown,max=200)=>typeof v==="string"||typeof v==="number"?String(v).slice(0,max):""
const list=(v:unknown,max:number):any[]=>Array.isArray(v)?v.slice(0,max):[]
const num=(v:unknown,fallback:number)=>typeof v==="number"&&isFinite(v)?v:fallback
const span=(v:unknown):[number,number]|undefined=>Array.isArray(v)&&v.length===2&&v.every(n=>typeof n==="number"&&isFinite(n))&&v[1]>v[0]?[v[0],v[1]]:undefined
/** 模型常忘記把 LaTeX 的反斜線寫兩次，這裡補回來。 */
export function json(code:string):any{
 let raw:any
 try{raw=JSON.parse(code)}catch{raw=JSON.parse(code.replace(/\\(?!["\\/bfnrtu])/g,"\\\\").replace(/,\s*([}\]])/g,"$1"))}
 const fix=(v:any):any=>typeof v==="string"?v.replace(/[\f\x08\t\r](?=[a-z])/g,c=>"\\"+({"\f":"f","\b":"b","\t":"t","\r":"r"} as any)[c]):Array.isArray(v)?v.map(fix):v&&typeof v==="object"?Object.fromEntries(Object.entries(v).map(([k,x])=>[k,fix(x)])):v
 raw=fix(raw)
 if(!raw||typeof raw!=="object"||Array.isArray(raw))throw Error("不是物件")
 return raw
}
export function parseFigure(code:string):Figure{
 const raw=json(code)
 const params:Param[]=list(raw.params,6).map(p=>{
  const name=text(p?.name,20),min=num(p?.min,-5),max=num(p?.max,5)
  if(!/^[A-Za-z_\u0370-\u03ff][A-Za-z0-9_\u0370-\u03ff]*$/.test(name)||name==="x"||Object.hasOwn(FN,name)||max<=min)throw Error("參數無效")
  return {name,label:text(p.label,40)||name,min,max,step:Math.max(num(p.step,(max-min)/50),(max-min)/1000),value:Math.min(max,Math.max(min,num(p.value,(min+max)/2)))}
 })
 const names=params.map(p=>p.name),of=(v:unknown)=>compile(v,names),x=span(raw.x)||[-10,10]
 const items:Item[]=[]
 const add=(kind:Item["kind"],o:any,at:Expr[],more:Partial<Item>={})=>items.push({kind,label:text(o.label,60),color:text(o.color,12),dash:o.dash===true,arrow:o.arrow===true,fill:o.fill===true,step:Math.max(0,num(o.step,0)),at,from:x[0],to:x[1],...more})
 for(const c of list(raw.curves,8))add("curve",c,[compile(c.expr,[...names,"x"])],{from:num(c.from,x[0]),to:num(c.to,x[1])})
 for(const p of list(raw.polygons,12)){const at=list(p.points,40).flatMap(q=>[of(q[0]),of(q[1])]);if(at.length<6)throw Error("多邊形至少三點");add("polygon",p,at)}
 for(const c of list(raw.circles,12))add("circle",c,[of(c.center?.[0]),of(c.center?.[1]),of(c.r)])
 for(const l of list(raw.lines,40))add("line",l,[of(l.from?.[0]),of(l.from?.[1]),of(l.to?.[0]),of(l.to?.[1])])
 for(const p of list(raw.points,40))add("point",p,[of(p.x),of(p.y)])
 if(!items.length)throw Error("沒有可畫的內容")
 return {title:text(raw.title,80),x,y:span(raw.y),equal:raw.equal===true,axes:raw.axes!==false,xLabel:text(raw.xLabel,30),yLabel:text(raw.yLabel,30),params,items,
  values:list(raw.values,8).map(v=>({label:text(v.label,60),expr:of(v.expr)})),
  steps:list(raw.steps,20).map(s=>({text:text(s?.text??s,2000),set:Object.fromEntries(Object.entries(s?.set||{}).filter(([k,v])=>names.includes(k)&&typeof v==="number"&&isFinite(v))) as Vars}))}
}
export function parseChart(code:string):Chart{
 const raw=json(code)
 const series=list(raw.series,8).map((s,i)=>({name:text(s?.name,40)||"數列 "+(i+1),values:list(s?.values,2000).map(v=>{if(typeof v!=="number"||!isFinite(v))throw Error("數值無效");return v})}))
 if(!series.length||series.some(s=>!s.values.length))throw Error("沒有資料")
 return {title:text(raw.title,80),type:raw.type==="bar"?"bar":"line",labels:list(raw.labels,2000).map(l=>text(l,40)),series,horizontal:raw.horizontal===true,unit:text(raw.unit,12)}
}
/** 沒指定 y 範圍時依內容估算；極端值不撐大畫面。 */
/** 只有圖形、沒有曲線時，取所有步驟與滑桿範圍都看得到的最小框；算不出來就用原本範圍。 */
export function fit(f:Figure,first:Vars):{x:[number,number],y:[number,number]}|null{
 if(!f.items.length||f.items.some(i=>i.kind==="curve"))return null
 const cases:Vars[]=[first];let now={...first}
 for(const s of f.steps){now={...now,...s.set};cases.push(now)}
 for(const q of f.params)cases.push({...first,[q.name]:q.min},{...first,[q.name]:q.max})
 const xs:number[]=[],ys:number[]=[]
 for(const vars of cases)for(const item of f.items){
  const n=item.at.map(a=>a(vars));if(n.some(a=>!isFinite(a)))continue
  if(item.kind==="circle"){xs.push(n[0]-n[2],n[0]+n[2]);ys.push(n[1]-n[2],n[1]+n[2])}
  else n.forEach((a,i)=>(i%2?ys:xs).push(a))
 }
 if(xs.length<2)return null
 const x:[number,number]=[Math.min(...xs),Math.max(...xs)],y:[number,number]=[Math.min(...ys),Math.max(...ys)],size=Math.max(x[1]-x[0],y[1]-y[0])
 if(!(size>0))return null
 // 四周留一點空間放文字。
 const pad=size*.12
 return {x:[x[0]-pad,x[1]+pad],y:[y[0]-pad,y[1]+pad]}
}
export function rangeY(f:Figure,vars:Vars):[number,number]{
 if(f.y)return f.y
 const ys:number[]=[]
 for(const item of f.items){
  if(item.kind==="curve")for(let i=0;i<=80;i++)ys.push(item.at[0]({...vars,x:item.from+(item.to-item.from)*i/80}))
  else if(item.kind==="circle"){const [,y,r]=item.at.map(a=>a(vars));ys.push(y-r,y+r)}
  else item.at.forEach((a,i)=>{if(i%2)ys.push(a(vars))})
 }
 const good=ys.filter(isFinite).sort((a,b)=>a-b)
 if(!good.length)return [-10,10]
 const cut=good.length>60?Math.floor(good.length*.04):0
 let low=good[cut],high=good[good.length-1-cut]
 if(f.axes){low=Math.min(low,0);high=Math.max(high,0)}
 if(high-low<1e-9){low-=1;high+=1}
 const pad=(high-low)*.12
 return [low-pad,high+pad]
}
export function ticks(low:number,high:number,count:number):number[]{
 const rough=(high-low)/count,base=10**Math.floor(Math.log10(rough)),step=[1,2,5,10].map(n=>n*base).find(n=>n>=rough)!
 const out:number[]=[]
 for(let i=Math.ceil(low/step);i*step<=high&&out.length<40;i++)out.push(Number((i*step).toPrecision(12)))
 return out
}
export const show=(n:number)=>!isFinite(n)?"無定義":Math.abs(n)>=1e6||(n!==0&&Math.abs(n)<1e-3)?(Math.abs(n)<1e-10?"0":n.toExponential(2)):String(Number(n.toFixed(3)))

/** 只留靜態圖形：拿掉腳本、嵌入網頁與任何外部連結。不是完整的 SVG 就回傳 null。 */
/** 圖自己有鋪滿的底色，就不必再墊底。 */
function backed(s:string,width:number,height:number){
 for(const m of s.matchAll(/<rect\b[^>]*>/gi)){
  const get=(name:string)=>m[0].match(new RegExp("\\s"+name+"\\s*=\\s*[\"']([^\"']*)[\"']","i"))?.[1]
  const fill=get("fill")||m[0].match(/fill\s*:\s*([^;"']+)/i)?.[1]
  if(!fill||/^(none|transparent)$/i.test(fill.trim()))continue
  const part=(name:string,all:number)=>{const v=get(name)||"";return v.endsWith("%")?parseFloat(v)/100:parseFloat(v)/all}
  if(part("width",width)>=.9&&part("height",height)>=.9)return true
 }
 return /<svg\b[^>]*style\s*=\s*["'][^"']*background/i.test(s)
}
export function cleanSvg(code:string,ink:string):{svg:string,width:number,height:number,plain:boolean,wide:boolean}|null{
 let s=code.trim().replace(/^<\?xml[^>]*\?>\s*/i,"").replace(/^(<!--[\s\S]*?-->\s*)+/,"")
 if(!/^<svg[\s>]/i.test(s)||!/<\/svg>$/i.test(s)||s.length>300000||/<!(DOCTYPE|ENTITY)/i.test(s))return null
 s=s.replace(/<(script|foreignObject|iframe|object|embed)\b[\s\S]*?(<\/\1\s*>|\/>)/gi,"").replace(/\son\w+\s*=\s*("[^"]*"|'[^']*')/gi,"")
  .replace(/\s(?:xlink:)?href\s*=\s*("([^"]*)"|'([^']*)')/gi,(m,_,a,b)=>/^(#|data:image\/(png|jpe?g|gif|webp);)/i.test((a??b).trim())?m:"")
  .replace(/@import[^;]*;?/gi,"").replace(/url\(\s*(["']?)(?!#)[^)]*\)/gi,"none")
 const head=s.match(/^<svg\b[^>]*>/i)
 if(!head)return null
 const attr=(name:string)=>head[0].match(new RegExp("\\s"+name+"\\s*=\\s*[\"']([^\"']*)[\"']","i"))?.[1]
 const size=(name:string)=>{const v=attr(name);return v&&/^\s*[\d.]+(px)?\s*$/.test(v)?parseFloat(v):0}
 const box=attr("viewBox")?.trim().split(/[\s,]+/).map(Number)
 const boxed=box?.length===4&&box.every(isFinite)&&box[2]>0&&box[3]>0
 const width=boxed?box![2]:size("width"),height=boxed?box![3]:size("height")
 if(!(width>0&&height>0)||width/height>20||height/width>20)return null
 const base=Math.min(680,Math.max(280,size("width")||width)),tall=Math.min(620,base/width*height)
 // 小圖放大到接近對話寬度，兩側才不會留白；最多放大到 1.5 倍，也不會高過 420。
 const natural=Math.min(680,base*1.5),scale=Math.min(natural/width,Math.max(tall,420)/height)
 const w=Math.round(width*scale),h=Math.round(height*scale),plain=/currentColor/i.test(s)||backed(s,width,height)
 // OpenCode 的 SVG 引擎沒有中日韓與表情符號字型，這類文字要改由瀏覽器引擎畫。
 const wide=/<text[\s>]/i.test(s)&&/[\u0590-\u1DFF\u2E80-\uFFEF]|&#/.test(s)
 let open=head[0].replace(/\s(width|height)\s*=\s*("[^"]*"|'[^']*')/gi,"").replace(/^<svg/i,'<svg width="'+w*2+'" height="'+h*2+'"'+(boxed?"":' viewBox="0 0 '+width+' '+height+'"')+(/\sxmlns\s*=/.test(head[0])?"":' xmlns="http://www.w3.org/2000/svg"')+(/xlink:/.test(s)&&!/xmlns:xlink/.test(head[0])?' xmlns:xlink="http://www.w3.org/1999/xlink"':"")+(attr("font-family")?"":' font-family="Microsoft JhengHei, Segoe UI, sans-serif"'))
 return {svg:(open+s.slice(head[0].length)).replace(/currentColor/gi,ink),width:w,height:h,plain,wide}
}
