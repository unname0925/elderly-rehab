# 從課程專題到手機復健產品：產品願景與 Agent 團隊規劃

> 版本：2026-12-11  
> 角色：專案 Manager  
> 前提：現有 repo 是「電腦視覺期末專題」，12/14 程式凍結、12/15 上傳、12/16 發表。  
> 本文件談的是**發表之後**的產品化路線，不改變課程交付範圍。

---

## 1. 先說結論

1. **12/16 前不要轉向。** 課程專案先準時、穩定地交付；手機產品從 12/17 才開始。
2. **不要做成「另一個 AI 健身 App」。** 要做的是：
   > 給台灣 65 歲以上長者與其照護圈，一個**在手機上離線執行、可解釋、會校正、知道何時該說「我不確定」**的坐站功能評估與訓練教練；治療師能看到可信的進度報告。
3. **第一個市場不是長者本人，而是 B2B2C。** 先賣給物理治療所、居家復能單位、社區長照據點；手機/平板是「共享裝置」，由治療師或照顧者架設。長者自行購買的 B2C 模式放到後面。
4. **護城河不是姿態模型。** MediaPipe/ML Kit 人人都能用。護城河是：**臨床驗證、可解釋的評估規格、居家標準化能力、治療師工作流、台灣在地語言與通路、長期資料**。
5. **Agent 不是越多越好。** 先開 5 個核心 Agent，通過第一個 Gate 再加 3 個。臨床與法規的簽核責任必須由人類承擔，不能交給 AI。
6. **先做一個動作做到底。** 坐站（sit-to-stand）做到可驗證，比同時做十個動作有價值。

---

## 2. 現實檢查：課程與產品是兩條線

| 項目 | 課程線（現在） | 產品線（12/17 起） |
| --- | --- | --- |
| 目標 | 準時交付、拿分、發表 | 找到願意付錢的使用者與可驗證的價值 |
| 平台 | Python + OpenCV + 筆電鏡頭 | 手機/平板、離線、可攜 |
| 範圍 | 坐站、側面、規則式、CSV | 坐站、居家標準化、趨勢、照護圈 |
| 成功定義 | Demo 不翻車、數字誠實 | 長者能自己用、治療師願意買 |
| 程式 | 凍結，只修 bug | 新 repo，spec-first |
| 風險 | 現場鏡頭/時間 | 臨床主張、法規、使用者留存 |

**管理原則：**

- 課程 repo 保持乾淨，不要為了產品化而重構它。
- 產品 repo 另外開；把課程 repo 當成 **reference implementation（黃金參考）**。
- 12/16 發表完再做一次 90 分鐘的「要不要繼續」決策會議，不要預設大家都會留下來。

---

## 3. 產品定義

### 3.1 一句話

> 把任何一把椅子與一支手機，變成一個**可解釋、可追蹤、隱私優先**的坐站能力教練；長者做得到，照顧者架得起來，治療師看得懂。

### 3.2 目標使用者（依優先順序）

| 角色 | 需求 | 目前痛點 |
| --- | --- | --- |
| 物理治療師 / 復能單位 | 追蹤居家動作是否正確、減少無效回診 | 只能靠病人自述或偶爾回診，沒有客觀紀錄 |
| 照顧者 / 家人 | 知道長者今天有沒有做、做得對不對 | 無法判斷動作好壞，只能催促 |
| 長者 | 看得懂、聽得懂、不被責備 | 字太小、流程太多、怕做錯、怕被推銷 |
| 據點 / 長照機構 | 團體課程的效率與成果展示 | 人力不足、成果難量化 |

### 3.3 付費者假設（需要驗證）

- **主要假設：** 物理治療所 / 居家復能單位願意為「治療師後台 + 病人居家報告」付月費。
- **次要假設：** 長照據點願意為「團體評估 + 成果報表」付專案費。
- **最後才是：** 照顧者愿意為長者個人方案付月費。
- **不要一開始就做 B2C 訂閱。** 長者付費摩擦高、退訂率高、客服成本高。

### 3.4 定位語

