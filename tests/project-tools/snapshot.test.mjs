import test from "node:test"
import assert from "node:assert/strict"
import {rmSync,symlinkSync,mkdirSync,unlinkSync,writeFileSync,readdirSync,renameSync,cpSync} from "node:fs"
import {join} from "node:path"
import * as snap from "../../plugins/project-tools/server/snapshot.js"
import {safeTarget,assertRoot} from "../../plugins/project-tools/server/common.js"
import {fixture} from "./fixture.mjs"

const base={"keep.txt":"keep","mod.txt":"v1","del/deep/gone.txt":"bye","-rf & x.txt":"dash","中文 %PATH%.md":"u",".env":"A=1","node_modules/x/i.js":"n","dist/out.js":"o"}
function changeAll(f){
 f.write("mod.txt","v2");rmSync(join(f.root,"del"),{recursive:true});f.write("new/added.txt","new");f.write("-rf & x.txt","changed")
}
const snapshots=f=>snap.list(f.store,f.root).then(l=>l.snapshots)

test("快照：略過項目、比較、全部還原新增／修改／刪除",async t=>{
 const f=fixture(t,base)
 const made=await snap.create(f.store,f.root,"初版")
 assert.deepEqual(made.files.map(x=>x.path).sort(),["-rf & x.txt","del/deep/gone.txt","keep.txt","mod.txt","中文 %PATH%.md"])
 assert.deepEqual(made.skipped.map(s=>s.rel).sort(),[".env","dist","node_modules"])
 changeAll(f);f.write(".env","A=2");f.write("node_modules/y.js","y");f.write("id_rsa","secret")
 const cmp=await snap.compare(f.store,f.root,made.id)
 assert.deepEqual(cmp.changes.map(c=>c.kind+" "+c.path).sort(),["added new/added.txt","deleted del/deep/gone.txt","modified -rf & x.txt","modified mod.txt"])
 const result=await snap.restore(f.store,f.root,made.id,{token:cmp.token})
 assert.equal(result.restored,4)
 assert.equal(f.read("mod.txt"),"v1");assert.equal(f.read("del/deep/gone.txt"),"bye");assert.equal(f.read("-rf & x.txt"),"dash")
 assert.ok(!f.has("new"),"新增的檔案與空資料夾移除")
 // 略過的檔案不會被當成已刪除或新增而動到。
 assert.equal(f.read(".env"),"A=2");assert.equal(f.read("id_rsa"),"secret");assert.equal(f.read("node_modules/y.js"),"y");assert.equal(f.read("dist/out.js"),"o")
 const all=await snapshots(f)
 assert.equal(all.length,2);assert.ok(all.some(s=>s.auto),"還原前自動備份")
 const auto=await snap.compare(f.store,f.root,result.backup)
 await snap.restore(f.store,f.root,result.backup,{token:auto.token})
 assert.equal(f.read("mod.txt"),"v2");assert.equal(f.read("new/added.txt"),"new");assert.ok(!f.has("del/deep/gone.txt"))
})

test("單一檔案還原；檔案與資料夾互換、只改大小寫",async t=>{
 const f=fixture(t,{"a":"file a","b/c.txt":"c","Name.txt":"n","mod.txt":"1"})
 const made=await snap.create(f.store,f.root,"s")
 rmSync(join(f.root,"a"));f.write("a/inner.txt","i");rmSync(join(f.root,"b"),{recursive:true});f.write("b","now file");renameSync(join(f.root,"Name.txt"),join(f.root,"name.txt"));f.write("mod.txt","2")
 let cmp=await snap.compare(f.store,f.root,made.id)
 await snap.restore(f.store,f.root,made.id,{token:cmp.token,path:"mod.txt"})
 assert.equal(f.read("mod.txt"),"1");assert.equal(f.read("b"),"now file")
 cmp=await snap.compare(f.store,f.root,made.id)
 await snap.restore(f.store,f.root,made.id,{token:cmp.token})
 assert.equal(f.read("a"),"file a");assert.equal(f.read("b/c.txt"),"c");assert.ok(readdirSync(f.root).includes("Name.txt"))
 assert.equal((await snap.compare(f.store,f.root,made.id)).changes.length,0)
})

test("中途失敗與取消會復原成還原前的狀態",async t=>{
 const f=fixture(t,base)
 const made=await snap.create(f.store,f.root,"s")
 changeAll(f)
 const state=()=>[f.read("mod.txt"),f.has("del/deep/gone.txt"),f.has("new/added.txt")&&f.read("new/added.txt"),f.read("-rf & x.txt")]
 const before=state()
 for(const at of [1,2,3]){
  const cmp=await snap.compare(f.store,f.root,made.id)
  await assert.rejects(snap.restore(f.store,f.root,made.id,{token:cmp.token,fail:(c,i)=>{if(i===at)throw Error("模擬失敗")}}),/模擬失敗.*已復原/)
  assert.deepEqual(state(),before,"第 "+at+" 步")
 }
 const controller=new AbortController(),cmp=await snap.compare(f.store,f.root,made.id)
 await assert.rejects(snap.restore(f.store,f.root,made.id,{token:cmp.token,signal:controller.signal,fail:(c,i)=>{if(i===2)controller.abort()}}),/還原失敗/)
 assert.deepEqual(state(),before)
})

