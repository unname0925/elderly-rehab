# 變更日誌（產品線 / mobile/）

> 慣例：每一批實作由 Atlas（Manager）驗收後記錄——改了哪些檔案、為什麼、怎麼驗證。
> Python 課程線（`rehab/`、`main.py`、`evaluate.py`）不受本日誌管轄，保持凍結。

---

## 2026-12-12 · Batch 0（Forge 實作，Atlas 驗收）

**主題**：離線完整性、CSV 匯出接線、可自動化的測試入口。

### 1. Service worker 離線快取補完（`mobile/sw.js`）

- 原因：`SHELL` 原本只快取 app shell，未包含 MediaPipe 執行環境與姿態模型；離線首次開啟時相機模式會載入失敗。
- 變更：`SHELL` 新增 7 檔（`vendor/mediapipe/vision_bundle.mjs`、4 個 wasm 檔、`assets/models/` lite＋full 兩個模型），快取版本 `standwell-v1.2` → `standwell-v1.3`（activate 自動清舊快取）。
- 決策：採**全量預快取（43.9 MB）**而非 runtime warm-up——課程 demo 場地網路不可靠，離線失敗的代價高於一次性安裝流量。已註解在程式碼中；若未來要公開部署可瘦身至約 22 MB（去 full 模型與 module wasm）。

### 2. 設定頁新增「匯出 CSV」（`mobile/index.html`、`mobile/js/app/app.js`）

- 原因：`storage.exportCSV()` 早已實作但 UI 從未接線。
- 變更：「資料」卡片新增 `btn-export-csv`（與 JSON 按鈕同款並排）；handler 重用 `storage.exportCSV()`；無紀錄時 toast 提示、不下載空檔；CSV 下載前加 UTF-8 BOM，避免 Excel 開啟時中文亂碼（顯示層處理，`storage.js` 未動）。
- 連帶小改：原「匯出全部紀錄」按鈕改名「**匯出 JSON**」，與 CSV 並排時格式一目了然。

### 3. 一鍵測試腳本（`mobile/js/tests/core.test.js`、`mobile/package.json`（新增）、`mobile/README.md`）

- 重要發現：`node js/tests/core.test.js` 原本**exit 0 但什麼都沒跑**（檔案只 export，無頂層 runner）——過去的「綠燈」是假的。
- 變更：檔尾加 Node 入口 guard（逐組印 PASS/FAIL、總計、失敗時非零結束碼）；瀏覽器端 `tests.html` 不受影響；新增零相依 `package.json`（`"test": "node js/tests/core.test.js"`）；README 補「自動化測試（指令列）」小節。

### 驗證（Atlas 親自重跑）

| 檢查 | 結果 |
| --- | --- |
| `node js/tests/core.test.js`（mobile/ 內） | **9/9 PASS**，exit 0 |
| `node --check sw.js / app.js / core.test.js` | 全部 syntax OK |
| SHELL 37 條路徑對磁碟 | 全部存在（43.9 MB） |
| 範圍檢查 | 改動全在 `mobile/`；`js/core/` 12 檔未動；Python 課程線未動 |

### 本批修改／新增檔案（6 個）

`mobile/sw.js`、`mobile/index.html`、`mobile/js/app/app.js`、`mobile/js/tests/core.test.js`、`mobile/package.json`（新）、`mobile/README.md`

### 遺留風險 / 待辦

- 實機離線行為未驗（此環境無 HTTPS 服務與手機）：建議 `py -m http.server` ＋ Chrome DevTools「Offline」重載實測一次。
- `cache.addAll` 為原子操作：37 檔任一抓取失敗則新版 SW 不 activate（安全但可能停在舊版）——路徑已全數驗證存在，風險低。

---

## 2026-12-12 · Batch 1（Forge-A/B/C 實作，Atlas 統一接線並驗收）

