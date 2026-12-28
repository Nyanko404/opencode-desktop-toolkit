/** 對話裡的圖：svg 直接畫出來，figure 可拉參數、逐步看，chart 可滑過看數值，html-live 是能操作的網頁。 */
import ui from "@opencode/ui"
import {frame,look} from "./skin"
import type {Paint} from "./skin"
import {parseFigure,parseChart,rangeY,fit,ticks,show,cleanSvg} from "./figure"
import type {Figure,Chart,Item,Vars} from "./figure"
import {figureSheet,chartSheet,sheetJob,pageJob,isPng,CLIP} from "./png"
import type {Label,Sheet} from "./png"

type State={vars:Vars,step:number,zoom:number,hover:number|null,source:boolean,paper?:boolean,playing:string,pick:number,off:number[],copying?:boolean,helper?:string}
type Parsed={figure?:Figure,chart?:Chart,error?:string}
const POINTS=160

type Live={phase:"off"|"starting"|"ready"|"error",id:string,height:number,error:string,session:string,used:number,lost:number,checking:boolean,code:string,still?:ImageId}
export function registerVisual(ctx:WindowContext,openPage?:(sessionId:string,directory:string,html:string)=>Promise<void>){
 const Images=ctx.GetService("Images"),System=ctx.GetService("System"),Toast=ctx.GetService("Toast"),Layout=ctx.GetService("Layout"),Process=ctx.GetService("Process")
 const states=new Map<string,State>(),parsed=new Map<string,Parsed>(),pictures=new Map<string,ImageId>()
 const keep=<T,>(map:Map<string,T>,key:string,value:T,max:number,drop?:(old:T)=>void)=>{map.set(key,value);if(map.size>max){const [first,old]=map.entries().next().value!;map.delete(first);drop?.(old)}return value}
 const state=(key:string,vars:Vars={})=>states.get(key)||keep(states,key,{vars,step:0,zoom:1,hover:null,source:false,playing:"",pick:0,off:[]},80)
 const read=(p:CodeBlockProps):Parsed=>{
  const key=p.language+"|"+p.code,old=parsed.get(key)
  if(old)return old
  let made:Parsed
  try{made=p.language==="chart"?{chart:parseChart(p.code)}:{figure:parseFigure(p.code)}}catch(e){made={error:e instanceof Error?e.message:String(e)}}
  // 還在輸出時的半成品不留。
  return p.streaming&&made.error?made:keep(parsed,key,made,80)
 }
 const refresh=()=>block.Refresh()
 const tone=(name:string,index=0):Paint=>{
  const l=look(),all:Record<string,Paint>={blue:l.blue,orange:l.run,green:l.ok,yellow:l.warn,red:l.bad,gray:l.weak,text:l.text}
  return all[name]||[l.blue,l.run,l.ok,l.warn,l.bad][index%5]
 }
 const icon=(v:View,name:IconName,label:string,run:()=>void,disabled=false)=>ui.iconButton({key:"b:"+label,icon:name,label,size:"small",variant:"ghost",disabled,onPress:v.Handler(run)})
 function shell(v:View,p:CodeBlockProps,st:State,title:string,tools:(UiNode|false)[],body:(UiNode|false)[],shot?:Shot){
  const l=look()
  return frame({key:"visual",w:"full",my:8,pad:12,gap:10,radius:12,fill:l.card,border:l.line,borderWidth:1,enter:"fade"},[
   ui.frame({direction:"row",w:"full",align:"center",gap:2},[
    ui.text(title,{size:13,weight:"semibold",color:l.text,grow:1,w:1,truncate:true}),...tools,
    icon(v,"code",st.source?"看圖":"看原始碼",()=>{st.source=!st.source;refresh()}),
    // 看圖時複製圖片，看原始碼時複製原始碼。
    st.source||!shot||!E?icon(v,"copy","複製原始碼",()=>{System.CopyText(p.code);Toast.Success("已複製原始碼")}):icon(v,"copy","複製 PNG",()=>copyPng(st,shot),!!st.copying)]),
   // 轉檔用的網頁要掛在畫面上才會執行，轉完就關。
   !!st.helper&&ui.embed({key:"helper",embed:st.helper,w:1,h:1}),
   ...(st.source?[ui.code({content:p.code,wrap:true,w:"full"})]:body)])
 }
 type Shot={sheet?:()=>Sheet,embed?:()=>string}
 function copyPng(st:State,shot:Shot){
  if(st.copying||!E)return
  st.copying=true;refresh()
  task.spawn(async()=>{
   const ground=look().card
   try{
    let id=shot.embed?.()||""
    if(shot.embed){if(!id)throw Error("請先執行網頁再複製。");await E.EvalAsync(id,pageJob(ground))}
    else{const s=shot.sheet!();id=st.helper=await E.CreateAsync({html:"<!doctype html><title>png</title>",width:64,height:64,backgroundColor:ground as Color});refresh();await settle(id);await E.EvalAsync(id,sheetJob(s,ground))}
    let size=0
    for(let i=0;i<100&&!size;i++){await wait(.1);size=Number(await E.EvalAsync(id,"(window.__png||'').length"))||0}
    if(!size)throw Error("轉換逾時")
    // 圖可能很大，分段取回。
    let png="";for(let i=0;i<Math.min(size,4e7);i+=5e5)png+=String(await E.EvalAsync(id,"window.__png.slice("+i+","+(i+5e5)+")"))
    if(png.startsWith("!"))throw Error(/taint|secur/i.test(png)?"網頁用了外部圖片，瀏覽器不允許轉存。":png.slice(1,200))
    if(!isPng(png))throw Error("轉出的圖片不完整")
    const out=await Process.RunAsync({program:"powershell.exe",args:CLIP,stdin:png,timeout:20,encoding:"utf8"})
    if(!out.ok)throw Error("無法放進剪貼簿")
    Toast.Success("已複製 PNG 圖片")
   }catch(e){Toast.Error("無法複製 PNG",e instanceof Error?e.message:String(e))}
   if(st.helper){E.Close(st.helper);st.helper=undefined}
   st.copying=false;refresh()
  })
 }
 const waiting=()=>frame({key:"visual-wait",w:"full",my:8,px:12,py:14,radius:12,fill:look().card},[ui.text("正在畫圖…",{size:12,color:look().weak})])

 // ── 瀏覽器引擎 ──
 const E=(()=>{try{const e=ctx.GetService("Embeds");return e.Available()?e:null}catch{return null}})()
 const Sessions=ctx.GetService("Sessions")
 const wait=(s:number)=>new Promise<void>(done=>{task.delay(s,()=>done())})
 // 瀏覽器引擎第一次啟動可能要十幾秒，所以等久一點；外部資源慢時，畫面好了就先顯示。
 async function settle(id:string){
  let ready=0
  for(let i=0;i<200;i++){
   const s=E!.State(id)
   if(s.status==="error"||s.status==="unavailable"||s.status==="closed")throw Error(s.error||"網頁無法載入")
   if(s.status==="ready"&&(!s.loading||++ready>40))return
   await wait(.15)
  }
  throw Error("網頁載入逾時")
 }
 // 含中文的 SVG 由瀏覽器引擎畫一次，存成靜態圖後就關閉，不佔背景。
 type Print={image?:ImageId,embed?:string,failed?:boolean,tries:number}
 const prints=new Map<string,Print>()
 function print(key:string,made:{svg:string,width:number,height:number},ground:string){
  const old=prints.get(key)
  if(old||!E)return old||null
  const p=keep(prints,key,{tries:0} as Print,40,o=>{if(o.image)Images.Release(o.image)})
  const run=async():Promise<void>=>{
   let id=""
   try{
    id=await E.CreateAsync({width:made.width,height:made.height,backgroundColor:ground as Color,html:'<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data:; font-src data:"><style>html,body{margin:0;overflow:hidden;background:'+ground+'}svg{display:block;width:100vw;height:100vh}</style>'+made.svg})
    p.embed=id;refresh();await settle(id);await wait(.25)
    const shot=await E.CaptureAsync(id)
    if(!shot)throw Error("沒有畫面")
    p.image=shot;p.failed=false
   }catch{p.failed=++p.tries>=3}
   p.embed=undefined;refresh()
   if(id)task.delay(.2,()=>E.Close(id))
   if(!p.image&&!p.failed){await wait(1);return run()}
  }
  task.spawn(run)
  return p
 }

 // ── SVG ──
 function picture(v:View,p:CodeBlockProps){
  const ink=look().text,id=ink+"|"+p.code,made=cleanSvg(p.code,ink)
  if(!made)return p.streaming?waiting():null
  const st=state("svg|"+(p.sessionId||"")+"|"+p.code),paper=st.paper??!made.plain,ground=paper?"#FFFFFF":look().card
  const drawn=made.wide&&!p.streaming?print(id+"|"+ground,made,ground):null
  if(made.wide&&p.streaming&&E)return waiting()
  let image=drawn?.image||pictures.get(id)
  if(!image&&(!drawn||drawn.failed)){const next=Images.FromSvg(made.svg);if(!next)return p.streaming?waiting():null;image=keep(pictures,id,next,40,old=>Images.Release(old))}
  if(image&&Images.State(image).status==="failed")return null
  // 圖沒跟著主題換色時墊白底，免得深色主題看不到黑字。
  return shell(v,p,st,"圖",[icon(v,"appearance",paper?"改用透明底":"改用白底",()=>{st.paper=!paper;refresh()})],[
   ui.frame({w:"full",align:"center"},[ui.frame({w:"full",maxW:made.width+(paper?24:0),pad:paper?12:0,radius:8,...(paper?{fill:"#FFFFFF" as Paint}:{})},[
    ui.frame({w:"full",aspect:made.width/made.height},[image?ui.image({image,w:"full",h:"full",fit:"contain",label:"圖",preview:true}):drawn?.embed?ui.embed({embed:drawn.embed,w:"full",h:"full"}):ui.text("正在畫圖…",{size:12,color:look().weak})])])])],{sheet:()=>({width:made.width,height:made.height,svg:made.svg.replace(/(<svg\b[^>]*>)/i,`$1<rect x="-100%" y="-100%" width="300%" height="300%" fill="${ground}"/>`)})})
 }

 // ── 互動圖 ──
 function play(f:Figure,st:State,name:string){
  if(st.playing){st.playing="";refresh();return}
  const param=f.params.find(q=>q.name===name)!,start=st.vars[name],width=param.max-param.min
  st.playing=name
  let n=0
  // 來回掃一次就停，不會一直佔用。
  const tick=()=>{
   if(st.playing!==name)return
   n++
   if(n>=120){st.playing="";st.vars[name]=start;refresh();return}
   const phase=((start-param.min)/width/2+n/120)%1
   st.vars[name]=param.min+width*(phase<.5?phase*2:2-phase*2)
   refresh();task.delay(.04,tick)
  }
  tick()
 }
 function drawing(v:View,f:Figure,st:State,first:Vars){
  const l=look(),W=672,box=f.axes?null:fit(f,first),X=box?.x||f.x,vars=st.vars
  // 縮放以初始參數的範圍為準，拉滑桿時座標不會跳動。
  const base=box?.y||rangeY(f,first),tall=(base[1]-base[0])/(X[1]-X[0]),H=Math.round(W*(f.equal?Math.max(.34,Math.min(.6,tall)):.46)),mid=(a:[number,number])=>(a[0]+a[1])/2
  let hx=(X[1]-X[0])/2/st.zoom,hy=(base[1]-base[0])/2/st.zoom
  if(f.equal){const unit=Math.max(hx/W,hy/H);hx=unit*W;hy=unit*H}
  const x0=mid(X)-hx,x1=mid(X)+hx,y0=mid(base)-hy,y1=mid(base)+hy
  const px=(x:number)=>Math.max(-W*3,Math.min(W*4,(x-x0)/(x1-x0)*W)),py=(y:number)=>Math.max(-H*3,Math.min(H*4,(y1-y)/(y1-y0)*H))
  const ops:CanvasOp[]=[],labels:UiNode[]=[],words:Label[]=[]
  const write=(text:string,x:number,y:number,color:Paint,size=11)=>{if(text&&x>-20&&x<W&&y>-10&&y<H){
   // 用百分比定位，圖跟著對話寬度縮放時文字才不會跑位。
   const left=Math.max(2,Math.min(W-14-text.length*6,x)),top=Math.max(1,Math.min(H-16,y))
   words.push({text,x:left,y:top,color,size});labels.push(ui.frame({key:"t"+labels.length,pin:{right:0,bottom:0},w:`${100-left/W*100}%`,h:`${100-top/H*100}%`},[ui.text(text,{size,color,wrap:false})]))
  }}
  if(f.axes){
   const ax=Math.max(0,Math.min(W,px(0))),ay=Math.max(0,Math.min(H,py(0)))
   for(const t of ticks(x0,x1,W/80)){ops.push({kind:"line",from:[px(t),0],to:[px(t),H],color:l.track,width:1});if(t)write(show(t),px(t)+3,ay+2,l.weak,10)}
   for(const t of ticks(y0,y1,H/50)){ops.push({kind:"line",from:[0,py(t)],to:[W,py(t)],color:l.track,width:1});if(t)write(show(t),ax+4,py(t)-13,l.weak,10)}
   ops.push({kind:"line",from:[0,ay],to:[W,ay],color:l.idle,width:1.5},{kind:"line",from:[ax,0],to:[ax,H],color:l.idle,width:1.5})
   write(f.xLabel,W-12-f.xLabel.length*7,ay-18,l.weak);write(f.yLabel,ax+6,2,l.weak)
  }
  const visible=f.items.filter(i=>!f.steps.length||i.step<=st.step+1),curves=visible.filter(i=>i.kind==="curve")
  const paint=(item:Item)=>tone(item.color,f.items.indexOf(item))
  for(const item of visible){
   const color=paint(item),dash=item.dash?{dash:[6,5]}:{},n=item.kind==="curve"?[]:item.at.map(a=>a(vars))
   if(n.some(a=>!isFinite(a)))continue
   if(item.kind==="curve"){
    const from=Math.max(item.from,x0),to=Math.min(item.to,x1);let run:number[][]=[],last=NaN,end:number[]|undefined
    const flush=()=>{if(run.length>1)ops.push({kind:"polyline",points:run,color,width:2.5,join:"round",cap:"round",...dash});run=[]}
    if(to>from)for(let i=0;i<=POINTS;i++){
     const x=from+(to-from)*i/POINTS,y=item.at[0]({...vars,x})
     // 斷點（例如 1/x）不連線。
     if(!isFinite(y)||(isFinite(last)&&Math.abs(y-last)>(y1-y0)*1.5&&y*last<0))flush()
     if(isFinite(y)){run.push([px(x),py(y)]);if(y>=y0&&y<=y1)end=[px(x),py(y)]}
     last=y
    }
    flush()
    if(end)write(item.label,end[0]-item.label.length*7-6,end[1]-18,color)
   }else if(item.kind==="polygon"){
    const points=Array.from({length:n.length/2},(_,i)=>[px(n[i*2]),py(n[i*2+1])])
    if(item.fill)ops.push({kind:"polygon",points,fill:(color+"33") as Paint})
    ops.push({kind:"polyline",points,closed:true,color,width:2,join:"round",...dash})
    write(item.label,points.reduce((a,q)=>a+q[0],0)/points.length-8,points.reduce((a,q)=>a+q[1],0)/points.length-8,color)
   }else if(item.kind==="circle"){
    // x、y 比例可能不同，用折線畫才不會走樣。
    const points=Array.from({length:72},(_,i)=>[px(n[0]+n[2]*Math.cos(i*Math.PI/36)),py(n[1]+n[2]*Math.sin(i*Math.PI/36))])
    if(item.fill)ops.push({kind:"polygon",points,fill:(color+"33") as Paint})
    ops.push({kind:"polyline",points,closed:true,color,width:2,...dash});write(item.label,px(n[0]+n[2]*.72)+4,py(n[1]+n[2]*.72)-14,color)
   }else if(item.kind==="line"){
    const a=[px(n[0]),py(n[1])],b=[px(n[2]),py(n[3])]
    ops.push({kind:"line",from:a,to:b,color,width:2,cap:"round",...dash})
    const long=Math.hypot(b[0]-a[0],b[1]-a[1])
    if(item.arrow&&long>4){const ux=(b[0]-a[0])/long,uy=(b[1]-a[1])/long;ops.push({kind:"polygon",points:[b,[b[0]-ux*10-uy*5,b[1]-uy*10+ux*5],[b[0]-ux*10+uy*5,b[1]-uy*10-ux*5]],fill:color})}
    write(item.label,(a[0]+b[0])/2+6,(a[1]+b[1])/2-16,color)
   }else{ops.push({kind:"circle",center:[px(n[0]),py(n[1])],radius:4.5,fill:color,stroke:l.card,strokeWidth:1.5});write(item.label,px(n[0])+8,py(n[1])-17,l.text,12)}
  }
  const at=st.hover===null||!curves.length?null:x0+(x1-x0)*st.hover
  if(at!==null){
   ops.push({kind:"line",from:[px(at),0],to:[px(at),H],color:l.weak,width:1,dash:[3,4]})
   for(const c of curves){const y=c.at[0]({...vars,x:at});if(isFinite(y)&&at>=c.from&&at<=c.to)ops.push({kind:"circle",center:[px(at),py(y)],radius:4,fill:paint(c)})}
  }
  const read=at===null?(curves.length?"滑過圖面看數值":""):"x = "+show(at)+"　"+curves.filter(c=>at>=c.from&&at<=c.to).map((c,i)=>(c.label||"y"+(curves.length>1?i+1:""))+" = "+show(c.at[0]({...vars,x:at}))).join("　")
  const sheet=()=>figureSheet({title:f.title,ops,labels:words,width:W,height:H,notes:[[...f.params.map(q=>q.label+" = "+show(vars[q.name])),...f.values.map(x=>x.label+" "+show(x.expr(vars)))].join("　")]},{ground:l.card,tile:l.tile,text:l.text,weak:l.weak})
  return {sheet,nodes:[ui.frame({key:"plot",w:"full",aspect:W/H,clip:8,fill:l.tile},[...labels,ui.frame({key:"face",pin:{left:0,top:0},w:"full",h:"full"},[
    ui.canvas({key:"canvas",w:"full",h:"full",viewBox:[W,H],shapes:ops,label:f.title||"互動圖",
     onPointerMove:v.Handler(e=>{if(!curves.length)return;const next=Math.round(Math.max(0,Math.min(1,e.nx??(e.x||0)/W))*POINTS)/POINTS;if(next!==st.hover){st.hover=next;refresh()}}),
     onHover:v.Handler(e=>{if(e.entered===false&&st.hover!==null){st.hover=null;refresh()}})})])]),
   !!read&&ui.text(read,{size:12,color:l.weak,wrap:true})]}
 }
 function interactive(v:View,p:CodeBlockProps){
  const {figure:f}=read(p)
  if(!f)return p.streaming?waiting():null
  const first=Object.fromEntries(f.params.map(q=>[q.name,q.value])),l=look()
  const st=state("figure|"+(p.sessionId||"")+"|"+p.code,{...first,...f.steps[0]?.set})
  const go=(n:number)=>{st.playing="";st.step=n;Object.assign(st.vars,f.steps[n].set);refresh()}
  const step=f.steps[st.step],drawn=drawing(v,f,st,first)
  return shell(v,p,st,f.title||"互動圖",[
   icon(v,"outline-magnifier-plus","放大",()=>{st.zoom=Math.min(20,st.zoom*1.5);refresh()}),
   icon(v,"outline-magnifier-minus","縮小",()=>{st.zoom=Math.max(.05,st.zoom/1.5);refresh()}),
   icon(v,"outline-reset","重設",()=>{Object.assign(st,{vars:{...first,...f.steps[0]?.set},step:0,zoom:1,hover:null,playing:""});refresh()})],[
   ...drawn.nodes,
   ...f.params.map(q=>ui.frame({key:"p:"+q.name,direction:"row",w:"full",align:"center",gap:10},[
    ui.text(q.label+" = "+show(st.vars[q.name]),{size:12,color:l.text,w:96,truncate:true,tabular:true}),
    ui.slider({key:"s:"+q.name,grow:1,w:1,min:q.min,max:q.max,step:q.step,value:st.vars[q.name],size:"small",onChange:v.Handler(e=>{if(typeof e.numberValue==="number"){st.playing="";st.vars[q.name]=e.numberValue;refresh()}})}),
    ui.iconButton({key:"play:"+q.name,icon:(st.playing===q.name?"pause":"play") as IconName,label:(st.playing===q.name?"停止 ":"播放 ")+q.label,size:"small",variant:"ghost",onPress:v.Handler(()=>play(f,st,q.name))})])),
   f.values.length>0&&ui.frame({direction:"row",w:"full",wrap:true,gap:8},f.values.map((x,i)=>ui.frame({key:"v"+i,direction:"row",px:10,py:5,gap:6,radius:8,fill:l.tile},[ui.text(x.label,{size:12,color:l.weak}),ui.text(show(x.expr(st.vars)),{size:12,weight:"semibold",color:l.text})]))),
   !!step&&ui.frame({key:"steps",w:"full",gap:8,pad:10,radius:8,fill:l.tile},[
    ui.frame({key:"step:"+st.step,w:"full",enter:"fade slide-up"},[ui.markdown({source:step.text,w:"full"})]),
    ui.frame({direction:"row",w:"full",align:"center",gap:6},[
     ui.button({key:"prev",text:"上一步",size:"small",variant:"ghost",disabled:st.step===0,onPress:v.Handler(()=>go(st.step-1))}),
     ui.button({key:"next",text:"下一步",size:"small",variant:"neutral",disabled:st.step>=f.steps.length-1,onPress:v.Handler(()=>go(st.step+1))}),
     ui.text("步驟 "+(st.step+1)+"／"+f.steps.length,{size:12,color:l.weak})])])],{sheet:drawn.sheet})
 }

 // ── 統計圖 ──
 function statistics(v:View,p:CodeBlockProps){
  const {chart:c}=read(p)
  if(!c)return p.streaming?waiting():null
  const st=state("chart|"+(p.sessionId||"")+"|"+p.code),l=look(),bar=c.type==="bar"
  const shown=bar?[c.series[Math.min(st.pick,c.series.length-1)]]:c.series.filter((_,i)=>!st.off.includes(i))
  const at=st.hover,readout=at===null?"滑過圖面看數值":(c.labels[at]||"第 "+(at+1)+" 筆")+"　"+shown.filter(s=>at<s.values.length).map(s=>s.name+" "+show(s.values[at])+c.unit).join("　")
  const press=(i:number)=>{
   if(bar)st.pick=i
   else if(st.off.includes(i))st.off=st.off.filter(n=>n!==i)
   else if(st.off.length<c.series.length-1)st.off=[...st.off,i]
   refresh()
  }
  return shell(v,p,st,c.title||"統計圖",[],[
   c.series.length>1&&ui.frame({direction:"row",w:"full",wrap:true,gap:6},c.series.map((s,i)=>{const on=shown.includes(s);return ui.frame({key:"k"+i,direction:"row",align:"center",gap:6,px:8,py:4,radius:8,fill:on?l.tile:undefined,hover:l.track,opacity:on?1:.5,cursor:"pointer",role:"button",label:s.name,onPress:v.Handler(()=>press(i))},[ui.frame({w:8,h:8,radius:4,fill:tone("",i)}),ui.text(s.name,{size:12,color:l.text})])})),
   ui.chart({key:"chart",kind:c.type,w:"full",height:bar&&c.horizontal?Math.max(180,shown[0].values.length*26):240,labels:c.labels,horizontal:c.horizontal,label:c.title||"統計圖",series:shown.map(s=>({name:s.name,values:s.values,color:tone("",c.series.indexOf(s))})),
    onHover:v.Handler(e=>{const next=typeof e.index==="number"?e.index:null;if(next!==st.hover){st.hover=next;refresh()}})}),
   ui.text(readout,{size:12,color:l.weak,wrap:true})],{sheet:()=>chartSheet(c,shown.map(s=>({...s,color:tone("",c.series.indexOf(s))})),{ground:l.card,track:l.track,text:l.text,weak:l.weak})})
 }

 // ── 互動網頁 ──
 // 每個網頁都在獨立環境執行，讀不到檔案、登入資料或其他對話。
 const lives=new Map<string,Live>(),opened=new Set<string>()
 const close=(l:Live)=>{if(l.id)E?.Close(l.id);l.id="";l.phase="off"}
 const keyOf=(p:CodeBlockProps)=>(p.sessionId||"")+"|"+p.code.trim()
 const isPage=(code:string)=>/<html[\s>]|<!doctype/i.test(code)
 function documentOf(code:string){
  if(isPage(code))return code
  const l=look()
  return '<!doctype html><html lang="zh-Hant"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>:root{--bg:'+l.card+';--panel:'+l.tile+';--text:'+l.text+';--muted:'+l.weak+';--line:'+l.line+';--accent:'+l.blue+';--ok:'+l.ok+';--warn:'+l.warn+';--bad:'+l.bad+'}*{box-sizing:border-box}body{margin:0;padding:4px;background:var(--bg);color:var(--text);font:14px/1.6 "Segoe UI","Microsoft JhengHei",sans-serif}button,input,select{font:inherit;color:inherit;background:var(--panel);border:1px solid var(--line);border-radius:8px;padding:5px 12px}button{cursor:pointer}button:hover{border-color:var(--accent)}button:disabled{opacity:.45;cursor:default}input[type=range]{padding:0;accent-color:var(--accent)}canvas,svg,img,video{max-width:100%}::-webkit-scrollbar{width:8px;height:8px}::-webkit-scrollbar-thumb{background:var(--line);border-radius:4px}</style><body>'+code+'</body></html>'
 }
 // 內嵌時，只畫一次就不動的 2D 畫布不會顯示；改用軟體繪製就正常。要在網頁自己的程式之前執行。
 const CANVAS='<script>(()=>{const old=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(kind,o){return old.call(this,kind,kind==="2d"?{willReadFrequently:true,...o}:o)}})()</script>'
 const embedded=(code:string)=>{const page=documentOf(code),at=page.match(/<head(\s[^>]*)?>/i)||page.match(/<html(\s[^>]*)?>/i)||page.match(/<!doctype[^>]*>/i),cut=at?at.index!+at[0].length:0;return page.slice(0,cut)+CANVAS+page.slice(cut)}
 // 回傳視窗高度與內容高度；補過縮放時換算成同一種單位。
 const scroll=(on:boolean)=>"document.documentElement.style.overflow="+(on?"'auto'":"'hidden'")+";1"
 // 引擎偶爾會把網頁清成空白，狀態卻仍回報正常，看起來就是一塊黑。載入時留記號，記號不見就重新載入。
 const MARK="window.__agentParity=1"
 async function check(key:string,l:Live){
  const id=l.id
  if(!id||l.phase!=="ready"||l.checking)return
  l.checking=true
  let alive=true
  try{alive=await E!.EvalAsync(id,"window.__agentParity===1")===true}catch{alive=false}
  l.checking=false
  if(alive||l.id!==id||(l.phase as string)!=="ready")return
  // 一直被清掉就停下來，讓使用者自己按，不要無限重試。
  close(l)
  if(++l.lost<=3)await launch(key,l,l.code);else refresh()
 }
 const checkAll=()=>{for(const [key,l] of lives)if(l.id)task.spawn(()=>check(key,l))}
 E?.Changed.Connect(id=>{for(const [key,l] of lives)if(l.id===id)task.spawn(()=>check(key,l))})
 try{ctx.GetService("Timeline").ActiveMessageChanged.Connect(checkAll)}catch{}
 // 只長不縮，按下一步時畫面才不會上下跳。網頁傳來的內容只取數字。
 E?.Message.Connect((id,data)=>{
  const l=[...lives.values()].find(x=>x.id===id)
  if(!l||l.phase!=="ready"||l.height>=720)return
  let m:number[]=[];try{m=JSON.parse(String(data?.size))}catch{return}
  if(!(m[0]>0)||!(m[1]>m[0]+3)||!isFinite(m[1]))return
  l.height=Math.min(720,Math.ceil(m[1]/m[0]*l.height)+1);refresh()
  if(l.height>=720)task.spawn(async()=>{try{await E!.EvalAsync(id,scroll(true))}catch{}})
 })
 const MEASURE='(()=>{const r=document.documentElement,b=r.getBoundingClientRect(),z=+r.style.zoom||1,k=innerWidth/(b.width||1);return JSON.stringify([innerHeight,b.height*(z>1&&Math.abs(k-z)<.04?z:1)])})()'
 // AI 常在最外層再包一圈外距與寬度上限；卡片本身已有邊距，去掉才不會四周留白。有底色或外框的不動。
 const TIDY='(()=>{const full=e=>{const c=getComputedStyle(e);if(parseFloat(c.minHeight)>=innerHeight-2)e.style.minHeight="0"};let e=document.body;full(e);e.style.margin="0";e.style.padding="4px";e.style.maxWidth="none";for(let i=0;i<3;i++){const kids=[...e.children].filter(x=>!/^(SCRIPT|STYLE|LINK|META|TITLE|TEMPLATE)$/.test(x.tagName));if(kids.length!==1||!/^(DIV|MAIN|SECTION|ARTICLE)$/.test(kids[0].tagName))break;const c=getComputedStyle(kids[0]);if(c.backgroundImage!=="none"||c.backgroundColor!=="rgba(0, 0, 0, 0)"||parseFloat(c.borderTopWidth)||c.position==="absolute"||c.position==="fixed")break;e=kids[0];full(e);e.style.margin="0";e.style.padding="0";e.style.maxWidth="none";e.style.width="100%"}return 1})()'
 async function launch(key:string,l:Live,code:string){
  l.phase="starting";l.error=""
  // 同時最多四個在跑，最久沒看到的先停；停下時留著最後畫面，按一下再開。
  const running=[...lives.values()].filter(x=>x!==l&&x.phase!=="off"&&x.phase!=="error").sort((a,b)=>a.used-b.used)
  for(const x of running.slice(0,Math.max(0,running.length-3)))close(x)
  let id=""
  try{
   id=await E!.CreateAsync({html:embedded(code),width:680,height:l.height,backgroundColor:look().card as Color})
   if((l.phase as string)!=="starting"){E!.Close(id);return}
   l.id=id;refresh();await settle(id);if(l.id!==id)return
   l.phase="ready"
   // 內嵌網頁不會跟著螢幕縮放（例如 125%），比對實際高度後補上，字才不會偏小、右側也不留白。
   let zoom=1,fixed=false
   if(!isPage(code))await E!.EvalAsync(id,TIDY)
   await E!.EvalAsync(id,MARK);await E!.EvalAsync(id,scroll(false))
   for(const [step,pause] of [.4,.4,.8,1.6].entries()){
    await wait(pause);if(l.id!==id)return
    const shown=l.height,m=JSON.parse(String(await E!.EvalAsync(id,MEASURE)))as number[]
    if(l.id!==id||m.length<2||!m[0])return
    if(!step)fixed=Math.abs(m[1]-m[0])<2
    // 自己鋪滿整個視窗的網頁沒有內容高度可量，維持預設高度。
    if(fixed){await E!.EvalAsync(id,scroll(true));break}
    const scale=Math.round(m[0]/shown*20)/20
    if(scale>zoom&&scale<=4){zoom=scale;await E!.EvalAsync(id,"document.documentElement.style.zoom="+zoom+";1");if(step===3)break;continue}
    const next=Math.max(60,Math.min(720,Math.ceil(m[1]/m[0]*shown)+1))
    if(Math.abs(next-shown)>3){l.height=next;refresh()}
   }
   if(l.height>=720)await E!.EvalAsync(id,scroll(true))
   // 操作後內容變多由網頁主動通知，不必一直去問。
   if(!fixed)await E!.EvalAsync(id,"new ResizeObserver(()=>window.opencode?.postMessage({size:"+MEASURE+"})).observe(document.documentElement);1")
   if(l.id!==id)return
   const shot=await E!.CaptureAsync(id)
   if(shot){if(l.still)Images.Release(l.still);l.still=shot}
  }catch(e){if(id&&l.id!==id)return;close(l);l.phase="error";l.error=e instanceof Error?e.message:String(e)}
  refresh()
 }
 function live(v:View,p:CodeBlockProps){
  if(p.streaming)return waiting()
  if(!E)return null
  const key=keyOf(p),l=lives.get(key)||keep(lives,key,{phase:"off",id:"",height:360,error:"",session:p.sessionId||"",used:0,lost:0,checking:false,code:p.code} as Live,30,old=>{close(old);if(old.still)Images.Release(old.still)})
  const st=state("html|"+key),fresh=!st.vars.stopped
  if(l.phase==="off"&&fresh){st.vars.stopped=1;l.phase="starting";task.defer(()=>task.spawn(()=>launch(key,l,p.code)))}
  l.used=Date.now()
  const again=v.Handler(()=>{l.phase="starting";task.spawn(()=>launch(key,l,p.code));refresh()})
  const title=p.code.match(/<title>([^<]{1,60})<\/title>/i)?.[1]?.trim()||"互動網頁"
  return shell(v,p,st,title,[
   icon(v,"outline-reset","重新開始",()=>{close(l);l.phase="starting";task.spawn(()=>launch(key,l,p.code))}),
   !!openPage&&icon(v,"globe","在瀏覽器開啟",()=>{const s=Sessions.Routed();if(s)task.spawn(()=>openPage(s.id,s.directory,documentOf(p.code)))})],[
   l.id?ui.embed({key:"live",embed:l.id,w:"full",h:l.height,radius:8}):
   l.phase==="error"?ui.frame({direction:"row",w:"full",align:"center",gap:8},[ui.text("無法執行："+l.error,{size:12,color:look().weak,grow:1,w:1,wrap:true}),ui.button({key:"run",text:"重試",size:"small",variant:"neutral",onPress:again})]):
   // 開啟中與暫停都維持原本高度，對話不會上下跳。
   ui.frame({key:"idle",w:"full",h:l.still?l.height:160,radius:8,clip:true,align:"center",justify:"center",fill:look().tile},[
    !!l.still&&ui.image({image:l.still,w:"full",h:"full",fit:"contain",label:"暫停時的畫面",opacity:.35}),
    ui.frame({pin:{left:0,top:0},w:"full",h:"full",align:"center",justify:"center"},[l.phase==="starting"?ui.text("正在開啟…",{size:12,color:look().weak}):ui.button({key:"run",text:"繼續執行",icon:"play" as IconName,size:"small",variant:"neutral",onPress:again})])])],{embed:()=>l.phase==="ready"?l.id:""})
 }
 // 離開對話就停掉那裡的網頁，回來時再自動開。
 Sessions.Changed.Connect(()=>rest());try{ctx.GetService("App").RouteChanged.Connect(()=>rest())}catch{}
 function rest(){
  const now=Sessions.Routed()?.id||""
  for(const [key,l] of lives)if(l.session&&l.session!==now&&l.phase!=="off"){close(l);const st=states.get("html|"+key);if(st)st.vars.stopped=0}
 }
 ctx.AddCodeBlockAction({id:"run-html",languages:["html"],icon:"globe",title:"執行這段網頁",order:0,run:p=>{const code=p.code.trim();if(!opened.delete(code))opened.add(code);refresh()}})

 const block=ctx.AddCodeBlock({id:"visual",languages:["svg","figure","chart","html-live","html"],render:(v,p)=>p.language==="html"?(opened.has(p.code.trim())?live(v,p):null):p.language==="html-live"?live(v,p):p.language==="svg"?picture(v,p):p.language==="chart"?statistics(v,p):interactive(v,p)})
 try{ctx.GetService("Theme").Changed.Connect(refresh)}catch{}
}
