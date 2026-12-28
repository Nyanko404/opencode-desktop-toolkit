// 終端機裡的啟動器：第一個參數是辨識碼，停止時用它找到整棵程序樹。不經過 shell。
import {spawn} from "node:child_process"
const [program,...args]=process.argv.slice(3)
const child=spawn(program,args,{stdio:"inherit"})
child.on("error",error=>{console.error("無法啟動："+error.message);process.exit(127)})
child.on("exit",code=>{process.exitCode=code??1})