**主題**：三項功能並行開發——5xSTS 標準化模式、表現摘要頁、Python↔JS 黃金向量交叉驗證。檔案所有權互斥，三 agent 無衝突。

### 1. 五次坐站（5xSTS）模式（Forge-B）

- 新檔案無；修改：`js/config.js`（`fiveMode` 常數，AWGS 2019 ≥12 s 切點＋出處註解、`fiveLowPerformance()`）、`js/core/session.js`（`STOP_REASONS` 常數、完成狀態依模式判定、`timeS`/`lowPerformance`）、`js/core/synthetic.js`（`FIVE_KEYS` 5 下示範劇本）、`js/app/app.js`、`index.html`、`js/tests/core.test.js`。
- 功能：首頁「五次坐站」入口（重用環境檢查＋校正）→ 3 秒倒數 → 大字往上計時 → 第 5 次坐回自動結束（成績精確到坐回瞬間）→ 切點說明（一律加註「僅供自我了解，非診斷」）。手臂支撐＝未完成、不給成績；60 秒安全上限。CDC 年齡對照卡對 5xSTS 隱藏（不自行延伸常模）。免相機「五次坐站示範」入口。趨勢圖按模式過濾。
- 順帶修正：`session.js` 原本寫死的「30 秒完成」字串耦合（改為 `STOP_REASONS`／依模式判定），30 秒行為逐字不變（測試釘選）。

### 2. 表現摘要頁（Forge-C）

- 新檔：`report.html`、`js/app/report.js`、`css/report.css`（含 `@media print` A4 列印樣式）。
- 獨立可開、零相依、零網路呼叫；唯讀 localStorage，重用 `storage.js` 與 `assess.js` 的提示文字。運動紀錄表（最近 20 筆）＋跨 session 錯誤統計＋30 秒趨勢圖（只含完成的測驗）。無姓名欄位；免責聲明與主畫面逐字一致。file:// 開啟時優雅降級為說明訊息。

### 3. 黃金向量交叉驗證（Forge-A）

- 新檔：`tools/export_golden_vectors.py`（純 stdlib；1:1 移植 `synthetic.js` 劇本＋邊角劇本：中途放棄、rebound、長／短 dropout、坐姿中換邊、淺坐；含邊界餘量審計；重跑 sha256 相同）、`tools/README.md`、`js/tests/golden.test.js`、`js/tests/fixtures/golden_demo30s.json`、`golden_edge.json`。
- **結果：兩套引擎零功能分歧**——逐幀角度最大差 5.0e-7°（容差 ±2°）、rep 邊界逐幀完全一致（差 0）、評估代碼完全相等。10/10 PASS。

### 4. Atlas 統一接線（單一寫入者）

- `js/app/report.js`：模式標籤 key 由 `five` 修正為 `"5xSTS"`（對齊 Forge-B 實際儲存值）。
- `js/app/storage.js`：CSV 匯出補 `timeS`、`lowPerformance` 欄位。
- `sw.js`：SHELL 收錄 `report.html`、`css/report.css`、`js/app/report.js`；版本 `v1.3` → `v1.4`。決策：fixtures／`tools/`／`golden.test.js`（約 1.8 MB 開發測試資產）**不**進預快取——非 App 執行期檔案。
- `index.html`：設定→資料卡新增「表現摘要（列印／PDF）」連結（新分頁開啟）。
- `package.json`：`npm test` ＝ 核心測試＋黃金向量測試。
- `README.md`：功能清單、目錄樹、測試表（14 組＋黃金向量小節）、自動化測試說明、下一步清單（3 項標記完成）全面更新。

### 驗證（Atlas 親自重跑，2026-12-12）

| 檢查 | 結果 |
| --- | --- |
| `npm test`（mobile/ 內） | 核心 **14/14 PASS** ＋ 黃金向量 **10/10 PASS** |
| `node --check`（report.js、storage.js、sw.js） | 全部 OK |
| SW SHELL 新路徑存在性 | 全部存在 |
| `python3 -m pytest -q`（課程線） | **28 passed**（未動） |

