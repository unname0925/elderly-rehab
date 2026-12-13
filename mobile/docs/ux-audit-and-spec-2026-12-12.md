# UX 稽核與實作規格 — 電子高齡者坐站教練 PWA

> **狀態**：只讀稽核（2026-12-12）。本文件是本輪唯一新增的檔案。
> 稽核期間 `mobile/index.html`、`mobile/css/app.css`、`mobile/js/app/app.js` 正由另一位 agent 修改，
> 因此下列行號是**稽核當下的快照**；若行號漂移，請用「函式名／選擇器名」定位。
> 文件內所有建議都不需要新的相依套件、不需要 build step、不改變現有視覺語言，也不新增醫療宣稱。

## 0. 稽核範圍與方法

| 讀過的檔案 | 用途 |
| --- | --- |
| `mobile/index.html` | 四個主畫面（home / session / summary / settings）的 DOM 與文案 |
| `mobile/css/app.css` | design tokens、字級、顏色、點擊目標、斷點（全部 348 行） |
| `mobile/js/app/app.js` | 流程、校正、cue、HUD、摘要、趨勢圖 |
| `mobile/js/app/draw.js` | 畫布上的骨架、箭頭、✓、"請站到畫面中" 文字 |
| `mobile/report.html`、`mobile/css/report.css`、`mobile/js/app/report.js` | 表現摘要頁（列印） |
| `mobile/js/core/assess.js`、`config.js`、`counter.js`、`pipeline.js`、`session.js`、`features.js` | 確認 UI 文案與真正的門檻來源 |
| `mobile/js/platform/camera.js`、`mobile/js/app/voice.js` | 失敗訊息語言、語音行為 |
| `mobile/docs/changelog.md`、`mobile/docs/privacy-and-claims.md`、`AGENTS.md` | 這批新增了什麼、宣稱邊界、長者介面規則 |
| `mobile/docs/screenshots/*.png|jpg`（4 張，2026-12-12 16:10） | 實際渲染結果，用來驗證原始碼推論 |

**量測假設**（沒有實機，故以算式取代截圖量測）：手機 390 pt 寬（iPhone 12/13/14）、
`@media (max-width: 420px)` 生效 → `#app` 左右 padding 14px → 內容寬 **362 px**；
`.stage-wrap` 為 `aspect-ratio: 16 / 9`（`app.css:164`）→ 舞台高 **362 × 9 / 16 = 203.6 px**。
畫布 `#stage` 的內部分辨率是影片尺寸 1280×720（`app.js:151`、`app.js:340`），
所以**畫布 1 px ≒ CSS 0.283 px**；這個換算比例是本文件多個發現的關鍵。

對比度一律用 WCAG 2.x 相對亮度公式計算，標為「估計」者為手算值（誤差 ±0.1）。

---

## 1. 結論摘要（依「嚴重度 × 修復成本」排序）

| # | 嚴重度 | 成本 | 畫面 | 發現 | 類型 |
| --- | --- | --- | --- | --- | --- |
| F1 | **P1** | 中 | 運動中 | 校正第 2 步結束時人是**站著**的，訓練模式立刻顯示「慢慢站起來」，30 秒／五次坐站的計時也在站姿下開始 → 第一次計次前的指示與身體狀態矛盾，標準化測驗的秒數被污染 | bug |
| F2 | **P1** | 極低 | 運動中 | 綠色 ✓ 畫在 `w-110, 120`（畫布座標），換算到手機是 CSS (331, 34)，**完全被右上角計時器蓋住** → 做對的回饋永遠看不到 | bug |
| F3 | **P1** | 極低 | 運動中 | 設定頁的「跳過校正」按鈕沒有 `disabled`，載入中或相機失敗時可按但 `if (!state.pipeline) return;` → **靜默無反應** | bug |
| F4 | P2 | 低 | 運動中 | 舞台只有 203.6 px 高，HUD 佔上方 50 px、cue 佔下方 54 px → 只剩 **75.6 px（37%）** 沒被遮住；「該做什麼」的字（21 px）比數字（32 px）小；第一次計次前 `#cue` 是空的 | 設計 |
| F5 | P2 | 極低 | 全部 | `--muted #6f7d80` 15 px 在 `#fffdf8` 上只有 **4.2:1**（頁面背景 `#f5f0e6` 上 **3.8:1**），卻是免責聲明、資料表註解、安全提醒的主要顏色 | 設計 |
| F6 | P2 | 低 | 首頁 | 第一次計次前要面對 **6 個按鈕**（3 模式 + 3 種示範）與 4 個同樣醒目的選項 | 設計 |
| F7 | P2 | 低 | 運動中 | 右上角同一個膠囊在三個模式代表三種東西（計時鐘 / 倒數 / 計時碼錶），且測試模式把同一個數字又寫在下方面板一次 | 設計 |
| F8 | P2 | 低 | 校正 | 校正 1／2 要長者「坐到椅子上」，但上一畫面（setup）才要求站好、下一畫面（calib 2）又要站起來 → 20 秒內換 3 次姿勢 | 設計 |
| F9 | P2 | 極低 | setup | 五列檢查表在**任何動作之前就全部塗成 danger 紅**（`#f7dedb`），「等待」被畫成「失敗」 | 設計 |
| F10 | P2 | 低 | 表現摘要 | `report.js` 的趨勢圖數值標籤沒有防碰撞（`app.js:1118-1155` 已修過同一個 bug）→ 最新或最高分的標籤壓在「最近 n 次測驗」上 | bug |
| F11 | P2 | 極低 | 畫布 | 骨架線 1.7 px、關節點 2 px、箭頭 2.8 px 寬／37 px 長、「請站到畫面中」文字 **9.2 px**：所有畫布元素都是為 1280×720 設計，沒有依 CSS 尺寸縮放 | bug |
| F12 | P3 | 極低 | setup | 相機失敗時同一句錯誤訊息同時出現在影片區（`#stage-empty-text`）與檢查表下方（`#setup-error`） | 設計 |
| F13 | P3 | 低 | 摘要 | 「下載報告」實際下載 `.json`，長者無法開啟 | 設計 |
| F14 | P3 | 低 | 運動中 | 達成 8 下後 `state.targetReached` 永久為 true，面板文字凍結在「已完成 8 下」，HUD 卻繼續數到 12 | bug |
| F15 | P3 | 低 | 表現摘要 | 手機上 6 欄表格（15 px）需要橫向捲動，沒有任何可捲動的提示 | 設計 |
| F16 | P3 | 低 | 全部 | 換畫面不移動焦點；`role="status"` 卻寫 `aria-live="assertive"`；`#stage` 沒有替代文字；`.btn-ghost` 邊框 1.5:1 | a11y |

