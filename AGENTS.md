# AGENTS.md — 給 AI 助手的專案說明

這份是所有 AI 工具（Claude Code、Codex、Cursor、Copilot、ChatGPT…）共用的專案背景。
組員：請在請 AI 幫忙前，先讓它讀這份檔案（多數工具會自動讀；網頁版 ChatGPT/Claude 請直接貼上或上傳）。
各角色可直接貼給 AI 的任務說明在 [docs/ai-tasks.md](docs/ai-tasks.md)。

## 溝通與語言

- 用**繁體中文**和組員溝通。
- 程式碼、註解、docstring、介面文字、commit 訊息、簡報一律**英文**。
- 寫程式時順便檢查 bug 和容易忽略的問題，發現了要明講，不要默默改掉別人的模組。

## 專案一句話

長者居家復健動作評估系統：一台有鏡頭的筆電，即時判斷長者的**椅子坐站（sit-to-stand）**動作是否正確，
用箭頭與短句提示怎麼改，做對時顯示綠色 ✓ 並計次。國立中正大學「電腦視覺」期末專題（也是 USR 競賽作品）。
這**不是**醫療器材，不做診斷。範圍外：多人、多動作同時、跌倒偵測、正面視角。

## 期限（不可延後）

| 時間 | 事項 |
| --- | --- |
| 12/14（一）晚上 | 程式凍結：之後只修 bug，不加功能 |
| 12/15（二）23:59 | 上傳 PPTX、PDF、Demo 影片、GitHub 連結 |
| 12/16（三）13:15 | 全英文發表，現場執行 + 影片都要，step by step |

時間很緊：**做穩比做多重要**。不要提議大型重構、換框架、改成網頁版或加深度學習訓練。

## 已定案的決策

- 示範動作：**椅子坐站，側面視角**（深蹲只留在 future work；「膝蓋內夾」需要正面視角，不做）。
- 介面：**OpenCV 視窗**，不做網頁。
- 儀表板：只做「本次運動摘要」畫面 + CSV 紀錄；28 天月曆等只放 future work。
- 判斷方法：**規則式**（關節角度門檻），不需要訓練資料。LSTM 只放 future work。DTW 選做。
- 兩種模式：`train`（全部規則、給回饋）與 `test`（CDC STEADI 30 秒坐站測驗，關閉「慢慢坐下」規則）。

## 指令

```bash
pip install -r requirements.txt          # Python 3.12；Intel Mac 用 requirements-intel-mac.txt
python -m pytest -q                      # 單元測試，不需要鏡頭，改完程式一定要跑
python main.py                           # 鏡頭 0，訓練模式，會先校正（坐 2 秒、站 2 秒）
python main.py --source data/videos/x.mp4 --no-display   # 無視窗跑影片
python gui.py                            # 拖入錄好的影片 → 輸出疊圖影片（demo 用，不取代鏡頭版）
python evaluate.py --videos data/videos --labels data/labels   # 產生實驗數字
python scripts/label_tool.py data/videos/x.mp4                 # 標註工具
```

## 架構與資料流

```
capture.Source ──Frame──▶ pose.PoseEstimator ──PoseFrame──▶ angles.FeatureExtractor ──FrameFeatures──▶
counter.SitToStandCounter ──RepEvent──▶ assess.assess() ──Assessment──▶ feedback.Overlay / summary.Summary
```

| 檔案 | 職責 | 負責角色 |
| --- | --- | --- |
| `main.py` | 入口、校正流程、模式切換、錄影、鍵盤 | A |
| `gui.py`、`rehab/video_render.py` | 影片 demo 視窗：錄好的影片 → 疊圖影片 + 摘要畫面（兩階段、整段自動校正） | A |
| `rehab/capture.py` | 鏡頭或影片讀取、時間戳 | A |
| `rehab/config.py` | **所有門檻與參數**（唯一出處） | A（數值由 C 調） |
| `rehab/datatypes.py` | 模組之間傳遞的 dataclass（介面合約） | 全組，改前要先講 |
| `rehab/pose.py` | MediaPipe PoseLandmarker（唯一 import mediapipe 的模組） | B |
| `rehab/landmarks.py` | 33 點索引、選擇面向鏡頭的一側 | B |
| `rehab/angles.py` | 關節角度、軀幹前傾、One Euro 平滑、每幀特徵 | B |
| `rehab/counter.py` | 有限狀態機 + 遲滯門檻 + debounce，切出每一下 | C |
| `rehab/calibration.py` | 個人校正（坐姿／站姿膝角、座位高度） | C |
| `rehab/assess.py` | 規則判斷、錯誤代碼、提示文字、箭頭方向 | C |
| `rehab/feedback.py` | 骨架、箭頭、✓、大字提示的繪圖 | D |
| `rehab/summary.py` | 本次摘要畫面與 CSV | D |
| `evaluate.py` | 計次準確率、confusion matrix、時間 | E |
| `scripts/label_tool.py` | 逐幀標註工具 | E |
| `tests/` | 合成資料的單元測試（`tests/helpers.py` 產生假的膝角序列） | 各模組負責人 |

