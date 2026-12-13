# 長者坐站運動系統 — 期末成果報告

**Sit-to-Stand Coach: two implementations, one specification**

| 項目 | 內容 |
| --- | --- |
| 文件日期 | 2026-12-12 初版；**2026-12-13 增修**（FEAT-01/02/03/04/06/08、27 組核心測試、新增語音啟動、E2E 與截圖） |
| 課程 | 國立中正大學 電腦視覺 期末專題（亦為 USR 競賽作品） |
| 對應程式快照 | repo 於 2026-12-13 的狀態（Python 課程線 12/14 晚上凍結；PWA 產品線 `standwell-v1.10`） |
| 文件性質 | 交付用成果報告：說明做了什麼、怎麼驗證、能拿出什麼數字、還缺什麼 |
| 數字來源 | 全部由本文件作者於 2026-12-12／12-13 重新執行指令取得，或註明出自哪個檔案的既有紀錄；**沒有估算或補齊的數字** |

> 閱讀建議：第 0 節是五分鐘版；要驗證可信度看第 6 節；要知道還缺哪些實驗數字看第 7 節。

---

## 0. 五分鐘導讀

| 問題 | 答案 |
| --- | --- |
| 做了什麼 | 一個「椅子坐站」動作教練：相機 → 33 點姿態 → 關節角度 → 規則判斷 → 一句提示／綠色 ✓ → 計次與摘要。兩套實作：Python（課程交付）與手機 PWA（產品原型）。 |
| 已驗證什麼 | 28 個 Python 單元測試、27 組瀏覽器核心測試、10 組 Python↔JS 黃金向量交叉驗證，全部通過；兩套引擎逐幀最大差 5.0×10⁻⁷ 度、每一下邊界 0 幀差、錯誤標籤 0 處不一致。 |
| 還沒驗證什麼 | **沒有任何真人錄影或標準答案標註**（`data/videos/` 只有 `.gitkeep`），因此計次準確率、錯誤分類 precision/recall/F1、confusion matrix、每幀推論時間與 FPS 目前都算不出來。 |
| 定位 | 一般健康與運動形式回饋工具，不是醫療器材，不做診斷、治療或跌倒風險預測。 |
| 最大風險 | 12/14 程式凍結前若仍沒有標註影片，簡報的 Experimental Results 只能交「方法與待測說明」，不能交數字。 |
| 最有說服力的一件事 | 同一個 bug（分頁被瀏覽器節流時示範模式記錄成 0 下）是被真瀏覽器的端到端測試抓到、修掉、並用 4 組新測試釘住的——不是靠「測試全綠」自我安慰。 |

---

## 1. Abstract

### English abstract

This report documents a chair sit-to-stand coach for older adults, delivered as two implementations of one specification. The course line is a Python application (OpenCV plus MediaPipe Pose Landmarker, 33 landmarks) that segments repetitions with a calibrated finite-state machine, scores them against explicit joint-angle rules, shows one large cue at a time, and supports a CDC STEADI 30-second chair stand test. The product line is a dependency-free mobile PWA that reimplements the same assessment core in plain ES modules, runs pose estimation in the browser, works offline, and adds a five-times sit-to-stand test against the AWGS 2019 reference, a printable one-page summary, and JSON/CSV export. Verification is machine-checked: 28 Python unit tests, 25 browser-core test groups, and 10 golden-vector groups that replay identical synthetic landmarks through both engines, agreeing within 5.0×10⁻⁷ degrees per frame, exactly on repetition boundaries, and exactly on error labels. A real defect—demo sessions silently recording zero repetitions in throttled tabs—was found in end-to-end testing, diagnosed and fixed. No real-world validation data exists yet: the repository contains no recorded videos or ground-truth labels, so accuracy, classification and timing figures cannot be reported. The system is a general wellness tool, not a medical device.

### 繁體中文摘要

本報告記錄一套給長者使用的「椅子坐站」動作教練，並以「一份規格、兩套實作」的方式交付。課程線是 Python 程式（OpenCV 加 MediaPipe Pose Landmarker，33 個姿態點）：用個人校正的有限狀態機切出每一下，依明確的關節角度規則判斷對錯，一次只顯示一句大字提示，並支援 CDC STEADI 30 秒坐站測驗。產品線是零相依的手機 PWA：把同一套評估核心以純 ES modules 重寫，在瀏覽器內執行姿態估計，可離線使用，並加上五次坐站測驗（AWGS 2019 的 12 秒參考切點）、可列印的一頁式表現摘要，以及 JSON／CSV 匯出。

驗證不是用說的，而是用機器檢查：28 個 Python 單元測試、27 組瀏覽器核心測試、10 組黃金向量交叉驗證，把完全相同的合成姿態序列分別餵進兩套引擎，逐幀角度最大差 5.0×10⁻⁷ 度、每一下起訖邊界 0 幀差、錯誤標籤完全一致。端到端測試另外抓到一個真實缺陷：分頁被瀏覽器節流時，示範模式會無聲地記錄成 0 下；此問題已完成定位與修復，並以多組新測試釘住。目前**仍無任何真人錄影與標準答案標註**，因此計次準確率、錯誤分類與時間效能數字尚無法產出。本系統為一般健康工具，不是醫療器材。

---

## 2. 專案一句話與定位

> 一台有鏡頭的裝置，即時判斷長者做「椅子坐站」時動作對不對，用箭頭與一句短話提示怎麼改，做對時顯示綠色 ✓ 並計次。

- **目標使用者**：長者（操作極少）、家屬、物理治療師／居家復能單位。
- **示範動作**：椅子坐站（sit-to-stand），**側面視角、單人、全身入鏡**。
- **兩個標準化測量**：30 秒坐站（CDC STEADI）、5 次坐站（AWGS 2019，≥12 秒為研究常用切點）。
- **定位**：一般健康與運動形式回饋工具，提供自我紀錄，**不具診斷、治療、緩解、預防疾病或復健目的，也不取代醫師或物理治療師**。

### 明確的範圍外（Out of scope）

| 不做 | 原因 |
| --- | --- |
| 深蹲 | 需要另一組規則；「膝蓋內夾」還要正面視角，一台鏡頭顧不到 |
| 正面視角、多人、多動作同時 | 遮擋與身分區分會讓角度與計次失去意義 |
| 跌倒偵測、跌倒風險預測 | 屬醫療用途宣稱，需查驗登記與臨床證據 |
| 診斷、療效、復健處方 | 同上；v1 只做形式回饋與表現紀錄 |
| 雲端帳號、上傳影像、遠端監控 | 隱私風險與法規成本；v1 全程在裝置上執行 |
| 28 天月曆、課程處方、DTW 動作比對 | 時間不足，列 future work |

---

## 3. 兩條線的關係

### 3.1 兩套實作並排