---

## 2. 各畫面稽核

### 2.1 首頁（`index.html:22-75`，`app.css:60-152`）

**優點（先講，避免錯誤的「全部重做」結論）**：主行動 86 px 高（`≤420 px` 時 78 px，`app.css:104`、`344`），
主色 `#0f6b5c` 配白字 6.4:1，字級 24 px；安全提醒有 6 px 橘色左框（`app.css:145`），
免責聲明與 `docs/privacy-and-claims.md` 第 3 節逐字一致。這些不要動。

**問題**

1. **決策負荷（F6）**：`.home-actions` 內有 6 個按鈕（`index.html:36-57`）：
   開始訓練（primary）、30 秒測驗（secondary 橘）、五次坐站（secondary 橘）、示範模式（ghost xl）、
   五次坐站示範（ghost small）、30 秒測驗示範（ghost small）。
   三個「示範」用三種不同寫法，其中兩個是 44 px 小按鈕、文字長 12 字，
   在 362 px 寬下每行只有一顆（`.panel-actions` 不影響它們，它們在 `.home-actions` 直排），
   造成「四個一樣大聲的選擇 + 兩個補充連結」。長者要回答的問題其實只有一個：**「今天做哪一種？」**
2. **模式名稱對長者沒有語意**：`30 秒測驗` 的小字是「CDC STEADI 坐站計次」、`五次坐站` 的小字是
   「計時的標準化測驗，連續 5 次坐站」——「STEADI」「標準化」對長者是行話（`index.html:42`、`46`）。
   小字 15 px / 82% opacity（`app.css:105`），在 `#0f6b5c` 上約 5.3:1、在 `#b8561e` 上約 3.9:1（估計）；
   橘色按鈕的小字**低於 4.5:1**。
3. **「上次紀錄」沒有模式名**（`app.js:1159-1189`）：卡片只寫「5 下 · 正確 4 下 · 5 次坐站 14.2 秒」，
   若上次是 30 秒測驗則寫「· 30 秒 12 下」。長者無從知道「5 下」是訓練的 5 下還是測驗的 5 下。
4. **「設定與隱私」是頁尾文字連結**（`app.css:114`，17 px、underline）：tap 高度約 50 px 合格，
   但位於安全提醒之後、需要捲動才看到；`report.html` 的入口也藏在設定頁的資料卡裡（`index.html:242`）。
5. **無紀錄時整個卡片 `hidden`**（`app.js:1160-1164`）：第一次使用不會看到任何「紀錄會出現在這裡」的說明。

### 2.2 運動中畫面（`index.html:78-153`，`app.css:154-292`，`app.js`，`draw.js`）

這是整個產品最重要的畫面，也是問題最集中的地方。

**a) 版面預算（F4）**

| 元素 | 位置 | 手機上的高度 | 來源 |
| --- | --- | --- | --- |
| `.hud` | `top: 12px` | 50 px（32 px 數字 + 8×2 padding + 2 border） | `app.css:187-213` |
| `.cue`（單行） | `bottom: 12px` | 54 px（20 px × 1.3 + 14×2 padding） | `app.css:214-229` |
| `.cue`（兩行） | `bottom: 12px` | 80 px | 同上 |
| 舞台總高 | — | 203.6 px | `app.css:161-168` |

單行 cue 時，舞台上真正露出的影像只有 **203.6 − 62 − 66 = 75.6 px（37%）**；兩行時只剩 49.6 px（24%）。
`left/right: 12px` 的 cue 會蓋住腳踝與椅子高度那一段——而 `NOT_SEATED` 的箭頭方向是 `hip, down`
（`assess.js:51`），長度 130 畫布 px（37 CSS px），很可能整支藏在 cue 底下。

**b) 第一次計次前沒有任何大字提示**

`#cue` 只在 `onAssessment` 之後才有內容（`app.js:833-861`）；開始運動時
`handleExercise` 只寫 21 px 的面板文字「慢慢站起來，再慢慢坐回去。」（`app.js:751`、`825-828`）。
所以長者按下「開始」後看到的最大文字是 HUD 的 `0 下`（32 px），
**指示（21 px）比數字（32 px）小**，而 2–4 秒後第一次評估才會出現 20–30 px 的 cue。

**c) 一次一句的遵循度**

- 訓練模式：同一個瞬間最多同時出現 cue（舞台底部）＋ 面板訊息（「已完成 3 下，目標 8 下。」）
  ＋ 進度條 ＋ HUD 兩個數字。方向一致，但**同一件事講兩次**（`app.js:822` 與 `onAssessment`）。
- 30 秒測驗：`onAssessment` 直接 return（`app.js:838-847`，符合 CDC 不再糾正），
  但面板每幀把「剩餘 28 秒」（21 px，`app.js:793`）寫一次，HUD 右上角同時倒數
  → **同一個計時器出現兩次**，且 HUD 的膠囊沒有任何單位或「剩」字。
- 五次坐站：面板寫「已完成 2 下，目標 5 下。」（`app.js:815`），HUD 寫 `8.4s`。

**d) ✓ 被計時器蓋住（F2，確認的 bug）**

`draw.js:66-68`：`drawCheck(ctx, w - 110, 120, 86)`，畫布 1280×720。
換算成手機 CSS：x = (1280−110) × 0.283 = **331 px**、y = 120 × 0.283 = **34 px**、size 86 → 24 CSS px。
右上角 `.hud-timer` 在 `right: 12px`、`min-width: 74px`、高 50 px → 佔據 CSS x 276–350、y 12–62。
✓ 的範圍 (319–344, 24–43) **完整落在膠囊內**。因為 HUD 是 DOM、畫布在下層，✓ 永遠看不到。
（`docs/screenshots/02-5xsts-countdown.jpg` 右上角那個空白深色膠囊就是同一個計時器。）

**e) 計時器語意（F7）**：`updateHud`（`app.js:504-515`）

| 模式 | 顯示 | 意思 | 有標籤嗎 |
| --- | --- | --- | --- |
| 訓練 | `03:12` | 經過時間，往上數 | 沒有 |
| 30 秒 | `28s` | **倒數** | 沒有（只有面板的「剩餘 N 秒」） |
| 五次坐站 | `8.4s` | **計時碼錶**，往上數 | 沒有 |

