# 長者居家復健動作評估系統 開發計劃書

> 本檔是線上計劃書的文字版（2026-12-11 同步），並已依目前的程式與 GitHub Issues 更新過時的部分。
> 與 [AGENTS.md](../AGENTS.md) 或程式碼衝突時，以 AGENTS.md 與程式碼為準。

## 1. 專案概要與交付物

目標是在 12/14 前做出一個能用鏡頭即時判斷長者「椅子坐站」動作對錯、用箭頭提示怎麼改、並自動計次的 Python 程式，
12/15 23:59 前上傳全部交付物。

一句話說明：只要一台有鏡頭的電腦，就能即時判斷長者的居家復健動作是否正確，並用箭頭告訴他「該怎麼改」。

| 交付物 | 內容 | 期限 |
| --- | --- | --- |
| GitHub repo | 程式碼、README（安裝、執行、demo 步驟、截圖） | 12/15 23:59 |
| PPTX + PDF | 全英文，五部分：Topic Introduction、System Framework、Model and Algorithms、Experimental Results（Accuracy、Time、Sample Results）、Job Assignment and Ratio of Participation | 12/15 23:59 |
| Demo 影片 | step by step 展示：站位、校正、正確動作、各種錯誤、計次、摘要 | 12/15 23:59 |
| 現場 Demo | 鏡頭即時執行，影片檔作備案 | 12/16 13:15 |

語言規範：程式碼、註解、介面文字、簡報用英文；團隊內部溝通用繁體中文。

## 2. 時程