> For Taiwanese adults 65+ and their care circle: a privacy-first mobile coach that turns any chair and phone into an explainable sit-to-stand assessment, and gives therapists a report they can trust. Unlike black-box fitness apps, it runs on-device, calibrates to each person, and knows when to say "I'm not sure — ask your therapist."

---

## 4. 原創性與護城河

### 4.1 五個原創支柱

1. **Explainable rep（可解釋的每一下）**
   - 不是給一個黑盒分數，而是說「這一下為什麼被標記、哪個關節角度不對、下一次改什麼」。
   - 直接沿用現有 `assess.py` 的規則與錯誤代碼，這是現成資產。
2. **Confidence-aware assessment（不確定就說不確定）**
   - 每個 rep 有 confidence；光線不足、遮擋、站位不對時**棄權（abstain）**，請治療師或照顧者確認。
   - 這是臨床信任的關鍵，也是多數消費級 App 不敢做的事。
3. **Home standardization（居家標準化）**
   - 開練前檢查：全身入鏡、側身、距離、光線、椅子穩固、座位高度是否接近標準。
   - 把「量測誤差」變成產品功能，而不是事後藉口。
4. **Care circle（照護圈工作流）**
   - 長者端極簡；照顧者端負責設定與分享；治療師端看趨勢、回覆、調整處方。
   - 不是把報表丟給長者，而是讓治療師**每週花 2 分鐘**就能掌握。
5. **On-device privacy（離線隱私）**
   - 影片預設不離開手機；只上傳骨架特徵與摘要；可一鍵刪除。
   - 對長者與機構都是強而有力的信任訊息。

### 4.2 真正的護城河（時間越久越強）

| 護城河 | 為什麼難抄 |
| --- | --- |
| 臨床驗證與發表 | 需要 IRB、長者樣本、治療師評分、時間 |
| 台灣長者居家坐站資料集 | 需要同意、標註、長期收集；多數團隊沒有 |
| 治療師工作流與通路 | 需要一家一家談，不是寫程式就能有 |
| 可解釋的評估規格與信任 | 黑盒模型難以取得臨床背書 |
| 在地語言與文化 | 中文/台語、長照流程、LINE 生態 |

### 4.3 不要做的事（scope guard）

- 不做通用健身、排行榜、社交、卡路里、虛擬教練 Avatar。
- 一個動作還沒驗證前，不加第二個動作。
- 不做雲端影片上傳、人臉辨識、跌倒預測、疾病診斷。
- 不做「紅色=壞、綠色=好」的單一顏色提示；長者可能有色覺或認知問題。
- 不做需要註冊才能開始的流程；第一次使用必須 3 分鐘內看到成果。
- 不在 iOS 與 Android 同時開工；先選一個平台做 spike。

---

## 5. v1 產品範圍

### 5.1 必做（v1）

| 模組 | 內容 | 驗收 |
| --- | --- | --- |
| 裝置與姿勢 | 手機/平板、後鏡頭、離線推論 | 目標機種 ≥15 FPS、延遲 <200 ms |
| 設定精靈 | 全身入鏡、側身、距離、光線、椅子檢查 | 5 位長者中 ≥4 位可獨立完成（或照顧者 1 次教會） |
| 個人校正 | 坐姿/站姿各 2 秒，建立門檻 | 校正成功率 ≥90% |
| 訓練模式 | 5–10 下、即時箭頭與語音、休息 | 每下都有回饋；當機率 <0.5% |
| 30 秒測驗 | CDC STEADI 流程、年齡性別常模 | 計次與治療師誤差 ≤1 下 |
| 每下報告 | 正確/錯誤、原因、關鍵角度、confidence | 治療師可讀懂，無需工程師解釋 |
| 趨勢 | 30 秒次數、正確率、錯誤分布、疲勞曲線 | 4 週趨勢可看出變化 |
| 分享 | PDF / LINE / QR code | 照顧者 1 分鐘內完成分享 |
| 安全 | 篩檢、停止鈕、紅旗訊息、緊急聯絡 | 每次 session 都可立即停止 |
| 無障礙 | 大字、高對比、語音、震動、繁體中文 | SUS ≥75；5 位長者可用 |