同一個視覺位置、同一種字型，卻可能是倒數或正數。數字 24 px（`app.css:211`），
`≤420 px` 時 20 px（`app.css:346`），是舞台上第二大的文字。

**f) 骨架與箭頭在手機上過細（F11）**

`draw.js` 全部以畫布像素書寫：骨頭 6 px + 外框 12 px、關節 7 px、箭頭 10 px 寬 / 130 px 長、
✓ 86 px、「請站到畫面中」字高 `h*0.045`（32 畫布 px）。
在 362 CSS px 寬的舞台（縮放 0.283）實際渲染成：骨頭 1.7 px、關節 2 px、箭頭 2.8 px 寬 / 37 px 長、
✓ 24 px、提示文字 **9.2 px**（比任何一個 CSS 字級都小）。
桌機（`#app` max-width 760，畫布縮放 ≈0.9）看起來正常，所以這個 bug 只在手機出現——
而 `docs/changelog.md` 的產品線就是手機。

**g) `stage-empty` 錯誤狀態**

`app.css:171-177` 深色漸層 + 18 px 文字 + 46 px spinner，訊息來自 `camera.js:33-36`
（「相機權限被拒絕。請在瀏覽器設定允許相機。」等，已是繁中，這點做得對）。
但同一個字串又被寫進 `#setup-error`（`app.js:356-357`）→ 一頁兩份相同的錯誤（F12）；
而且兩個救援按鈕是 `.btn-small` 44 px（`app.css:113`），低於長者建議的 48 px。

### 2.3 校正流程（`app.js:621-702`）

- **姿勢節奏（F8）**：setup 要求站好 → 校正 1 要求**坐下**（`app.js:632`）→ 校正 2 要求**站起來**
  （`app.js:664`）→ 訓練模式要求**站起來**（實際上是站著）。20 秒內 3 次姿勢切換，且結束在錯的位置。
- **文字層級**：`#calib-message` 21 px / 700（`app.css:290`）是畫面最大文字，這是對的；
  但「校正 1／2：坐姿」的 `h3` 是 24 px，比指令還大，且 `#calib-step` 的 pill 又重複一次「坐姿」
  （`index.html:130-132`）→ 同一個資訊講三次（h3 前綴、pill、progress 位置）。
- **進度條**：`#calib-progress` 是「時間進度」但視覺上像「完成度」，14 px 高、無 %（`app.css:291`）。
  兩段各 5 秒（PREP 3 + HOLD 2，`app.js:640-642`），長者無法預期還剩多久。
- **失敗訊息**：「看不到全身，請往後退，再試一次。」（`app.js:655`）與「校正失敗，請再站直一次。」
  （`app.js:691`）只在 21 px 訊息列出現 3 秒（下一輪就覆蓋），沒有保留，也沒有語音以外的提示。
- **語音**：每個階段都念一次（`app.js:635`、`657`、`667`、`698`），間隔約 5 秒，
  且 `Voice.speak` 會先 `cancel()`（`voice.js:32`）→ 上一句會被切斷，長者容易只聽到半句。

### 2.4 摘要（`index.html:156-195`，`app.css:294-316`，`app.js:926-1157`）

- **四張卡等權重**：`完成下數 / 動作正確 / 14.2（5 次坐站秒數）/ 追蹤品質`（`app.css:296-305`）。
  數字 40 px，標籤 14 px `#6f7d80`（4.2:1，F5）。長者的問題是「我今天好不好？」，
  但畫面上沒有那個答案的位置——四張卡一樣大、一樣綠。
- **5xSTS 卡片讀起來有歧義**：上面「14.2」、下面「5 次坐站（秒）」（`app.js:952-955`），
  沒有單位在數字旁；同一頁下方 CDC 卡又寫一次「5 次坐站 14.2 秒」。
- **免責聲明是最弱的字**：CDC 卡片三段 18 px 內文（`app.css` 無特定字級，繼承 body 18 px），
  最後「僅供自我了解，非診斷…」是 15 px `#6f7d80`（4.2:1）——整個區塊最不容易讀的一句，
  正好是宣稱邊界那句（`app.js:987`、`1011`）。這不是醫療宣稱問題，是**可讀性**問題：
  資格說明必須至少與被修飾的句子一樣好讀。
- **趨勢圖**：「近 5 次」的 140 px 畫布（`app.css:316`）沒有 y 軸刻度；
  `max = Math.max(1, ...values)`（`app.js:1094`）把最高分釘在頂端，只有資料點旁的 13 px 數字
  （`app.js:1133`）能看出數值。單一時只有一個點，看不出「趨勢」。
  標籤防碰撞已實作（`app.js:1118-1155`）——**但只在這支檔案**，`report.js` 沒有（見 2.6）。
- **四個結尾動作**：再來一次（primary）、回到首頁（secondary 橘）、下載報告、分享摘要
  （`index.html:187-192`）。「下載報告」下載的是 JSON（`app.js:1192-1204`），
  長者會期待 PDF 或圖片（F13）。「回到首頁」用橘色（模式色）卻代表「離開」，顏色語意不一致。

### 2.5 設定（`index.html:197-251`，`app.css:318-331`）

- 表單尺寸合格：`input/select` 52 px 高（`app.css:322`）、`.switch-row` 58 px（`app.css:327`），
  且整列是 `<label>` → 點擊區遠大於 checkbox 的 30 px（`app.css:331`）。這部分不需要改。
- 「年齡」與「性別」的 `min-width: 150px`（`app.css:323`）+ `gap: 16px` = 316 px，
  在 362 px 內只能剛好同行，320 px 裝置會換行；可以接受。
- **「表現摘要（列印／PDF）」是 `<a class="btn btn-ghost btn-nowrap">`**（`index.html:242`），
  和「刪除全部紀錄」並排在 `.panel-actions`（`flex: 1 1 150px`，`app.css:117`）：
  四個按鈕在手機上會變成一列兩顆，而「刪除全部紀錄」是唯一的破壞性動作，卻與匯出並排、
  沒有分隔線，也只在 `window.confirm` 才確認（`app.js:266`）。
- **資料區沒有「最近一次備份時間」或紀錄筆數**：長者按「匯出」後不知道成功了沒有
  （只有 2.6 秒的 toast，`.toast` 16 px，`app.css:334-339`）。
- 「姿態模型：輕量／完整」對長者是無意義的選擇（`index.html:228-231`），
  但它被放在一般使用者會看到的第二張卡；建議收進「進階」。

