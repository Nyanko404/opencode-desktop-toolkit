# OpenCode Desktop Toolkit

OpenCode 桌面版（Windows）的外掛合集：用量監控、Git 面板、計畫審閱、對話中的互動圖、專案快照與各種實用工具，一次裝好。介面為繁體中文，會跟著你目前的主題配色。

> 非官方專案，與 OpenCode 團隊無關。

## 需求

- Windows 10 或 11
- OpenCode 桌面版 2.6.7 以上（GUI 外掛契約 1.22）
- Python 3.10 以上：用量監控需要
- 選用：Git、[GitHub CLI](https://cli.github.com/)、Node.js、Claude Code、Codex CLI

## 安裝

1. 下載這個專案（**Code → Download ZIP**）並解壓縮。
2. 雙擊 `安裝.cmd`。
3. 完全關閉 OpenCode 再重新開啟，檢視各外掛的權限後啟用。

安裝程式會先把同名的舊外掛和設定檔備份到 `~/.config/opencode/plugin-backups`，再把需要伺服器端的兩個外掛加進 `opencode.jsonc` 的 `plugins`。設定檔結構無法安全判斷時不會修改，會顯示要手動加入的路徑。

## 包含的外掛

| 外掛 | 功能 | 權限 |
| --- | --- | --- |
| `usageboard` Token 用量與額度 | 左下角顯示 Claude、GPT、Copilot 剩餘額度；Token 統計、快取命中率、系統資源等監控卡片。只顯示你有登入或有資料的項目 | `process` |
| `agent-parity` [代理工具箱](plugins/agent-parity/README.md) | Git 面板、計畫審閱、本回合成果、自動驗證、危險動作防護、專案記憶、對話中的 SVG 與互動圖表、網頁瀏覽 | `process`、`server-rpc`、`embeds` |
| `handy-tools` [實用工具](plugins/handy-tools/README.md) | 稍後送出、常用提示、專案便條、訊息書籤、文字小工具、專注計時、訊息導覽線 | `process`、`server-write`、`workspace-write` |
| `project-tools` [專案工具](plugins/project-tools/README.md) | 專案快照與還原、腳本啟動、連接埠、金鑰外洩掃描、空間分析、相依套件檢查 | `server-rpc`、`terminal` |
| `workbench` 工作台 | 核准模式、單則訊息選擇 MCP、程式碼審查、分支對話、陶土與石墨主題 | `server-write` |
| `main-model` 主模型 | 指定每次新對話預設使用的模型與強度 | 無 |
| `workbench-open-project` 開啟專案 | 用本機編輯器或檔案總管開啟目前專案 | `workspace-write` |
| `project-sessions` 專案對話 | 選擇專案並開啟其中的對話。作者 Fran Carlos，見[第三方授權](THIRD_PARTY_NOTICES.md) | 無 |

不需要的外掛可以在 OpenCode 的擴充功能設定停用，彼此不相依。

## 隱私與連線

專案不含遙測，也不會把資料傳給作者。以下行為請先知道：

- **用量統計**以唯讀方式讀取本機 OpenCode 資料庫，結果只顯示在畫面上。
- **Copilot 額度**會從該資料庫取出你已登入的 GitHub Copilot 權杖，只用來向 `api.github.com` 查詢你自己的額度。這是未公開的介面，GitHub 可能隨時變更。
- **Claude 與 GPT 額度**透過你已登入的 Claude Code 與 Codex CLI 查詢，不會建立對話。
- **相依套件檢查**按下後會先詢問，再連線到套件來源。
- **危險動作防護**是防誤觸，不是沙箱，不能取代 OpenCode 的權限設定。

## 移除

1. 刪除 `~/.config/opencode/plugins` 裡對應的資料夾。
2. 從 `opencode.jsonc` 的 `plugins` 移除 `agent-parity` 和 `project-tools` 的路徑，再刪除 `%LOCALAPPDATA%\OpenCode-Plugins` 裡的同名資料夾。
3. 重新開啟 OpenCode。

專案快照存在 `%LOCALAPPDATA%\OpenCode-Snapshots`，不會自動刪除。

## 開發

```powershell
npm test
npm run pack
```

測試需要 Node.js 24、Python 和 Git，不需要安裝任何套件，也不會用到模型額度。`npm run pack` 會在 `dist` 產生附檔案雜湊的安裝壓縮檔。`shared/skin.ts` 是共用外觀，修改後要複製到各外掛的 `skin.ts`。

原本的石墨主題與代理模式範本保留在 [extras](extras/README.md)。

## 作者

[Nyanko404](https://github.com/Nyanko404)。`project-sessions` 由 [Fran Carlos](https://github.com/evious/opencode-sesion-picker) 製作。

## 授權

[MIT](LICENSE)。第三方內容見 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
