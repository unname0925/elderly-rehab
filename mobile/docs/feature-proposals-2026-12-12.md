# 行動版 PWA 功能提案（2026-12-12）

> 產出者：Scout（功能發想與可行性研究）。本文僅新增此一檔案，未修改任何程式。
> 對象：Manager（Atlas）挑選後派發 coding agents。
> 預算：約 1–2 個工作天（估 16–32 agent-hours；1 agent-hour ≈ 一個 coding agent 專注一小時，含測試與文件）。
> 工時定義：**S = 1–3h、M = 4–9h、L = 10h+**。

---

## 0. 環境查證（已實測，非假設）

| 事實 | 來源／驗證方式 |
| --- | --- |
| 純 vanilla ES modules，無 `package.json`、無 `node_modules`、無 build step | 全庫搜尋確認 |
| Node v26.4.0 可用 | 實測 `node --version` |
| Python 3.13.9 + mediapipe 1.3.0 + cv2 5.1.0 + numpy 2.4.4 | 實測 import |
| `data/videos/` 只有 `.gitkeep`，**沒有任何真實錄影** | 目錄列表 |
| `js/core/*` 完全無 DOM/window 依賴（只有測試檔用 `performance.now`，Node 也有） | grep 確認 |
| `tests.html` 9 組全過，結果暴露在 `window.__TEST_RESULTS__`；`?debug` 暴露 `window.__standwell.startSession(mode, source)` | `mobile/tests.html`、`app.js` 尾端 |
| `sw.js` `VERSION="standwell-v1.2"` 且用白名單 SHELL 快取 → **新增任何檔案都必須加進 SHELL 並升版**，否則回訪裝置吃到舊快取、新功能直接「壞掉」 | `mobile/sw.js` |
| Python 測試（`tests/helpers.py`）餵的是 **FrameFeatures（關節角層）**；JS 合成器（`synthetic.js`）產生的是 **33 點 landmark** → golden vectors 若要比到 landmark 層，Python 端要新寫一個 landmark 層合成器（純 numpy，**不需要 mediapipe 推論**） | 兩邊程式碼對照 |
| `assess()` 的 `fast_lowering` 只在 `mode === "train"` 檢查 → 任何新的標準化模式自動豁免，不用改規則 | `mobile/js/core/assess.js` L97–104 |
| `Session.summary()` 的 `completed` 判斷**寫死字串** `stopReason === "30 秒完成"` → 新模式必須一起改，否則會誤判 | `mobile/js/core/session.js` L74 |
| `renderTrend()` 把所有模式混在同一條線上畫「完成下數」→ 加第二種測量模式後**必須按模式過濾**，否則圖會失去意義 | `mobile/js/app/app.js` L896–957 |
| `storage.js` CSV 匯出欄位是固定清單、上限 60 筆 → 新欄位要同步 | `mobile/js/app/storage.js` |
| `index.html` 沒有任何 `data-i18n` 機制；英文 UI 切換需要自己搭 | grep 確認 |
| `css/app.css` 無 `@media print` | grep 確認 |

**共同實作注意事項（所有提案都適用）：**
1. 改任何 mobile 檔案後要升 `sw.js` 的 `VERSION`（例如 `standwell-v1.3`），並把新檔案加入 SHELL。
2. JS 邏輯改動一律在 `mobile/js/tests/core.test.js` 加測試；Python 新檔用 `python -m pytest -q` 驗證。
3. 新數值門檻只放 `mobile/js/config.js`，沒有文獻依據的標 `(est.)`。
4. demo 模式必須全程可跑（無相機）；Manager 可用瀏覽器自動化對 `?debug` 操作與截圖。

---

## 1. 提案總表