### 2.6 表現摘要頁（`report.html`，`css/report.css`，`js/app/report.js`）

**做得好**：列印樣式完整（`report.css:132-215`），黑白確定性（`.q-pill` 在列印時改為白底黑框，
`report.css:181-187`）、`break-inside: avoid`、表頭跨頁重複（`168-172`）、
「品質偏低」用**文字**標示而非只靠顏色（`report.js:100`）。免責與主畫面逐字一致。

**問題**

1. **趨勢圖標籤碰撞（F10，確認的 bug）**：`report.js:232-243` 無條件把數值畫在 `y - 10`，
   而說明文字「最近 n 次測驗」畫在 `(pad, 16)`（`report.js:259`）。
   當**最舊那一筆就是最高分**（很常見）時，`y = pad = 26` → 標籤 baseline 16 → 直接壓在說明文字上。
   `app.js` 的同一段程式已經加了 `boxes` 防碰撞（`app.js:1118-1155`），`report.js` 沒有。
2. **表格橫向捲動（F15）**：6 欄、15 px、`padding: 8px 6px`（`report.css:124-129`），
   最小內容寬約 430–480 px > 362 px；`.table-scroll { overflow-x: auto }`（`report.css:49`）
   但沒有任何視覺提示（無陰影、無「左右滑動」字樣）。
3. **`empty-state` 的訊息在 `file://` 下是給工程師看的**（`report.html:104-109`）：
   「在 mobile/ 目錄啟動網頁伺服器（例如 python3 -m http.server 8765）」。
   若長者自行開啟，這是無法理解的指令。應先給一句人話（「請從 App 內按『表現摘要』開啟」），
   工程細節放 `<details>` 或小字。
4. **`#report-app` 寬 860 px**（`report.css:11-15`），在桌機上正文一行超過 90 個字，但列印時是 A4，
   影響不大；螢幕閱讀時可考慮 `max-width: 44rem` 給文字段。

---

## 3. 跨畫面量測

### 3.1 對比度（估計，WCAG 2.x）

| 前景 | 背景 | 比率 | 用在哪 | 判定 |
| --- | --- | --- | --- | --- |
| `--ink #1d2a2f` | `--surface #fffdf8` | 14.5:1 | 主文字 | ✅ |
| `--ink-2 #46565c` | `--surface` | 7.5:1 | `.lede-small`、`.panel-lede` | ✅ |
| `--muted #6f7d80` | `--surface` | **4.2:1** | `.muted` 15 px、`.stat-card small` 14 px、表格 `th` 14 px、`.fineprint` | ❌ AA（需 4.5） |
| `--muted #6f7d80` | `--bg #f5f0e6` | **3.8:1** | 摘要頁 `.fineprint`（在頁面背景上） | ❌ |
| `#fff` | `--primary #0f6b5c` | 6.4:1 | 主按鈕 | ✅ |
| `#fff` | `--accent #b8561e` | 4.8:1 | 橘色按鈕 24 px | ✅（大字） |
| `--accent` | `--surface` | 4.7:1 | `.error-row .count` | ✅（勉強） |
| `#fff` | 橘色按鈕的 `small`（82% opacity） | **≈3.6:1** | 「CDC STEADI 坐站計次」15 px | ❌ |
| `#fff` | `.cue.warn #8a4d0c` | 6.7:1 | 動作提示橫幅 | ✅ |
| `#9a6412`（warn） | `--warn-soft #f8edd2` | 4.6:1 | `.checklist li.warn em` 14 px | ⚠️ 邊界 |
| `--danger #a8342a` | `--danger-soft #f7dedb` | 5.2:1 | `.btn-danger` | ✅ |
| `--line #d9d0c2` | `--surface` | **1.5:1** | `.btn-ghost` 邊框、卡片邊框 | ❌ 1.4.11（需 3:1，僅邊框可辨識時） |
| `#fff` 80% | HUD 膠囊（疊在明亮影像上） | ≈5.8:1 但隨影像變動 | `.hud-stat small` **13 px** | ⚠️ 不穩定 |

**最低成本修正**：把 `--muted` 由 `#6f7d80` 改為 **`#57676a`**（在 `#fffdf8` 上 5.7:1、
在 `#f5f0e6` 上 5.1:1），並把 `.hud-stat small` 由 13 px / `opacity: 0.8` 改為 15 px / `opacity: 1`。
只改 token 一個值即可覆蓋 `.muted`、四張卡標籤、表格表頭、`report.css` 全部 `.muted`。

### 3.2 點擊目標

| 元件 | 實際尺寸 | 判定 |
| --- | --- | --- |
| `.btn` | `min-height: 58px`（`app.css:91`） | ✅ |
| `.btn-xl` | 86 px（`≤420px` 78 px） | ✅ |
| `.btn-small`（結束／聲音開／重試相機／使用示範模式） | **44 px**（`app.css:113`） | ⚠️ 通過 AA(24)，未達長者建議 48 |
| `.btn-text`（設定與隱私） | ≈50 px、130 px 寬 | ✅ |
| `.chair-check input` 26 px | 外層 `<label>` 整列可點 | ✅ |
| `.switch-row` | 58 px、整列可點 | ✅ |
| `input/select` | 52 px | ✅ |
| `.report-actions .btn` | 58 px、`min-width: 180px` | ✅ |
| `.q-pill`、`.pill`、`.hud-stat` | 非互動 | — |

間距：`.panel-actions` gap 12 px（`app.css:116`）；`#app` 左右 padding 14 px（`app.css:342`）。
「結束」距螢幕左緣 14 px，在 44 px 高度下，長者單手操作容易誤觸（尤其與「聲音開」分居兩端，
中間是標題，不存在誤觸「另一顆」的風險，主要是**誤觸結束後跳出 `window.confirm`**）。

### 3.3 認知負荷：第一次計次前的決策數

| 步驟 | 需要做的決定 | 來源 |
| --- | --- | --- |
| 1 | 從 **6 個**入口選 1 個（其中 3 個是「示範」） | `index.html:36-57` |
| 2 | 讀 5 列檢查表、勾「椅子穩固」 | `index.html:109-119` |
| 3 | 選「開始校正」或「跳過校正」（前者預設 disabled、灰 50%） | `index.html:122-123` |
| 4 | 校正：坐下 2 秒 → 站起 2 秒（各含 3 秒預備，共約 10 秒） | `app.js:640-642` |
| 5 | （修正後）坐回椅子 | 本文件 §8 |

