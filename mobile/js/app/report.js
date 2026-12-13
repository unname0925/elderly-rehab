/**
 * 表現摘要 (performance summary) page renderer.
 *
 * A standalone, dependency-free page: it reads the same local-only Store the
 * main app uses (js/app/storage.js) and renders one printable document.
 * Nothing leaves the device — printing is the browser's own window.print().
 * DOM code lives only in this app layer; js/core is untouched.
 */
import { Store } from "./storage.js";
import { CUES, ERRORS } from "../core/assess.js";

const $ = (id) => document.getElementById(id);

// Human labels for the known modes. The mode field itself is an opaque
// string (stored by the app layer); anything unknown is rendered exactly as
// stored instead of being dropped.
const MODE_LABELS = { train: "訓練", test: "30 秒測驗", "5xSTS": "五次坐站" };
const CONFIDENCE_LABELS = { high: "良好", medium: "普通", low: "偏低" };

// Keep the printout compact: the table shows the most recent sessions, while
// the error totals and the trend caption always cover every stored session.
const MAX_TABLE_ROWS = 20;
const MAX_TREND_POINTS = 10;

/* ----------------------------------------------------------------- format */
function formatDateTime(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("zh-TW", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

function formatShortDate(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

function modeLabel(mode) {
  if (typeof mode !== "string" || mode === "") return "—";
  return MODE_LABELS[mode] ?? mode;
}

function round1(v) {
  return Math.round(v * 10) / 10;
}

/** Key-number cell: 30 s score when present, 5xSTS time when present, else "—". */
function scoreText(s) {
  // Missing data must never read as a low score.
  if (s.trackingLost) return "追蹤中斷，未計分";
  if (typeof s.score === "number" && Number.isFinite(s.score)) {
    if (s.armSupportStop) return "手臂支撐，0 分";
    if (s.completed === false) return "未完成 30 秒";
    return `${s.score} 分`;
  }
  // 5 次坐站 stores its completion time in seconds as timeS.
  if (typeof s.timeS === "number" && Number.isFinite(s.timeS)) {
    return `${round1(s.timeS)} 秒`;
  }
  return "—";
}

/* ------------------------------------------------------------------ table */
function renderTable(sessions) {
  const tbody = $("history-body");
  tbody.innerHTML = "";
  const recent = sessions.slice(-MAX_TABLE_ROWS).reverse(); // newest first

  for (const s of recent) {
    const tr = document.createElement("tr");

    const tdDate = document.createElement("td");
    tdDate.textContent = formatDateTime(s.savedAt);

    const tdMode = document.createElement("td");
    tdMode.textContent = modeLabel(s.mode);

    const tdReps = document.createElement("td");
    tdReps.className = "num";
    tdReps.textContent = String(s.reps ?? "—");

    const tdCorrect = document.createElement("td");
    tdCorrect.className = "num";
    tdCorrect.textContent = String(s.correct ?? "—");

    const tdScore = document.createElement("td");
    tdScore.textContent = scoreText(s);

    const tdQuality = document.createElement("td");
    const conf = typeof s.confidence === "string" ? s.confidence : null;
    const label = CONFIDENCE_LABELS[conf] ?? "—";
    const pill = document.createElement("span");
    pill.className = conf === "low" ? "q-pill q-low" : "q-pill q-ok";
    pill.textContent = conf === "low" ? `${label} · 僅供參考` : label;
    tdQuality.appendChild(pill);
    if (typeof s.validRatio === "number" && Number.isFinite(s.validRatio)) {
      const small = document.createElement("small");
      small.textContent = `（${Math.round(s.validRatio * 100)}%）`;
      tdQuality.appendChild(small);
    }

    tr.append(tdDate, tdMode, tdReps, tdCorrect, tdScore, tdQuality);
    tbody.appendChild(tr);
  }

  const total = sessions.length;
  $("history-count").textContent =
    total > MAX_TABLE_ROWS
      ? `共 ${total} 筆，顯示最近 ${MAX_TABLE_ROWS} 筆`
      : `共 ${total} 筆`;
}

/* ------------------------------------------------------- per-rep timeline */
/** "correct" or an error code -> short human label. */
function labelText(label) {
  if (label === "correct") return "標準";
  return CUES[label] ?? String(label);
}

/** Collapse consecutive identical per-rep labels into readable ranges. */
export function repTimelineText(labels) {
  const list = Array.isArray(labels) ? labels : [];
  if (list.length === 0) return "";
  const ranges = [];
  list.forEach((label, i) => {
    const last = ranges[ranges.length - 1];
    if (last && last.label === label) last.end = i + 1;
    else ranges.push({ label, start: i + 1, end: i + 1 });
  });
  return ranges
    .map((r) => {
      const span = r.end > r.start ? `第 ${r.start}–${r.end} 下` : `第 ${r.start} 下`;
      return `${span}：${labelText(r.label)}`;
    })
    .join("｜");
}

function renderRepTimeline(sessions) {
  const section = $("sec-reps");
  const repSessions = sessions.filter(
    (s) => Array.isArray(s.repLabels) && s.repLabels.length > 0,
  );
  if (repSessions.length === 0) {
    section.hidden = true;
    return;
  }
  section.hidden = false;
  const s = repSessions[repSessions.length - 1];
  $("reps-meta").textContent = `${modeLabel(s.mode)} · ${formatDateTime(s.savedAt)}`;
  $("rep-timeline").textContent = repTimelineText(s.repLabels);
  $("btn-copy-clinic").onclick = async () => {
    const text = buildClinicText(sessions);
    try {
      await navigator.clipboard.writeText(text);
      $("btn-copy-clinic").textContent = "已複製，可貼到病歷或 LINE";
    } catch {
      // Clipboard can be blocked without HTTPS; show the text in the page.
      $("rep-timeline").textContent = text;
      $("btn-copy-clinic").textContent = "無法自動複製，已顯示於上方";
    }
  };
}

/* --------------------------------------------------- therapist copy text */
function sumField(list, key) {
  return list.reduce((n, s) => n + (Number.isFinite(s?.[key]) ? s[key] : 0), 0);
}

/**
 * Structured plain text for an electronic record or a LINE note (FEAT-06).
 * Deliberately contains no name, no diagnosis, and states its own limits.
 */
export function buildClinicText(sessions, now = new Date()) {
  const day = 24 * 60 * 60 * 1000;
  const from = now.getTime() - 14 * day;
  const recent = (Array.isArray(sessions) ? sessions : []).filter((s) => {
    const t = Date.parse(s?.savedAt ?? "");
    return Number.isFinite(t) && t >= from;
  });
  const train = recent.filter((s) => s.mode === "train");
  const reps = sumField(train, "reps");
  const arm = sumField(train, "armSupportReps");
  const armPct = reps > 0 ? Math.round((arm / reps) * 100) : 0;

  const totals = {};
  for (const s of recent) {
    const counts = s.errors || {};
    for (const code of ERRORS) {
      if (typeof counts[code] === "number") totals[code] = (totals[code] ?? 0) + counts[code];
    }
  }
  const topErrors = ERRORS.filter((c) => (totals[c] ?? 0) > 0)
    .sort((a, b) => totals[b] - totals[a])
    .slice(0, 2)
    .map((code) => `${CUES[code] ?? code}×${totals[code]}`);

  const tests = recent.filter(
    (s) => s.mode === "test" && Number.isFinite(s.score) && s.completed !== false && !s.armSupportStop,
  );
  const bestTest = tests.length ? Math.max(...tests.map((s) => s.score)) : null;
  const fives = recent.filter((s) => s.mode === "5xSTS" && Number.isFinite(s.timeS));
  const bestFive = fives.length ? Math.min(...fives.map((s) => s.timeS)) : null;

  const lines = [
    `坐站好 治療師摘要（近 14 日，共 ${recent.length} 筆）`,
    `訓練：完成 ${reps} 下，其中 ${arm} 下手扶（${armPct}%）。`,
    `最常見提示：${topErrors.length ? topErrors.join("、") : "無"}。`,
    `最佳 30 秒：${bestTest === null ? "無完成紀錄" : `${bestTest} 下`}；` +
      `最佳 5 次坐站：${bestFive === null ? "無完成紀錄" : `${round1(bestFive)} 秒`}。`,
    "僅供運動形式參考，非診斷，也不是醫療器材；數值可能受光線與站位影響。",
  ];
  return lines.join("\n");
}

/* ------------------------------------------------------- aggregate errors */
function renderErrorStats(sessions) {
  const totals = {};
  for (const code of ERRORS) totals[code] = 0;
  for (const s of sessions) {
    const counts = s.errors;
    if (!counts || typeof counts !== "object") continue;
    for (const code of ERRORS) {
      if (typeof counts[code] === "number") totals[code] += counts[code];
    }
  }

  const box = $("report-errors");
  box.innerHTML = "";
  const shown = ERRORS.filter((code) => totals[code] > 0);

  if (shown.length === 0) {
    const p = document.createElement("p");
    p.className = "muted";
    p.textContent = "目前沒有動作提示紀錄。";
    box.appendChild(p);
    $("errors-most").hidden = true;
    return;
  }

  // Same row layout as the per-session summary (js/app/app.js renderSummary).
  const max = Math.max(...shown.map((code) => totals[code]));
  for (const code of shown) {
    const row = document.createElement("div");
    row.className = "error-row";

    const label = document.createElement("span");
    label.textContent = CUES[code] ?? code;

    const count = document.createElement("span");
    count.className = "count";
    count.textContent = `${totals[code]} 次`;

    const bar = document.createElement("div");
    bar.className = "bar";
    const fill = document.createElement("i");
    fill.style.width = `${Math.max(6, (totals[code] / max) * 100)}%`;
    bar.appendChild(fill);

    row.append(label, count, bar);
    box.appendChild(row);
  }

  const most = shown.reduce((a, b) => (totals[a] >= totals[b] ? a : b));
  const tip = $("errors-most");
  tip.textContent = `最常見：${CUES[most] ?? most}（共 ${totals[most]} 次）。`;
  tip.hidden = false;
}

/* ------------------------------------------------------------ 30 s trend */
function renderTrend(sessions) {
  const canvas = $("report-trend-canvas");
  // Only completed, arm-support-free 30 s tests measure standard performance;
  // a 0 from a stopped test or an interrupted run would distort the line.
  const scored = sessions
    .filter(
      (s) =>
        s.mode === "test" &&
        typeof s.score === "number" &&
        Number.isFinite(s.score) &&
        s.completed !== false &&
        !s.armSupportStop,
    )
    .slice(-MAX_TREND_POINTS);

  const w = Math.max(300, canvas.clientWidth || 600);
  const h = 140;
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  if (scored.length === 0) {
    ctx.fillStyle = "#6f7d80";
    ctx.font = '15px "Noto Sans TC", sans-serif';
    ctx.fillText("還沒有可繪製的 30 秒分數。", 10, h / 2);
    return;
  }

  // Same visual language as the summary trend (js/app/app.js renderTrend).
  const pad = 26;
  const values = scored.map((s) => s.score);
  const max = Math.max(1, ...values);
  const n = values.length;
  const xAt = (i) => (n === 1 ? w / 2 : pad + (i / (n - 1)) * (w - pad * 2));
  const yAt = (v) => h - pad - (v / max) * (h - pad * 2);

  ctx.strokeStyle = "#e8e1d4";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(pad, h - pad);
  ctx.lineTo(w - pad, h - pad);
  ctx.stroke();

  ctx.strokeStyle = "#0f6b5c";
  ctx.lineWidth = 3;
  ctx.lineJoin = "round";
  ctx.beginPath();
  values.forEach((v, i) => {
    const x = xAt(i);
    const y = yAt(v);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();

  values.forEach((v, i) => {
    const x = xAt(i);
    const y = yAt(v);
    ctx.fillStyle = "#0f6b5c";
    ctx.beginPath();
    ctx.arc(x, y, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#1d2a2f";
    ctx.font = '700 13px "Noto Sans TC", sans-serif';
    ctx.textAlign = "center";
    ctx.fillText(String(v), x, y - 10);
  });

  // A printed record needs dates; keep the chart clean by labelling at most
  // eight points with the short month/day of each session.
  if (n <= 8) {
    ctx.font = '11px "Noto Sans TC", sans-serif';
    ctx.fillStyle = "#6f7d80";
    scored.forEach((s, i) => {
      const label = formatShortDate(s.savedAt);
      if (label) ctx.fillText(label, xAt(i), h - 8);
    });
  }

  ctx.textAlign = "left";
  ctx.fillStyle = "#6f7d80";
  ctx.font = '12px "Noto Sans TC", sans-serif';
  ctx.fillText(`最近 ${n} 次測驗`, pad, 16);
}

/* ----------------------------------------------------------------- header */
function renderHeaderMeta(store, generatedAt) {
  const gen = $("report-generated");
  gen.textContent = `產生於 ${formatDateTime(generatedAt.toISOString())}`;
  gen.hidden = false;

  // Optional profile only; this page never contains a name field.
  const p = store.profile || {};
  const parts = [];
  if (typeof p.age === "number" && Number.isFinite(p.age)) parts.push(`${p.age} 歲`);
  if (p.sex === "f") parts.push("女");
  else if (p.sex === "m") parts.push("男");
  if (parts.length > 0) {
    const el = $("report-profile");
    el.textContent = `個人資料（選填）：${parts.join(" · ")}`;
    el.hidden = false;
  }
}

/* ------------------------------------------------------------------ boot */
function render() {
  const store = new Store();
  const sessions = (Array.isArray(store.sessions) ? store.sessions : []).filter(
    (s) => s && typeof s === "object",
  );
  const generatedAt = new Date();

  renderHeaderMeta(store, generatedAt);

  const has = sessions.length > 0;
  const empty = $("report-empty");
  empty.hidden = has;
  if (!has) {
    $("report-empty-text").textContent =
      "這台裝置還沒有運動紀錄。完成一次訓練或測驗後，這裡會顯示可列印的表現摘要。";
  }
  $("sec-history").hidden = !has;
  $("sec-errors").hidden = !has;
  $("sec-trend").hidden = !has;
  $("sec-reps").hidden = !has;
  if (!has) return;

  $("errors-range").textContent = `統計範圍：全部 ${sessions.length} 筆紀錄`;
  renderTable(sessions);
  renderRepTimeline(sessions);
  renderErrorStats(sessions);
  renderTrend(sessions);
}

$("btn-print").addEventListener("click", () => window.print());

try {
  render();
} catch (err) {
  console.error(err);
  const empty = $("report-empty");
  empty.hidden = false;
  $("report-empty-text").textContent = "讀取紀錄時發生問題，請重新整理本頁再試一次。";
}
// The inline fallback script in report.html only fires when this module never
// ran (e.g. module loading blocked on file://); reaching this line means the
// module itself executed.
window.__reportReady = true;