| # | 提案 | 來源 | 裁決 | 工時 | 建議優先序 |
| --- | --- | --- | --- | --- | --- |
| P1 | Golden vectors 交叉驗證（Python ↔ JS） | 既有候選 | **採納** | M（6–10h） | ★ 1 |
| P2 | 5 次坐站（5xSTS）標準化模式（AWGS 2019 ≥12 s） | 既有候選 | **採納**（含 5 下示範劇本） | M（6–9h） | ★ 2 |
| P3 | 診所一頁式表現摘要（列印／存 PDF） | 既有候選 | **採納**（範圍收斂） | M（5–8h） | ★ 3 |
| P4 | 示範劇本選單（train／30 秒／5xSTS 全都無相機可演） | 新提案 | 採納 | S（3–5h） | 4（加值件） |
| P5 | 即時膝角曲線＋門檻帶（可解釋性 overlay） | 新提案 | 採納 | S（2–4h） | 5 |
| P6 | 英文 UI 切換 | 既有候選 | **修改後採納**（範圍分兩級） | M（6–9h）／退級 S（2.5–4h） | 6 |
| P7 | 單次回放時間軸（FSM 可解釋 showpiece） | 新提案 | 備選（時間有餘才做） | M（6–10h） | 7 |

其餘小點子（不入選，見 §9）：效能 HUD、字級設定、週紀錄條、坐下節拍器。

---

## P1. Golden vectors 交叉驗證（Python ↔ JS）

**裁決：採納。** 這是 `mobile/README.md` 下一步第 1 項、Forge 的待辦、也是「兩套實作、一份規格」故事的骨幹。四個候選中 CP 值最高的完整性證據。

### 使用者與評審價值
- 對評審（教授／評委）：一張投影片就能講完——「同一份 spec 實作兩次（Python 與 JS），逐幀特徵、每一下的起訖邊界、每一下的判定標籤全部對齊，差異在容許誤差內」。這是課程專題裡極少見的工程紀律證據。
- 對團隊：之後調任何門檻（`config.js` ↔ `config.py`）都有安全網，不會改一邊壞一邊。

### 為什麼更酷／更完整
把「重新實作」從口號變成**可重跑的機器檢查**。`tests.html` 上會多一組測試顯示 Python 產生的期望值與 JS 引擎逐幀比對通過，畫面上看得到。

### 具體行為（改哪些畫面／流程）
- 使用者可見變化：`tests.html` 多一組「golden vectors（vs Python）」測試；無其他 UI 變化。
- 流程設計：
  1. 新 Python 腳本 `scripts/golden_vectors.py`：內含 `syntheticPose()` 與 `DEMO_KEYS` 的 1:1 numpy 移植（不 import mediapipe），輸出 fixture JSON（landmark 逐幀 + 校正值 + 期望的逐幀 features／rep 邊界／assessment 標籤）。座標用 6 位小數固定捨入，檔案約 0.5 MB 內，輸出完全確定性。
  2. Fixture 存 `mobile/js/tests/fixtures/golden_landmarks.json`（landmarks 與 expected 分兩個 key 或兩個檔），commit 進 repo。
  3. `core.test.js` 新增測試組：fetch fixture → 餵 `AssessmentPipeline` → 逐項比對：**角度 ±2°、rep 起訖 ±2 幀、assessment 標籤完全相等**；fetch 不到（file:// 開啟）時顯示 skipped 而非 fail。
  4. 除 30 秒示範腳本外，再加一段**短邊角腳本**：含 visibility 掉到 0 的 dropout 幀（驗證 `maxInvalidS` 丟 rep 行為一致）與一次側面切換（驗證 SidePicker 平滑重置一致）。
  5. 選配：`mobile/scripts/run-core-tests.mjs`——Node 26 直接 import `core.test.js` 跑 `runAllTests()`（core 無 DOM，可行），讓交叉檢查可以在終端機跑：`python scripts/golden_vectors.py --emit` + `node mobile/scripts/run-core-tests.mjs`。

### 此環境可行性
- Python 端只需要 numpy + 既有 `rehab/angles.py`、`rehab/counter.py`、`rehab/assess.py`（**僅 import，不修改**，不動組員檔案）。
- OneEuro 已是 1:1 移植、percentile 對齊 numpy 預設、FSM 與規則逐行對應 → 預期浮點差異 <1e-9，±2° 容差非常寬鬆。
- 唯一結構性工作是把 `synthetic.js` 的幾何移植成 numpy（約 60 行）。

### 改動檔案清單
- 新增：`scripts/golden_vectors.py`、`mobile/js/tests/fixtures/golden_landmarks.json`、（選配）`mobile/scripts/run-core-tests.mjs`、（選配）`tests/test_golden_fixture.py`（驗證 fixture 重產生後雜湊不變）。
- 修改：`mobile/js/tests/core.test.js`（新測試組）、`mobile/sw.js`（VERSION）、`mobile/README.md`（測試表加一行）。
- **不動**：`rehab/*`、`main.py`、`rehab/config.py`。