**合計：3 個決定 + 4 次姿勢改變（站→坐→站→坐）+ 約 10 秒校正**，才出現第一下計次。
對 75 歲以上使用者，第 1 步是唯一真正需要「選」的步驟，其餘應該由系統帶著走。

### 3.4 三個模式的一致性

| 面向 | 訓練 | 30 秒測驗 | 五次坐站 |
| --- | --- | --- | --- |
| 倒數 3-2-1 | ❌ 沒有 | ✅ | ✅ |
| 即時糾正 cue | ✅ | ❌（刻意，符合協定） | ❌（刻意） |
| 語音「開始。」 | ❌（`app.js:753` 只在 `usesCountdown` 時說） | ✅ | ✅ |
| 右上角計時 | 往上數 `mm:ss` | **倒數** `Ns` | 往上數 `N.Ns` |
| 面板訊息 | 「慢慢站起來…」→「已完成 N 下」 | 「剩餘 N 秒」 | 「已完成 N 下，目標 5 下。」 |
| 進度條 | 次數 / 8 | 時間 / 30 秒 | 次數 / 5 |
| 自動結束 | ❌ 需按「結束並看成果」 | ✅ 30 秒 | ✅ 第 5 次坐回 |
| 手臂支撐 | 提示錯誤 | 中止、0 分 | 中止、不給成績 |

**判讀**：測試模式刻意不給糾正（正確），但「不糾正」被實作成「沒有任何回饋」——
連「剩幾下」都沒有，長者只能看右上角倒數。訓練模式反而是唯一沒有明確起點的模式，
三者的「開始」體驗完全不同：一個直接開始、兩個有倒數。這正是 §8 要修的裂縫。

---

## 4. 確認的 bug（不是設計品味）

| ID | 位置 | 重現 | 影響 | 修法 |
| --- | --- | --- | --- | --- |
| **B1** | `app.js:695-700`、`747-751` | 相機→訓練→完成校正（第 2 步人站著）→ 面板立刻顯示「慢慢站起來，再慢慢坐回去。」 | 長者站著被要求站起來；前 5–30 秒 0 下，以為壞了 | §8 ready gate |
| **B2** | `app.js:699`、`706-712`、`781-792`、`798-818` | 同上，但選 30 秒或五次坐站 | 倒數在**站姿**下開始；30 秒鐘與 5xSTS 秒數都包含「坐回椅子」的時間。5xSTS 的 `timeS` 會拿去和 AWES 12 秒切點比較並顯示「體能表現偏低」→ **一個錯誤的數字被當成績呈現** | §8 ready gate（計時起點移到坐好之後） |
| **B3** | `index.html:123`（無 `disabled`）+ `app.js:198-204` | 開啟 App → 立刻按「跳過校正」（模型還在載入，`state.pipeline === null`）→ 無任何反應 | 靜默失效的按鈕；相機失敗後永久可按 | 初始加 `disabled`；`startSession` 重設；或在 handler 內 `toast("相機還沒準備好。")` |
| **B4** | `app.js:498-516`、`app.css:204-213` | 任何 session 的 setup／校正／倒數階段 | `timer = ""` 但膠囊仍以 `min-width: 74px` 繪出 → 空白深色膠囊（見 `02-5xsts-countdown.jpg` 右上角）；HUD 在 setup 顯示無意義的「0 下」 | `$("hud-timer").hidden = timer === ""`；`#hud` 在 `phase !== "countdown" && phase !== "exercise"` 時 hidden |
| **B5** | `app.js:207-208` | 選「五次坐站」→ 相機被拒 → 按「使用示範模式」 | 實際啟動的是 `startSession("train", "synthetic")`，長者以為在做五次坐站，看到的是訓練示範 | 改為 `startSession(state.mode, "synthetic")`（`synthetic.js` 已支援三種模式的 keys） |
| **B6** | `report.js:232-243` vs `256-259` | 完成 ≥1 次測驗，讓最舊一筆是最高分 → 開啟 `report.html` | 數值標籤壓在「最近 n 次測驗」上（`app.js:1118-1155` 已修的同型 bug） | 複製 `app.js` 的 `boxes` 防碰撞，或把說明文字移到右上角 |
| **B7** | `draw.js:66-68` | 任何訓練 session 做對一下 | ✓ 畫在 CSS (331, 34)，被 `.hud-timer`（x 276–350, y 12–62）完全覆蓋 → **做對的回饋永遠看不到** | 移到畫面中央：`drawCheck(ctx, Math.round(w*0.5), Math.round(h*0.5), Math.round(h*0.14))`（手機上約 28 px，位於 HUD 與 cue 之間的空白帶） |
| **B8** | `app.js:820-830` | 訓練達 8 下後繼續做 | `targetReached` 一旦為 true，兩個分支都不再執行 → 面板凍結在「已完成 8 下…可以按結束」，HUD 已 12 下 | 達成後仍更新為「已完成 N 下（目標 8 下）」，把鼓勵語放到 cue |
| **B9** | `draw.js` 全域 | 手機 390 pt 執行 | 骨架 1.7 px、關節 2 px、箭頭 2.8 px 寬、「請站到畫面中」**9.2 px** | 以 `canvas.clientWidth / canvas.width` 求 CSS 比例，所有線寬／字級改為「CSS px ÷ 比例」 |

> B7 與 B9 都在 `draw.js`（不在另一位 agent 正在改的三個檔案內），可獨立修，互不衝突。

---

## 5. 不建議做的事（明確排除）

- **不要改成網頁重排／換框架／引入元件庫**：`AGENTS.md` 已凍結架構，且 12/16 要現場 demo。
- **不要改 `--bg` 漸層、`--radius 22px`、按鈕 86 px 的節奏**：這是目前的視覺識別，改動會讓 4 張截圖與簡報不同步。
- **不要新增「跌倒風險」「肌少症」等字樣**，也不要把 AWGS 切點包裝成篩檢結論（`docs/privacy-and-claims.md` §3）。
  本次規格的新文案全部是動作指令，不含任何健康結果宣稱。
- **不要為了解決 F11 而把畫布解析度改成 CSS 尺寸**：`prepareCanvas` 的 1280×720 是姿態座標的基準，
  改它會動到 `features.joints` 的像素座標假設（`features.js:59`）。只改「線寬／字級的縮放」，不動座標。

---

# PART 2 — 實作規格：開始前的「坐好」閘門（Ready gate）

## 6. 為什麼選這個