| 面向 | Python 課程線 | 手機 PWA 產品線 |
| --- | --- | --- |
| 目的 | 課程交付物：可在教授筆電上 `python main.py` 現場執行、可算實驗數字 | 可展示的產品雛形：長者自己手上的裝置就能用 |
| 執行環境 | 筆電 + 網路攝影機（OpenCV 視窗） | 現代瀏覽器（Chrome／Edge／Safari），可安裝為 PWA |
| 姿態模型 | MediaPipe Tasks API `PoseLandmarker`（lite／full `.task`） | MediaPipe Tasks Vision 1.3.0（vendored JS + WASM，非 CDN） |
| 核心程式 | `rehab/*.py`（angles → counter → assess） | `mobile/js/core/*.js`（同名稱、同順序、同門檻） |
| 標準化測驗 | 30 秒坐站（`--mode test`） | 30 秒坐站 + 5 次坐站（5xSTS） |
| 紀錄輸出 | `outputs/` CSV、終端摘要 | localStorage 數值摘要、JSON／CSV 匯出、可列印摘要頁 |
| 測試 | `python3 -m pytest -q`：28 個 | Node／瀏覽器：27 組核心 + 10 組黃金向量 |
| 狀態 | **12/14 晚上凍結**（之後只修 bug） | v1.5，功能開發中 |

### 3.2 為什麼要有兩套

1. **課程要求的是 Python 現場執行**：教授要看到 `python main.py` 開視窗、校正、計次、給回饋，並用 `evaluate.py` 產生 Accuracy／Time 數字。這一條線不能用手機網頁取代。
2. **產品不能是一台筆電**：居家復能的場景裡，長者手上只有手機；筆電 + 腳架 + 網路攝影機不是可推廣的形態。PWA 不需要安裝、不需要 build step、離線可跑，是最快能拿到「真實裝置上的產品感」的路徑。
3. **兩者共用一份規格，不共用程式碼**：門檻值、狀態機、規則優先順序、校正公式完全一致；Python 是參考實作（reference implementation），JS 是移植（port）。之後若要正式上架，再把核心移植成 Dart／Flutter，PWA 永久保留為 replay／QA／demo 工具。

### 3.3 用什麼把兩套綁在一起

**黃金向量交叉驗證（golden vectors）**。同一個決定性合成姿態序列，先經過真正的 Python 引擎（`rehab.angles` → `rehab.counter` → `rehab.assess`）算出期望值並寫成 fixture，再把**位元相同**的 landmark 餵給 JS 核心比對：

```
synthetic.js 劇本 ──1:1 移植──▶ tools/export_golden_vectors.py
                                        │  (真實 Python 引擎，read-only import)
                                        ▼
                        fixtures/golden_demo30s.json, golden_edge.json
                                        │
                     ┌──────────────────┴──────────────────┐
                     ▼                                     ▼
        Python 期望值（存在 fixture 裡）        JS 核心重播（golden.test.js）
                     └──────────── 逐項比對 ─────────────┘
```

這件事的價值不只是「測試通過」，而是：**之後任何人調整門檻，只要兩邊沒同步，這個測試就會紅**。它同時是兩套實作之間唯一的耦合點——沒有共享程式碼，只有共享的可執行契約。

代價也要說清楚：改一個行為要改兩邊，還要重產 fixture（約 1.8 MB 的測試資產）。這是刻意選擇：兩套實作的漂移風險，比多一次同步的成本更貴。

---

## 4. 系統架構

### 4.1 Python 課程線

```
capture.Source ──BGR frame + timestamp──▶ pose.PoseEstimator
      (OpenCV, camera/video)                    (MediaPipe PoseLandmarker, 33 landmarks, VIDEO mode)
                                                        │ PoseFrame（像素座標 + visibility）
                                                        ▼
                                            angles.FeatureExtractor
                                    （visibility 閘門、取靠鏡頭一側、One Euro、像素座標 arccos）
                                                        │ FrameFeatures（膝角、髖角、軀幹前傾、手腕比、身高）
                                                        ▼
                                            counter.SitToStandCounter
                                    （SIT → RISING → STAND → LOWERING → SIT，遲滯 + 3 幀 debounce）
                                                        │ RepEvent（起訖、階段時間、極值）
                                                        ▼
                                              assess.assess()
                                    （arm_support → incomplete_stand → not_seated →
                                      not_upright → low_lean → fast_lowering，取第一個）
                                                        │ Assessment
                                        ┌───────────────┴───────────────┐
                                        ▼                               ▼
                              feedback.Overlay                    summary.Summary
                        （骨架、箭頭、✓、大字提示）            （次數、正確數、錯誤統計 + CSV）
```

`evaluate.py` 走同一條路徑的離線版本：第一遍只跑姿態估計並存下逐幀特徵，第二遍用整段影片校正後跑 counter + rules，確保「實驗數字」與「現場 demo」是同一段程式。

### 4.2 手機 PWA 產品線

```
platform/camera.js ──video frame──▶ platform/pose.js
   (getUserMedia)                    (MediaPipe Tasks Vision，唯一 import mediapipe 的模組)
                                            │ PoseFrame（純資料：frameIdx, t, width, height, points, visibility）
                                            ▼
                                     core/pipeline.js
                        ┌───────────────────┼───────────────────┐
                        ▼                   ▼                   ▼
                 core/features.js    core/counter.js      core/assess.js
                        └───────────────────┴───────────────────┘
                                            │ Assessment
                                            ▼
                                    app/app.js（畫面流程）
                    ┌───────────────┬───────┴────────┬──────────────┐
                    ▼               ▼                ▼              ▼
              app/draw.js    app/storage.js    app/report.js   app/voice.js
            （骨架/箭頭/✓）  （localStorage）  （列印摘要頁）  （zh-TW 語音，輔助）
```

### 4.3 模組邊界（可測試性的來源）

| 邊界 | 規則 | 好處 |
| --- | --- | --- |
| 姿態物件 | MediaPipe 物件**不得**流出 `pose.py` / `platform/pose.js` | 其他模組不需要相機或模型就能測 |
| 核心 | `js/core/*` 無 DOM、無 MediaPipe、無瀏覽器 API | 可在 Node 跑、可在 `tests.html` 重播、可移植到 Dart |
| 平台層 | 只有 `platform/*` 碰相機與 WASM | 換平台時只改這一層 |
| 應用層 | `app/app.js` 只管畫面流程與狀態 | 規則改動不會牽動 UI |
| 參數 | 門檻只放 `rehab/config.py`（Python）與 `js/config.js`（PWA） | 只有一處可調、可審核；沒有文獻依據的值標 `(est.)` |

### 4.4 門檻的單一出處與同步規則