### 工時與風險
- 工時：M（6–10h）。Python 移植+emit 2–3h、JS 測試組 1–2h、Node runner 1h、dropout/側切腳本 1–2h、文件 1h。
- 風險：
  - `Math.hypot` vs `np.linalg.norm` 浮點尾數——容差已涵蓋。
  - `completed`/stopReason 之類字串耦合不在比對範圍（只比 features/reps/assessments/calibration），範圍可控。
  - tests.html 若從 file:// 開啟 fetch 會失敗 → 設計成 skip 並在 README 註明需 http server（本來就是建議跑法）。

### 護欄檢查
純測試基礎建設，不產生任何使用者可見宣稱。✅ 無衝突。

### 驗收標準
- `python -m pytest -q` 全綠（含新 fixture 測試）。
- `tests.html` 顯示 10 組（新增 golden vectors）全 pass；重新整理結果穩定。
- `node mobile/scripts/run-core-tests.mjs`（若有做）在終端機顯示全 pass。

---

## P2. 5 次坐站（5xSTS）標準化模式

**裁決：採納，修改兩處。**
1. **必須內含一支 5 下合成示範劇本**（原提案沒提）——否則在「沒有任何真實錄影」的現況下，這個模式對評審是隱形的。
2. **完成判定與停止條件要明確定義**（原提案只講了切點）：倒數 3 秒 → 計時開始 → 第 5 次坐回椅面時停止；手臂支撐 → 立即停止並標記「未完成（手臂支撐）」，該次不給時間成績（比照 30 秒測驗的精神：用手撐的時間不具意義）；安全上限 60 秒（`(est.)`）避免測驗永不結束。
3. 文字紀律：AWGS 2019 的 ≥12 秒是「低身體表現」研究切點，UI 一律寫「≥12 秒（研究常用切點，僅供自我了解，不是診斷）」，**全文不得出現「肌少症篩檢」**。

### 使用者與評審價值
- 對長者／治療師：5xSTS 比 30 秒省力，衰弱長者也做得到（Hippocrates：心理計量性質更好、再測 ICC 約 0.937）。
- 對評審：App 從「一個測量」變「兩個標準化測量（CDC STEADI 30 秒 + AWGS 2019 5 次坐站）」，完整性與臨床素養立刻上一層。

### 具體行為（改哪些畫面／流程）
- 首頁：新增第三顆主要按鈕「5 次坐站」，副標「計時的標準化測驗」；版面為堆疊按鈕，可容納。
- Session 流程：setup → 校正（共用現有流程）→ 倒數 3 秒（重用 `testMode.countdownS`）→ 計時中（HUD 顯示經過秒數）→ 第 5 下坐回 → 自動結束進摘要。**測驗中不給糾正提示**（比照 30 秒，`assess` 的 train-only 規則自動豁免，現成可用）。
- 摘要：成績卡顯示「5 次坐站 12.4 秒」＋切點說明卡（≥12 秒→「屬研究常用的低身體表現切點，建議與醫師或物理治療師討論」；<12 秒→「達到一般水準」；未完成→不給比較）。CDC 年齡對照卡**隱藏**（AWGS 只有單一切點、無年齡性別常模表，不得自行延伸）。
- 趨勢圖：`renderTrend()` 改為**依模式過濾**（訓練=下數、30 秒=分數、5xSTS=秒數）——這是 P2 的必做子項，不做圖會混亂。
- 匯出：CSV 欄位加 `timeS`、`fiveCutoff`；JSON report 欄位自動帶入。
- 示範：`synthetic.js` 新增 `FIVE_KEYS`（5 下 × 約 2.8 秒 ≈ 15 秒），示範模式可用 5xSTS 跑完整流程（含倒數、計時、切點說明）。

### 此環境可行性
- 純邏輯＋UI，零新相依；計時起訖完全由 rep 事件驅動（`counter` 已回傳 `reachedSeat` 的 rep），不需要新感測。
- 已知整合點（程式裡查證過）：
  - `session.js` L74 的 `completed` 寫死 `stopReason === "30 秒完成"` → 改成依模式比對 stopReason 集合。
  - `app.js` `MODE_LABEL`、`renderSummary`、`shareSummary`、`downloadReport` 各加分支。
  - `storage.js` CSV 欄位清單同步。