### 5.2 先不做（v1.5 以後）

- 多動作（深蹲、肩關節、平衡）。
- 治療師即時視訊。
- 穿戴式裝置整合。
- 遊戲化、積分、排行榜。
- iOS（除非團隊只有 iOS 裝置）。
- 雲端影片、AI 生成個人化處方。
- 醫療器材等級的診斷/預測主張。

### 5.3 語音與語言

- v1：繁體中文（台灣）+ 大字視覺 + 簡單音效。
- v1.5：台語（關鍵指令用真人錄音，TTS 備援）。
- 所有指令短、慢、可重複；一次只講一件事。
- 例：`坐好，雙手抱胸` → `慢慢站起來` → `很好，再坐回去`。

---

## 6. 手機技術策略

### 6.1 建議架構

```
Camera (CameraX / AVFoundation)
  → Pose (ML Kit Pose Detection 或 MediaPipe Tasks)
  → FeatureExtractor（angles.py 的移植）
  → RepCounter（counter.py 的移植）
  → Assessor（assess.py 的移植）
  → UI / 語音 / 報告
  → 本地資料庫（SQLite，加密）
  → 選配：治療師後台同步（只傳摘要與特徵）
```

### 6.2 技術選型（需要團隊技能決定）

| 選項 | 優點 | 缺點 | 適用 |
| --- | --- | --- | --- |
| Flutter + ML Kit Pose | 一套程式碼、Android/iOS、UI 快 | 外掛版本風險、相機/pose 效能要實測 | 團隊會 Dart/Flutter，想快 |
| Native Android（Kotlin + CameraX + ML Kit） | 效能最穩、相機控制最好 | iOS 要重寫 | 先做 Android pilot |
| React Native + VisionCamera | JS 生態、快速迭代 | 影格處理與外掛較複雜 | 團隊熟 JS |
| PWA + MediaPipe JS | 免安裝、分享容易 | 中低階 Android 效能不穩、iOS Safari 限制 | 只做治療師 demo，不作正式產品 |

**Manager 建議：**

- 先做 **Android-only spike**，用 Flutter 或 Kotlin 都可以，重點是量出：
  - 目標機種 FPS、延遲、發熱、耗電。
  - ML Kit 的 33 點與 Python MediaPipe 的差異。
  - 手機直放/橫放、低角度、2–3 公尺距離的角度誤差。
- Spike 通過後再決定是否做 iOS。
- **不要一开始就寫後端。** v1 本地優先；治療師後台等訪談完再做。

### 6.3 黃金測試策略（避免手機與 Python 分叉）

1. 用 Python 版對測試影片產生 **landmark 序列 JSON**（不是影片）。
2. 同一份 JSON 餵給手機的規則引擎（replay fixture），比對：
   - 每幀特徵（膝角、髖角、軀幹前傾）
   - 每一下的 start/end
   - 每個 assessment 的錯誤代碼與優先順序
3. 容差：角度 ±2°、rep 邊界 ±2 幀、assessment 必須完全一致。
4. 手機端的 pose 模型另外用實機影片測，不要求與 Python 逐點相同。

這樣就能把「CV 模型差異」與「規則邏輯差異」分開除錯。

### 6.4 評估規格（Assessment Spec）是唯一真相

在 `spec/assessment-spec.json` 定義：

- landmark 索引與取側規則
- 角度公式（像素座標）
- One Euro 參數
- 校正流程與門檻
- FSM 狀態、debounce、timeout
- 規則、優先順序、門檻、提示文字、箭頭方向
- confidence / abstention 規則
- 版本號與變更紀錄

Python 與手機都讀同一份 spec（或由 spec 產生測試），任何門檻改動都要有對應測試與版本。

---

## 7. 評估、臨床與法規

### 7.1 先寫清楚「這是什麼、不是什麼」

**Intended use（草案）：**

> Software intended to support older adults in performing sit-to-stand exercises at home by providing movement-quality feedback and tracking exercise performance. It is not intended to diagnose, treat, cure, or prevent any disease.

**Claims matrix（要與法規顧問確認）：**

