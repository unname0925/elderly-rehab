# 各角色的 AI 任務說明

用法：開新的 AI 對話，先貼「共同開場白」，再貼你角色的那一段，最後寫這次要做哪一項。
一次只做一項任務、做完跑測試再開下一項，AI 比較不會亂改。

## 共同開場白（每次都先貼）

```
請先讀 repo 根目錄的 AGENTS.md（網頁版 AI：我已附上檔案）。
我是角色 <A/B/C/D/E>，只負責 AGENTS.md 表格裡我的那幾個檔案。
規則：用繁體中文跟我說明；程式碼、註解、介面文字用英文；門檻只放 rehab/config.py；
不要用 mp.solutions.pose；不要改 rehab/datatypes.py 或別人的檔案，真的需要就先告訴我原因。
改完請跑 python -m pytest -q，並告訴我你改了哪些檔案、怎麼驗證的、還有什麼風險。
截止：12/14 晚上程式凍結，所以請用最小、最穩的改法。
```

## A 架構與整合（main.py、capture.py、config.py、README、現場 demo）

```
這次的任務：<從下面選一項>
1. 在我的筆電上跑 python main.py，鏡頭打不開或畫面不對時幫我排查（鏡頭編號、CAP_DSHOW、解析度實際值）。
2. 在 main.py 加空白鍵暫停／繼續，暫停時畫面顯示 "Paused"。
3. 鏡頭打不開時，自動試 0–3 號鏡頭，並在終端機列出哪些可用。
4. 寫一份 demo 當天的檢查清單（docs/demo-checklist.md）：開機順序、備用影片、備用鏡頭、常見錯誤處理。
5. 把 README 的 Team 表格與成果截圖補齊。
完成標準：pytest 全過；用影片檔 --no-display 跑一次沒有錯誤。
```

## B 姿態估計（pose.py、landmarks.py、angles.py、效能）

```
這次的任務：<從下面選一項>
1. 寫 scripts/plot_angles.py：讀一支影片，畫出每幀的膝角、髖角、軀幹前傾和 valid 狀態隨時間的折線圖，
   存成 PNG，給 C 調門檻用（用 matplotlib；直接重用 PoseEstimator 和 FeatureExtractor）。
2. 用我們錄的影片比較 lite 和 full：每幀 ms、FPS、膝角跳動程度；把結果整理成表格。
3. 檢查 SidePicker 在實際影片裡會不會左右亂跳；若會，調 config 的 side_switch_margin 並說明。
4. 依實際影片調 One Euro 參數（min_cutoff、beta），目標是靜止時角度抖動 < 2°、動作時延遲不明顯。
完成標準：pytest 全過；改參數要附上改前／改後的數字或圖。
```

## C 動作分析（counter.py、calibration.py、assess.py、門檻）

```
這次的任務：<從下面選一項>
1. 用 evaluate.py 跑已標註的影片，找出計次錯誤（多計／漏計）的影片，分析原因並修正 counter 或門檻。
2. 根據 outputs/eval/predictions 與標註比對，調整 config.py 裡標 (est.) 的規則門檻，
   每改一個值都記下改前／改後的 accuracy，最後列成表。
3. 確認「用手撐」的 wrist_ratio 在實際影片中正確與錯誤動作的數值範圍，必要時改規則。
4.（選做）新增 rehab/dtw.py：用 dtaidistance 比較每一下的膝角序列與標準動作，
   分數 = 1 − DTW 距離 / (90° × 角度數 × 路徑長)（Yu & Xiong 2019），並加測試。
完成標準：pytest 全過，新規則都有對應測試；附上調整前後的 evaluate.py 數字。
```

## D 介面與回饋（feedback.py、summary.py、demo 影片）

```
這次的任務：<從下面選一項>
1. 用實際影片檢查箭頭位置與方向是否合理（Stand up tall 向上、Nose over toes 向前…），不對就修。
2. 校正階段加上站位引導：畫面中畫出建議的人體框，提示 "Turn sideways" / "Step back"。
3. 在 main.py 加 --snapshots 參數：每一下結束時把當下疊圖畫面存成 PNG（檔名含錯誤代碼），給簡報的 Sample Results 用。
4. 從 2–3 公尺外檢查文字大小，必要時調整 FeedbackConfig.font_scale，並確認長提示不會超出畫面。
5. 規劃 demo 影片腳本（step by step：校正 → 正確動作 → 每種錯誤各一次 → 摘要），用 main.py --record 錄製。
完成標準：pytest 全過；附上改前／改後的截圖。
```

## E 實驗與資料（錄影、標註、evaluate.py、實驗結果簡報）

```
這次的任務：<從下面選一項>
1. 依 data/README.md 規劃錄影清單與時間表（誰錄、誰演、幾支影片），確保每種錯誤至少 15 下。
2. 標註完成後執行 python evaluate.py，並把 outputs/eval/metrics.json 整理成簡報用的表格
   （計次準確率、MAE、分類 accuracy、各類 precision/recall/F1、pose ms / 後處理 ms / FPS、硬體）。
3. 在 evaluate.py 增加：各受試者分開的計次準確率，以及 lite/full 兩個模型的時間比較表。
4. 檢查標註 CSV 格式與標籤拼字是否都正確（evaluate.py 讀不到會報錯），列出有問題的檔案。
完成標準：數字可由 evaluate.py 重現；簡報寫明測試硬體、受試者人數與限制。
```

## 簡報（全員，12/15）

```
請根據 AGENTS.md、README.md 和 outputs/eval/metrics.json，幫我寫英文簡報大綱，必須包含：
Topic Introduction、System Framework（流程圖）、Model and Algorithms、
Experimental Results（Accuracy、Time、Sample Results）、Job Assignment and Ratio of Participation。
數字只能用 metrics.json 裡的，不要自己編；並列出 Limitations 與 Future Work（深蹲正面視角、DTW/LSTM、語音提示、28 天儀表板）。
```
