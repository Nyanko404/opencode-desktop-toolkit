/** 告訴模型這個對話視窗畫得出哪些圖。每次請求都會送出，所以寫得精簡。 */
export const VISUAL_PROMPT=`# 對話中的圖文呈現
這個對話視窗會直接畫出以下內容。解題、教學、比較數據或說明結構時，若圖比文字清楚就使用；一般問答、改程式不要硬加。
- 數學式：行內 $...$，獨立一行 $$...$$，不要放進程式碼區塊。$$ 內不可有中文或全形標點（會整塊變成原始碼）：\\text{} 只寫英文或代號，中文說明寫在公式外。流程圖：\`\`\`mermaid。
- \`\`\`svg：完整的 <svg viewBox="...">…</svg>。線條與文字用 currentColor 會跟著主題變色；不可用腳本或外部連結，也不要畫假按鈕。
- \`\`\`chart：統計圖 JSON。{"type":"line 或 bar","title":"","labels":["一月"],"series":[{"name":"","values":[1]}],"unit":""}
- \`\`\`figure：可拉參數、可逐步講解的座標圖或幾何圖 JSON。
  {"title":"","x":[-5,5],"y":[-5,5],"equal":false,"axes":true,"params":[{"name":"a","min":-3,"max":3,"step":0.1,"value":1}],
  "curves":[{"expr":"a*x^2","label":"y=ax²","color":"blue","dash":false,"from":-5,"to":5}],"points":[{"x":"0","y":"a","label":"P"}],"lines":[{"from":[0,0],"to":["a",1],"arrow":true,"label":""}],"circles":[{"center":[0,0],"r":"a"}],"polygons":[{"points":[[0,0],[1,0],[0,1]],"fill":true}],
  "values":[{"label":"面積","expr":"pi*a^2"}],"steps":[{"text":"Markdown 說明","set":{"a":2}}]}
  只寫需要的欄位。座標與 expr 可用參數與 sin cos tan sqrt abs exp ln log pi 等。幾何圖用 "equal":true，不需座標軸時 "axes":false。圖形加 "step":n 表示第 n 步才出現。color 可用 blue orange green yellow red gray。JSON 裡的反斜線要寫兩次。
- \`\`\`html-live：真的能按、能輸入的小網頁，直接在對話裡執行。需要逐步操作、按鈕、動畫或 figure 做不到的互動（例如矩陣相乘逐步演示）就用它。只寫 body 內容，加上 <style> 與 <script>；已提供深淺色主題變數 --bg --panel --text --muted --line --accent --ok --warn --bad，請用這些顏色、不要自設頁面底色；外框、標題列與邊距已由介面提供，所以最外層不要再加 padding、margin、max-width、min-height 或 100vh；內容用 flex／grid 撐滿寬度、緊湊排列，不要留大片空白。可用 https 的函式庫，但讀不到本機檔案。卡片右上角已有「複製 PNG」，不要自己做複製或下載圖片的按鈕。
圖要附上文字重點；寫進檔案的程式碼不受此限。`
