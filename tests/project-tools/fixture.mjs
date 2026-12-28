import {mkdtempSync,rmSync,mkdirSync,writeFileSync,readFileSync,existsSync,realpathSync} from "node:fs"
import {tmpdir} from "node:os"
import {join,dirname} from "node:path"

/** 每個測試一組暫存的專案與快照目錄；測試結束只刪自己建立的。 */
export function fixture(t,files={}){
 const temp=realpathSync.native(mkdtempSync(join(tmpdir(),"ptools-test-")))
 t.after(()=>rmSync(temp,{recursive:true,force:true,maxRetries:10,retryDelay:200}))
 const root=join(temp,"專案 a"),store=join(temp,"store")
 mkdirSync(root)
 const write=(rel,text="",base=root)=>{const path=join(base,rel);mkdirSync(dirname(path),{recursive:true});writeFileSync(path,text)}
 for(const [rel,text] of Object.entries(files))write(rel,text)
 return {temp,root,store,write,read:(rel,base=root)=>readFileSync(join(base,rel),"utf8"),has:(rel,base=root)=>existsSync(join(base,rel))}
}
