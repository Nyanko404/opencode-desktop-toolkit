// 共用外觀：外掛的顏色、框線與圓角都由目前主題算出，換主題就一起變。
// 這個檔案由 work/shared/skin.ts 複製到各外掛，請只改那一份。
import ui from "@opencode/ui"

export type Paint=Parameters<typeof ui.frame>[0]["fill"] & string
type Rgb=[number,number,number]
export type Look={card:Paint,tile:Paint,text:Paint,weak:Paint,ok:Paint,warn:Paint,bad:Paint,run:Paint,blue:Paint,
 track:Paint,line:Paint,idle:Paint,done:Paint,hot:Paint,parts:{instr:Paint,chat:Paint,free:Paint},heat:Paint[]}

let theme:ThemeService|undefined,cache:{key:string,look:Look}|undefined
const FALLBACK:Record<string,string>={"bg-base":"#1A1A1A","surface-1":"#2A2A2A","text-strong":"#F1F1F0","text-weak":"#B8B8B6",accent:"#EE9A7C","status-success":"#7FDBAE","status-warning":"#F5B85F","status-danger":"#FF9B9B","status-info":"#91BFFF","border-base":"#565656"}

const channels=(hex:string)=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)) as Rgb
const hex=(c:Rgb)=>("#"+c.map(n=>Math.max(0,Math.min(255,Math.round(n))).toString(16).padStart(2,"0")).join("").toUpperCase()) as Paint
const mix=(a:Rgb,b:Rgb,t:number)=>a.map((n,i)=>n+(b[i]-n)*t) as Rgb
const light=(c:Rgb)=>{const [r,g,b]=c.map(n=>{const x=n/255;return x<=.04045?x/12.92:((x+.055)/1.055)**2.4});return .2126*r+.7152*g+.0722*b}
export const contrast=(a:Rgb,b:Rgb)=>{const [x,y]=[light(a),light(b)].sort((m,n)=>n-m);return (x+.05)/(y+.05)}
// 主題色在卡片上看不清楚時，往黑或白靠近到至少 4.5:1。
function readable(color:Rgb,grounds:Rgb[],least=4.5){
 const end:Rgb=light(grounds[0])>.18?[0,0,0]:[255,255,255]
 for(let t=0;t<=1;t+=.05){const c=channels(hex(mix(color,end,t)));if(grounds.every(g=>contrast(c,g)>=least))return c}
 return end
}
// 主題色可能帶透明度，疊到底色上再算。
function resolve(name:string,under?:Rgb):Rgb{
 let raw:any
 try{raw=theme?.Resolve(name as Paint)}catch{}
 if(typeof raw!=="string"||!/^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(raw))raw=FALLBACK[name]
 const c=channels(raw),a=raw.length===9?parseInt(raw.slice(7),16)/255:1
 return under?mix(under,c,a):c
}
function build():Look{
 const bg=resolve("bg-base"),ink=resolve("text-strong",bg)
 let card=resolve("surface-1",bg)
 // 有些主題的卡片色和底色一樣，稍微拉開才看得出卡片。
 if(contrast(card,bg)<1.04)card=mix(bg,ink,.05)
 card=channels(hex(card))
 const accent=resolve("accent",bg),tile=channels(hex(mix(card,ink,.06))),on=[card,tile]
 const text=readable(ink,on,7),track=mix(card,ink,.17),tone=(name:string)=>hex(readable(resolve(name,card),on))
 return {card:hex(card),tile:hex(tile),text:hex(text),weak:hex(readable(resolve("text-weak",card),[...on,channels(hex(track))])),
  ok:tone("status-success"),warn:tone("status-warning"),bad:tone("status-danger"),run:tone("accent"),blue:tone("status-info"),
  track:hex(track),line:hex(resolve("border-base",card)),idle:hex(mix(card,ink,.4)),done:hex(mix(card,resolve("status-success",card),.2)),hot:hex(accent),
  parts:{instr:hex(mix(card,ink,.82)),chat:hex(mix(card,ink,.5)),free:hex(mix(card,ink,.18))},
  heat:[hex(track),...[.3,.5,.72,1].map(t=>hex(mix(track,accent,t))),hex(mix(accent,ink,.4))]}
}
export function look():Look{
 let key="none"
 try{const t=theme?.Current();if(t)key=t.id+"/"+t.scheme}catch{}
 if(cache?.key!==key)cache={key,look:build()}
 return cache.look
}
type Child=UiNode|string|number|null|undefined|false
export const frame=(props:Parameters<typeof ui.frame>[0],children?:Child[]):UiNode=>ui.frame(props,children)
// 換主題時重畫這個外掛的所有畫面。
const DRAWN=["AddSlot","AddPanel","AddPopover","AddDialog","AddSettingsPage","AddComposerPill"]
export function follow(raw:WindowContext):WindowContext{
 const drawn:Contribution[]=[],source=raw as any
 const ctx:any={GetService:(name:any)=>source.GetService(name)}
 for(const name of [...DRAWN,"AddCommand","AddMentionProvider","AddMenuItem","AddTheme","CreateEditor","CreateSignal"])
  if(typeof source[name]==="function")ctx[name]=(...a:any[])=>{const made=source[name](...a);if(made&&DRAWN.includes(name))drawn.push(made);return made}
 for(const name of ["Disposing","FocusChanged"])Object.defineProperty(ctx,name,{get:()=>source[name]})
 try{
  theme=raw.GetService("Theme")
  theme.Changed.Connect(()=>{cache=undefined;for(const x of drawn)try{x.Refresh()}catch{}})
 }catch{}
 return ctx as WindowContext
}