### 本批修改／新增檔案（全部在 mobile/ 內；Python 課程線零改動）

- 修改：`js/config.js`、`js/core/session.js`、`js/core/synthetic.js`、`js/app/app.js`、`js/app/storage.js`、`js/app/report.js`（新檔後接線修正）、`index.html`、`sw.js`、`package.json`、`README.md`、`js/tests/core.test.js`
- 新增：`report.html`、`css/report.css`、`tools/export_golden_vectors.py`、`tools/README.md`、`js/tests/golden.test.js`、`js/tests/fixtures/golden_demo30s.json`、`js/tests/fixtures/golden_edge.json`

### 遺留風險 / 待辦

- 實機瀏覽器列印預覽（A4）未驗——Forge-C 提供手動測試清單，Atlas 以桌面瀏覽器補驗畫面渲染與截圖（列印對話框仍需實機）。
- 若日後調整 `config.py`／`config.js` 的共用數值，兩側同步後必須重產 fixtures（指令見 `tools/README.md`）。
- 英文 cue 層切換（`CUES_EN` 已存在）列為加值件，尚未實作。
- fixtures 合計約 1.8 MB，若需瘦身可降座標小數位（`tools/README.md` 有說明）。

---

## 2026-12-12 · Hotfix（Forge-B2 實作；Atlas 以真實瀏覽器 E2E 發現並驗收）

**主題**：示範模式在節流／隱藏分頁下產生「0 下的靜默垃圾紀錄」。

### 問題（Atlas E2E 發現）

- 在隱藏分頁跑完 30 秒示範，session 記為 `reps: 0`、錯誤全 0——但文件宣稱 7 下＋5 種錯誤。
- 診斷：頁面內決定性重播同一建構 → 7 下標籤全對（核心無罪）；debug 探針 `frameIdx` 每秒只 +1（rAF 被瀏覽器節流至 ~1 fps）。
- 根因：`loopSynthetic` 把「餵幀」綁在螢幕刷新上、用牆鐘時間定位劇情——節流時相鄰兩幀的劇情時間差好幾秒，計次器「連續多幀」的 debounce 永遠湊不齊。影響範圍：任何分頁切走／裝置忙碌時的示範與自動化流程。

### 修法（Forge-B2）

- `js/core/synthetic.js` 新增純函式類 `TimelineFeeder`（固定 30 Hz 步長、連續不重複、catch-up cap 900 步、落後過多直接跳到現在、舊時間戳不回捲）。
- `js/app/app.js` 重寫 `loopSynthetic`：每個 rAF tick 補齊所有缺幀；`sessionEnded`（5xSTS 第 5 次坐回／手臂支撐中止）可在補幀途中觸發並中斷；**結束判斷移到補幀之後**（否則整場只有一個 tick 的分頁會在餵幀前就被結束）；單 tick 補幀 >4 幀時只畫最後一幀的畫布（避免 900 次繪製凍結）。
- `js/tests/core.test.js` 新增 4 個 feeder 測試群組（14 → 18 組）。

### 驗證（Atlas 親自重跑）

| 檢查 | 結果 |
| --- | --- |
| `npm test` | 核心 **21/21 PASS** ＋ 黃金向量 **10/10 PASS** |
| E2E：隱藏分頁跑 30 秒示範 | **7 下**，錯誤統計與黃金劇本完全一致（2 正確＋incomplete_stand＋arm_support＋low_lean＋not_upright＋fast_lowering×3） |
| E2E：5xSTS 示範 | 5 下、timeS 14.17 s（釘在第 5 次坐回）、lowPerformance=true、自動結束 |
| E2E：report.html | 2 筆紀錄、跨 session 錯誤統計正確、零 console 錯誤 |

### 本 hotfix 修改檔案

