# OpenCode Desktop Toolkit

OpenCode 桌面版（Windows）的外掛合集：用量監控、Git 面板、計畫審閱、對話中的互動圖、專案快照與各種實用工具，一次裝好。介面為繁體中文，會跟著你目前的主題配色。

![左邊是額度，中間是對話中的互動圖，右邊是監控面板](docs/images/overview.png)

> 非官方專案，與 OpenCode 團隊無關。文件中的圖片都是示意圖，用外掛的介面程式配上假資料產生。

## 需求

- Windows 10 或 11
- OpenCode 桌面版 2.6.7 以上（GUI 外掛契約 1.22）
- Python 3.10 以上：用量監控需要
- 選用：Git、[GitHub CLI](https://cli.github.com/)、Node.js、Claude Code、Codex CLI

## 安裝

1. 下載 [opencode-desktop-toolkit.zip](https://github.com/Nyanko404/opencode-desktop-toolkit/releases/latest/download/opencode-desktop-toolkit.zip) 並解壓縮。其他版本見 [Releases](https://github.com/Nyanko404/opencode-desktop-toolkit/releases)。
2. 雙擊 `安裝.cmd`。
3. 完全關閉 OpenCode 再重新開啟，檢視各外掛的權限後啟用。

安裝程式會先把同名的舊外掛和設定檔備份到 `~/.config/opencode/plugin-backups`，再把需要伺服器端的兩個外掛加進 `opencode.jsonc` 的 `plugins`。設定檔結構無法安全判斷時不會修改，會顯示要手動加入的路徑。

## 包含的外掛

| 外掛 | 一句話說明 | 權限 |
| --- | --- | --- |
| [Token 用量與額度](plugins/usageboard/README.md) | 剩餘額度、脈絡、Token 與系統監控 | `process` |
| [代理工具箱](plugins/agent-parity/README.md) | Git、計畫審閱、成果驗證、危險動作防護、對話中的互動圖 | `process`、`server-rpc`、`embeds` |
| [實用工具](plugins/handy-tools/README.md) | 稍後送出、常用提示、便條、書籤、訊息導覽線 | `process`、`server-write`、`workspace-write` |
| [專案工具](plugins/project-tools/README.md) | 快照還原、腳本啟動、各種唯讀掃描 | `server-rpc`、`terminal` |
| [工作台](plugins/workbench/README.md) | 快速操作、選擇 MCP、分支對話、兩套主題 | `server-write` |
| [主模型](plugins/main-model/README.md) | 每次新對話自動使用指定的模型 | 無 |
| [開啟專案](plugins/workbench-open-project/README.md) | 用本機編輯器或檔案總管開啟專案 | `workspace-write` |
| [專案對話](plugins/project-sessions/README.md) | 先選專案，再開啟其中的對話。作者 Fran Carlos | 無 |

不需要的外掛可以在 OpenCode 的擴充功能設定停用，彼此不相依。

### Token 用量與額度

左下角隨時看得到 Claude、GPT、Copilot 還剩多少。輸入 `/monitor` 開啟監控面板，查看對話狀態、輸出速度、脈絡、用量趨勢和 CPU、GPU。沒登入的服務不會出現。[完整說明](plugins/usageboard/README.md)

<img src="docs/images/usageboard-monitor.png" width="640" alt="監控面板的卡片">

### 代理工具箱

- **計畫審閱**：把代理的計畫拆成步驟，逐步留言後送回修改或執行。
- **Git 面板**：看差異、暫存、提交、推送、建立 PR。
- **成果**：這回合改了哪些檔、實際跑了什麼測試、有沒有通過。
- **對話中的圖**：直接畫出 SVG、統計圖和可拉滑桿的互動圖，能複製成 PNG。
- **危險動作防護**：推送、刪除、寄信等動作一律先問你。

[完整說明](plugins/agent-parity/README.md)

| 計畫審閱 | 互動圖 |
| --- | --- |
| ![計畫審閱](docs/images/agent-parity-plan.png) | ![互動圖](docs/images/agent-parity-figure.png) |

### 實用工具

輸入 `/tools` 開啟：定時送出訊息、常用提示、專案便條、訊息書籤、文字小工具、專注計時。對話旁的短線可以預覽並跳到之前的提問。[完整說明](plugins/handy-tools/README.md)

| 工具面板 | 訊息導覽線 |
| --- | --- |
| ![實用工具面板](docs/images/handy-tools-panel.png) | ![訊息導覽線](docs/images/handy-tools-rail.png) |

### 專案工具

輸入 `/project-tools` 開啟。不靠 Git 也能存快照和還原，另有腳本啟動器、連接埠、待辦、金鑰外洩、空間分析、重複檔案、相依套件等檢查。按下才執行，不在背景掃描。[完整說明](plugins/project-tools/README.md)

| 工具清單 | 待辦掃描 |
| --- | --- |
| ![專案工具清單](docs/images/project-tools-home.png) | ![待辦掃描](docs/images/project-tools-todos.png) |

### 工作台

輸入 `/actions` 搜尋所有功能；`/branch` 從最新回覆分出新對話；也能只替一則訊息指定要用哪個 MCP。附陶土與石墨兩套主題。[完整說明](plugins/workbench/README.md)

| 快速操作 | 選擇 MCP |
| --- | --- |
| ![快速操作](docs/images/workbench-actions.png) | ![選擇 MCP](docs/images/workbench-tools.png) |

### 主模型

在設定的「角色」頁選一次，之後每個新對話都用它；手動改過不會被蓋掉。[完整說明](plugins/main-model/README.md)

![主模型卡片](docs/images/main-model.png)

### 開啟專案與專案對話

`/open-project` 用本機程式開啟目前專案（[說明](plugins/workbench-open-project/README.md)）；`Ctrl+Alt+S` 跨專案尋找對話（[說明](plugins/project-sessions/README.md)）。

| 開啟專案 | 專案對話 |
| --- | --- |
| ![開啟專案](docs/images/open-project.png) | ![專案對話](docs/images/project-sessions.png) |

## 選用：去掉打注音時的黃底

在 OpenCode 內建瀏覽器打注音，組字時會出現黃底。附的瀏覽器擴充可以去掉，需要自己加入一次：

1. 點網頁列右邊的「⋯」→「Browser settings」。
2. 在 Extensions 按「＋ Add」，再點左下角的「Load from folder」。
3. 選壓縮檔裡的 `ime-plain-extension`（原始碼在 [extras/ime-plain](extras/ime-plain)），按「Add」後重新整理網頁。

擴充會在每個網頁執行，只改組字時的底色，不讀取也不傳送內容。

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
npm run preview
```

測試需要 Node.js 24、Python 和 Git，不需要安裝任何套件，也不會用到模型額度。`npm run pack` 會在 `dist` 產生附檔案雜湊的安裝壓縮檔。`npm run preview` 會用假資料重新產生 `docs/images` 的示意圖，需要 Edge 或 Chrome。`shared/skin.ts` 是共用外觀，修改後要複製到各外掛的 `skin.ts`。

原本的石墨主題與代理模式範本保留在 [extras](extras/README.md)。

## 作者

[Nyanko404](https://github.com/Nyanko404)。`project-sessions` 由 [Fran Carlos](https://github.com/evious/opencode-sesion-picker) 製作。

## 授權

[MIT](LICENSE)。第三方內容見 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