- 兩份 config 的數值必須一致：`calibMargin=10°`、`debounceFrames=3`、`fullStandKnee=165°`、`fullStandHip=160°`、`minForwardLean=25°`、`maxLeanAtTop=15°`、`maxWristShoulderRatio=0.6`、`minLoweringS=0.8 s`、30 秒測驗 `durationS=30`、5xSTS `targetReps=5 / cutoffS=12.0 / safetyCapS=60 (est.)`。
- 計次門檻由校正決定：坐姿膝角 + 10°、站姿膝角 − 10°（Cobo et al. 2020），且兩條線間至少保留 25°。以 fixture 使用的校正值（坐 92°、站 172°）為例，門檻就是 102° / 162°——與重產 fixture 時印出的 `sit=102.0 stand=162.0` 一致。
- 沒有文獻依據的數字（例如 `seatGapRatio=0.05`、`maxWristShoulderRatio=0.6`、`safetyCapS=60`）在程式裡標 `(est.)`，只能靠錄影實測調整。
- 任何同步過的門檻改動，都必須重產 fixture 並重跑黃金向量測試，否則兩套引擎的契約就失效。

---

## 5. 已完成的功能

| 功能 | 線 | 使用者看到什麼 | 程式位置 |
| --- | --- | --- | --- |
| 訓練模式 | Python + PWA | 校正（坐 2 秒、站 2 秒）→ 每一下給箭頭／大字提示或綠色 ✓ → 計次 | `main.py`、`js/app/app.js` |
| 30 秒坐站（CDC STEADI） | Python + PWA | 3 秒倒數 → 30 秒計時 → 手臂支撐即停止並以 0 分計 → 時間到時已起身過半加計 1 下 → 可選年齡／性別對照 | `main.py --mode test`、`js/core/session.js` |
| 五次坐站（5xSTS） | PWA | 3 秒倒數 → 計時 → 第 5 次坐回自動結束 → AWGS 2019 ≥12 秒切點說明卡（一律加註「僅供自我了解，非診斷」）；手臂支撐＝未完成、不給成績；60 秒安全上限 | `js/core/session.js`、`js/config.js`（`fiveMode`） |
| 免相機示範（三套劇本） | PWA | 首頁「示範模式」＝訓練劇本 7 下；「30 秒示範」＝10 下乾淨動作跑滿計時；「五次坐站示範」＝5 下含倒數與切點卡 | `js/core/synthetic.js`（`DEMO_KEYS`／`TEST_KEYS`／`FIVE_KEYS`） |
| 表現摘要頁（列印／PDF） | PWA | 獨立頁面：最近 20 筆紀錄、跨場次錯誤統計、30 秒趨勢（只含完成的測驗）、品質標註；瀏覽器原生列印，**零上傳、零網路呼叫** | `report.html`、`js/app/report.js`、`css/report.css`（含 `@media print`） |
| JSON／CSV 匯出 | PWA | 設定頁「匯出 JSON」「匯出 CSV」並排；CSV 加 UTF-8 BOM 避免 Excel 中文亂碼；無紀錄時不產空檔 | `js/app/storage.js`、`js/app/app.js` |
| 長者簡易模式（單一按鈕） | PWA | 首頁只剩「開始運動」＋一句本週進度；模式沿用上次、校正 28 天內自動沿用；改設定要長按右上角 3 秒；可複製一鍵連結給家屬用 LINE 傳送 | `js/app/settings.js`、`js/app/app.js`、`index.html` |
| 椅子安全確認頁 | PWA | 開相機前先過一頁「先確認椅子」：椅子圖示（輪子打叉）＋單一按鈕＋語音，不穩就先換椅子 | `index.html`、`js/app/app.js` |
| 構圖方向導引 | PWA | 看不到人時給方向：下緣亮帶＋下箭頭（往後退）、側邊亮帶（往中間站）、太陽圖示（開燈）；同句語音 5 秒內不重複 | `js/core/trackingGuard.js`、`js/app/draw.js` |
| 追蹤中斷＝未計分 | PWA | 標準化測驗連續 2 秒看不到人即中止並標記「未計分」：不給 0 分、不做年齡／切點比較 | `js/core/trackingGuard.js`、`js/core/session.js` |
| 扶手中性化 | PWA | 訓練時手扶扶手不算紅字錯誤（可開嚴格處方），摘要寫「其中 N 下有扶手協助」；測驗一律嚴格 | `js/app/app.js`、`js/config.js`（`training`） |
| 匿名遙測＋研究員熱鍵 | PWA | 每場記錄開啟／選模式／確認椅子／第一下／結束的時間戳，據此算「到第一下的秒數」；版本號連點三下可跳過設定直接開始（記為 assisted step） | `js/app/app.js`、`js/app/storage.js` |
| 逐下時間軸與治療師摘要 | PWA | 報告頁新增「逐下動作標籤」（第 1–2 下：標準｜第 3 下：…）與「複製治療師摘要」純文字 | `js/app/report.js`、`report.html` |
| 一鍵刪除全部紀錄 | PWA | 設定頁紅色按鈕，清空 localStorage | `js/app/app.js`、`js/app/storage.js` |
| 離線 PWA | PWA | Service worker 預快取 43 條 app shell 路徑（含 MediaPipe JS／WASM 與 lite＋full 模型），共 46.1 MB（44.0 MiB）；版本 `standwell-v1.10`，activate 時清舊快取 | `sw.js` |
| 追蹤品質與 abstain | 兩線 | 有效幀比例 high／medium／low；品質低時明說「僅供參考」；遮擋超過 1 秒丟棄該下 | `js/core/session.js`、`rehab/counter.py` |
| 安全護欄 | 兩線 | 校正前檢查（全身入鏡、側面、光線、椅子穩固）、測驗中不給糾正提示、畫面固定免責聲明 | `index.html`、`js/app/app.js`、`rehab/feedback.py` |

補充兩點誠實說明：

- PWA 的**相機路徑已實作但未在真人身上驗證**；本報告的所有截圖都來自免相機示範模式（合成骨架）與瀏覽器測試頁。
- 5xSTS **只有 PWA 有**；Python 線目前沒有對應模式（提案文件已把它列為 future work，避免動到凍結中的課程程式）。
- 規格書的 FEAT-05（被動 1.5 秒坐姿鎖定／首下動態校正）**刻意延期**：它會改動計次狀態機與第一下邊界，
  直接威脅「rep 邊界 ±2 幀」的紅線，而本週仍有長者實測與發表；列為 future work。

---

## 6. 驗證與證據

### 6.1 測試環境（本報告所有數字的執行環境）

| 項目 | 版本 |
| --- | --- |
| 作業系統／晶片 | macOS 15.4.1（arm64，Apple Silicon） |
| Node | v26.4.0（執行 PWA 測試，無需 `npm install`） |
| Python | 3.13.9 |
| MediaPipe | 1.3.0 |
| OpenCV | 5.1.0（`opencv-contrib-python`） |
| NumPy | 2.4.4 |

> 小提醒：本機 NumPy 2.4.4、scikit-learn 1.8.0 與 `requirements.txt` 鎖定的 2.4.6／1.9.1 不完全相同；測試結果不受影響，但正式交付前建議依 `requirements.txt` 重裝一次。

### 6.2 單元測試（本次重跑的實際輸出）

