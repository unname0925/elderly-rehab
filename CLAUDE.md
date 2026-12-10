@AGENTS.md

## Claude Code 補充

- 每次開始前先看 `git status` 和自己所在的 branch；不要直接在 `main` 上改。
- 只有使用者要求時才 commit 或 push。
- 改完程式跑 `python -m pytest -q`；動到畫面時，用 `python main.py --source <影片> --record outputs/check.mp4 --no-display`
  錄一段，再抽幾幀確認畫面。
- 使用者問「我該做什麼」時，先看 `docs/ai-tasks.md` 裡他角色的任務清單。