`mobile/js/core/synthetic.js`、`mobile/js/app/app.js`、`mobile/js/tests/core.test.js`（皆為 Forge 線所有權檔案）；另 Atlas 更新 `sw.js`（版本 `v1.5`）、`README.md`（測試數 18 組）。

---

## 2026-12-13 · Batch 3（`code_artifact.md` FEAT-01/02/03/04/06；Atlas 實作＋瀏覽器 E2E 驗收）

**主題**：把長者「每次使用的前置準備與認知成本」壓到接近零，同時讓週末 5 位長者 baseline 實測
可以精準記錄卡關秒數。全部改動在 `mobile/`；`rehab/*`、`main.py`、`evaluate.py` 零改動。

### FEAT-01 隱形遙測與研究員熱鍵

- `state.telemetry` 每場一筆，記錄 `app_opened / mode_selected / safety_confirmed / camera_ready /
  first_rep_counted / session_ended`，並由 `telemetrySnapshot()` 推導 `timeToFirstRepS`。
- 匿名：只有時間戳與模式字串，沒有影像、姓名、座標；只寫 localStorage，匯出才離開裝置。
- `storage.js`：`addSession(summary, telemetry)`、JSON／CSV 增欄 `timeToFirstRepS`、`trackingLostCount`、
  `assistedSteps`。
- 熱鍵：首頁版本號 500 ms 內連點三下 → `researcherAdvance()`，跳過設定直接開始並記入
  `assisted_steps`（研究員解卡用，沿路徑不明示）。
- 相機失敗轉示範時沿用**同一筆**遙測（`startSession(..., {sameAttempt:true})`），否則椅子確認時間會歸零。

### FEAT-02 構圖方向導引與追蹤中斷

- 新增 `js/core/trackingGuard.js`（純核心、無 DOM、無 MediaPipe）：`OK / CLIPPED_BOTTOM / CLIPPED_SIDE /
  LOW_VISIBILITY`、`lostS` 累積、`abort` 於 `CONFIG.tracking.maxLostS`。
- `draw.js`：下緣亮帶＋大下箭頭（往後退）、側邊亮帶＋往中間箭頭、太陽圖示（開燈），形狀＋文字，不只靠顏色。
- `voice.speakOnce(key, text, now, cooldownS)`：同一句 5 秒內不重複，避免抖動造成碎念。
- 正確性修正（重要）：追蹤中斷達門檻 → `session.trackingLost = true`、`completed:false`、`score:null`、
  不做 CDC／AWGS 比較；摘要顯示「未計分／追蹤中斷」而不是假 0 分。首頁「上次紀錄」同樣不顯示 0 下。
- 測驗模式中只說「看不到你，請回到畫面中」，不給動作糾正（避免改變標準化表現）。

### FEAT-03 扶手中性化與椅子安全確認頁

- `Session.armSupportReps` + `summary.armSupportReps`；逐下匯出同時提供 `armSupport`／`hasArmSupport`（規格命名）。
- 回饋策略表 `FEEDBACK_POLICY`（`app.js`）：`train` = neutral、`test`／`5xSTS` = strict；`onAssessment` 依此表＋
  `settings.strictArm` 過濾顯示，
  **規則輸出與黃金向量不變**（該下仍標 `arm_support`、仍算完成）。
- 摘要標題改中性敘述：「今日完成 7 下運動（其中 1 下有扶手協助）」。
- 開相機前全螢幕「先確認椅子」單鍵頁（SVG 椅子＋輪子斜線、語音「請確認椅子穩固、不會滑動」）。

### FEAT-04 一鍵簡易模式與深層連結

- 新增 `js/app/settings.js`（純函式）：`DEFAULT_SETTINGS`、`sanitizeSettings`、`parseDeepLink`、
  `buildQuickLink`、`resumeMode`、`weeklyNarrative`。