| 測試入口 | 指令 | 結果 |
| --- | --- | --- |
| Python 課程線 | `python3 -m pytest -q` | **28 passed** |
| PWA 核心（Node） | `cd mobile && node js/tests/core.test.js` | **25/25 PASS**，exit code 0 |
| 黃金向量（Node） | `cd mobile && node js/tests/golden.test.js` | **10/10 PASS**，exit code 0 |
| 瀏覽器測試頁 | `http://127.0.0.1:8765/tests.html` | 18 passed / 0 failed（截圖 `06-tests-browser.jpg` 是 12/12 擷取當下；頁面即時執行，現在重跑會顯示 25 組） |

Python 28 個測試分布：`tests/test_angles.py` 7、`tests/test_assess.py` 13、`tests/test_counter.py` 8。全部使用合成資料（`tests/helpers.py` 產生假的膝角序列），**不需要鏡頭**。

PWA 25 組核心測試涵蓋：geometry、one euro、side picker、features/synthetic、calibration、counter hysteresis、訓練示範重播、30 秒示範重播、示範劇本凍結檢查（`demo scripts unchanged`）、rules/priority、session summary、5xSTS 五下重播、5xSTS 完成判定、5xSTS 手臂支撐中止、5xSTS AWGS 切點（11.9 s／12.0 s）、依模式判定完成、5 組 `TimelineFeeder`（60 Hz 節奏、1 fps 補幀、停滯上限與跳躍、節流下的訓練示範重播、節流下的 30 秒示範重播），以及 12/13 新增的 tracking guard、lost-tracking summary、arm support neutral、quick mode settings。

> 附帶的工程紀律：Batch 0 曾發現 `core.test.js` 在 Node 下 **exit 0 但什麼都沒跑**（檔案只 export、沒有頂層 runner）——過去的「綠燈」是假的。現在檔案尾端有 Node 入口 guard，逐組印 PASS/FAIL、失敗時非零結束碼。這正是本報告堅持「貼真實輸出」而不是貼「測試全綠」的原因。

### 6.3 黃金向量交叉驗證（Python ↔ JS）

**兩個劇本**（皆由腳本決定性產生，座標固定 6 位小數）：

| 劇本 | 幀數 | 長度 | 切出的下數 | 涵蓋情境 |
| --- | --- | --- | --- | --- |
| `golden_demo30s` | 901 | 30.0 s | 7 | 30 秒示範劇本：2 下正確、沒站直、手臂支撐、前傾不足、站不直、坐下太快 |
| `golden_edge` | 1,081 | 36.0 s | 7 | 中途放棄、rebound、1.3 s 長 dropout（丟該下）、0.3 s 短 dropout（存活）、坐姿中換邊、淺坐（seat-gap 規則） |

**容差與實測差異**（實測值由本文件作者重播 fixture 計算，1,982 幀、14 下）：

| 檢查項 | 容差 | 本次實測最大差 | 結果 |
| --- | --- | --- | --- |
| 逐幀膝角／髖角／軀幹前傾 | ±2.0° | **4.9988×10⁻⁷°** | 通過 |
| 逐幀手腕／肩比（arm_support 判據） | ±0.02 | 4.9973×10⁻⁷ | 通過 |
| 髖點高度 hipY | ±1 px | **0 px** | 通過 |
| 身高 bodyPx | ±1 px | 5.68×10⁻¹⁴ px | 通過 |
| 每一下起訖幀 | ±2 幀 | **0 幀**（逐幀完全一致） | 通過 |
| 錯誤代碼（順序敏感） | 完全相等 | **0 處不一致** | 通過 |

**決定性（determinism）**：把兩個 fixture 重新產生到 repo 外的暫存目錄，輸出與 commit 的檔案**位元相同**：

```
golden_demo30s.json  sha256 06d43d27b999380ca0ff30c2f3f7ed5e1fa52251daafd08cd712ba32c5b1496f
golden_edge.json     sha256 999f0e8b5aa47eab83853a55a486853151b40ed11b15ca0875f06bf5e87f455e
```

**為什麼可以宣稱「零功能分歧」而不是「差不多」**：腳本內建**邊界餘量審計**，要求每一個參與判斷的量都離它的規則門檻至少 1e-6，避免最後一個浮點位（np.linalg.norm 與 Math.hypot 的尾數差）翻轉比較結果。本次重產時印出的最小餘量為：demo30s 的 `seat_gap_vs_ratio=0.0150`、`lowering_s_vs_min=0.20`、`knee_vs_sit_threshold=0.2883°`；edge 的 `seat_gap_vs_ratio=0.0016`、`knee_vs_sit/stand=0.0204/0.0205°`；換邊分數餘量 0.2／2.6。全部遠大於浮點誤差。

**誠實的界線**：黃金向量證明的是「兩套實作對同一份輸入行為一致」，**不是**「兩套實作都正確」。輸入是合成骨架，不含攝影機雜訊、光線變化、遮擋與真實人體比例。真正的正確性只能靠第 7 節的真人影片實驗。

### 6.4 端到端（E2E）瀏覽器驗證：一個真實 bug 的完整敘事

這一段刻意保留「發現 → 定位 → 根因 → 修法 → 驗證」的全貌，因為它比一份乾淨的測試報告更有工程價值。

| 階段 | 內容 |
| --- | --- |
| 症狀 | 在**隱藏分頁**跑完 30 秒示範，session 被記成 `reps: 0`、錯誤統計全 0——但文件宣稱這個劇本有 7 下、5 種錯誤。使用者不會看到錯誤，只會看到一份「靜默的垃圾紀錄」。 |
| 初步定位 | 在頁面內用同一份建構重播：7 下標籤全對 → **核心無罪**，問題在「餵幀」這一層。加上 debug 探針後發現 `frameIdx` 每秒只 +1。 |
| 根因 | 瀏覽器把隱藏／被遮擋的分頁的 `requestAnimationFrame` 節流到約 1 fps。舊的 `loopSynthetic` 把「餵一幀」綁在螢幕刷新上，並用牆鐘時間定位劇情：相鄰兩幀的劇情時間可能差好幾秒，而計次器要求「連續 3 幀」才切換狀態——debounce 永遠湊不齊，於是一下都切不出來。影響範圍是所有「分頁切走／裝置忙碌」時的示範與自動化流程。 |
| 修法 | 新增純函式 `TimelineFeeder`（`js/core/synthetic.js`）：固定 30 Hz 步長、每個 tick 補齊所有缺幀、連續且不重複、單 tick 補幀上限 900 步（30 秒）、落後過多時直接跳到現在（丟棄而不是累積延遲）、舊時間戳不回捲。`app.js` 的 `loopSynthetic` 改寫為：先補幀、再判斷結束（否則整場只有一個 tick 的分頁會在餵幀前就被結束）；單 tick 補幀超過 4 幀時只畫最後一幀，避免 900 次繪製凍結畫面。 |
| 驗證 | 修復當下核心測試 14 → **18 組**（4 組 feeder），Node 18/18 PASS；之後同一天再補上 30 秒示範重播、示範劇本凍結檢查與第 5 組 feeder 測試，現為 **21/21 PASS**。E2E：隱藏分頁跑 30 秒示範 → **7 下**，錯誤統計與黃金劇本完全一致（2 正確 + incomplete_stand + arm_support + low_lean + not_upright + fast_lowering×3）。 |
| 5xSTS E2E | 5 下、`timeS = 14.17 s`（釘在第 5 次坐回的瞬間）、`lowPerformance = true`、自動結束；摘要畫面顯示 14.2 秒（見截圖 `03-5xsts-summary.jpg`）。 |
| 摘要頁 E2E | `report.html` 讀到 2 筆紀錄、跨場次錯誤統計正確、console 零錯誤。 |