- Python 端**不動**（`main.py` 屬課程專案、組員負責；行動版先做，Python 對應模式列 future work）。

### 改動檔案清單
修改：`mobile/js/config.js`（`fiveMode: { targetReps: 5, countdownS: 3, cutoffS: 12.0, safetyCapS: 60 }`）、`mobile/js/core/session.js`、`mobile/js/core/synthetic.js`（FIVE_KEYS）、`mobile/js/app/app.js`、`mobile/index.html`、`mobile/js/app/storage.js`、`mobile/js/tests/core.test.js`、`mobile/sw.js`。

### 工時與風險
- 工時：M（6–9h）。核心+config 1.5h、app.js 流程 2–3h、UI/CSS 1h、摘要+趨勢分模式 1h、FIVE_KEYS+測試 1–1.5h。
- 風險：
  - 計時語意做錯（例如從第一次起身才起算）→ 在 `config.js` 註明採用的協議：倒數結束即起算、第 5 次坐回停止，並在說明卡寫清楚。
  - 手臂支撐停止邏輯沿用 `stopOnArmSupport`，需確認 `finishSession` reason 與 `completed` 判斷一致。
  - 誤宣稱風險 → 文字全走「表現紀錄／僅供自我了解」。

### 護欄檢查
- 不說「肌少症」「診斷」「跌倒風險」；切點僅供自我了解；無新資料蒐集（年齡性別沿用選填 profile）。✅ 符合 `privacy-and-claims.md` §3。

### 驗收標準
- 示範模式（無相機）可跑完 5xSTS：倒數、計時、5 下、自動進摘要、切點卡正確。
- `core.test.js` 新增：5 下劇本切出恰好 5 下；時間成績與切點布林正確；手臂支撐標記未完成；`completed` 判斷不再依賴寫死字串。
- 趨勢圖三種模式各自成圖不互混。

---

## P3. 診所一頁式表現摘要（列印／存 PDF）

**裁決：採納，範圍收斂兩點。**
1. **不做雲端、不做上傳、不做 LINE 伺服器端分享**——用瀏覽器原生「列印 → 存成 PDF」（零相依、零隱私新風險），分享維持現有純文字 Web Share／剪貼簿。原提案的「printable/PDF-ready」用原生列印即可達成，不需要任何套件。
2. **名稱與措辭用「表現摘要」，不用「評估報告」**；內容只含已儲存的數值摘要，不加入任何解讀性結論。

### 使用者與評審價值
- 對治療師／診所：回診時一張紙看完「趨勢、30 秒成績、錯誤統計、追蹤品質」，這是 B2B2C 故事（全台 603 家物理治療所）最有感的證物。
- 對評審：看得見「產品化」——App 不只是玩具，有工作流出口。

### 為什麼更酷／更完整
現有摘要畫面只呈現單次；一頁式摘要把 localStorage 裡最多 60 筆的歷史變成**跨時間的故事**，而且輸出成實體／PDF 文件，是「完整產品」的最後一哩。

### 具體行為（改哪些畫面／流程）
- 新增獨立頁 `mobile/report.html`（+`mobile/js/app/report.js`，重用 `storage.js`）：從摘要頁與設定頁的「表現摘要（列印）」按鈕另開分頁。
- 頁面內容（單頁 A4）：
  - 標頭：App 名稱、產生日期、「一般健康用途，非醫療診斷，資料由裝置自動記錄、可能有誤差」。
  - 個人資料：僅列已選填的年齡／性別（無姓名欄位——診所端自行註記，避免新增個資）。
  - 最近 8 筆：依模式分欄（30 秒分數／5xSTS 秒數／訓練下數）＋簡易走勢（HTML/CSS 條或小 canvas）。
  - 錯誤統計合計：六類錯誤各幾次、最常見一項。
  - 追蹤品質：各筆 high/medium/low 與 validRatio，品質偏低者標註「該筆僅供參考」。
  - 頁尾：非醫療器材聲明、資料僅存於本機、可匯出可刪除。
- `@media print` CSS：白底、黑字、隱藏按鈕；列印按鈕呼叫 `window.print()`。
- `sw.js` SHELL 加入新檔並升版。