## 判斷規則（側面視角，取靠鏡頭的一側）

錯誤代碼依**優先順序**排列；一下有多個錯誤時，第一個就是這一下的標籤與畫面提示。

| 代碼 | 意義 | 提示文字 |
| --- | --- | --- |
| `arm_support` | 用手撐 | Hands on opposite shoulders |
| `incomplete_stand` | 沒站直（膝 ≥ 165°、髖 ≥ 160°，校正後放寬；膝已伸直但彎腰時改判 `not_upright`） | Stand up tall |
| `not_seated` | 沒坐回椅子 | Sit all the way back down |
| `not_upright` | 站直時軀幹仍前傾 > 15° | Chest up, look forward |
| `low_lean` | 起身時前傾不足 < 15°（長者正常約 38–42°；年輕組員正確約 19–31°） | Nose over toes |
| `fast_lowering` | 坐下太快：兩門檻之間 < 0.45 秒（僅 train 模式） | Control the lowering |

計次：狀態 `SIT → RISING → STAND → LOWERING → SIT`。門檻由校正決定：坐姿膝角 + 10°、站姿膝角 − 10°（Cobo et al. 2020）。
在 `config.py` 標 `(est.)` 的數值沒有文獻依據，**只能**靠錄影實測調整。

## 一定要知道的坑（AI 最常犯錯的地方）

1. **不要用 `mp.solutions.pose`**：mediapipe 0.10.30 起已移除，網路教學幾乎都是舊寫法。只能用 Tasks API 的
   `mp.tasks.vision.PoseLandmarker`（見 `rehab/pose.py`）。
2. **不要安裝 `opencv-python`**：mediapipe 已依賴 `opencv-contrib-python`，兩個裝在一起會讓 `import cv2` 壞掉。
3. VIDEO 模式的**時間戳必須嚴格遞增**，否則丟 `ValueError`；每支影片要建新的 `PoseEstimator`。
4. 角度要用**像素座標**算（正規化座標的 x、y 分母不同，16:9 畫面角度會歪）；**不要用 z**（單鏡頭深度不準）。
5. **不要在姿態偵測前翻轉畫面**（`cv2.flip`），否則左右顛倒；若要鏡像只在顯示時做。
6. `cv2.putText` **畫不出 ✓ 和中文**：✓ 用 `feedback.check_mark()`（線段），畫面文字一律英文。
7. 被遮擋的點 visibility 很低：`FrameFeatures.valid == False` 時不要拿來判斷，計次器會維持原狀態。
8. Windows 鏡頭用 `cv2.CAP_DSHOW`（已在 `capture.py`），鏡頭編號可能不是 0。

## 寫程式的規則

- **門檻只放 `rehab/config.py`**，不要在其他檔案寫死數字；沒有文獻依據的值標 `(est.)`。
- 模組之間只傳 `rehab/datatypes.py` 的 dataclass，**不要讓 MediaPipe 物件流出 `pose.py`**，這樣其他模組才能不靠鏡頭測試。
- 改 `datatypes.py` 的欄位或任何模組的公開函式簽名前，先告訴使用者這會影響哪些組員的檔案。
- 只改使用者負責的模組；需要動別人的檔案時，先說明原因再改，改動越小越好。
- 新功能或修 bug 要加／改 `tests/` 裡的測試，並跑 `python -m pytest -q` 全部通過。
- 不要新增大型相依套件；需要新套件時先問，並寫進 `requirements.txt`（固定版本）。
- 不要 commit 影片、`outputs/` 或個人資料；標註 CSV 要 commit。
- 一個功能一個 branch，PR 到 `main`，至少一位組員 review。
- 給長者看的介面：一次只顯示一則大字提示、高對比、形狀（箭頭、✓）搭配顏色，不只靠紅綠色。

## 實驗結果需要的數字（`evaluate.py` 產出）

- Accuracy：計次準確率、計次 MAE、錯誤分類 accuracy、各類 precision/recall/F1、confusion matrix
  （系統切出的一下與標註用時間 IoU ≥ 0.5 配對）。
- Time：每幀 pose 推論 ms 與後處理 ms（平均、中位數、p95）、FPS，並寫明測試硬體與模型（lite/full）。
- Sample Results：用 `main.py --record` 錄下的畫面截圖，正確與每種錯誤各一張。
- 簡報必須誠實寫出限制：測試者多為年輕組員、樣本小、單一 2D 視角、沒有動作捕捉的標準答案。

## 參考資料

- [docs/project-plan.md](docs/project-plan.md)：開發計劃書全文（時程、規則與門檻的理由、實驗設計、風險、
  調查到的論文與類似軟體、技術實作要點）。寫簡報的 Related work 與 Limitations 時請先讀這份
- `docs/course_requirements.md`：課程公告與檢查清單
- `docs/poster_zh_A0.pdf`、`docs/poster_en_A0.pdf`：USR 壁報（英文版較舊；壁報上的深蹲與肩關節儀表板已不採用）
- `data/README.md`：錄影與標註規範