- `Store.settings`（`standwell.settings.v1`）與 `Store.resume`（`standwell.resume.v1`，模式＋校正＋時間）。
- 首頁雙版型：簡易模式只剩「開始運動」＋一句本週進度；主按鈕高度 `min(50vh, 420px)`（規格要求 ≥50% 螢幕）；
  設定入口改為右上角**長按 3 秒**（進度環）。
- 設定頁：簡易模式、無扶手嚴格處方、團體篩檢模式、複製長輩一鍵連結、重置上次模式。
- `?quick=1&mode=…&target=…&strict_arm=…&visitor=…` 於開機套用；非法 mode／超範圍 target 直接丟棄。

### FEAT-06 逐下時間軸與治療師摘要（部分完成）

- `summary.repLabels`（每下一個短標籤，不含座標）。
- `report.js`：`repTimelineText()`（合併連續相同標籤成「第 1–2 下：標準」）、報告頁新增「逐下動作標籤」卡、
  `buildClinicText()` + 「複製治療師摘要」按鈕（近 14 日彙總，明文寫出非診斷）。
- 報告頁與摘要頁的追蹤中斷一律顯示「未計分」，不顯示 0。
- 訪客／團體模式：不寫入 60 筆歷史，「再來一次」改為「下一位（清空並重新開始）」。

### 明確延期：FEAT-05（被動 1.5 秒坐姿鎖定／首下動態校正）

規格本身標示「驗證後」。它會改動 `counter.js` 狀態機與第一下的邊界定義，直接威脅
「rep 邊界 ±2 幀、評估代碼完全相等」這條紅線；本週還有 5 位長者實測與 12/16 發表，
因此**不在此批實作**，列為 future work（需要先有實測錄影與壓力測試）。

### 驗證（Atlas 親自重跑，2026-12-13）

| 檢查 | 結果 |
| --- | --- |
| `node js/tests/core.test.js` | **25/25 PASS**（新增 tracking guard、lost-tracking summary、arm support neutral、quick mode settings） |
| `node js/tests/golden.test.js` | **10/10 PASS**（角度／rep 邊界／評估代碼與 Python 零分歧） |
| `python3 -m pytest -q`（課程線） | **28 passed**（未動） |
| `node --check`（app/draw/storage/settings/report/trackingGuard/session/sw） | 全部 OK |
| E2E 簡易模式 | 首頁只剩一顆按鈕；短按不開設定；**長按 3 秒**開設定（1.6 s 時進度環 0.53） |
| E2E 安全確認頁 | 開始 → 確認頁（pending `{mode:train, source:camera}`）→ 確認後才開相機 |
| E2E 相機被拒 | 顯示原因與「改看示範」；改跑示範時**沿用同一筆遙測**（`safety_confirmed` 保留、只記 1 筆 session） |
| E2E 訓練示範（30 s） | 7 下、2 正確、1 下扶手協助；標題與逐下標籤 `correct, correct, incomplete_stand, arm_support, low_lean, not_upright, fast_lowering` 與黃金劇本一致 |
| E2E 5xSTS 示範 | 5 下、14.2 s、`completed:true`、AWGS 12 秒切點文字正確 |
| E2E 追蹤中斷（注入 `abort`） | `trackingLost:true`、`score:null`、`completed:false`、摘要「這次看不到你，所以先不計分」、CDC 區塊改為中斷說明、歷史紀錄標記中斷 |
| E2E 遙測 | 最後一筆含 `timeToFirstRepS:4.3`、`tracking_lost_count:0`；CSV 欄位齊全 |
| E2E 深層連結 | `?quick=1&mode=5xSTS&target=5&strict_arm=1` 套用並持久化 |
| E2E 團體模式 | 結束後歷史筆數不變（6→6）、按鈕改「下一位」、摘要標註未寫入 |
| E2E `report.html` | 逐下時間軸「第 1–2 下：標準｜第 3 下：…｜第 4–5 下：標準」；治療師摘要文字正確；剪貼簿被封鎖時回退為頁面顯示 |
| Console | 首頁與報告頁皆**零 error／warning** |