| 可以說 | 要小心 | 不要說 |
| --- | --- | --- |
| 動作次數、動作品質、趨勢 | 「評估」可能被解讀為臨床評估 | 診斷肌少症、預測跌倒 |
| 與治療師紀錄的一致性 | 與黃金標準的比較 | 取代治療師 |
| 鼓勵活動、提醒休息 | 「改善平衡」需證據 | 療效保證 |

### 7.2 驗證計畫（三階段）

| 階段 | 樣本 | 做什麼 | 主要指標 |
| --- | --- | --- | --- |
| Usability | 12 位長者、4 位照顧者、4 位治療師 | 設定、校正、完成一次 session | 任務成功率、SUS、錯誤類型、所需協助 |
| Concurrent validity | 30 位長者 | 手機 vs 治療師計數；品質標籤 vs 2 位治療師 | ICC、Bland–Altman、Cohen's kappa |
| Feasibility pilot | 2 個單位、20–30 位長者、4 週 | 居家使用、每週報告 | 留存、每週次數、治療師時間、不良事件 |

**關鍵指標目標（假設，需用數據修正）：**

- 計次 MAE ≤1 下 / 30 秒測驗；ICC ≥0.9。
- 品質標籤與治療師 kappa ≥0.6。
- **False reassurance rate <1%**：系統說「正確」但治療師認為有安全風險。這是安全護欄，寧可保守。
- 設定成功率 ≥80%（無協助）。
- 4 週留存 ≥40%（pilot）。
- 治療師每週每病人審閱時間 <2 分鐘。

### 7.3 法規與隱私

- **台灣 TFDA：** 先確認是否落入醫療器材（SaMD）。若只做運動形式回饋與表現追蹤，可能是一般健康軟體；若宣稱診斷/治療/預測，風險大幅上升。
- **美國 FDA：** General Wellness Policy 的邊界；不要做疾病主張。
- **PDPA / GDPR：** 資料最小化、明確同意、可刪除、可攜出、保存期限、跨境傳輸。
- **IRB：** 人體研究需倫理審查；長者屬易受傷害族群，同意流程要更嚴謹。
- **安全：** 運動前篩檢（疼痛、頭暈、近期手術、不穩定血壓）、環境檢查、照顧者在場建議、停止規則、緊急聯絡。
- **責任：** 若發生跌倒/受傷，產品責任與保險需提前規劃；不要等到出事才想。

**Manager 立場：** 沒有法規 memo 與臨床顧問簽核，不做任何「療效/診斷/預測」宣稱。

---

## 8. Agent 團隊規劃

### 8.1 原則

- Agent 是「可重複交付某種產出」的角色，不是聊天機器人。
- 每個 Agent 都要有：**charter、輸入、產出、Definition of Done、不能做的事、人類負責人**。
- AI 可以寫程式、做研究、產文件；**臨床判断、法規簽核、病安責任必須由人類承擔**。
- 先開 5 個，通過 Gate 再加。Agent 越多，協調成本越高。

### 8.2 核心 Agent（8 個）

