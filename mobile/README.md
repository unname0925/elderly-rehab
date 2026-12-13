# 坐站好 · Sit-to-Stand Coach (mobile PWA)

手機版的坐站運動教練。用一支手機的相機即時計次、給一句動作提示，並記錄 30 秒坐站與 5 次坐站表現。
這是 **一般健康與運動形式回饋**，不是醫療器材，不做診斷、療效或跌倒風險預測。

- 目標使用者：長者（操作極少）、家屬、物理治療師／居家復能單位
- 第一個動作：椅子坐站（側面視角）
- 動作進行中就有指令：畫面下方一句「現在該做什麼」＋身上一支箭頭（不是等做完才講）
- 語音啟動（無障礙）：首頁點麥克風，說「開始校正」即可進入安全確認與校正，不用伸手碰螢幕
- 標準化測量：30 秒坐站（CDC STEADI）、5 次坐站（AWGS 2019，≥12 秒切點）
- 可列印的「表現摘要」頁：給治療師／家屬的一頁式紀錄（`report.html`，零上傳）
- 第一個市場假設：台灣自費物理治療所／居家復能（B2B2C）

## 快速開始

需求：任何支援 ES modules、`getUserMedia`、WebAssembly 的現代瀏覽器（Chrome / Edge / Safari）。

```powershell
# 在 mobile/ 目錄
py -m http.server 8765 --bind 127.0.0.1
# 開啟 http://127.0.0.1:8765/index.html
```

> 相機需要 **HTTPS 或 localhost**。用 `http://127.0.0.1:8765` 可以；用區網 IP 給手機測試時，
> 需要 HTTPS（例如反向代理或 tunnel），否則瀏覽器會拒絕開啟相機。

### 不需要相機的驗證

- `http://127.0.0.1:8765/tests.html`：核心邏輯測試（幾何、平滑、計次、規則、校正、完整示範 replay）。
- App 首頁的 **示範模式**：用 30 秒合成動作跑完 7 下，含正確動作與五種錯誤提示，最後進摘要。
- **五次坐站示範**：5 下合成動作（含一個 low_lean 錯誤標記），走完倒數→計時→自動結束→切點說明。
- `http://127.0.0.1:8765/report.html`：表現摘要頁（列印／存 PDF），讀同一份本機紀錄。
- 相機失敗時，畫面會出現「重試相機／使用示範模式」。

## 目錄

```text
mobile/
  index.html                  UI 與四個畫面（首頁／運動／摘要／設定）
  tests.html                  瀏覽器測試頁
  manifest.webmanifest        PWA manifest
  sw.js                       app shell 快取（只處理同源 GET）
  report.html                 表現摘要頁（列印／存 PDF，可獨立開啟）
  package.json                無相依套件；npm test = 核心測試＋黃金向量測試
  css/app.css                 長者友善大字、高對比、響應式版面
  css/report.css              表現摘要頁樣式（含 @media print）
  js/
    config.js                 所有門檻與參數（唯一出處）
    core/                     純評估核心：無 DOM、無 MediaPipe、可測試
      geometry.js             關節角度、軀幹前傾、median/percentile
      oneEuro.js              One Euro smoothing（與 Python 1:1）
      landmarks.js            BlazePose 索引、面向相機一側的選擇
      types.js                PoseFrame / Calibration / RepEvent / Assessment
      features.js             每幀特徵（膝角、髖角、前傾、手腕比、身高）
      calibration.js          坐姿／站姿校正與離線估計
      counter.js              SIT → RISING → STAND → LOWERING → SIT 狀態機
      assess.js               規則優先順序、錯誤代碼、中文提示、箭頭
      session.js              本次摘要、CDC／AWGS 對照、匯出資料
      trackingGuard.js        畫面構圖與追蹤中斷判定（無 DOM）
      coach.js                動作進行中的即時指令（依狀態機相位，無 DOM）
      pipeline.js             串接核心流程
      synthetic.js            決定性合成動作（測試與示範模式）
    platform/
      camera.js               相機與錯誤訊息
      pose.js                 唯一 import MediaPipe 的模組
    app/
      app.js                  畫面流程、校正、運動、測驗、摘要、遙測
      settings.js             簡易模式／深層連結／每週敘述（純函式）
      draw.js                 鏡像畫面、骨架、箭頭、✓、方向導引
      storage.js              只存數值摘要的 localStorage（CSV/JSON 匯出）
      voice.js                zh-TW 語音提示（輔助，不是唯一回饋）
      report.js               表現摘要頁渲染（唯讀 storage，供列印）
    tests/
      core.test.js            核心測試（27 組，Node 與瀏覽器皆可跑）
      golden.test.js          Python↔JS 黃金向量對照（10 組，Node 執行）
      fixtures/               合成 landmark 序列＋Python 引擎期望輸出
  tools/
    export_golden_vectors.py  產生黃金向量 fixtures（純 stdlib，含邊界餘量審計）
    README.md                 fixtures 重新產生指令與注意事項
  assets/
    models/                   pose_landmarker_lite/full.task（跟 Python 版相同模型）
    icons/                    PWA 圖示
  vendor/mediapipe/           MediaPipe Tasks Vision 1.3.0（JS + WASM）
```