### 本批修改／新增檔案

- 新增：`js/core/trackingGuard.js`、`js/app/settings.js`、`docs/screenshots/feat02-guidance.jpg`、
  `docs/screenshots/feat03-safety-gate.jpg`、`docs/screenshots/feat04-quick-home.jpg`、
  `docs/screenshots/feat06-report-reps.jpg`
- 修改：`js/config.js`（`tracking`／`training`／`quickMode` 區塊，全部標 `(est.)`）、`js/core/session.js`、
  `js/app/app.js`、`js/app/storage.js`、`js/app/draw.js`、`js/app/voice.js`、`js/app/report.js`、
  `index.html`、`report.html`、`css/app.css`、`js/tests/core.test.js`、`sw.js`（`v1.6` → `v1.8`，SHELL 加兩檔）、
  `README.md`

### 遺留風險 / 待辦

- **實機相機**未驗：E2E 環境無相機權限，`CLIPPED_*` 與低光源門檻是幾何比例推估，必須用實測錄影調
  `CONFIG.tracking`（已標 `(est.)`）。
- FEAT-05 延期（理由如上）；若要做，先補 stress test 與黃金向量重產。
- 週末實測（5 位長者）後應回頭檢查 `timeToFirstRepS` 分布與 `assisted_steps`，再決定簡易模式預設值。
- `mobile/docs/final-report-2026-12-12.md` 的測試數字與功能清單已同步更新，但章節編排仍以 12/12 版為底。

---

## 2026-12-13 · Batch 4（Hotfix：實機回報「沒有箭頭、也沒有提示我該做什麼」）

**觸發**：使用者實際操作後回報——動作進行中沒有箭頭，也沒有告訴他該做什麼。這不是顯示 bug，
是三個設計缺口疊在一起：

1. **回饋只在「一下做完之後」才出現**：`onAssessment` 由 `pipeline.update()` 在 rep 結束時呼叫，
   動作進行中畫面完全沒有指令（`assess.js` 是逐下規則，本來就看不到過程）。
2. **提示只寫在影片下方的面板**：手機上影片佔滿版面，`#exercise-message` 在摺線以下，
   長者坐在 2–3 公尺外根本看不到（截圖可證：影片區內只有骨架）。
3. **一鍵首頁會沿用「上次模式」**：在診所跑過一次 30 秒測驗後，長者按唯一那顆按鈕，
   實際跑的是測驗模式；而測驗模式**刻意關閉所有糾正與箭頭**（避免影響標準化表現）——
   於是「做了很多下，畫面什麼都沒說」。

### 修法

- **新增 `js/core/coach.js`（純核心、無 DOM）**：`LiveCoach` 依計次器狀態給「現在該做什麼」：
  `SIT/UNKNOWN` →「雙手抱胸，慢慢站起來」（髖部上箭頭）、`RISING` →「繼續站起來」，
  起身過程中最大前傾 < `rules.minForwardLean` →「身體往前傾，鼻子超過腳尖」（肩部前箭頭）、
  `STAND` → 軀幹仍前傾「挺胸，看前方」（後箭頭）否則「慢慢坐回椅子」（髖部下箭頭）、
  `LOWERING` →「慢慢坐下，控制速度」。`liveGraceS` 讓起身前 0.8 秒不誤報前傾；
  `risingMaxLean` 取**整段起身的最大值**（身體站直後瞬時前傾會掉到 5°，用瞬時值會誤報）。
  扶手只在 `strictArm` 時才講（與 `FEEDBACK_POLICY` 一致）。
- **`draw.js`**：新增 `drawCoach()`，把指令畫在**影片內**下緣（深色圓角帶＋左側琥珀色條＋大字），
  並讓 `drawFrame` 接受顯式 `cueArrow: [joint, dir]`（動作中的箭頭還沒有錯誤代碼）。
  優先序：逐下回饋 > 環境導引（看不到人）> 即時教練，任何時候畫面上只有一句指令。