教訓：單元測試全綠不代表產品會動。這個 bug 只有在「真瀏覽器 + 真節流」下才會出現，而它被一次便宜的手動 E2E 抓到——所以第 9 節的示範腳本也把「切走分頁再回來」列為驗收動作之一。

### 6.4b 2026-12-13 新功能的瀏覽器 E2E

| 檢查 | 實際觀察 |
| --- | --- |
| 簡易模式首頁 | `?quick=1` 載入後只剩「開始運動」一顆大按鈕＋「這週已運動 6 次，好的開始。」；主選單與「設定與隱私」皆隱藏 |
| 長按解鎖 | 短按（0.4 s）不離開首頁；按住 3 s 後進入設定頁；1.6 s 時進度環值 0.53 |
| 安全確認頁 | 按「開始運動」→ 先出確認頁（pending `{mode:"train", source:"camera"}`），確認後才開相機；確認時間寫入遙測 |
| 相機被拒的降級 | 瀏覽器拒絕權限 → 顯示原因與「改看示範」；按下後保留原模式改跑合成劇本（不會偷偷變成訓練） |
| 訓練示範摘要 | 7 下、2 下正確；標題「今日完成 7 下運動（其中 1 下有扶手協助）」；逐下標籤與黃金劇本完全一致 |
| 5xSTS 示範 | 5 下、**14.2 秒**、`completed:true`、AWGS 12 秒切點文字正確 |
| 追蹤中斷 | 注入 `abort`（lostS ≥ 2 s）→ 立即結束、`score:null`、`completed:false`、摘要「這次看不到你，所以先不計分」、CDC／AWGS 區塊改為中斷說明、歷史紀錄標記「追蹤中斷，未計分」 |
| 遙測落地 | localStorage 最後一筆含 `timeToFirstRepS:4.3`、`tracking_lost_count:0`、`assisted_steps:[]`；CSV 18 欄齊全 |
| 深層連結 | `?quick=1&mode=5xSTS&target=5&strict_arm=1` 套用並持久化到 `standwell.settings.v1`；非法 `mode`／超範圍 `target` 被丟棄 |
| 團體模式 | 結束後歷史筆數不變（6 → 6）、按鈕改「下一位（清空並重新開始）」、摘要標註「團體模式（未寫入歷史）」 |
| 報告頁 | 「逐下動作標籤」顯示「第 1–2 下：標準｜第 3 下：身體往前傾，鼻子超過腳尖｜第 4–5 下：標準」；治療師摘要文字正確；剪貼簿被瀏覽器封鎖時自動改為頁面顯示 |
| Console | 首頁與報告頁均為 **0 error / 0 warning** |

兩個小結論：(1) 這批驗證同時抓到「重試示範會把遙測歸零」的接線 bug（已修：同一次嘗試沿用同一筆遙測）；
(2) 報告頁的剪貼簿失敗路徑不是紙上設計——headless 瀏覽器真的封鎖了它，回退畫面正常，才留下這條紀錄。

### 6.5 截圖清單

檔案位於 `mobile/docs/screenshots/`。

| 檔案 | 內容 | 對應章節 |
| --- | --- | --- |
| `01-home.png` | 首頁：開始訓練（8 下）／30 秒測驗／五次坐站／示範模式／五次坐站示範，下方「上次紀錄」與安全提醒 | §5、§9 |
| `02-5xsts-countdown.jpg` | 五次坐站示範：3 秒倒數（畫面顯示 2）、合成骨架疊圖、HUD 0 下 | §5、§6.4 |
| `03-5xsts-summary.jpg` | 五次坐站結果：5 下、4 下正確、**14.2 秒**、追蹤品質良好、AWGS 2019 ≥12 秒切點卡、錯誤統計 1 次前傾不足 | §5、§6.4 |
| `04-settings.jpg` | 設定與隱私：選填年齡／性別、語音、姿態模型、資料卡（匯出 JSON／匯出 CSV／刪除全部紀錄／表現摘要（列印／PDF））、非醫療器材聲明 | §5、§9 |
| `06-tests-browser.jpg` | 瀏覽器測試頁：**18 passed / 0 failed**（截圖時 18 組；之後新增 3 組，現為 21 組），逐組列出測組與耗時 | §6.2 |
| `feat06-report-reps.jpg` | 表現摘要頁的「逐下動作標籤」卡與「複製治療師摘要」按鈕（12/13 新增） | §5、§6.4b |
| `05-report-printable.jpg` | 列印預覽（瀏覽器原生列印對話框）仍需實機擷取；頁面排版已由 `feat06-report-reps.jpg` 佐證 | §5 |
| `07-30s-test-summary.jpg` | 30 秒測驗完成後的摘要（分數、CDC 對照卡、錯誤統計） | §5、§6.4 |
| `feat04-quick-home.jpg` | 長者簡易模式首頁：單一「開始運動」按鈕、每週敘述、上次紀錄、安全提醒（12/13 新增） | §5、§6.4b |
| `feat03-safety-gate.jpg` | 「先確認椅子」全螢幕確認頁（輪子打叉圖示、單一按鈕、先不要開始）（12/13 新增） | §5、§6.4b |
| `feat02-guidance.jpg` | 構圖導引：畫面下緣亮帶＋向下箭頭＋「請往後退一步」（12/13 新增） | §5、§6.4b |

> 截圖 01 尚未包含「30 秒示範」按鈕，該入口是在截圖之後才加上的（對應待補的 `07`）。所有畫面文字為 zh-Hant；12/16 的英文發表由講者口述英文，不依賴 UI 翻譯。

---

## 7. 與課程要求的對應

課程要求的 Experimental Results 要四個東西：Accuracy、Time、Sample Results，加上明確的硬體與模型註記。下表逐項說明「程式是否已實作」「現在能不能產出數字」。