程式 12/14 晚上凍結，12/15 只做影片、簡報與上傳；錄影標註跟寫程式同時進行。
各項工作已開成 [GitHub Issues](https://github.com/unname0925/elderly-rehab/issues)，依下列里程碑分組。

| 里程碑 | 截止 | 內容 |
| --- | --- | --- |
| （已完成）程式骨架 | 12/10 | repo、完整流程可跑、單元測試、評估腳本、標註工具 |
| M1 第一版數字 | 12/12 23:59 | 每人裝好環境、錄第一批影片、標註、用真人影片驗證 |
| M2 程式凍結 | 12/14 23:59 | 調門檻、修計次、lite/full 比較、調平滑參數、檢查箭頭與字體、最終數字、demo 檢查清單 |
| M3 上傳 | 12/15 23:59 | Sample Results 截圖、README 定稿、Demo 影片、英文簡報、上傳 |
| M4 發表 | 12/16 13:15 | 早上在發表用筆電上彩排一次 |

## 3. 已定案的決策

| 項目 | 決定 | 理由 | 未採用的方案 |
| --- | --- | --- | --- |
| 示範動作 | 椅子坐站 sit-to-stand，側面視角 | 只需一個視角；有 CDC STEADI 30 秒坐站測驗可引用；椅子限制深度，比深蹲安全 | 深蹲：壁報已畫，但「膝蓋內夾」要正面、其餘要側面，一台鏡頭顧不到 |
| 介面 | OpenCV 視窗 | 最快、最穩，現場 demo 風險最低 | 網頁（Streamlit 等）：多一層延遲與部署風險 |
| 儀表板 | 只做「本次運動摘要」畫面 + CSV 紀錄 | 先把核心功能做穩 | 28 天月曆、趨勢圖：放 future work |
| 分工 | 依模組分工，見第 7 節 | 模組介面先定好就能平行開發 | — |
| 選做功能 | 全部不做（DTW、語音、站位引導、自動截圖等） | 時間只夠做必做項目 | 放 future work |

程式用 `--exercise` 參數與 `config.py` 設計，日後要加深蹲只需新增一組規則，不需改架構。

## 4. 系統架構與模組規格

每一幀依序經過 1–4 步得到關節角度；第 5 步每切出一下，第 6 步就判斷對錯，結果分兩路畫回畫面。

```
1 Camera / video      capture.py   (OpenCV)
        ↓
2 Pose estimation     pose.py      (MediaPipe Pose Landmarker, 33 landmarks)
        ↓
3 Filter + smooth     angles.py    (visibility threshold, camera-facing side, One Euro filter)
        ↓
4 Joint angles        angles.py    (arccos on pixel coordinates)
        ↓
5 Rep counter         counter.py   (FSM + calibrated hysteresis)
        ↓
6 Quality check       assess.py    (rules)
        ├── Correct          → green check, count +1
        └── Needs correction → arrow + cue text
        ↓
8 Overlay + summary   feedback.py / summary.py
```

第 7 步（DTW 與標準動作比對）不做，列為 future work。`evaluate.py` 重用同一條流程離線跑影片。

| 模組 | 輸入 → 輸出 | 重點 |
| --- | --- | --- |
| capture | 鏡頭編號或影片路徑 → BGR 幀、時間戳 | Windows 用 `cv2.CAP_DSHOW`；影片模式用「幀號 / fps」當時間戳 |
| pose | RGB 幀 → `PoseFrame`（33 點像素座標與 visibility） | 唯一 import mediapipe 的模組 |
| angles | `PoseFrame` → `FrameFeatures`（膝角、髖角、軀幹前傾、手腕距離） | 用像素座標算角度；One Euro 平滑；低 visibility 的幀標為無效 |
| counter | 每幀 `FrameFeatures` → `RepEvent`（開始、結束、各階段時間、極值） | FSM + 遲滯 + debounce；無效幀不改狀態 |
| calibration | 坐、站各 2 秒 → `Calibration` | 個人化計次門檻與座位高度 |
| assess | `RepEvent` → `Assessment`（正確或錯誤類型清單） | 門檻全部讀 `config.py` |
| feedback | 幀 + 評估 → 疊圖幀 | 大字、高對比；✓ 用線段畫，`putText` 畫不出 ✓ 與中文 |
| summary | 全部 `Assessment` → 摘要畫面 + CSV | 次數、正確數、各錯誤次數 |

## 5. 示範動作：椅子坐站的判斷規則

每一下用狀態機切成 SIT → RISING → STAND → LOWERING → SIT，在每一下結束時依下表判斷。
所有門檻都集中在 `rehab/config.py`，用我們自己錄的影片調整；標「估計」的數值沒有文獻依據，最需要實測調整。
錯誤依下表由上到下的優先順序，一下有多個錯誤時只顯示第一個。

| 錯誤代碼 | 規則 | 量法（側面，取靠鏡頭那一側） | 起始門檻 | 回饋 |
| --- | --- | --- | --- | --- |
| `arm_support` | No arm support | 近側手腕到肩膀的距離 ÷ 軀幹長 | > 0.6 判為用手撐（估計） | 提示：Hands on opposite shoulders |
| `incomplete_stand` | Full stand | 頂點的膝角（髖-膝-踝）與髖角（肩-髖-膝） | 膝 ≥ 165°、髖 ≥ 160°（估計；校正後不超過本人站直時 − 5°）。膝已伸直、只因彎腰使髖角不足時，改判 `not_upright` | 向上箭頭：Stand up tall |
| `not_seated` | Sit back down | 是否回到坐姿門檻，加上髖點接近校正時的座位高度 | 髖點與座位高度差 < 身高 5%（估計） | 向下箭頭：Sit all the way back down |
| `not_upright` | Upright at the top | 頂點的軀幹前傾 | ≤ 15°（估計） | 肩膀處向後箭頭：Chest up, look forward |
| `low_lean` | Enough forward lean | 起身過程中軀幹（肩-髖連線對垂直線）的最大前傾 | ≥ 15°（估計；長者正常約 38–42°。第一批錄影：年輕組員正確 19–31°、故意不前傾 3–10°） | 肩膀處向前箭頭：Nose over toes |
| `fast_lowering` | Controlled lowering | 從站姿門檻降到坐姿門檻的時間 | ≥ 0.45 秒（估計），僅訓練模式（程式量的是兩門檻之間，比完整坐下短。第一批錄影：慢慢坐 0.58–0.92 秒、故意坐太快 0.20–0.28 秒） | 提示：Control the lowering |

計次採個人校正的遲滯門檻：開始前先坐、站各一次，記下兩個膝角，門檻設為「坐姿 + 10°」與「站姿 − 10°」，
依序跨過兩個門檻才算一下；兩門檻之間不改狀態，避免抖動重複計次。新狀態需連續 3 幀才切換。
影片檔預設不做互動校正，改由 `calibration.from_series()` 從整段影片的膝角分布估計。`evaluate.py` 預設用**同一人的
`pN_correct` 影片**來校正他的所有影片（`--calib person`）：只錄一種錯誤的影片（例如整支都沒站直）若拿自己校正，
會把錯誤當成這個人的正常範圍。

原本「前傾 ≤ 45°」已拿掉：長者起身時本來就會前傾約 38–42°，這條規則會把正確動作判錯，
所以改成「起身時要前傾夠」加「站直時要挺胸」兩條。

兩種模式：

- **訓練模式** `--mode train`（demo 主角）：自己的速度慢慢做，檢查上表全部規則，給箭頭與 ✓。
- **測驗模式** `--mode test`：照 [CDC STEADI 30 秒坐站](https://www.cdc.gov/steadi/media/pdfs/STEADI-Assessment-30Sec-508.pdf)，
  只計完整站起的次數，30 秒到時已站起過半也算一下，用手撐就停止並計 0 分，加上 `--age`、`--sex` 時對照年齡性別常模。
  測驗要求越快越好，所以關閉「慢慢坐下」規則。

已知限制：雙手交叉在胸前時遠側手被遮擋，只看近側手腕；visibility 低於門檻的幀不更新狀態也不判斷。

## 6. 實驗設計

測試影片要在 12/12 前錄完並標註，否則算不出 Accuracy；這是整個時程裡最關鍵的一條路徑。
錄影與標註細節見 [data/README.md](../data/README.md)。

**測試資料**

- 錄影者：3–4 位組員（可請家中長輩協助，需取得同意），側面、距離 2–3 公尺、全身入鏡。
- 每人錄：正確 10 下，加上每種錯誤各 5 下，另錄 mixed 10 下。
- 另錄 2–3 段不同光線或衣著的影片測穩定度。
- 標註格式 `data/labels/<video>.csv`：`rep_id,start_frame,end_frame,label`，label 為 `correct` 或錯誤代碼；用 `scripts/label_tool.py` 標註。

**要產出的數字（由 `evaluate.py` 自動產生）**

| 項目 | 指標 | 呈現方式 |
| --- | --- | --- |
| 計次 | 計次準確率 = 1 − \|系統次數 − 標註次數\| / 標註次數；計次 MAE；完全正確的影片比例 | 每段影片一列的表 |
| 錯誤分類 | accuracy、各類 precision / recall / F1（系統的一下與標註的一下用時間 IoU ≥ 0.5 配對） | confusion matrix 圖 |
| 時間 | 每幀 pose 推論 ms、後處理 ms、整體 FPS（平均、中位數、p95） | 表格，註明 CPU、作業系統、模型 lite/full |
| Sample Results | 正確與每種錯誤各一張截圖（含骨架、箭頭、✓） | 簡報一頁拼圖 |

時間用 `time.perf_counter()` 量，pose 與後處理分開，跳過前 10 幀暖機；至少在兩台不同筆電上測。

## 7. 分工與參與比例

五個角色依模組切開、各 20%，負責人請組員自行填上；每個人除了自己的模組，也都要參與錄影和簡報。

| 角色 | 負責模組與工作 | 簡報負責段落 | 負責人 | 比例 |
| --- | --- | --- | --- | --- |
| A 架構與整合 | `main.py`、`capture.py`、`config.py`、README、整合測試、現場 demo 操作 | System Framework | | 20% |
| B 姿態估計 | `pose.py`、`landmarks.py`、`angles.py`、效能量測 | Model and Algorithms（pose 部分） | | 20% |
| C 動作分析 | `counter.py`、`calibration.py`、`assess.py`、門檻調校 | Model and Algorithms（規則部分） | | 20% |
| D 介面與回饋 | `feedback.py`、`summary.py`、demo 影片 | Topic Introduction、Sample Results | | 20% |
| E 實驗與資料 | 錄影規劃、標註、`evaluate.py`、confusion matrix 與時間表 | Experimental Results | | 20% |

比例最後依實際貢獻調整，於 12/15 簡報定稿時確認。

## 8. Repo 結構與開發規範

目前的檔案結構與每個檔案的負責角色見 [AGENTS.md](../AGENTS.md) 與 [README.md](../README.md)。

- 模組之間只傳 `rehab/datatypes.py` 的 dataclass：`PoseFrame` → `FrameFeatures` → `RepEvent` → `Assessment`，
  不傳 MediaPipe 物件，方便單元測試。
- 一個功能一個 branch，透過 PR 合併到 `main`，至少一人 review。
- 程式碼、註解、介面文字一律英文；全組統一 Python 3.12，版本鎖在 `requirements.txt`。
- `main.py --record` 錄下帶疊圖的畫面，直接當 demo 影片素材。

## 9. 風險與備案

| 風險 | 影響 | 備案 |
| --- | --- | --- |
| 系統還沒用真人影片驗證過 | 偵測或計次在實際場景可能不準 | 先錄 1–2 支短片跑 `main.py`，越早發現越早修（Issue #4） |
| 現場鏡頭、光線或場地不配合 | 現場 demo 失敗 | 同一支程式改讀影片檔；事先備好一段標準 demo 影片、一台外接鏡頭、一把椅子 |
| 測試影片錄太晚 | 沒有 Accuracy 數字 | 12/11 就錄第一批，先用少量影片跑通 `evaluate.py` |
| 筆電 CPU 太慢 | FPS 不夠、畫面延遲 | 改用 lite 模型、降到 640×480；簡報如實列出各模型數字 |
| MediaPipe 與 Python 版本不相容 | 組員裝不起來 | 統一 Python 3.12 與 `requirements.txt`；Intel Mac 用 `requirements-intel-mac.txt` |
| 側面視角遠側肢體被遮擋 | 角度跳動、誤判 | 只用近鏡頭一側；低 visibility 的幀不判斷；角度平滑化 |
| 門檻對不同體型不準 | 誤報太多 | 個人校正；門檻集中在 `config.py`，用實測影片調校；簡報誠實說明限制 |
| Repo 是 private | 老師、助教看不到 | 上傳前邀請他們或改為 public（Issue #16） |

安全提醒（README 與程式開頭畫面）：椅子穩固、不會滑動、沒有輪子和扶手，旁邊有人陪同；
胸痛、頭暈、心跳不規則或呼吸困難就立刻停止；本系統不是醫療診斷。

## 10. 調查結果：相關論文與類似軟體

目前找不到成熟的開源 Python「30 秒坐站」專案，也沒有公開、有標註的長者坐站 RGB 影片資料集；
這正是本專題的定位，但也代表一定要自己錄影標註。

### 已採用的做法

- **個人校正的遲滯門檻**：門檻設為「坐姿 + 10°」與「站姿 − 10°」，必須依序跨過兩個門檻才算一下
  （[Cobo 2020](https://doi.org/10.3390/s20205813)，7 位平均 83 歲長者，自動計次與人工完全一致）。
- **只用 x、y 算 2D 角度、只取近鏡頭那一側**：MediaPipe 的深度 z 很不準，準確度也高度依賴視角
  （[Dill 2024](https://doi.org/10.3390/s24237772)）。
- **預期膝角被低估約 5–7°**：門檻要用自己的影片調，所以全身站直的門檻會依校正放寬
  （[Armstrong 2025](https://arxiv.org/abs/2503.14760)）。
- **提示文字停留至少 2 秒**，避免閃爍；畫面上同一時間只顯示一則大字提示。

### 未採用（future work）

- 鏡頭對位檢查（鼻子與兩肩夾角判斷是否側身，[LearnOpenCV AI Fitness Trainer](https://github.com/spmallick/learnopencv/tree/master/AI-Fitness-Trainer-Using-MediaPipe-Analyzing-Squats)）。
- 門檻分「體弱」與「活躍長者」兩組設定。
- 語音提示：主流產品都用語音念次數與一句修正，長者在 2–3 公尺外看不清小字。
- DTW 分數：1 − DTW 距離 / (90° × 角度數 × 路徑長)，與專家評分相關 r = 0.86（[Yu & Xiong 2019](https://doi.org/10.3390/s19132882)）。

### 簡報可引用的基準

| 來源 | 重點 | 用在哪 |
| --- | --- | --- |
| [BlazePose, Bazarevsky 2020](https://arxiv.org/abs/2006.10204) | 33 點、CPU 即時 | Model and Algorithms |
| [Boswell 2023, npj Digit Med](https://doi.org/10.1038/s41746-023-00775-1) | 手機影片量 5 次坐站時間，與動作捕捉 R = 0.997；軀幹角度只有中等一致 | Related work、限制 |
| [Cobo 2020, Sensors](https://doi.org/10.3390/s20205813) | 30 秒坐站自動計次 MAE = 0 | 計次準確率的比較基準 |
| [Ullah 2025, Sci Rep](https://doi.org/10.1038/s41598-025-29062-7) | MediaPipe + 關節角度計次，優於 RepNet | 最接近的相關研究（只看過摘要） |
| [Frailty-Focused Movement Monitoring, Sensors 2025](https://doi.org/10.3390/s25133907) | 單鏡頭、MediaPipe、20 位長者做椅子運動 | 動機與限制（作者與數字待查證） |
| [Liao 2020, IEEE TNSRE](https://doi.org/10.1109/TNSRE.2020.2966249) | 深度學習評分 | 對照「規則式 vs 學習式」 |
| [Biebl 2021, JMIR](https://www.jmir.org/2021/7/e26658) | Kaia App 與物理治療師一致性 0.828 | 商業產品對照 |

引用前請打開原文確認數字；標「只看過摘要」或「待查證」的不要直接引用數字。

### 類似軟體

| 名稱 | 類型 | 可借鏡 | 不足 |
| --- | --- | --- | --- |
| [LearnOpenCV AI Fitness Trainer](https://github.com/spmallick/learnopencv/tree/master/AI-Fitness-Trainer-Using-MediaPipe-Analyzing-Squats) | 開源，深蹲 | 三段狀態帶天然遲滯、正確／錯誤雙計數器、門檻獨立檔案 | 針對年輕人、無平滑化、字太小、無授權聲明 |
| [steadyscreen](https://github.com/adityaraut09/steadyscreen) | 開源，30 秒坐站（瀏覽器） | 先做一次練習校正、不確定的次數交給人確認 | 未經驗證 |
| [Exercise-Correction](https://github.com/NgoQuocBao1010/Exercise-Correction) | 開源，MIT，機器學習 | 評估方法與 confusion matrix 寫法 | 需要訓練資料 |
| [Kemtai](https://kemtai.com/product/computer-vision-rehab)、[Hinge Health](https://hingehealth.com/computer-vision)、Kaia、Exer Health | 商業產品 | 即時語音＋畫面提示、每下評分、摘要給治療師 | 黑盒子、準確度多為廠商自述 |

無授權聲明的 repo 只參考做法，不直接複製程式碼。

### 我們的差異化

專為 65 歲以上、做椅子坐站設計；規則透明可調、不需訓練資料；只需筆電鏡頭；有個人校正、遲滯與平滑化；
並且實際量測準確率，這是多數開源專案沒做的。

### 簡報必寫的限制

測試者多為年輕組員而非長者、樣本小、單一 2D 視角、沒有動作捕捉當標準答案。

### 技術實作要點

最重要的一點：新版 MediaPipe 已經移除網路教學常見的 `mp.solutions.pose`，必須改用 Tasks API 的 `PoseLandmarker`，
照舊教學寫會直接出錯（[issue #6192](https://github.com/google-ai-edge/mediapipe/issues/6192)）。

- **版本**：`mediapipe==1.3.0`，支援 Windows、Linux、Apple 晶片 Mac；**Intel Mac 只能用 0.10.21**，要用另一份 requirements。
  不要同時安裝 `opencv-python`，mediapipe 已依賴 `opencv-contrib-python`，兩者會互相衝突。
- **模型**：`.task` 檔已放在 repo 的 `models/`，預設 full，較慢的筆電改 lite
  （[官方 Python 指南](https://developers.google.com/edge/mediapipe/solutions/vision/pose_landmarker/python)）。
- **執行模式**：鏡頭與影片都用 VIDEO 模式（同步、結果可重現），`evaluate.py` 與現場程式共用同一段程式碼。
  時間戳必須嚴格遞增，否則丟出 `ValueError`；每支影片建一個新的 landmarker。
- **速度**：桌機實測 640×480 下 lite 約 8.5 ms、full 約 11.9 ms；一般學生筆電預估 15–40 ms，約 25–60 FPS。
- **角度**：正規化座標要先乘上寬高換成像素再算角度，否則 16:9 畫面角度會錯；左右邊取肩、髖、膝、踝 visibility
  總和較高的一側，差距 > 0.2 才換邊；visibility ≥ 0.5 才算有效點。
- **平滑化**：對角度套 One Euro filter（min_cutoff 1.0、beta 0.02），追蹤中斷或換邊時重設。
- **計次**：新狀態需連續 ≥ 3 幀才切換；遺失點時維持原狀態，超過約 1 秒就丟棄這一下；短於 0.5 秒或長於 10 秒的一下不計。
- **繪圖**：`cv2.putText` 畫不出 ✓ 和中文，✓ 用 `cv2.polylines` 畫，箭頭用 `cv2.arrowedLine`；
  字體 `FONT_HERSHEY_DUPLEX`、先描黑邊再上色。姿態偵測一律用原始畫面，不要先翻轉，否則左右會對調。
- **Windows 鏡頭**：用 `cv2.VideoCapture(i, cv2.CAP_DSHOW)`，先設 MJPG 再設解析度，並印出實際值確認；
  紅外線或虛擬鏡頭會讓編號錯位，用 `--source 1`、`--source 2` 試。錄影的 fps 用實際達到的值。
- **評估**：系統切出的一下與標註的一下用時間 IoU ≥ 0.5 配對，沒配到的分別算多計與漏計；計時跳過前 10 幀暖機，關閉顯示再量。