| # | Agent | 使命 | 主要產出 | Definition of Done | 何時啟用 | 人類負責 |
| --- | --- | --- | --- | --- | --- | --- |
| 0 | **Atlas**（專案指揮） | 守住範圍、節奏、決策與風險 | roadmap、decision log、risk register、每週 review | 每個 sprint 都有明確 owner 與驗收；沒有未決策卻開工的項目 | 現在 | PM |
| 1 | **Scout**（探索與市場） | 找到真需求與付費者 | 訪談筆記、persona、JTBD、競品矩陣、價格假設 | 15 場訪談、3 個 persona、Top 5 痛點排序 | 12/17 | PM + 設計 |
| 2 | **Hippocrates**（臨床證據與安全） | 讓產品在臨床上站得住腳 | evidence table、assessment rationale、validation protocol、safety card | 意圖用途與 claims matrix 由治療師顧問簽核 | 12/17 | 臨床顧問 |
| 3 | **Sentinel**（法規、隱私、倫理） | 避免做成不能賣的東西 | regulatory memo、DPIA、同意書、IRB package、資料保留政策 | Go/No-Go memo；無簽核不得對外宣稱療效 | 12/17（先做 memo） | 法規顧問 / PM |
| 4 | **Empathy**（體驗、無障礙、內容） | 讓長者真的用得到 | 流程圖、Figma prototype、語音腳本、無障礙 checklist、usability report | 5 位長者 ≥4 位可完成設定；SUS ≥75 | 1 月 | 設計 |
| 5 | **Kepler**（評估引擎） | 把動作判斷做到可驗證 | assessment-spec、Python reference、golden vectors、eval report | golden tests 全過；與 reference 一致；FPS 達標 | 現在（整理 spec） | CV/資料 |
| 6 | **Forge**（手機平台） | 把 spec 變成穩定 App | Flutter/Kotlin App、相機 pipeline、離線 DB、TTS、效能報告 | 目標機種 30 分鐘不過熱；crash-free >99.5% | 1 月 | 手機工程 |
| 7 | **Concierge**（後端與照護圈） | 讓治療師與照顧者接得上 | API spec、治療師後台、PDF/LINE 報告、audit log | 治療師 15 分鐘內審完 20 位病人；資料加密 | 2 月（先做 prototype） | 後端 |
| 8 | **Verity**（品質、評估、安全測試） | 讓每個版本都可出貨 | test plan、device matrix、CI、metrics dashboard、release gate report | 每次 release 都過 accuracy/performance/accessibility gate | 1 月 | QA |

> 注：上表 0–8 是 9 個角色；實務上 Concierge 可在 Gate 2 前由 Forge 兼任，Sentinel 可外部顧問兼任。**先開 5 個：Atlas、Scout、Hippocrates、Sentinel、Kepler。**

### 8.3 按需 Agent（不要現在開）

| Agent | 何時需要 | 產出 |
| --- | --- | --- |
| **Bridge**（試點與成長） | Gate 2 後 | 試點 playbook、合作 pipeline、定價表、case study |
| **Data Ops** | 開始收資料時 | 標註規範、標註排程、品質抽查、資料版本 |
| **Localization** | v1 語音/台語 | 台語脚本、錄音、在地用語審查 |
| **Legal/IP** | 對外合作/募資前 | 授權、隱私政策、合作契約、IP 歸屬 |
| **Security** | 上雲前 | threat model、pen test、事件應變 |

### 8.4 Agent 交接契約（handoff contract）

| 從 | 到 | 交接物 | 驗收 |
| --- | --- | --- | --- |
| Hippocrates | Kepler | assessment spec v0 + 證據/門檻理由 | 每個門檻都有來源或標 `(est.)` |
| Kepler | Forge | spec + golden vectors + reference CLI | 手機可 replay 並通過測試 |
| Empathy | Forge | flows + copy + voice scripts + a11y checklist | 5 位長者測試通過 |
| Forge | Verity | build + device matrix + telemetry events | 可重現的測試環境 |
| Verity | Atlas | release gate report | 紅燈項目有 owner 與期限 |
| Scout | Atlas/Empathy | persona + Top 5 pains | 每個 pain 有對應設計假設 |
| Sentinel | Atlas | go/no-go memo + claims matrix | 人類簽核 |
| Bridge | Atlas | pilot results + 付費訊號 | 決策：繼續/轉向/停止 |

### 8.5 若要用 OpenCode 實作 Agent

可以把每個角色寫成 `.opencode/agent/<name>.md`，內容包含：

- 角色、使命、可讀寫的目錄
- 允許的工具（例：Scout 可上網；Forge 可改 `app/`）
- 禁止事項（例：Kepler 不得改 `spec/` 的臨床門檻而不通知 Hippocrates）
- 產出格式與 DoD
- 升級規則（遇到臨床/法規/病安問題，停止並交人類）

目前環境只有 `explore` 與 `general` 兩種 subagent；自訂 Agent 需要另外設定。先用手動角色分工也可以，不一定要馬上有 10 個 Agent。

---

## 9. 90 天與 6 個月路線圖

### 9.1 課程線（現在）