### 第一次開啟或「畫面好像是舊版」

App 內建 service worker 會預快取整個 shell；改版後第一次重新整理仍可能由舊快取回應，**再整理一次**
就會換成新版（`sw.js` 的 `VERSION` 一升，activate 時會清掉舊快取）。示範前建議先確認首頁版本號
（目前 **v1.9**）與 `sw.js` 的 `VERSION`（`standwell-v1.9`）一致；若用本機靜態伺服器，
建議加上 `Cache-Control: no-store`（`python3 -m http.server` 只送 `Last-Modified`，瀏覽器會
啟發式重用 JS，結果是「看起來是新版、跑的卻是舊程式」，這一輪就踩過一次）。

## 評估核心的設計原則

1. **Python 是黃金參考實作**。JS 核心的門檻、狀態機、規則優先順序與 Python 版一致；
   任何數值調整都先改 `js/config.js`，再同步 Python 的 `rehab/config.py`。
2. **核心不碰 UI／相機／MediaPipe**。`js/core/` 只收 pixel landmarks 與純資料，所以可以在
   `tests.html` 重播、跑 golden tests、或未來搬到 Flutter/Dart。
3. **角度用像素座標**。MediaPipe 的正規化 x/y 分母不同，16:9 畫面會讓角度失真。
4. **不使用 z**。單鏡頭深度不準。
5. **狀態機有遲滯與 debounce**。門檻由個人校正決定：坐姿膝角 + 10°、站姿膝角 − 10°，
   低於最小間距時自動拉開；每次轉換需連續數幀成立。
6. **一次只給一句提示**。錯誤有優先順序：手臂支撐 → 沒站直 → 沒坐回 → 站不直 → 前傾不足 → 坐下太快。
7. **動作進行中也要講話**。`core/coach.js` 依狀態機相位給「現在該做什麼」（坐好→站起→站直→坐回），
   畫在影片內下緣並在關節上畫箭頭；與逐下規則分離，只用來看，不寫入紀錄。
8. **不確定就少說**。visibility 不足、光線不足、站位不對時，先要求調整，不硬算。

## 安全與產品護欄

- 校正前檢查：看得到人、全身入鏡、側面、距離適中、光線足夠、椅子穩固（使用者勾選）。
- 開相機前先過一頁「椅子穩固」確認（單一按鈕＋語音），不穩就先換椅子。
- 看不到人時給**方向**而不是一句「看不到你」：畫面下緣亮起＋往下箭頭（往後退）、側邊亮起（往中間站）、
  太陽圖示（開燈）。同一句語音 5 秒內不重複。
- 標準化測驗（30 秒／5 次坐站）若連續超過 2 秒追蹤中斷，判定**未計分**：不給 0 分、不做年齡或切點比較，
  摘要寫明「這次看不到你，所以先不計分」。
- 訓練模式的手扶扶手預設視為**中性資訊**（多數家用椅子有扶手，一直糾正會讓人放棄），摘要以
  「其中 N 下有扶手協助」呈現；治療師可在設定開啟嚴格處方，恢復即時糾正。30 秒／5 次坐站一律嚴格。