| 候選 | 嚴重度 | 成本 | 為何不是首選 |
| --- | --- | --- | --- |
| **Ready gate** | P1（B1+B2） | 中（約 60 行 + 1 個 config 區塊） | **選它**：同時修掉「指示與身體狀態矛盾」與「標準化測驗的計時被污染」，而且修好後 5xSTS 的秒數才敢在簡報上講 |
| ✓ 被遮住（B7） | P1 | 1 行 | 價值高、成本幾乎 0，但不是「系統性」的體驗破口；列為 B7，建議同一批一起修 |
| 首頁 6 個按鈕 | P2 | 低 | 影響「選哪個」；但另一位 agent 正在改 `index.html`，現在動容易衝突 |
| `--muted` 對比 | P2 | 1 個 token | 一行就能修，但屬全站視覺調整，適合單獨一個 commit |

**根因**：`handleCalibration` 完成時（`app.js:699`）人正站在校正第 2 步的站姿，
程式卻直接呼叫 `beginExercise()`，於是「訓練模式要求站起來」「測驗模式開始倒數」都在**站姿**下發生。
`synthetic` 來源沒有這個問題，因為 `FIVE_KEYS` / `TEST_KEYS` / `DEMO_KEYS` 的劇本本來就從坐姿開始
（`startSynthetic` 的註解 `app.js:387-402` 也說明了這件事）——**相機路徑缺了劇本裡的那 3 秒坐姿前導**。

## 7. 行為流程（只影響相機路徑，示範模式完全不動）

```
setup ──▶ calib_sit ──▶ calib_stand ──▶ [NEW] ready ──▶ countdown(3s, 僅 test/5xSTS) ──▶ exercise
   └──(跳過校正)──────────────────────────┘
```

| 模式 | ready 之後 | 說明 |
| --- | --- | --- |
| 訓練 | 直接進 `exercise`（無倒數） | 坐好即開始；第一句 cue 為「慢慢站起來，再慢慢坐回去。」 |
| 30 秒測驗 | 進 `countdown` 3 秒 → `exercise` | 倒數改在坐姿下發生；`testT0` 仍由 `beginExercise(countdown:false)` 設定，**計時起點不變的程式碼路徑，但起點的真實世界時間變成「已坐好」** |
| 五次坐站 | 同上 | 5xSTS 的 `timeS` = 第 5 次坐回 − 倒數結束，現在才量得準 |

**不變的保證**：`state.pipeline.beginSession()` 在 `beginExercise` 內仍會重置 counter 與 session
（`app.js:734`），所以 ready 階段即使被計到一下也會被丟棄，不會污染成績。

## 8. 畫面結構（`index.html`）

放在 `<div class="session-panels">` 內、`#calib-panel` 之後（`index.html:139` 之後）：

```html
<!-- ready -->
<div id="ready-panel" class="panel" hidden>
  <h3 id="ready-title">準備開始</h3>
  <p id="ready-message" class="exercise-message" aria-live="polite">請坐回椅子，坐好，雙手抱胸。</p>
  <ul class="checklist" id="ready-checks">
    <li data-ready="seated"><span class="check-dot"></span><span>坐在椅子上</span><em>等待</em></li>
  </ul>
  <div class="panel-actions">
    <button id="btn-ready-skip" class="btn btn-ghost" type="button">我已坐好，直接開始</button>
  </div>
</div>
```

**尺寸與樣式全部沿用既有 token，不新增 CSS 檔、不新增 class（除 `#ready-*` 這幾個 id）：**

| 元素 | 規格 | 來源 |
| --- | --- | --- |
| 面板 | `.panel`：`padding 20px`、`border 1px #d9d0c2`、`radius 22px`、`background #fffdf8`、`box-shadow var(--shadow)` | `app.css:241-247` |
| 標題 | `h3` → 24 px / line-height 1.3 / margin 0 0 8px | `app.css:80` |
| 指令 | `.exercise-message` → 21 px / 700 / `color #1d2a2f` / margin 14px 0 12px | `app.css:290` |
| 狀態列 | `.checklist li` → `min-height 46px`、`padding 8px 12px`、`radius 12px`、`gap 12px`、底 `#f6f2e9`；`.check-dot` 22×22、border 3px | `app.css:250-270` |
| 按鈕 | `.btn .btn-ghost`：`min-height 58px`、`padding 14px 20px`、`radius 18px`、19 px / 750 | `app.css:88-113` |
| 面板總高 | ≈ 260 px（40 padding + 31 標題 + 33 指令 + 46 列 + 14 margin + 76 按鈕區） | 推算 |
| 手機可見性 | 舞台 204 px + 面板 260 px + 頂列 56 px = 520 px < 844 px → **不需捲動** | — |

**為什麼不用 `#cue` 顯示 ready 指令**：`#cue` 是「每一幀回饋」的區域，靠近底部且會蓋住影像；
ready 階段長者要看的是自己的坐姿（骨架），所以指令放在面板、影像保持乾淨，與校正流程一致。

## 9. 狀態機與精確文案

`state.phase = "ready"`，新增 `state.readySeatedFrames`、`state.readySeatedAt`、`state.readyUi`。

| 狀態 | 觸發條件 | `#ready-message` | 狀態列 | 語音 | 下一步 |
| --- | --- | --- | --- | --- | --- |
| **idle／等待** | `!features.valid`（看不到人或被遮擋） | `請坐回椅子，讓我看見你的側面。` | `.fail` / `等待` | 進入時說一次 `請坐回椅子，坐好，雙手抱胸。` | 停在 ready |
| **active／調整中** | `features.valid` 且 `knee > sitThreshold + 5°` | `慢慢坐下，坐到椅子上。` | `.warn` / `調整` | 不說話 | 停在 ready |
| **active／坐好（確認中）** | `knee <= sitThreshold + 5°` 連續 12 幀（≈0.4 s @30fps） | `坐好，先不要動。` | `.warn` / `確認中` | 不說 | 立即轉下一列 |
| **active／坐好（確認完成）** | 上述成立 | 訓練：`坐好了，慢慢站起來。`<br>測驗／5xSTS：`坐好了，3 秒後開始。` | `.pass` / `完成` | 說一次 `坐好了。` | 停留 `settleS` = 1.0 s |
| **完成** | 停留時間到 | （切換到 exercise 面板） | — | 測驗模式接續既有 `開始。` | `beginExercise(t, { countdown: usesCountdown(mode) })` |
| **error／超時提示** | 進入 ready 超過 15 s 仍未坐好 | `如果已經坐好，請按下面的「我已坐好，直接開始」。` | `.warn` / `調整` | 不說 | 停在 ready，等手動 |
| **error／坐好後又站起** | 確認完成前 `readySeatedFrames` 歸零 | 回到「慢慢坐下，坐到椅子上。」 | `.warn` | 不說 | 重設計時，不會誤啟動 |
| **error／相機中斷** | `#stage-empty` 已顯示（`camera` 已 throw） | 保留最後一句 | 不變 | 不說 | 使用者按「重試相機」或「結束」 |