| 日期 | 事項 |
| --- | --- |
| 12/11–12/14 | 只修 bug、調門檻、跑測試、準備 demo |
| 12/15 | 上傳 PPTX/PDF/影片/GitHub |
| 12/16 | 發表；會後 90 分鐘產品決策會議 |

### 9.2 產品線（12/17 起）

| 階段 | 時間 | 目標 | Gate |
| --- | --- | --- | --- |
| **M0 決策** | 12/16 | 團隊是否繼續？每週投入？誰負責臨床/設計？ | 5 人承諾 + 臨床顧問人選 |
| **M1 探索 + Spike** | 12/17–1/31 | 15 場訪談、法規 memo、Android pose spike、spec v0 | **Gate 1**：目標機 ≥15 FPS、rep MAE ≤2、5 位長者 ≥4 位可設定 |
| **M2 v0.1 內部版** | 2/1–3/15 | 設定精靈、訓練/測驗、每下報告、本地儲存 | **Gate 2**：15 位長者 usability + 初步 validity；治療師可讀報告 |
| **M3 試點** | 3/16–4/30 | 2 個單位、20–30 位長者、4 週 | **Gate 3**：留存、治療師時間、付費意願 |
| **M4 v1 + 證據** | 5/1–6/30 | v1.0、validation report、法規策略、申請計畫 | 對外宣稱與證據一致；決定 B2B2C 或轉向 |

### 9.3 Gate 1 的具體檢查（最重要）

- [ ] 目標 Android 機種：pose ≥15 FPS、端到端延遲 <200 ms。
- [ ] 20 支測試影片：計次 MAE ≤2（先求可用，再求準）。
- [ ] Python reference 與手機規則引擎：golden tests 全過。
- [ ] 5 位長者（或照顧者）中 ≥4 位可在無工程師協助下完成設定與校正。
- [ ] 法規 memo：確認 v1 不做醫療主張也能賣。
- [ ] 團隊仍然願意每週投入 ≥10 小時/人。

**任何一項紅燈，先解決再往下，不要用更多功能掩蓋。**

---

## 10. 風險與停損

| 風險 | 影響 | 對策 |
| --- | --- | --- |
| 課程後團隊解散/投入不足 | 產品做不完 | M0 先確認承諾；設定最小團隊（3 人） |
| 長者不會架手機 | 留存低 | 照顧者模式、設定精靈、據點代管 |
| 手機角度/光線誤差大 | 誤判、信任崩 | 標準化檢查、confidence、abstain、實機測試 |
| 治療師不信任報告 | 不願付費 | 共同設計、kappa 驗證、可解釋報告 |
| 法規認定為醫療器材 | 上市延遲/成本大增 | 早期 memo、避免療效主張、必要時走 QMS |
| 跌倒/受傷事件 | 法律與品牌風險 | 篩檢、停止規則、照顧者在場、保險、事件通報 |
| 資料外洩 | 信任崩 | 離線優先、加密、最小化、DPIA |
| 做出「什麼都能做」的 App | 品質下降 | 一次一個動作；scope guard |
| 團隊只會寫程式，不會賣 | 沒有通路 | 找臨床/長照合作夥伴；Bridge agent |

### 停損條件（事先講好）

1. **Gate 1 後**：若目標機 FPS <10、rep MAE >3、或 5 位長者中 <3 位能設定 → 暫停，重新評估平台或產品形態。
2. **Gate 2 後**：若治療師與系統的品質判斷 kappa <0.4，或長者 2 週內流失 >70% → 轉向「治療師輔助工具」或停止。
3. **Gate 3 後**：若 2 個試點單位在免費期後不願付費 → 停止 B2B2C 假設，重新找付費者。
4. **安全事件**：任何嚴重不良事件 → 立即暫停、通報、檢討，不帶病上線。

---

## 11. 商業模式假設