- 30 秒測驗：手臂支撐即停止，分數以 0 計（CDC 規則）；時間到時已起身過半，加計 1 下。
- 測試模式**不給即時糾正提示**，避免改變標準化表現。
- 摘要顯示「追蹤品質」（high / medium / low）與有效幀比例；品質低時明確提示。
- 預設不錄影、不上傳、不建立帳號；localStorage 只存次數、錯誤統計、品質摘要。
- 所有畫面都寫明：「不是醫療器材、不做診斷、不取代醫療人員」。

## 長者簡易模式（單一按鈕）

設定頁開啟「簡易模式」後，首頁只剩一顆「開始運動」與一句本週進度；**模式以設定的為準（預設訓練，會沿途提示）**，
測驗請用治療師的一鍵連結指定；校正 28 天內自動沿用。
要改設定必須在首頁右上角**長按 3 秒**（有進度環），避免長輩誤觸。設定頁可「複製長輩專屬一鍵連結」
（`?quick=1&mode=…&target=…&strict_arm=…`），家屬用 LINE 傳給長輩即可；也提供「團體篩檢模式」，
該場次不寫入個人歷史，適合據點一位接一位使用。

## 研究遙測（只在本機）

每次運動在 `localStorage` 內附帶一筆匿名時間戳記（開啟 App、選模式、確認椅子、相機就緒、第一次計次、
結束），據此算出「從選模式到第一下」的秒數。匯出的 JSON／CSV 含 `timeToFirstRepS`、
`trackingLostCount`、`assistedSteps`。研究員可在首頁版本號連點三下（500 ms 內）觸發推進熱鍵，
跳過設定直接開始並記錄為 `assisted_steps`——只用於 5 位長者 baseline 實測時解卡，平常不會被誤觸。

## 測試

核心測試目前涵蓋 27 組、全部通過：

| 測試 | 內容 |
| --- | --- |
| geometry | 關節角、軀幹前傾、median、percentile |
| one euro | 常數不漂移、步階收斂 |
| side picker | 選擇較清楚的一側、遲滯不閃爍 |
| features / synthetic | 膝角、髖高、身高、站位、合成骨架不出界 |
| calibration | 坐姿／站姿中位數、幀數不足回傳 null |
| counter hysteresis | 校正門檻、rise fraction、兩下乾淨動作不重複計次 |
| demo replay | 30 秒 7 下，標籤依序為 correct, correct, incomplete_stand, arm_support, low_lean, not_upright, fast_lowering |
| rules / priority | 六種錯誤、優先順序、test 模式關閉坐下速度規則、校正放寬 |
| session summary | 30 秒分數、halfway bonus、手臂支撐 0 分、CDC 年齡性別對照 |
| 5xSTS five-rep replay | 5 下合成劇本重播：恰好 5 下、標籤序列、第 5 下坐回自動結束 |
| 5xSTS session completion | 總秒數起訖、完成布林、未完成時無時間成績 |
| 5xSTS arm-support abort | 手臂支撐即中止、標記未完成、不給時間成績 |
| 5xSTS AWGS cutoff | 11.9 s 未達切點、12.0 s 達切點、缺資料不分類 |
| session completed by mode | 完成狀態依模式判定（「30 秒完成」字串釘選） |
| feeder（時間步進） | 節流／隱藏分頁下的固定步長補幀：60 Hz 節奏、1 fps 補幀、停滯 cap 與跳躍、節流重播合約 |
| tracking guard | 全身入鏡為 OK；單幀掉落不中止；連續超過 2 秒中止；下緣裁切、側邊裁切、低可見度各自回報方向 |
| lost-tracking summary | 追蹤中斷 → `completed:false`、`score:null`、不做 CDC／AWGS 比較（缺資料不是 0 分） |
| arm support neutral | 規則仍輸出 `arm_support`；訓練摘要另計 `armSupportReps`，該下仍算完成 |
| live coaching | 起身前「慢慢站起來」、起身最大前傾不足才糾正（瞬時值不誤報）、站直後「慢慢坐回椅子」、坐下「控制速度」、strict 才糾正扶手、遮蔽時閉嘴 |
| voice commands | 無障礙：點麥克風後說「開始校正」→ 進入安全確認頁；「結束」→ 結束運動；「幫助」→ 朗讀指令；無 SpeechRecognition 時靜默降級 |
| quick mode settings | 深層連結解析、非法 mode／target 拒絕、未知鍵丟棄、設定模式優先（一次測驗不會挾持一鍵首頁）、複製一鍵連結、每週敘述 |