### 此環境可行性
- 零新相依（原生列印）；資料全部來自 localStorage 既有欄位；`storage.js` 是純模組可直接 import。
- Manager 可用瀏覽器自動化截圖此頁（先在 demo 模式跑幾次累積資料），列印效果可用 headless 列印驗證。

### 改動檔案清單
新增：`mobile/report.html`、`mobile/js/app/report.js`、（或併入 app.css 的）print 樣式。修改：`mobile/index.html`（兩顆按鈕）、`mobile/sw.js`。

### 工時與風險
- 工時：M（5–8h）。report.html+js 2–3h、print CSS 1–2h、聚合統計 1h、按鈕+sw 0.5h、列印 QA 1h。
- 風險：
  - 各裝置列印排版差異 → 用簡單單欄版式 + A4 測試一次收斂。
  - 欄位缺漏（舊資料沒有 5xSTS 欄位）→ 顯示「—」，不報錯。
  - 誤宣稱 → 全文措辭檢查（見下）。

### 護欄檢查
- 不含影像（只列數值）→ 符合「分享只含文字」的隱私設計；本機產生、使用者主動列印 → PDPA 面無新增蒐集。措辭用「表現紀錄／僅供自我了解／不是診斷」。✅

### 驗收標準
- 從摘要頁一鍵開啟報告頁；瀏覽器列印預覽為乾淨一頁 A4。
- demo 模式累積數筆資料後，報告頁趨勢與統計數字與 localStorage 一致。
- 全頁無「評估／診斷／肌少症」字樣（可 grep 驗證）。

---

## P4.（新提案）示範劇本選單

### 使用者與評審價值
評審沒有相機、場地也未必能側面架機；**示範模式是目前唯一能看的東西**。讓示範不只演「訓練流程」，而是每個模式都能完整演一遍：訓練（現有 7 下劇本）、30 秒測驗（多下＋計時＋自動結束）、5xSTS（P2 已含劇本時此項只剩 UI）。對 Manager 的價值：每個模式都能被瀏覽器自動化截圖，簡報素材一次到位。

### 具體行為
- 首頁「示範模式」按鈕改成按鈕＋三個小 chip（訓練／30 秒／5 次坐站）；長者主要路徑（開始訓練、30 秒測驗）不變。
- `app.js` `startSynthetic()` 參數化：接收 `{ mode, keys, title }`；新增 `TEST_30S_KEYS`（約 30 秒、10–12 下、節奏穩定，末段可含一次手臂支撐以展示「測驗停止、0 分」規則）。
- HUD/標題文案隨劇本切換。

### 此環境可行性
`SyntheticSource` 本來就吃 `keys` 參數；`?debug` 的 `startSession(mode, source)` 已存在，自動化零成本。劇本只是資料（keyframes），寫起來快。

### 改動檔案清單
修改：`mobile/js/core/synthetic.js`（TEST_30S_KEYS）、`mobile/js/app/app.js`、`mobile/index.html`、`mobile/sw.js`、`core.test.js`（各劇本 replay 數量測試）。

### 工時與風險
S（3–5h）。風險：新劇本的 keyframe 時序要試調讓 FSM 乾淨切分（有現成 replay 測試兜底）。護欄：純展示，無宣稱。✅

---

## P5.（新提案）即時膝角曲線＋門檻帶

### 使用者與評審價值
現在計次是黑箱（數字跳一下）。把最近約 6 秒的膝角曲線畫在畫面上，疊上校正後的坐／站門檻線，長者與評審**看得見「為什麼這一下有算」**——曲線越過門檻、計數 +1。這是可解釋性（explainability），評審對「不給診斷、但把推理攤在陽光下」的設計非常有感。對開發者：調門檻時直接目視 FSM 行為，除錯神器。

### 具體行為
- 運動畫面底部（stage 內下緣）疊一條半透明曲線：橫軸時間、縱軸膝角，兩條虛線為 `sitThreshold`／`standThreshold`，越過門檻的瞬間曲線點亮。
- 訓練與示範模式預設開啟；兩種標準化測驗**自動隱藏**（不干擾標準化表現、也避免「照曲線作弊」）。
- 設定頁加開關「顯示角度曲線」；曲線旁一行小字「僅供動作回饋，不是量角器」。