**文案規則**：全部是動作指令，不出現「診斷／治療／風險／篩檢」等字；不出現英文；
不用「嗶」「GO」等需要聽覺的提示。手動按鈕的「我已坐好」是給坐姿偵測失敗（例如椅子太低、
腳踝被遮）時的逃生口，**永遠可按**，不因偵測狀態 disabled。

## 10. 程式變更點

### 10.1 `mobile/js/config.js`（新增一個區塊，放在 `feedback` 之後）

```js
  // Pre-session "sit down" gate. Camera sessions only: the synthetic demo
  // timelines already start from a seated lead-in.
  ready: {
    seatedKneeMargin: 5.0,  // (est.) seated if knee <= counter.sitThreshold + this
    seatedHoldFrames: 12,   // (est.) ~0.4 s at 30 fps, avoids a single jittery frame
    settleS: 1.0,           // (est.) pause between "坐好了" and the start
    hintAfterS: 15.0,       // (est.) show the manual-start hint
  },
```

（`(est.)` 標記符合 `AGENTS.md`「沒有文獻依據的數值要標」的規則；這三個值都是 UX 節奏，不是臨床門檻。）

### 10.2 `mobile/js/app/app.js`

1. **`setSessionPanel`（`85-89`）**：加 `$("ready-panel").hidden = which !== "ready";`
2. **`startSession`（`278-323`）**：重置新狀態
   ```js
   state.readySeatedFrames = 0;
   state.readySeatedAt = null;
   state.readyUi = { message: "", row: "" };
   ```
3. **新增三個函式**（放在 `handleCalibration` 之後）
   ```js
   function beginReady(t) {
     state.phase = "ready";
     state.phaseT0 = t;
     state.readySeatedFrames = 0;
     state.readySeatedAt = null;
     state.readyUi = { message: "", row: "" };
     setSessionPanel("ready");
     setReadyMessage("請坐回椅子，坐好，雙手抱胸。");
     setReadyRow("fail", "等待");
     updateHudVisibility();
     state.voice.speak("請坐回椅子，坐好，雙手抱胸。");
   }

   function setReadyMessage(text) {
     // Write only on change: this runs every frame and #ready-message is a
     // polite live region, so per-frame writes would spam screen readers.
     if (state.readyUi.message === text) return;
     state.readyUi.message = text;
     $("ready-message").textContent = text;
   }

   function setReadyRow(kind, label) {
     const key = `${kind}|${label}`;
     if (state.readyUi.row === key) return;
     state.readyUi.row = key;
     const li = document.querySelector('[data-ready="seated"]');
     li.classList.remove("pass", "warn", "fail");
     li.classList.add(kind);
     li.querySelector("em").textContent = label;
   }

   function handleReady(features, t) {
     const counter = state.pipeline?.counter;
     if (!counter) return;
     const seated =
       Boolean(features?.valid) &&
       features.knee !== null &&
       features.knee <= counter.sitThreshold + CONFIG.ready.seatedKneeMargin;
     state.readySeatedFrames = seated ? state.readySeatedFrames + 1 : 0;

     if (state.readySeatedFrames >= CONFIG.ready.seatedHoldFrames) {
       if (state.readySeatedAt === null) {
         state.readySeatedAt = t;
         setReadyRow("pass", "完成");
         setReadyMessage(usesCountdown(state.mode) ? "坐好了，3 秒後開始。" : "坐好了，慢慢站起來。");
         state.voice.speak("坐好了。");
       }
       if (t - state.readySeatedAt >= CONFIG.ready.settleS) {
         beginExercise(t, { countdown: usesCountdown(state.mode) });
       }
       return;
     }

     state.readySeatedAt = null;
     if (!features?.valid) {
       setReadyMessage("請坐回椅子，讓我看見你的側面。");
       setReadyRow("fail", "等待");
     } else if (state.readySeatedFrames > 0) {
       setReadyMessage("坐好，先不要動。");
       setReadyRow("warn", "確認中");
     } else if (t - state.phaseT0 > CONFIG.ready.hintAfterS) {
       setReadyMessage("如果已經坐好，請按下面的「我已坐好，直接開始」。");
       setReadyRow("warn", "調整");
     } else {
       setReadyMessage("慢慢坐下，坐到椅子上。");
       setReadyRow("warn", "調整");
     }
   }
   ```
4. **`handleFrame`（`470-478`）**：加一個分支
   ```js
   } else if (state.phase === "ready") {
     handleReady(out.features, t);
   }
   ```
5. **`handleCalibration` 完成處（`699`）**：`beginExercise(t, {...})` → `beginReady(t)`
6. **「跳過校正」handler（`198-204`）**：`beginExercise(...)` → `beginReady(state.lastT)`
7. **`beginExercise`（`714-754`）**：兩個 return 前都呼叫 `updateHudVisibility()`
8. **新增 `updateHudVisibility`** 並在 `startSession`、`startCalibration`、`finishSession`、`abortSession` 各呼叫一次：
   ```js
   function updateHudVisibility() {
     // Rep counts and the timer are meaningless before the session starts.
     $("hud").hidden = !(state.phase === "countdown" || state.phase === "exercise");
   }
   ```
9. **`updateHud`（`515`）**：`$("hud-timer").textContent = timer;` 之後加
   ```js
   $("hud-timer").hidden = timer === "";
   ```
10. **`bindEvents`（`197` 附近）**：
    ```js
    $("btn-ready-skip").addEventListener("click", () => {
      beginExercise(state.lastT, { countdown: usesCountdown(state.mode) });
    });
    ```
11. **`startSynthetic`（`362-412`）**：**不要改**。示範模式沒有 `ready` 階段。

### 10.3 需要**同時**修的一行（B7，同屬「做對要看得見」）

`mobile/js/app/draw.js:66-68`：

```js
if (opts.checkUntil > now) {
  // Centre of the image: the top-right corner is covered by the timer chip
  // (DOM overlay), so a check drawn at (w-110, 120) is never visible.
  drawCheck(ctx, Math.round(w * 0.5), Math.round(h * 0.5), Math.round(h * 0.14));
}
```