test("確認後或套用期間檔案又變動就拒絕",async t=>{
 const f=fixture(t,base)
 const made=await snap.create(f.store,f.root,"s")
 changeAll(f)
 const cmp=await snap.compare(f.store,f.root,made.id)
 f.write("mod.txt","v3 別人剛改的")
 await assert.rejects(snap.restore(f.store,f.root,made.id,{token:cmp.token}),/重新比較/)
 assert.equal(f.read("mod.txt"),"v3 別人剛改的");assert.ok(f.has("new/added.txt"))
 const again=await snap.compare(f.store,f.root,made.id)
 await assert.rejects(snap.restore(f.store,f.root,made.id,{token:again.token,fail:(c)=>{if(c.path==="mod.txt")f.write("mod.txt","套用中被改")}}),/又有變動/)
 assert.equal(f.read("mod.txt"),"套用中被改","別人寫的內容保留");assert.ok(f.has("new/added.txt"),"已套用的部分復原")
})

test("junction 陷阱：不跟隨、不寫到專案外",async t=>{
 const f=fixture(t,{"dir/a.txt":"inside","b.txt":"b"})
 const outside=join(f.temp,"outside");mkdirSync(outside);writeFileSync(join(outside,"a.txt"),"OUTSIDE")
 symlinkSync(outside,join(f.root,"link"),"junction")
 const made=await snap.create(f.store,f.root,"s")
 assert.deepEqual(made.files.map(x=>x.path).sort(),["b.txt","dir/a.txt"])
 assert.match(made.skipped.find(s=>s.rel==="link").reason,/junction/)
 rmSync(join(f.root,"dir"),{recursive:true});symlinkSync(outside,join(f.root,"dir"),"junction")
 const cmp=await snap.compare(f.store,f.root,made.id)
 assert.deepEqual(cmp.blocked.map(b=>b.path),["dir/a.txt"])
 await assert.rejects(snap.restore(f.store,f.root,made.id,{token:cmp.token}),/junction/)
 assert.equal(f.read("a.txt",outside),"OUTSIDE")
 await assert.rejects(safeTarget(f.root,"link/a.txt"),/junction/)
 for(const bad of ["../x","a/../../x","C:/x","/x","a\\b",""])await assert.rejects(safeTarget(f.root,bad),/不合法/)
 await assert.rejects(assertRoot("C:\\"),/磁碟/)
 // 套用前一刻資料夾被換成 junction。
 unlinkSync(join(f.root,"dir"));f.write("dir/a.txt","changed")
 const again=await snap.compare(f.store,f.root,made.id)
 await assert.rejects(snap.restore(f.store,f.root,made.id,{token:again.token,fail:()=>{rmSync(join(f.root,"dir"),{recursive:true});symlinkSync(outside,join(f.root,"dir"),"junction")}}),/還原失敗/)
 assert.equal(f.read("a.txt",outside),"OUTSIDE")
})

const limits={file:40,total:100},big="B".repeat(50)

test("大檔略過並列出，不讀取、不計雜湊、不計入總量",async t=>{
 const f=fixture(t,{"big.bin":big,"big2.bin":"C".repeat(500),"s.txt":"s"})
 const hashed=[]
 const made=await snap.create(f.store,f.root,"s",{limits,progress:p=>{if(p.label==="計算雜湊")hashed.push(p.total)}})
 assert.deepEqual(made.files.map(x=>x.path),["s.txt"]);assert.equal(made.bytes,1);assert.deepEqual(hashed,[1])
 assert.deepEqual(made.skipped.map(s=>[s.rel,s.size,s.reason,s.large]),[["big.bin",50,"超過單檔 40 B",true],["big2.bin",500,"超過單檔 40 B",true]])
 assert.ok(!f.has(made.id+"/files/big.bin",join(f.store,readdirSync(f.store)[0])))
 assert.equal((await snapshots(f))[0].large,2)
 const real=fixture(t,{"m.bin":Buffer.alloc(20*1024*1024+1)})
 assert.equal((await snap.create(real.store,real.root,"s")).skipped[0].reason,"超過單檔 20 MB")
})

test("建立時略過的大檔：變小、修改或原樣，還原都不動",async t=>{
 const f=fixture(t,{"shrink.bin":big,"edit.bin":big,"same.bin":big,"s.txt":"1"})
 const made=await snap.create(f.store,f.root,"s",{limits})
 f.write("shrink.bin","small now");f.write("edit.bin","E".repeat(60));f.write("s.txt","2");f.write("added.txt","a")
 const cmp=await snap.compare(f.store,f.root,made.id,{limits})
 assert.deepEqual(cmp.changes.map(c=>c.kind+" "+c.path),["added added.txt","modified s.txt"]);assert.deepEqual(cmp.blocked,[])
 const done=await snap.restore(f.store,f.root,made.id,{token:cmp.token,limits})
 assert.equal(f.read("shrink.bin"),"small now");assert.equal(f.read("edit.bin"),"E".repeat(60));assert.equal(f.read("same.bin"),big)
 assert.equal(f.read("s.txt"),"1");assert.ok(!f.has("added.txt"))
 // 自動備份套用同一規則。
 const backup=(await snapshots(f)).find(s=>s.id===done.backup)
 assert.equal(backup.large,2);assert.equal(backup.files,3)
})