| # | 要求的指標 | 實作位置 | 現在能產出？ | 產出方式 |
| --- | --- | --- | --- | --- |
| 1 | 計次準確率 `1 − abs(系統次數 − 標註次數) / 標註次數` | `evaluate.py` → `counting.count_accuracy` | ❌ 缺影片與標註 | `python evaluate.py --videos data/videos --labels data/labels` |
| 2 | 計次 MAE | `counting.count_mae` | ❌ 同上 | 同上 |
| 3 | 完全正確的影片比例 | `counting.exact_count_accuracy` | ❌ 同上 | 同上 |
| 4 | 錯誤分類 accuracy、各類 precision／recall／F1 | `classification.report`（sklearn `classification_report`） | ❌ 同上 | 同上 |
| 5 | Confusion matrix | `outputs/eval/confusion_matrix.png` | ❌ 同上 | 同上 |
| 6 | 每幀 pose／後處理 ms（mean、median、p95，跳過前 10 幀暖機） | `timing_ms.pose` / `timing_ms.post` | ❌ 需要至少一支影片 | 同上（可加 `--model lite` 對照） |
| 7 | 整體 FPS | `fps_from_mean_total` | ❌ 同上 | 同上 |
| 8 | Sample Results（正確與每種錯誤各一張） | Python：`main.py --record`；PWA：示範模式截圖 | ⚠️ 部分：PWA 的 UI 截圖齊備，但骨架是合成的；Python 疊圖截圖需鏡頭 | `python main.py --record outputs/demo.mp4` |
| 9 | 硬體與模型註記 | `metrics.hardware`、`metrics.model` | ✅ 自動寫入 `metrics.json` | 同上 |

### 7.1 為什麼現在算不出來（可查證）

| 檢查 | 指令 | 實際結果 |
| --- | --- | --- |
| 有沒有測試影片 | `ls data/videos` | 只有 `.gitkeep`，**零支影片** |
| 有沒有標註 | `ls data/labels` | 目錄不存在 |
| 有沒有跑過評估 | `ls outputs` | 空目錄 |

也就是說：`evaluate.py` 會直接以 `No videos in data/videos` 結束。任何此刻寫在簡報上的 Accuracy／FPS 數字都會是編造的，本報告拒絕提供。

### 7.2 要補什麼才能有數字（錄影與標註協定）

錄影（`data/README.md`）：

- 側面、距離 2–3 公尺、約髖部高度、全身（頭到腳）入鏡、光線充足、畫面只有一個人。
- 橫向 1280×720、30 fps；椅子穩固、無輪子、無扶手，座高約 43–45 cm。
- 每支影片**坐姿開始、坐姿結束**，雙手抱胸；開頭靜坐約 2 秒、中間靜站約 2 秒（供校正）。
- 每位受試者分開錄：`correct` 10 下、六種錯誤各 5 下、`mixed` 10 下；另錄 2–3 支不同光線／衣著／距離的影片測穩定度。錄影時椅子旁必須有人陪同。

標註（`scripts/label_tool.py`）：

- 一下的定義：**開始離座**到**臀部回到椅面**。
- 標籤只能是 `correct`、`arm_support`、`incomplete_stand`、`not_seated`、`not_upright`、`low_lean`、`fast_lowering`；一下有多個錯誤時取優先順序第一個（與 App 相同）。
- 標「實際做了什麼」，不是「這段影片原本想演什麼」。
- 格式 `data/labels/<video>.csv`：`rep_id,start_frame,end_frame,label`；標註 CSV 要 commit，影片不進 git。

配對與計分：系統切出的一下與標註的一下以**時間 IoU ≥ 0.5** 配對；沒配到的分別記為多計（extra）與漏計（missed）；時間量測跳過前 10 幀暖機、關閉顯示。

### 7.3 這份報告能對「Experimental Results」頁說什麼

在沒有真人資料的前提下，簡報可以誠實地主張三件事，而且全部可重跑：

1. **邏輯正確性**：21 組核心 + 10 組黃金向量 + 28 個 Python 測試，含六種錯誤的優先順序、計次遲滯、dropout 丟下、5xSTS 切點邊界（11.9 s／12.0 s）。
2. **兩套實作一致性**：逐幀 5.0×10⁻⁷ 度、邊界 0 幀差、標籤 0 差異（第 6.3 節）。
3. **可產生數字的管線已就緒**：`evaluate.py` 的指標、confusion matrix、時間統計全部實作完成，缺的只是資料。

---

## 8. 限制

| 限制 | 具體影響 | 目前處置 |
| --- | --- | --- |
| **沒有真人資料** | 所有準確率／時間數字缺席；無法回答「在長者身上準不準」 | 明說，不補數字；把錄影標註列為第一優先待辦 |
| 測試者多為年輕組員、樣本小 | 動作模式、體型、速度與長者不同，外部效度低 | 簡報如實揭露；未來收 10–15 位長者做可用性測試 |
| 單一 2D 視角 | 遮擋（遠側肢體、手臂交叉）與旋轉會讓角度失真；z 不可用 | 只取靠鏡頭一側、visibility 閘門、無效幀不改狀態 |
| 2D 姿態不是量角器 | 文獻報告 STS 膝角 MAE 約 5–8°、ICC 約 0.63，約 23% 觀測未過品質門檻 | 門檻用個人校正放寬；不做角度級別的判定宣稱 |
| 沒有動作捕捉標準答案 | 連「正確動作」的參考軌跡都沒有，無法算角度誤差的真值 | 只用人工標註的類別與計次當 ground truth |
| 沒有臨床驗證 | 無法聲稱與治療師判斷一致、無法聲稱改善功能 | 定位為一般健康工具；concurrent validity 列 next step |
| 沒有 IRB | 不能對長者收案、不能發表人體研究結果 | 收案前先送 IRB；衰弱／失能長者屬易受傷害族群 |
| 沒有 TFDA 屬性查詢／SaMD 評估 | 一旦出現醫療用途宣稱即可能落入醫材管理 | 只使用「運動形式回饋／表現紀錄」措辭 |
| 示範劇本是合成骨架 | 只能證明流程與邏輯，不能當成模型準確度證據 | 所有截圖與文件都標明來源 |
| PWA 相機路徑未經真人驗證 | 真實光線／衣著／遮擋下的失敗模式未知 | 列為下一步；目前 demo 以無相機路徑為主 |
| iOS PWA 限制未實測 | 背景執行、相機權限、儲存配額可能不同 | 文件列為已知限制 |
| 列印版式只用桌面瀏覽器看過 | A4 列印對話框的實際輸出未在印表機上驗證 | 交付前用實機列印一次 |

---

## 9. 示範腳本（12/16 全英文發表用）

### 9.1 上場前 30 分鐘（Pre-flight）