重新執行：開 `tests.html`，按「重新執行」，或重新載入頁面。

### 黃金向量交叉驗證（Python ↔ JS）

`node js/tests/golden.test.js`（10 組）：把 `tools/export_golden_vectors.py` 產生的合成 landmark 序列
（30 秒示範劇本＋邊角劇本：中途放棄、rebound、長／短 dropout、坐姿中換邊、淺坐）
分別餵給 Python 參考引擎與 JS 核心，比對逐幀特徵（±2°）、rep 邊界（±2 幀，實測逐幀一致）、
評估錯誤代碼（完全相等）。目前**兩套引擎零功能分歧**。fixtures 由腳本決定性產生
（重跑 sha256 相同），重新產生方式見 `tools/README.md`。瀏覽器端此測試顯示 SKIP，以 Node 為準。

### 自動化測試（指令列）

測試也可以用 Node 直接跑，不需安裝任何套件（Node 18 以上）：

```bash
node mobile/js/tests/core.test.js     # 核心測試（27 組），在專案根目錄
node mobile/js/tests/golden.test.js   # 黃金向量對照（10 組）
# 或在 mobile/ 目錄：
npm test                              # 兩者都跑
```

全部通過會印出 `27/27 PASS` 與 `10/10 PASS`；有失敗時會列出 FAIL 的測組與原因，並以非零結束碼離開，
適合放進提交前的快速檢查。`package.json` 沒有任何相依套件，只有這個 test script。

## 已知限制（v1）

- 2D 單鏡頭不是量角器；文獻報告 STS 膝角 MAE 約 5–8°，不能用於診斷或精準角度宣稱。
- 目前只支援側面、單人、全身入鏡；正面、多人、遮擋、低光線會降低品質。
- 尚未做臨床驗證；目前只能說是「運動形式回饋」與「功能表現紀錄」。
- 示範模式是合成骨架，用來驗證流程與展示，不能當成模型準確度證據。
- 尚未提供 iOS/Android 原生封裝；正式產品建議 Flutter + MediaPipe Tasks，核心以 Dart 重寫並用
  Python/JS golden vectors 對照。
- 尚未做多語系（目前 zh-Hant）；語音取決於裝置是否有 zh-TW 語音。

## 下一步（依優先順序）

1. ✅ 已完成（合成版）：golden vectors 交叉驗證——Python 與 JS 逐幀一致，見「黃金向量交叉驗證」。
2. 收 10–15 位長者做可用性測試：完成率、需要旁人協助的次數、校正成功率、主觀負擔。
3. 與 2–3 位物理治療師做 concurrent validity：自動計次 vs 人工計次、動作分類一致度。
4. ✅ 已完成：5 次坐站（5xSTS）模式（AWGS 2019 ≥12 秒切點，含免相機示範）。
5. ✅ 已完成：一頁式表現摘要（`report.html`，列印／存 PDF）；LINE 分享與回診趨勢仍待做。
6. 若要宣稱「評估／復健／跌倒風險」，先做 TFDA 屬性管理查詢與 SaMD 路徑評估。

## 法規與隱私

請看 [docs/privacy-and-claims.md](docs/privacy-and-claims.md)。摘要：

- v1 定位為一般健康／體適能，不使用「診斷、治療、復健、跌倒風險、肌少症篩檢」等宣稱。
- 攝影推得的動作資料可能屬 PDPA 特種個資；若要上傳或分享，需分項同意、告知、可刪除。
- 對長者收案研究通常屬人體研究，需 IRB；衰弱／失能長者屬易受傷害族群。
- 本文件不是法律意見；上市前應做 TFDA 屬性查詢並請律師／IRB 確認。
