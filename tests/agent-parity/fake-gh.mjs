// 假的 gh：只記錄參數與 stdin，不連任何網路。
import {appendFileSync} from "node:fs"
const args=process.argv.slice(2),mode=process.env.FAKE_GH_MODE||"nopr"
let stdin=""
for await(const chunk of process.stdin)stdin+=chunk
appendFileSync(process.env.FAKE_GH_LOG,JSON.stringify({args,stdin})+"\n")
if(mode==="auth"){process.stderr.write("To get started with GitHub CLI, please run:  gh auth login\n");process.exit(4)}
if(args[1]==="create"){console.log("https://github.com/me/repo/pull/7");process.exit(0)}
if(mode==="pr"){console.log(JSON.stringify({number:7,title:"測試 PR",url:"https://github.com/me/repo/pull/7",state:"OPEN",isDraft:false,baseRefName:"main",headRefName:"feature",
 statusCheckRollup:[{__typename:"CheckRun",name:"build",status:"COMPLETED",conclusion:"SUCCESS"},{__typename:"CheckRun",name:"lint",status:"IN_PROGRESS",conclusion:""},{__typename:"StatusContext",context:"deploy",state:"FAILURE"}]}));process.exit(0)}
process.stderr.write('no pull requests found for branch "x"\n');process.exit(1)