### 此環境可行性
`features.knee` 每幀都有、`counter.sitThreshold/standThreshold` 是公開屬性；ring buffer 約 180 點，canvas 繪製成本可忽略。純 vanilla canvas，零相依。

### 改動檔案清單
修改：`mobile/js/app/draw.js`（`drawKneeTrace()`）、`mobile/js/app/app.js`（buffer + 呼叫 + 模式判斷）、`mobile/js/config.js`（`feedback.traceSeconds: 6`）、`mobile/index.html`（設定開關）、`mobile/sw.js`。

### 工時與風險
S（2–4h）。風險：曲線遮住骨架/提示 → 放半透明、置底、高度 ≤18% 畫面。護欄： visualization of 已算出的特徵，附「不是量角器」小字（README 已宣稱 2D 姿態膝角 MAE 5–8°）。✅

---

## P6. 英文 UI 切換

**裁決：修改後採納（範圍分兩級）。** 原提案方向正確（`CUES_EN` 已存在、全英文發表場景真實需要），但「整個 UI 中英切換」若硬做每個字串是 L 級工程，且漏翻一句比不翻更難看。建議分兩級：

- **第 1 級（S，2.5–4h）cue 層**：設定頁加「語言 Language」開關 → 切換 `CUES`↔`CUES_EN`、語音改 `en-US`、摘要頁的動態句子（成果/提示/CDC 說明）走一個小型 `STRINGS` 字典。Demo 時最顯眼的大字提示立即變英文。
- **第 2 級（M，6–9h）整頁 chrome**：`index.html` 靜態文字加 `data-i18n` 屬性 + `applyLang()` 掃描替換（按鈕、標題、安全提醒、設定頁）；toast/confirm 對話、分享文字、日期格式同步。加一個簡單完整性檢查：EN 模式下掃 DOM 可見文字節點，出現 CJK 就在 console 警告（可被自動化讀取）。

### 具體行為
設定頁新增「語言」下拉（繁中／English），存 `profile.lang`；`voice.js` 依語言換 `utter.lang` 與選音；manifest 名稱維持中文（manifest 無法動態本地化，屬已知限制，寫進文件）。

### 此環境可行性
無 build step 也能做：一個 `i18n.js` 模組 + data 屬性即可；`STRINGS` 字典的完整性可以用測試兜底（兩語言 key 集合相等）。

### 改動檔案清單
新增：`mobile/js/app/i18n.js`。修改：`mobile/index.html`（第 2 級才需要 data-i18n）、`mobile/js/app/app.js`、`mobile/js/app/voice.js`、`mobile/js/app/storage.js`（profile.lang）、`mobile/js/core/assess.js`（僅讀，不改；cues 由呼叫端選）、`mobile/sw.js`、`core.test.js`（字典 key 相等測試）。

### 工時與風險
第 1 級 S（2.5–4h）、第 2 級 M（6–9h）。風險：漏翻字串（用 CJK 掃描測試兜底）；語音在無 en 語音的裝置上退回預設（聽不懂就靜音，無安全影響）。護欄：翻譯不改變任何宣稱語意，英文版聲明逐句對照中文版。✅

### 決策建議
若預算緊，**只做第 1 級**——demo 時 80% 的注意力都在大字提示上，投資報酬最高；第 2 級是「時間有餘」時才做。

---

## P7.（新提案，備選）單次回放時間軸

### 價值
摘要頁加一條「本次的膝角全紀錄 + FSM 狀態帶 + 每一下的標籤色帶」，可拖動遊標重播骨架（features 內含 joints，畫骨架不需要影像）。這是對評審最「炫」的可解釋性 showpiece，也是 QA 工具（Forge 規劃中的 replay 想法落到產品裡）。

### 具體行為與範圍
- 靜態版（S，3h）：摘要頁顯示整段 session 的膝角曲線與每一下的色帶（正確=綠、各錯誤=對應色）。
- 可拖動版（+M，約 +4–7h）：range input 拖動 → 重繪骨架。
- 資料**只存在記憶體**（`state.replayFrames`），不進 localStorage、不包含任何影像 → 隱私零新增。

### 可行性與風險
`drawFrame` 已能吃 features 畫骨架（video=null 時畫漸層底）；主要工作是時間軸 UI 與互動。風險：長 session 的幀數（30fps × 數分鐘 = 數千點，僅數值，記憶體無虞）；摘要頁變複雜、對長者反而干擾 → 做在折疊區塊（預設收合）。