| 檢查 | 做法 | 失敗時的備案 |
| --- | --- | --- |
| 椅子 | 穩固、無輪子、無扶手、座高 43–45 cm，側面朝鏡頭 | 換場地椅子；必要時改跑影片 |
| 站位 | 距鏡頭 2–3 公尺，地上貼膠帶記位置，全身入鏡 | 後退或降低鏡頭角度 |
| 相機權限 | 先開一次 `python main.py` 確認視窗與骨架 | 換鏡頭編號（`--source 1`）或改用影片 |
| PWA 離線 | 先在**有網路**時開一次 `index.html` 與 `report.html`，讓 service worker 預快取完成（46.1 MB） | 無網路也能跑；若快取沒完成，改用 Python 線 |
| 投影 | 鏡像／延伸模式先測，字級與比例確認 | 用簡報內嵌截圖代替 |
| 備援素材 | demo 影片檔（`outputs/demo.mp4`）、截圖（`mobile/docs/screenshots/`）、`metrics.json`（如有） | 直接播影片 |

### 9.2 現場流程（約 8 分鐘）

| # | 動作 | 英文口述（逐字稿） |
| --- | --- | --- |
| 1 | 開終端機，秀 repo 結構 | "Two implementations, one specification. Python is our course deliverable and the reference engine; the PWA is the product artifact." |
| 2 | `python main.py`（訓練模式） | "One laptop, one webcam, one exercise: chair sit-to-stand, side view." |
| 3 | 坐下、雙手抱胸，等校正 | "First the app learns this person: two seconds seated, two seconds standing. The counting thresholds come from this calibration, plus and minus ten degrees." |
| 4 | 站直、停 2 秒 | "That is the standing reference. Everything after this is compared to the person's own range, not to a population average." |
| 5 | 做 3 下正確動作 | "Green check, count goes up, one short cue at a time. We never show two instructions at once." |
| 6 | 各演一次錯誤：沒站直、前傾不足、用手撐、坐下太快 | "Each mistake has its own arrow and one sentence: stand up tall, nose over toes, hands on shoulders, control the lowering." |
| 7 | 按 `q`，看摘要 | "Session summary: total reps, correct reps, and how many times each mistake happened." |
| 8 | `python main.py --mode test --age 72 --sex f` | "This is the CDC STEADI 30-second chair stand. Arm support stops the test and scores zero; if you are more than halfway up when time expires, that rep counts." |
| 9 | 開 PWA 首頁（本機伺服器或已安裝的 App） | "Same rules, now on a phone. No install, no account, no upload." |
| 10 | 點「五次坐站示範」 | "Five sit-to-stands, timed. The timer starts after the countdown and stops the moment the fifth rep returns to the seat." |
| 11 | 看摘要的 AWGS 卡 | "The twelve-second line is a published research reference for low physical performance, shown for self-awareness only. It is not a diagnosis." |
| 12 | 點「表現摘要（列印／PDF）」 | "A one-page summary a therapist can read at the next visit: recent sessions, error counts, tracking quality. Printed locally; nothing leaves the device." |
| 13 | 設定頁示範匯出 JSON／CSV | "The data is yours: export it, or delete everything with one button." |
| 14 | 開 `tests.html` | "Twenty-one core test groups, and ten cross-checks against the Python engine. Same landmarks in, same rep boundaries and same labels out." |
| 15 | 切走分頁 10 秒再回來，確認示範沒有壞 | "We test the boring failure modes too: this used to record zero reps when the tab was throttled. Now the timeline catches up." |

### 9.3 失敗時的三層備案

| 情況 | 立刻做什麼 | 英文台詞 |
| --- | --- | --- |
| 鏡頭被拒／壞掉 | 改跑 `python main.py --source data/videos/demo.mp4` | "The venue camera is not cooperating, so here is the same pipeline on a recorded clip." |
| 筆電太重跑不動 | `--model lite` 或降到 640×480，並說明取捨 | "We switch to the lite model; the trade-off is documented in our results." |
| 場地沒有網路 | PWA 已預快取，直接用；不要重新整理到未快取的路徑 | "Everything runs locally. Airplane mode makes no difference." |
| 全部掛掉 | 播 demo 影片 + 截圖 | "Here is the recorded run, step by step." |

---

## 10. 後續路線

| 優先 | 項目 | 工時 | 為什麼現在做（或不做） | 來源 |
| --- | --- | --- | --- | --- |
| 1 | 錄影 + 標註 + 跑 `evaluate.py`，補齊 Accuracy／Time | M（2–3 天，含標註） | 這是課程 Experimental Results 唯一的缺口；沒有它，前面所有驗證都只證明「邏輯對」 | `project-plan.md` §6 |
| 2 | 收 10–15 位長者做可用性測試（完成率、需協助次數、校正成功率、主觀負擔） | L（2–3 週） | 目前所有測試者都是年輕組員 | `mobile/README.md` 下一步 2 |
| 3 | 與 2–3 位物理治療師做 concurrent validity（自動計次 vs 人工計次、錯誤分類一致度） | L | 這是「能不能說有效」的分水嶺，也是 B2B2C 故事的證據 | 下一步 3 |
| 4 | Python 線補 5xSTS 模式（與 PWA 對齊，並納入黃金向量） | M | 兩條線目前功能不對稱；但會動到凍結程式，須等 12/14 後評估 | 提案 P2（Python 端列 future work） |
| 5 | 英文 cue 層（`CUES_EN` 切換，S 級） | S（2.5–4 h） | 12/16 全英文發表的最直接加分項；大字提示會變英文 | 提案 P6 第 1 級 |
| 6 | 即時膝角曲線 + 門檻帶（可解釋性 overlay） | S（2–4 h） | 讓評審「看得見為什麼這一下有算」；不改變任何宣稱 | 提案 P5 |
| 7 | LINE 分享與回診趨勢 | M | 摘要頁已完成，分享仍是純文字；趨勢圖已有基礎 | 下一步 5 |
| 8 | 單次回放時間軸（FSM 可解釋 showpiece） | M | 錦上添花，時間不足時第一個砍 | 提案 P7 |
| 9 | 中低階 Android 裝置的 FPS／延遲／發熱量測 | M | 目前完全沒有資料；影響「一般手機能不能用」 | `decisions-and-agent-reports.md` §5 |
| 10 | Flutter + MediaPipe Tasks 生產版（核心移植成 Dart，用 golden vectors 對照） | L | PWA 是原型；上架與 iOS 體驗需要原生封裝 | 決策文件 §2 Forge |
| 11 | FEAT-05：被動 1.5 秒坐姿鎖定／首下動態校正（規格書 P2，標示「驗證後」） | M（需先補壓力測試） | 會改動計次狀態機與第一下邊界，直接威脅「rep 邊界 ±2 幀」紅線；本週有長者實測與發表，**刻意延期** | `code_artifact.md` FEAT-05 |
| 12 | TFDA 屬性管理查詢 → SaMD 路徑評估（約 90 天） | L | **在任何醫療用途宣稱之前**必須先做；目前 v1 不做這類宣稱 | `privacy-and-claims.md` §2 |

---

## 11. 附錄

### 11.1 指令速查