| 模式 | 對象 | 價格假設 | 驗證方式 |
| --- | --- | --- | --- |
| 診所訂閱 | 物理治療所 | NT$3,000–8,000/月 + 病人方案 | 2 家試點後問付費 |
| 據點專案 | 社區長照據點 | NT$30,000–80,000/期 | 團體評估 + 成果報表 |
| 居家復能單位 | 居家治療師 | 按人頭/月 | 與 1 個單位合作 |
| B2C 家庭 | 照顧者 | NT$149–299/月 | 最後驗證，不先做 |
| 計畫/補助 | USR、國科會、衛福部 | 非稀釋資金 | 用 validation report 申請 |

**不要做的事：** 一開始就投廣告、做 App Store 優化、買流量。先證明治療師願意用、願意付。

---

## 12. 需要你拍板的 8 個問題（Grill）

1. **誰付錢？** 長者、照顧者、治療師、診所、據點、政府，還是保險？請選一個「第一年的主要付費者」。
2. **這是醫療器材還是健康促進？** 你願意為了「評估/預測」的主張，走 1–2 年的法規與 QMS 嗎？
3. **為什麼一定是手機？** 平板 + 腳架 + 據點 kiosk 是否更符合真實使用？手機是不是只是「照顧者的遙控器」？
4. **誰幫長者架設？** 如果答案是「照顧者」，那產品的第一使用者其實是照顧者，UI 要為他設計。
5. **你有沒有一位願意掛名、願意幫你收案與簽核的臨床顧問？** 沒有，臨床驗證與法規都走不下去。
6. **你能在 3 個月內找到 30 位長者與 2 位治療師評分者嗎？** 不能，就先做 5 人的深度可用性測試，不要談 validation。
7. **你的不公平優勢是什麼？** 資料、通路、臨床關係、語言、成本、速度？如果只是「我們會 MediaPipe」，那沒有護城河。
8. **什麼證據會讓你停下來？** 請現在寫下來。沒有停損條件的團隊，會做出沒人要的產品。

---

## 13. 接下來 7 天的具體動作

| 日期 | 動作 | 負責 |
| --- | --- | --- |
| 12/11–12/14 | 課程專案收尾；不改架構、不開產品 branch | 全員 |
| 12/15 | 上傳；確認 GitHub 可公開 | A |
| 12/16 | 發表；會後 90 分鐘決策會議（回答第 12 節 8 題） | PM |
| 12/17 | 開產品 repo；建立 `docs/`、`spec/`、`app/`、`eval/`；寫 product brief | Atlas |
| 12/17–12/20 | 訪談 5 位長者/照顧者 + 2 位治療師；競品 teardown | Scout |
| 12/18–12/24 | 法規 memo 初稿；確認 intended use 與 claims | Sentinel |
| 12/18–12/31 | Android pose spike；量 FPS/延遲/發熱；整理 spec v0 | Kepler + Forge |
| 12/24 | 確認臨床顧問；排定 1 月 validation protocol 討論 | Hippocrates |
| 12/31 | Gate 1 預檢；決定是否進入 M2 | Atlas |

---

## 14. 附錄：建議的產品 repo 結構

```
product/
  docs/
    vision.md
    personas.md
    prd/
    decisions.md          # 每個決策、日期、理由、反對意見
    risks.md
  spec/
    assessment-spec.json  # 唯一真相：角度、門檻、FSM、規則、提示
    evidence.md           # 每個門檻的來源
    test-vectors/         # landmark 序列 → 期望輸出
  reference/              # Python oracle（可從課程 repo 演進）
  app/                    # Flutter 或 Kotlin
  eval/                   # golden tests、metrics、報表
  backend/                # 治療師後台（晚點開）
  validation/             # protocol、同意書、結果
  regulatory/             # memo、claims matrix、DPIA
```

**分支策略：**

- `main` 永遠可出貨。
- `spec/*` 變更需 Hippocrates + Kepler 共同 review。
- `app/*` 由 Forge 負責；Verity 有 veto（測試紅燈不得合併）。
- 課程 repo 不再接受產品功能；只修課程 bug。

---

## 15. 一句話給團隊

> 我們已經有一個能動的坐站評估器；接下來要證明的不是「AI 很酷」，而是「長者真的做得到、治療師真的看得懂、有人真的願意付錢」。先證明這三件事，再談十個動作與百萬用戶。