test("快照裡的檔案現在超過上限：無法比較、拒絕該檔與全部還原，其他檔可單獨還原",async t=>{
 const f=fixture(t,{"grow.txt":"g","dir/in.txt":"i","s.txt":"1"})
 const made=await snap.create(f.store,f.root,"s",{limits})
 f.write("grow.txt",big);rmSync(join(f.root,"dir"),{recursive:true});f.write("dir",big);f.write("s.txt","2")
 const cmp=await snap.compare(f.store,f.root,made.id,{limits})
 assert.deepEqual(cmp.changes.map(c=>c.kind+" "+c.path),["modified s.txt"])
 assert.deepEqual(cmp.blocked,[{path:"dir/in.txt",reason:"超過單檔 40 B"},{path:"grow.txt",reason:"超過單檔 40 B"}])
 const restore=path=>snap.restore(f.store,f.root,made.id,{token:cmp.token,limits,path})
 await assert.rejects(restore("grow.txt"),/無法還原這個檔案：grow\.txt（超過單檔 40 B）/)
 await assert.rejects(restore(),/無法全部還原.*超過單檔 40 B.*沒有修改任何檔案.*還原此檔/)
 assert.equal(f.read("s.txt"),"2");assert.equal((await snapshots(f)).length,1)
 await restore("s.txt")
 assert.equal(f.read("s.txt"),"1");assert.equal(f.read("grow.txt"),big);assert.equal(f.read("dir"),big)
})

test("要變更的檔案沒有完整進到自動備份，就一個都不動",async t=>{
 const f=fixture(t,{"a.txt":"1","b.txt":"1","gone.txt":"g"})
 const made=await snap.create(f.store,f.root,"s",{limits})
 for(const [name,content] of [["b.txt",big],["b.txt","3"],["gone.txt",big]]){
  f.write("a.txt","2");f.write("b.txt","2");rmSync(join(f.root,"gone.txt"),{force:true})
  const cmp=await snap.compare(f.store,f.root,made.id,{limits})
  await assert.rejects(snap.restore(f.store,f.root,made.id,{token:cmp.token,limits,beforeBackup:()=>f.write(name,content)}),/沒有完整備份.*沒有修改任何檔案/)
  assert.equal(f.read("a.txt"),"2");assert.equal(f.read(name),content)
 }
})

test("納入的總量超過上限時拒絕，不留半成品",async t=>{
 const f=fixture(t,{"big.bin":"x".repeat(50),"s.txt":"s"})
 await assert.rejects(snap.create(f.store,f.root,"s",{limits:{file:100,total:40}}),/總量/)
 assert.equal((await snapshots(f)).length,0)
 await assert.rejects(snap.create(f.store,f.root,"  "),/名稱/)
 await assert.rejects(snap.create(join(f.root,"inner"),f.root,"s"),/專案資料夾內/)
 assert.equal(snap.LIMITS.file,20*1024*1024);assert.equal(snap.LIMITS.total,500*1024*1024)
})

test("只刪除自己建立、有標記檔的快照",async t=>{
 const f=fixture(t,{"a.txt":"a"}),g=fixture(t,{"a.txt":"a"})
 const made=await snap.create(f.store,f.root,"s")
 const home=join(f.store,readdirSync(f.store)[0])
 const fake="20260101000000-0000abcd";f.write("data.txt","mine",join(home,fake))
 await assert.rejects(snap.remove(f.store,f.root,fake),/不是本外掛/)
 f.write("snapshot.json",JSON.stringify({marker:"other",id:fake}),join(home,fake))
 await assert.rejects(snap.remove(f.store,f.root,fake),/標記/)
 // 指向真實快照的 junction 也不刪。
 const link="20260101000000-0000beef";symlinkSync(join(home,made.id),join(home,link),"junction")
 await assert.rejects(snap.remove(f.store,f.root,link),/不是本外掛/)
 for(const bad of ["..","../x",made.id+"/..",""])await assert.rejects(snap.remove(f.store,f.root,bad),/不合法/)
 await assert.rejects(snap.remove(f.store,g.root,made.id),/找不到/,"別的專案不能刪")
 // 快照內的 junction 不會被跟著刪進去。
 const outside=join(f.temp,"outside");f.write("o.txt","o",outside);symlinkSync(outside,join(home,made.id,"files","j"),"junction")
 await snap.remove(f.store,f.root,made.id)
 assert.ok(f.has("o.txt",outside));assert.ok(f.has(fake+"/data.txt",home))
})
