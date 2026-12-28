// 注音組字時，把 Chromium 預設的黃底換成輸入框原本的底色；選完字就恢復。不讀取、不傳送任何內容。
(()=>{
 const NS="http://www.w3.org/2000/svg",make=(n,a)=>{const e=document.createElementNS(NS,n);for(const k in a)e.setAttribute(k,a[k]);return e}
 let undo=null
 const end=()=>{undo&&undo();undo=null}
 const start=ev=>{
  end()
  let e=ev.composedPath()[0]
  if(!e||!e.style)return
  if(e.isContentEditable){const s=getSelection(),n=s&&s.anchorNode,p=n&&(n.nodeType===1?n:n.parentElement);if(p&&e.contains(p))e=p}
  const cs=getComputedStyle(e);if(cs.filter!=="none")return
  const id="oc-ime-"+Math.random().toString(36).slice(2),svg=make("svg",{width:0,height:0,"aria-hidden":"true"}),f=make("filter",{id,x:0,y:0,width:1,height:1,"color-interpolation-filters":"sRGB"})
  svg.style.cssText="position:absolute;width:0;height:0;pointer-events:none"
  f.append(make("feColorMatrix",{in:"SourceGraphic",type:"matrix",values:"1 0 0 0 0 0 1 0 0 0 0 0 1 0 0 -3 0 3 1 0",result:"text"}),make("feFlood",{"flood-color":cs.backgroundColor,result:"ground"}),make("feComposite",{in:"ground",in2:"SourceAlpha",operator:"in",result:"under"}))
  const m=make("feMerge",{});m.append(make("feMergeNode",{in:"under"}),make("feMergeNode",{in:"text"}));f.append(m);svg.append(f)
  const root=e.getRootNode();(root.host?root:document.documentElement).append(svg)
  const old=e.style.getPropertyValue("filter"),rank=e.style.getPropertyPriority("filter")
  e.style.setProperty("filter","url(#"+id+")","important")
  undo=()=>{old?e.style.setProperty("filter",old,rank):e.style.removeProperty("filter");svg.remove()}
 }
 const attach=w=>{try{
  if(!w.__ocImePlain){w.__ocImePlain=true;w.addEventListener("compositionstart",start,true);w.addEventListener("compositionend",end,true);w.addEventListener("blur",end,true)}
 }catch{}}
 attach(window)
})()