（`h * 0.5` 在手機是 CSS y ≈ 102 px，位於 HUD 下緣 62 px 與 cue 上緣 137 px 之間；
`h * 0.14` = 100 畫布 px ≈ 28 CSS px，比現在的 24 px 大且不被遮。）

## 11. 邊界與失敗處理（實作時必須逐項確認）

| 情況 | 預期行為 |
| --- | --- |
| 校正完成 → ready | 人站著，`readySeatedFrames` 從 0 開始，顯示「慢慢坐下，坐到椅子上。」；HUD 隱藏；不會有任何一下被計入 |
| 跳過校正 → ready | `counter.sitThreshold = 115`（預設），因此「坐好」判定為膝角 ≤ 120°；其他同上 |
| ready 期間按「結束」 | `state.running === true` → 跳出確認；`pipeline.session.reps === 0` → `abortSession()`，**不寫入任何紀錄**（`app.js:184-187` 既有邏輯，勿改） |
| ready 期間 tab 切到背景 | rAF 節流，`handleReady` 以 `t` 判斷；回到前景後最多 1 秒內完成，不會誤觸發 |
| 坐好後又站起（`settleS` 內） | `readySeatedFrames` 歸零 → 回到「慢慢坐下…」，不會倒數 |
| 坐著但腳踝被椅子擋住（`valid === false`） | 顯示「請坐回椅子，讓我看見你的側面。」；15 秒後出現手動提示；**不自動開始** |
| 相機在 ready 中斷線 | 面板保留最後訊息；`#stage-empty` 的「重試相機／使用示範模式」仍可用；`btn-ready-skip` 仍可按（會進 exercise，但沒有影像，計次不會動——可接受） |
| 長者按「我已坐好，直接開始」但其實站著 | 特許行為：進入 exercise，counter 會等下一次坐下再站起；不阻擋（避免把長者鎖在畫面上） |
| 語音關閉 | 所有狀態都有對應文字，無語音也能完成（`AGENTS.md` 規則） |

## 12. 無障礙

- `#ready-message` 用 `aria-live="polite"`（不是 `assertive`）：ready 不是安全警訊，
  而 `#cue` 在運動中已經是 `assertive`，兩者同時大聲會互相打斷。
- **只在文字真的改變時寫 DOM**（`setReadyMessage` 的 guard）——這是本規格唯一容易寫錯的地方：
  照 `handleExercise` 的習慣每幀 `textContent = ...` 會讓螢幕閱讀器每 33 ms 唸一次。
- 狀態列不靠顏色：`等待 / 調整 / 確認中 / 完成` 四個字本身就帶意義，`.check-dot` 的實心／空心
  是第二個（形狀）通道，符合「不只靠紅綠」。
- 按鈕是真正的 `<button type="button">`，58 px 高，文字 19 px；`我已坐好，直接開始` 共 9 字
  ≈ 171 px + padding 40 px = 211 px < 292 px（320 px 螢幕可用寬），單行不換行。
- `#ready-panel` 在 DOM 順序上位於舞台之後，閱讀順序 = 視覺順序。
- `prefers-reduced-motion` 不需額外處理（ready 沒有動畫）。

## 13. 驗收清單

1. `cd mobile && npm test` → 核心 18 組 + 黃金向量 10 組全綠（本改動不動 `js/core/`）。
2. `node --check js/app/app.js`、`node --check js/app/draw.js`。
3. 相機實測（手機或筆電皆可）：
   - [ ] 訓練：完成校正後**站著**，畫面應要求「慢慢坐下，坐到椅子上。」，且 HUD 不出現、不計次。
   - [ ] 坐下約 0.4 秒 → 顯示「坐好了，慢慢站起來。」→ 1 秒後進入運動，第一句 cue 為「慢慢站起來，再慢慢坐回去。」
   - [ ] 30 秒測驗：坐好後才出現 3-2-1；倒數時 HUD 可見且有數字；計時器**沒有空白膠囊**。
   - [ ] 五次坐站：完成後 `timeS` 應比修正前**少 2–4 秒**（先前含坐下時間）；確認秒數從「坐好」起算。
   - [ ] 「跳過校正」路徑也會經過 ready。
   - [ ] ready 中按「結束」→ 回首頁，`localStorage` 紀錄筆數不變。
   - [ ] 示範模式（三個入口）行為與修正前完全一致（沒有 ready 畫面）。
   - [ ] 訓練做對一下 → 綠色 ✓ 出現在畫面中央，不再被右上角膠囊蓋住。
4. 回歸看兩張截圖：`docs/screenshots/02-5xsts-countdown.jpg` 的空白膠囊應消失。

## 14. 已否決的替代方案

| 方案 | 為何不做 |
| --- | --- |
| 把校正順序反過來（先站後坐），讓流程結束在坐姿 | 需要動 `PhaseRecorder` 的兩個欄位語意、`fromPhases()` 與所有語音／文案，還會讓 `calibSit`／`calibStand` 的既有測試失去意義；12/14 凍結前風險過高。長期而言這是更乾淨的解，列為 v1.1 |
| 在 ready 用「自動偵測到坐姿就立刻開始」 | 長者剛坐下常有 2–3 秒的調整（挪椅子、放手），立刻開始會讓第一下被誤判（`low_lean`）；`settleS` 1 秒是必要的 |
| 把 ready 做成全螢幕遮罩 | 會蓋掉長者最需要看的自己（坐姿對不對），且與校正流程的呈現方式不一致 |
| 用 `window.confirm` 問「坐好了嗎？」 | 原生對話框在手機上不可控、字級與顏色不受設計系統管轄，且打斷語音 |

---

## 附錄：本文件用到的推算

- 舞台：`362 × 9 / 16 = 203.6`（`app.css:161-168`）
- 畫布→CSS 比例：`362 / 1280 = 0.283`
- HUD：`32 (span) + 8×2 (padding) + 1×2 (border) = 50`（`app.css:192-201`）
- cue 單行：`20 × 1.3 + 14×2 = 54`；兩行 `80`（`app.css:214-229`，`clamp(20px, 5vw, 30px)` 在 390 px 取 20）
- ✓ 的可見範圍：`((1170−43)×0.283, (120±43)×0.283) = (319–344, 22–46)`；計時器膠囊 `(276–350, 12–62)`
- 對比：WCAG 2.x 相對亮度，`(L1+0.05)/(L2+0.05)`，四捨五入到小數一位