- **`app.js`**：`updateLiveCoach()` 每幀更新，`liveDwellS` 0.45 秒防抖；`#exercise-message`
  在沒有鼓勵訊息時同步顯示同一句（語音與文字一致）；簡易首頁副標改為
  「今天做：訓練 · 會沿途提示動作」（測驗模式則明寫「測驗中不提示」）。
- **`settings.js`：`resumeMode()` 改為「設定的模式優先」**（預設 `train`），歷史只在舊版設定
  缺 `mode` 時當備援。理由：一鍵首頁是長者在家運動的入口，不該因為一次門診測驗就變成無提示測驗。
  治療師仍可用 `?quick=1&mode=5xSTS` 深層連結指定測驗。
- 門檻全部放 `js/config.js`：`feedback.liveCoach`、`liveDwellS` 0.45 `(est.)`、
  `liveGraceS` 0.8 `(est.)`；`MESSAGE_HOLD_S` 3.0 `(est.)` 在 `app.js`（鼓勵訊息保留時間）。
- `sw.js` `v1.8` → **`v1.9`**，SHELL 收錄 `js/core/coach.js`（42 條）；`APP_VERSION`／`index.html` 同步 `v1.9`。

**不動的東西**：`assess.js`／`counter.js`／`session.js` 零改動，即時教練只讀 `FrameFeatures`，
不寫入 session，所以逐下標籤、摘要與黃金向量完全不變（10/10 PASS）。

### 驗證（Atlas 親自重跑）

| 檢查 | 結果 |
| --- | --- |
| `node js/tests/core.test.js` | **26/26 PASS**（新增 `live coaching` 一組） |
| `node js/tests/golden.test.js` | **10/10 PASS**（角度 / 邊界 / 標籤不變） |
| `tests.html`（瀏覽器） | 26 passed / 0 failed |
| `python3 -m pytest -q` | 28 passed（課程線未動） |
| `node --check`（coach/app/draw/settings/core.test/sw） | 全部 OK |
| E2E 訓練示範逐幀取樣 | `coach_start → coach_rise → coach_upright → coach_seat → coach_lower → coach_start`（依動作順序） |
| E2E 測驗模式 | 20 次取樣 `liveCue` 全為 `null`（測驗中不提示，維持公平） |
| E2E 逐下回饋優先序 | 完成正確一下時 DOM 回饋「做得好！」蓋掉教練帶，2 秒後恢復 |
| E2E 簡易首頁 | 先寫入一筆 `mode:"test"` 歷史 → 副標仍為「今天做：訓練 · 會沿途提示動作」；`startQuick()` 的 `pendingStart.mode = "train"` |
| 截圖 | `docs/screenshots/feat07-live-coach-start.jpg`（坐姿：雙手抱胸＋上箭頭）、`feat07-live-coach.jpg`（站起時：挺胸＋後箭頭） |

### 本批修改／新增檔案（9 個）

- 新增：`js/core/coach.js`、`docs/screenshots/feat07-live-coach.jpg`、`docs/screenshots/feat07-live-coach-start.jpg`
- 修改：`js/config.js`（`feedback` 三項）、`js/app/draw.js`、`js/app/app.js`、`js/app/settings.js`、
  `js/tests/core.test.js`、`sw.js`、`index.html`、`README.md`

### 遺留風險 / 待辦

- 即時教練是**顯示層**新行為，尚未經長者實測：文字長度、`liveDwellS`、`liveGraceS` 需用實機錄影調整
  （已標 `(est.)`）。
- 教練只用「當前相位＋最大前傾＋手腕比例」，不看速度；坐下太快仍只在該下結束後判定。
- 手機實機上建議確認 12/16 現場版本號為 **v1.9**（SW 版本 `standwell-v1.9`）；若顯示舊版請重載兩次。