### 護欄檢查
純數值、session-only、不分享。✅

### 決策建議
**排最後**。價值高但屬錦上添花；預算吃緊時第一個砍。若只做靜態版（S），CP 值也不差。

---

## 8. Top-3 建議與裁剪順序

### 建議排序（1–2 天預算 ≈ 16–32 agent-hours）

| 順位 | 提案 | 工時 | 一句話理由 |
| --- | --- | --- | --- |
| 1 | **P1 Golden vectors** | 6–10h | README 下一步第 1 項；「兩套實作、一份規格、逐幀對齊」是評審最能理解的完整性證據，也是之後所有調參的安全網；此環境（Node 26 + Python 3.13）完全可執行。 |
| 2 | **P2 5xSTS 模式（含 5 下示範劇本）** | 6–9h | 一天內把 App 從「一個測量」升級成「兩個標準化測量」，AWGS 2019 有文獻依據；內含示範劇本讓無相機評審看得到。 |
| 3 | **P3 診所一頁式表現摘要** | 5–8h | B2B2C 故事的具體證物；瀏覽器原生列印零相依、零隱私新風險；讓「最多 60 筆歷史」真正變成產品。 |

- 三項合計 17–27h，落在 2 天預算內且留有 QA 餘裕。
- **P1 建議最先做**：它會先抓住任何門檻/邏輯的不一致，P2 動 `session.js` 時正好被它保護。
- 加值件：若三項提前完成，依序加 **P5 膝角曲線（S）→ P4 示範選單（S）**；P5 對 demo 畫面的提升最直接。

### 時間不夠時的裁剪順序（先砍的在前）
1. **P7 回放時間軸**（整個砍，或退成靜態版）。
2. **P6 英文切換**（退成第 1 級 cue 層；再不行就砍——`CUES_EN` 已存在，評審至少看得到英文大字提示）。
3. **P3 範圍收斂**：先只做「列印目前的摘要＋近 8 筆趨勢」，錯誤統計合計與品質欄位次之。
4. **P2 範圍收斂**：保留核心計時與切點卡，示範劇本與趨勢分模式如果來不及，先把趨勢按模式過濾做掉（不做會出錯），5xSTS 專屬示範劇本可延後（用 30 秒劇本先撐場）。
5. **P1 不可砍**；若真的超時，至少交付「示範腳本逐幀 features + rep 邊界 + 標籤」的比對，dropout 邊角腳本可延後。

---

## 9. 其他小點子（記錄備查，未入選）

| 點子 | 一句話 | 為何未入選 |
| --- | --- | --- |
| 效能 HUD（FPS／pose ms overlay） | 誠實展示裝置效能，支援報告的 Time 章節 | 屬量測工具非產品功能；Manager 可用瀏覽器 devtools/自動化取得 |
| 字級設定（大／特大） | 長者無障礙加分 | 需全 UI 驗證排版，工時被低估的機率高 |
| 週紀錄條（7 天小月曆） | 完整感 | 決策文件已把月曆類列 future work，不逆著決策做 |
| 坐下節拍器（train 模式音訊節奏） | 從事後糾正變事前引導 | 與「一次只給一句提示」原則張力大，音訊干擾難自動化驗證 |

---

## 附錄：四個既有候選的裁決一覽

| 候選 | 裁決 | 理由摘要 |
| --- | --- | --- |
| 1. 5xSTS（AWGS ≥12 s） | **採納（修改）** | 加：5 下示範劇本、明確的起訖與停止條件、`completed` 字串耦合修正、趨勢分模式；措辭禁「肌少症篩檢」。 |
| 2. 診所一頁式報告 | **採納（收斂）** | 用瀏覽器原生列印（不做上傳/雲端/LINE 伺服器端）；改名「表現摘要」；只列已存數值、無姓名欄位。 |
| 3. 英文 UI 切換 | **修改後採納** | 分兩級（cue 層 S／全 chrome M）；先做 cue 層；加 CJK 漏翻掃描兜底。 |
| 4. Golden vectors | **採納（最優先）** | Python 端需新寫 landmark 層合成器（純 numpy、不 import mediapipe、不改 `rehab/*`）；容差 ±2°/±2 幀、標籤完全相等；加 dropout 邊角腳本。 |