```bash
# 1) Python 課程線
pip install -r requirements.txt            # Intel Mac 用 requirements-intel-mac.txt
python3 -m pytest -q                       # 28 passed
python main.py                             # 鏡頭 0，訓練模式（先校正：坐 2 秒、站 2 秒）
python main.py --mode test --age 72 --sex f # CDC 30 秒坐站
python main.py --source data/videos/x.mp4 --no-display   # 無視窗跑影片
python main.py --record outputs/demo.mp4   # 錄下帶疊圖的畫面（demo 影片素材）

# 2) 實驗數字（需要 data/videos 與 data/labels）
python evaluate.py --videos data/videos --labels data/labels --model full
python evaluate.py --videos data/videos --labels data/labels --model lite   # 速度對照
python scripts/label_tool.py data/videos/x.mp4                              # 標註工具
# 產出：outputs/eval/metrics.json、confusion_matrix.png、per_video.csv、predictions/*.csv

# 3) PWA
cd mobile
python3 -m http.server 8765 --bind 127.0.0.1   # Windows: py -m http.server 8765 --bind 127.0.0.1
# http://127.0.0.1:8765/index.html           App
# http://127.0.0.1:8765/tests.html           核心測試（即時執行）
# http://127.0.0.1:8765/report.html          表現摘要（列印／PDF）

# 4) PWA 測試（不需 npm install）
node js/tests/core.test.js                 # 21/21 PASS
node js/tests/golden.test.js               # 10/10 PASS
npm test                                   # 兩者都跑

# 5) 重產黃金向量（只有同步改過兩邊門檻才需要）
python3 mobile/tools/export_golden_vectors.py
node mobile/js/tests/golden.test.js
```

### 11.2 檔案地圖

| 路徑 | 職責 |
| --- | --- |
| `main.py` | 課程線入口：校正、模式切換、錄影、鍵盤、摘要 |
| `rehab/config.py` | **Python 線所有門檻的唯一出處** |
| `rehab/capture.py` | 鏡頭／影片讀取、時間戳（Windows 用 `CAP_DSHOW`） |
| `rehab/pose.py` | 唯一 import mediapipe 的模組（Tasks API `PoseLandmarker`） |
| `rehab/angles.py` | 關節角度、軀幹前傾、One Euro 平滑、每幀特徵 |
| `rehab/counter.py` | 有限狀態機 + 遲滯 + debounce |
| `rehab/calibration.py` | 個人校正（坐／站膝角、座位高度） |
| `rehab/assess.py` | 規則優先順序、錯誤代碼、提示、箭頭方向 |
| `rehab/feedback.py`、`rehab/summary.py` | 疊圖與摘要、CSV |
| `evaluate.py` | 計次準確率、MAE、分類指標、confusion matrix、時間統計 |
| `scripts/label_tool.py` | 逐幀標註工具 |
| `tests/` | 28 個合成資料測試 |
| `data/README.md` | 錄影與標註協定（**目前尚無影片**） |
| `mobile/index.html` | 首頁／運動／摘要／設定四個畫面 |
| `mobile/js/config.js` | **PWA 所有門檻的唯一出處**（與 `rehab/config.py` 對齊） |
| `mobile/js/core/` | 純評估核心（11 檔，無 DOM、無 MediaPipe） |
| `mobile/js/platform/` | 相機與 MediaPipe 包裝（唯一碰瀏覽器 API 的地方） |
| `mobile/js/app/` | 畫面流程、繪圖、儲存、語音、摘要頁渲染 |
| `mobile/js/tests/` | 21 組核心測試、10 組黃金向量、fixtures |
| `mobile/tools/export_golden_vectors.py` | 產生並稽核黃金向量 fixture |
| `mobile/sw.js` | 離線預快取（41 條路徑、v1.8） |
| `mobile/report.html` | 可列印的一頁式表現摘要（唯讀 localStorage） |
| `mobile/docs/` | 變更日誌、決策紀錄、隱私與宣稱、功能提案、本報告、截圖 |

### 11.3 各角色／Agent 的交付內容

| 角色 | 交付 | 可查證的證據 |
| --- | --- | --- |
| Scout（市場與功能研究） | 定位、B2B2C 假設、功能提案與裁剪順序 | `mobile/docs/feature-proposals-2026-12-12.md` |
| Hippocrates（臨床證據） | 30 秒／5xSTS 的文獻依據、2D 姿態誤差範圍、品質門檻建議 | `mobile/docs/decisions-and-agent-reports.md` §2 |
| Sentinel（法規與隱私） | 宣稱矩陣、PDPA／IRB／TFDA 邊界、Go/No-Go 清單 | `mobile/docs/privacy-and-claims.md` |
| Atlas（Manager） | 決策、接線、驗收、E2E 抓 bug、變更日誌、截圖 | `decisions-and-agent-reports.md`、`changelog.md`、`screenshots/` |
| Forge（技術架構） | PWA 架構、核心純化、離線策略 | `mobile/README.md`、`sw.js` |
| Forge-A | 黃金向量產生器與對照測試 | `tools/export_golden_vectors.py`、`js/tests/golden.test.js`、fixtures |
| Forge-B | 5xSTS 模式（核心、UI、示範劇本、切點卡） | `js/core/session.js`、`js/config.js`、`core.test.js` 4 組新測試 |
| Forge-C | 表現摘要頁（`report.html`、`report.js`、print CSS） | `mobile/report.html`、`css/report.css` |
| Forge-B2 | `TimelineFeeder` 與 `loopSynthetic` 重寫（節流 bug 修復） | `js/core/synthetic.js`、`js/app/app.js`、4 組 feeder 測試 |
| A（架構與整合） | `main.py`、`capture.py`、`config.py`、README、現場 demo | 本報告 §4、§9 |
| B（姿態估計） | `pose.py`、`landmarks.py`、`angles.py`、效能量測 | 本報告 §4.1 |
| C（動作分析） | `counter.py`、`calibration.py`、`assess.py`、門檻調校 | 本報告 §4.4、§6.2 |
| D（介面與回饋） | `feedback.py`、`summary.py`、demo 影片 | 本報告 §5、§9 |
| E（實驗與資料） | 錄影規劃、標註、`evaluate.py`、confusion matrix、時間表 | 本報告 §7 |

> 註：Agent 名稱（Atlas／Forge／Scout／Hippocrates／Sentinel）為本專案 AI 協作流程的角色代號；課程分工的 A–E 為組員角色。兩者不是一對一對應。

### 11.4 本報告的自我檢查

- 每一個數字都可回溯到：一條指令的輸出（§6.2、§6.3）、一個檔案的既有紀錄（§6.4 的 E2E 數字出自 `changelog.md`，已標明）、或一張截圖。
- 沒有把「測試通過」寫成「準確率」。合成資料只證明邏輯與一致性，不證明人體上的正確性。
- 沒有使用醫療宣稱字眼；所有 UI 文字與文件一致採「運動形式回饋／表現紀錄」。
- 已知未完成項（真人資料、IRB、TFDA、iOS 實測、實機列印）全部列在 §7 與 §8，沒有隱藏。