---

## 2026-12-13 · Batch 5（Hotfix：語音啟動校正 / 「開始校正」不用碰螢幕）

**觸發**：長者回報「自己一個人復健時，邊看相機畫面邊按「開始校正」不方便」。需一個不用伸手去碰手機就能啟動校正的入口。

### 修法

- **新增 `js/app/voice.js`：`VoiceCommander` 類**（裹 Web Speech API `SpeechRecognition`）：
  - 聆聽 zh-Hant 語音指令：`開始校正` / `開始訓練` / `開始運動` → 進入安全確認頁 → 開始校正；
  - `結束` / `停止` → 結束當下運動；
  - `幫助` → 說出可用指令。
  - 未授權麥克風或瀏覽器不支援時靜默降級（語音是強化，不是必要）。
  - 純核心邏輯不碰 DOM；`app.js` 負責把指令路由到既有的 `startSession` / `finishSession`，所以「椅子穩固」安全確認頁仍然出現，不會跳過安全檢查。
- **首頁新增麥克風按鈕**（`index.html`）：大目標、麥克風圖示、說明文字「說「開始校正」即可動手」。
  - 點一下開始聆聽，按鈕變紅並脈衝光環（聆聽中的狀態可見，不只靠顏色）；再點一次關閉。
  - 語音合成回饋：「請說：開始校正、結束，或幫助。」「語音已關閉。」
- **`app.js`**：`init()` 時建立 `VoiceCommander`（共用同一個 `Voice` 語音合成實例）；`bindEvents()` 綁定麥克風按鈕與 `onCommand` 路由；識別後自動停止聆聽並關閉光環，避免持續耗電。
- `sw.js` `v1.9` → **`v1.10`**，SHELL 收錄 `js/app/voice.js`（43 條）；`APP_VERSION` / `index.html` 同步 `v1.10`。

**不動的東西**：`assess.js` / `counter.js` / `session.js` / `rehab/*` / `main.py` / `evaluate.py` 零改動；黃金向量不受影響。

### 驗證（Atlas 親自重跑）

| 檢查 | 結果 |
| --- | --- |
| `node js/tests/core.test.js` | **27/27 PASS**（新增 `voice commands` 一組；Node 無 `SpeechRecognition` 時 `supported=false` 靜默降級） |
| `node js/tests/golden.test.js` | **10/10 PASS** |
| `tests.html`（瀏覽器） | 27 passed / 0 failed |
| `python3 -m pytest -q` | 28 passed |
| `node --check`（voice/app/tests/sw） | 全部 OK |
| E2E 語音啟動 | 點麥克風 → 光環脈衝；說「開始校正」→ `pendingStart = {mode:"train", source:"camera"}`，跳出安全確認頁；聆聽自動停止 |
| E2E 語音「結束」 | 認識到「結束」後 `finishSession("使用者語音結束")`，回到首頁 |
| E2E 語音「幫助」 | 語音合成朗讀可用指令 |
| 截圖 | `docs/screenshots/feat08-voice-safety-gate.jpg`（語音指令啟動後的安全確認頁） |

### 本批修改／新增檔案（5 個）

- 新增：`js/app/voice.js`（VoiceCommander，在 `Voice` 同一檔案中）、`docs/screenshots/feat08-voice-safety-gate.jpg`
- 修改：`js/app/app.js`、`index.html`、`css/app.css`、`sw.js`、`js/tests/core.test.js`、`README.md`、`docs/final-report-2026-12-12.md`

### 遺留風險 / 待辦

- Web Speech API 在部分瀏覽器會將音訊送到雲端辨識；App 本身**不儲存、不上傳音訊**。長者首次使用語音時瀏覽器會要求麥克風權限，若拒絕則語音按鈕仍可點但不會聆聽，回退為一般點擊操作。
- 語音辨識受環境雜音影響；建議在安靜空間使用，或改用畫面按鈕。
