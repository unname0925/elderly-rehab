/**
 * StandWell / 坐站好 - mobile app controller.
 *
 * v1 scope: one exercise (sit-to-stand), one side view, on-device inference.
 * This is general wellness / exercise-form feedback, not a medical device.
 */
import { CONFIG } from "../config.js";
import { AssessmentPipeline } from "../core/pipeline.js";
import { PhaseRecorder, fromPhases } from "../core/calibration.js";
import { ARM_SUPPORT, CUES, ERRORS } from "../core/assess.js";
import { RISING } from "../core/counter.js";
import {
  SyntheticSource,
  TimelineFeeder,
  DEMO_KEYS,
  FIVE_KEYS,
  TEST_KEYS,
} from "../core/synthetic.js";
import { STOP_REASONS } from "../core/session.js";
import { TRACKING_HINT, TRACKING_STATE, TrackingGuard } from "../core/trackingGuard.js";
import { LiveCoach } from "../core/coach.js";
import { makeCalibration } from "../core/types.js";
import { Camera, cameraPermissionHelp, readCameraPermission } from "../platform/camera.js?v=1.13";
import { PoseEngine } from "../platform/pose.js";
import { Store, downloadText } from "./storage.js";
import { buildQuickLink, parseDeepLink, resumeMode, weeklyNarrative } from "./settings.js";
import { parseVoiceCommand, Voice, VoiceCommander } from "./voice.js?v=1.13";
import { drawFrame, prepareCanvas } from "./draw.js";

const $ = (id) => document.getElementById(id);
const SCREENS = ["home", "session", "summary", "settings"];
const MODE_LABEL = { train: "訓練", test: "30 秒測驗", "5xSTS": "五次坐站" };
const CONFIDENCE_LABEL = { high: "良好", medium: "普通", low: "偏低" };

// Presentation policy per mode (FEAT-03). The rule engine always emits
// arm_support so the golden vectors stay untouched; this table decides only
// whether a red correction is shown. Standardized tests are always strict.
const FEEDBACK_POLICY = {
  train: { armSupport: "neutral" },
  test: { armSupport: "strict" },
  "5xSTS": { armSupport: "strict" },
};

// Honest sub-label for the one-button home: the two timed tests deliberately
// show no corrective cues, so the button must not pretend they do.
const COACHING_NOTE = {
  train: "會沿途提示動作",
  test: "測驗中不提示",
  "5xSTS": "測驗中不提示",
};

// Shown on the home screen; keep in step with sw.js VERSION for demo sanity checks.
const APP_VERSION = "v1.13";
// A resumed calibration is only reused while it is plausibly the same person
// on the same chair. The age limit lives in config.js (est.).
const RESUME_MAX_AGE_MS = CONFIG.quickMode.calibMaxAgeDays * 24 * 60 * 60 * 1000;
// How long an encouragement line keeps the exercise panel before the live
// coach line takes it back (est.; encourages are short and rare).
const MESSAGE_HOLD_S = 3.0;

// Catch-up ticks with more than this many timeline frames draw only the last
// frame: rendering a 900-frame burst would freeze the tab for seconds. HUD
// and session logic still run for every fed frame.
const SYNTH_RENDER_BURST = 4;

const state = {
  screen: "home",
  mode: "train",
  source: "camera",
  phase: "idle",
  running: false,
  sessionEnded: false,
  raf: null,
  frameIdx: 0,
  lastT: 0,
  lastDetect: 0,
  clockStart: 0,
  video: null,
  camera: new Camera(),
  poseEngine: null,
  cameraAttempt: null,
  cameraDiagnostic: null,
  pipeline: null,
  currentPose: null,
  features: null,
  quality: {},
  luma: 100,
  calib: null,
  calibSit: null,
  calibStand: null,
  phaseT0: 0,
  exerciseStartT: null,
  testT0: null,
  targetReached: false,
  successReached: false,
  synthetic: null,
  synthFeeder: null,
  synthStart: 0,
  cue: null,
  cueCode: null,
  cueUntil: 0,
  checkUntil: 0,
  lastAssessment: null,
  lastSummary: null,
  lastMode: "train",
  lastSource: "camera",
  voice: new Voice(true),
  voiceCommander: null,
  voiceScope: null,
  store: new Store(),
  // FEAT-01: anonymous per-session timing log; never leaves the device.
  appOpenedAt: Date.now(),
  telemetry: null,
  // FEAT-02
  guard: null,
  guidance: null,
  // Live in-movement coaching (training mode); display only.
  liveCoach: null,
  liveCue: null,
  livePending: null,
  messageUntil: 0,
  // FEAT-04
  skipSetup: false,
  pendingStart: null,
};

/* ------------------------------------------------------------------ utils */
function showScreen(name) {
  if ((state.voiceScope === "home" && name !== "home") ||
      (state.voiceScope === "setup" && name !== "session")) stopVoiceCommands();
  state.screen = name;
  for (const s of SCREENS) $(`screen-${s}`).classList.toggle("active", s === name);
  window.scrollTo({ top: 0, behavior: "auto" });
}

function setSessionPanel(which) {
  $("setup-panel").hidden = which !== "setup";
  $("calib-panel").hidden = which !== "calib";
  $("exercise-panel").hidden = which !== "exercise";
}

function toast(message, ms = 2600) {
  const el = $("toast");
  el.textContent = message;
  el.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => {
    el.hidden = true;
  }, ms);
}

function formatDate(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("zh-TW", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatClock(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

/* ------------------------------------------- quick mode / deep links / home */
/**
 * A saved resume record is only reusable when it names a known mode and is
 * recent enough that it is plausibly the same person and chair.
 */
function resumeFresh(resume) {
  if (!resume || typeof resume !== "object") return false;
  if (!MODE_LABEL[resume.mode]) return false;
  const at = Date.parse(resume.at ?? "");
  if (!Number.isFinite(at)) return false;
  return Date.now() - at <= RESUME_MAX_AGE_MS;
}

/** Read `?quick=1&mode=train...` and persist valid values (FEAT-04). */
function applyDeepLink() {
  const patch = parseDeepLink(location.search);
  if (!patch) return false;
  state.store.setSettings(patch);
  return true;
}

/**
 * Render the home screen for either the full menu or the elder quick mode.
 * Quick mode shows one action and one sentence; everything else is behind a
 * 3 s long-press so it cannot be changed by accident.
 */
function renderHome() {
  const quick = Boolean(state.store.settings.quick);
  $("home-actions").hidden = quick;
  $("quick-home").hidden = !quick;
  $("btn-quick-settings").hidden = !quick;
  $("btn-settings-home").hidden = quick;
  $("app-version").textContent = APP_VERSION;
  $("input-quick").checked = quick;
  $("input-strict-arm").checked = Boolean(state.store.settings.strictArm);
  $("input-visitor").checked = Boolean(state.store.settings.visitor);

  if (quick) {
    const mode = resumeMode(state.store.sessions, state.store.settings);
    const resume = state.store.resume;
    const bits = [`今天做：${MODE_LABEL[mode] || mode}`];
    const note = COACHING_NOTE[mode];
    if (note) bits.push(note);
    if (resumeFresh(resume) && resume.mode === mode) bits.push("已記住校正");
    $("quick-start-sub").textContent = bits.join(" · ");
    const narrative = weeklyNarrative(state.store.sessions);
    $("quick-progress").textContent =
      narrative?.text ?? "第一次使用，做 3 下就很好。";
  }
  renderLastSession();
}

/** The single quick-mode action. Reuses the saved calibration when fresh. */
function startQuick() {
  const mode = resumeMode(state.store.sessions, state.store.settings);
  const resume = state.store.resume;
  const calib = resumeFresh(resume) && resume.mode === mode ? resume.calib : null;
  startSession(mode, "camera", calib);
}

/**
 * Pointer long-press with a circular progress ring. Deliberately requires a
 * hold: a tap, a double tap, or a stray touch must not open settings.
 */
function bindLongPress(el, ms, onDone) {
  let startedAt = 0;
  let raf = 0;
  let fired = false;
  const setProgress = (p) => el.style.setProperty("--p", String(Math.min(1, Math.max(0, p))));
  const stop = () => {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    el.classList.remove("pressing");
    setProgress(0);
  };
  const tick = () => {
    const p = (performance.now() - startedAt) / ms;
    setProgress(p);
    if (p >= 1) {
      stop();
      fired = true;
      onDone();
      return;
    }
    raf = requestAnimationFrame(tick);
  };
  el.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    fired = false;
    startedAt = performance.now();
    el.classList.add("pressing");
    setProgress(0);
    if (raf) cancelAnimationFrame(raf);
    raf = requestAnimationFrame(tick);
  });
  for (const name of ["pointerup", "pointercancel", "pointerleave"]) {
    el.addEventListener(name, () => {
      if (!fired) stop();
    });
  }
}

/* --------------------------------------------------------------- telemetry */
/** A fresh anonymous timing log for one session (FEAT-01). */
function newTelemetry() {
  return {
    app_opened: state.appOpenedAt,
    mode_selected: null,
    safety_confirmed: null,
    camera_ready: null,
    first_rep_counted: null,
    session_ended: null,
    tracking_lost_count: 0,
    assisted_steps: [],
  };
}

function markTelemetry(key) {
  if (!state.telemetry) return;
  if (state.telemetry[key] === null || state.telemetry[key] === undefined) {
    state.telemetry[key] = Date.now();
  }
}

/** Telemetry as stored/exported: raw timestamps plus the derived delay. */
function telemetrySnapshot() {
  const t = state.telemetry;
  if (!t) return null;
  const t0 = t.mode_selected;
  const t1 = t.first_rep_counted;
  const ms = Number.isFinite(t0) && Number.isFinite(t1) ? t1 - t0 : null;
  return {
    ...t,
    assisted_steps: [...t.assisted_steps],
    timeToFirstRepS: ms === null ? null : Math.round(ms / 100) / 10,
  };
}

function setCue(text, type, until) {
  state.cue = text;
  state.cueUntil = until;
  const el = $("cue");
  el.textContent = text;
  el.classList.add("show");
  el.classList.toggle("good", type === "good");
  el.classList.toggle("warn", type === "warn");
}

function hideCue() {
  const el = $("cue");
  el.classList.remove("show", "good", "warn");
  el.textContent = "";
}

function expireCue(t) {
  if (state.cue && t > state.cueUntil) {
    state.cue = null;
    state.cueCode = null;
    hideCue();
  }
}

function updateMuteButton() {
  const enabled = state.voice.enabled;
  $("btn-mute").textContent = enabled ? "聲音開" : "聲音關";
  $("btn-mute").setAttribute("aria-pressed", String(!enabled));
}

/* --------------------------------------------------------------- lifecycle */
function init() {
  state.video = $("video");
  prepareCanvas($("stage"), 1280, 720);

  const p = state.store.profile;
  $("input-age").value = p.age ?? "";
  $("input-sex").value = p.sex ?? "";
  $("input-voice").checked = Boolean(p.voice);
  $("input-model").value = p.model || "lite";
  state.voice.setEnabled(Boolean(p.voice));
  updateMuteButton();
  state.voiceCommander = new VoiceCommander();
  state.voiceCommander.onState = (status, code) => {
    if (state.voiceScope) renderVoiceStatus(state.voiceScope, status, code);
  };
  state.voiceCommander.onCommand = handleVoiceCommand;
  if (!state.voiceCommander.supported) renderVoiceStatus("home", "unsupported");

  applyDeepLink();
  bindEvents();
  renderHome();
  showScreen("home");

  if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
    navigator.serviceWorker.register("sw.js?v=1.13").catch(() => {});
  }
}

function bindEvents() {
  $("btn-train").addEventListener("click", () => startSession("train", "camera"));
  $("btn-test").addEventListener("click", () => startSession("test", "camera"));
  $("btn-five").addEventListener("click", () => startSession("5xSTS", "camera"));
  $("btn-demo").addEventListener("click", () => startSession("train", "synthetic"));
  $("btn-five-demo").addEventListener("click", () => startSession("5xSTS", "synthetic"));
  $("btn-test-demo").addEventListener("click", () => startSession("test", "synthetic"));

  // Quick mode (FEAT-04)
  $("btn-quick-start").addEventListener("click", startQuick);
  bindLongPress($("btn-quick-settings"), CONFIG.quickMode.longPressMs, () => {
    renderHome();
    showScreen("settings");
  });
  $("btn-copy-quick-link").addEventListener("click", copyQuickLink);
  $("btn-reset-last-mode").addEventListener("click", () => {
    state.store.clearResume();
    toast("已清除上次模式與校正，換人使用時請重新校正。");
  });
  $("input-quick").addEventListener("change", () => {
    state.store.setSettings({ quick: $("input-quick").checked });
    toast($("input-quick").checked ? "已開啟簡易模式，首頁只留一顆按鈕。" : "已關閉簡易模式。");
  });
  $("input-strict-arm").addEventListener("change", () => {
    state.store.setSettings({ strictArm: $("input-strict-arm").checked });
    toast(
      $("input-strict-arm").checked
        ? "訓練時會糾正手扶；測驗模式一律嚴格。"
        : "訓練時手扶扶手不再顯示紅字。",
    );
  });
  $("input-visitor").addEventListener("change", () => {
    state.store.setSettings({ visitor: $("input-visitor").checked });
    toast(
      $("input-visitor").checked
        ? "團體篩檢模式：本次結束後不寫入歷史紀錄。"
        : "已恢復寫入個人歷史紀錄。",
    );
  });

  $("btn-voice-mic").addEventListener("click", () => toggleVoiceCommands("home"));
  $("btn-setup-mic").addEventListener("click", () => toggleVoiceCommands("setup"));

  $("btn-safety-confirm").addEventListener("click", confirmSafetyGate);
  $("btn-safety-cancel").addEventListener("click", () => {
    state.pendingStart = null;
    abortSession();
  });

  $("btn-exit").addEventListener("click", () => {
    if (!state.running) {
      abortSession();
      return;
    }
    if (window.confirm("要結束這次運動嗎？")) {
      const hasData = state.pipeline?.session?.reps > 0;
      if (hasData) finishSession("使用者結束");
      else abortSession();
    }
  });

  $("btn-mute").addEventListener("click", () => {
    state.voice.setEnabled(!state.voice.enabled);
    state.store.setProfile({ voice: state.voice.enabled });
    $("input-voice").checked = state.voice.enabled;
    updateMuteButton();
  });

  $("btn-calibrate").addEventListener("click", () => {
    if (!calibrationReady()) return;
    // Preserve the existing manual shortcut when a recent calibration exists.
    if (state.calib) startWithSavedCalibration();
    else startCalibration();
  });
  $("btn-skip-calib").addEventListener("click", () => {
    if (!state.pipeline) return;
    state.calib = null;
    state.pipeline.beginSession(state.mode, null);
    toast("已跳過校正，使用預設門檻。建議之後重新校正。");
    beginExercise(state.lastT, { countdown: usesCountdown(state.mode) });
  });
  $("btn-calib-cancel").addEventListener("click", abortSession);
  $("btn-finish").addEventListener("click", () => finishSession("使用者結束"));
  $("btn-camera-retry").addEventListener("click", () => {
    if (state.screen !== "session" || state.phase !== "setup" || state.source !== "camera" ||
        state.running || state.cameraAttempt || !$("safety-gate").hidden) return;
    // This tap is a new browser gesture, but the same acknowledged safety gate.
    startCamera(state.calib);
  });
  // Preserve the intended mode when the camera fails: a user who pressed
  // 「五次坐站」 must not silently land in a training demo.
  $("btn-demo-fallback").addEventListener("click", () =>
    startSession(state.mode, "synthetic", null, { sameAttempt: true }),
  );
  $("chair-confirm").addEventListener("change", updateSetupUI);

  $("btn-again").addEventListener("click", () => {
    const summary = state.lastSummary;
    if (summary && summary.visitor) {
      // Group screening: clear state and hand the device to the next person.
      state.lastSummary = null;
      startSession(state.lastMode, state.lastSource);
      return;
    }
    startSession(state.lastMode, state.lastSource);
  });
  $("btn-home").addEventListener("click", () => {
    renderHome();
    showScreen("home");
  });
  $("btn-download").addEventListener("click", downloadReport);
  $("btn-share").addEventListener("click", shareSummary);

  $("btn-settings-home").addEventListener("click", () => showScreen("settings"));
  $("btn-settings-back").addEventListener("click", () => {
    renderHome();
    showScreen("home");
  });

  $("input-age").addEventListener("change", () => {
    const n = Number($("input-age").value);
    state.store.setProfile({ age: Number.isFinite(n) && n >= 40 && n <= 110 ? n : null });
  });
  $("input-sex").addEventListener("change", () => {
    state.store.setProfile({ sex: $("input-sex").value });
  });
  $("input-voice").addEventListener("change", () => {
    state.voice.setEnabled($("input-voice").checked);
    state.store.setProfile({ voice: $("input-voice").checked });
    updateMuteButton();
  });
  $("input-model").addEventListener("change", () => {
    state.store.setProfile({ model: $("input-model").value });
    toast("模型會在下次開始時套用。");
  });

  $("btn-export-all").addEventListener("click", () => {
    downloadText(
      `standwell-all-${new Date().toISOString().slice(0, 10)}.json`,
      state.store.exportJSON(),
      "application/json",
    );
    toast("已匯出全部紀錄。");
  });
  $("btn-export-csv").addEventListener("click", () => {
    if (state.store.sessions.length === 0) {
      toast("還沒有紀錄可以匯出，先完成一次運動吧。");
      return;
    }
    // UTF-8 BOM so Excel shows the Chinese cue text correctly when opening the CSV.
    downloadText(
      `standwell-all-${new Date().toISOString().slice(0, 10)}.csv`,
      `\uFEFF${state.store.exportCSV()}`,
      "text/csv;charset=utf-8",
    );
    toast("已匯出 CSV 紀錄。");
  });
  $("btn-clear-all").addEventListener("click", () => {
    if (!window.confirm("確定刪除這台裝置上的全部紀錄？這個動作無法復原。")) return;
    state.store.clearAll();
    renderLastSession();
    toast("已刪除全部紀錄。");
  });

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      stopVoiceCommands();
      state.voice.cancel();
    }
  });
  window.addEventListener("pagehide", () => {
    if (state.screen === "session" && state.source === "camera") abortSession();
    else stopVoiceCommands();
  });
}

function renderVoiceStatus(scope, status, code) {
  const setup = scope === "setup";
  const btn = $(setup ? "btn-setup-mic" : "btn-voice-mic");
  const label = setup ? btn : $("home-voice-label");
  const statusEl = $(setup ? "setup-voice-status" : "home-voice-status");
  const active = ["starting", "listening", "retrying", "not-ready", "unrecognized"].includes(status);
  btn.disabled = ["unsupported", "camera-first"].includes(status);
  btn.classList.toggle("listening", active);
  btn.setAttribute("aria-pressed", String(active));
  label.textContent = active ? "停止聆聽" : setup ? "開啟語音校正" : "點一下開始聆聽";
  const manual = "也可以手動按「開始校正」。";
  const text = {
    idle: setup ? "完成畫面檢查後，可點上方按鈕再說「開始校正」。" : "",
    "camera-first": "請先允許相機、等畫面出現，再開啟語音校正。",
    starting: "正在開啟麥克風，請在瀏覽器提示中允許。",
    listening: setup ? "正在聆聽。完成畫面檢查後，請說「開始校正」。" : "正在聆聽。請說「開始訓練」。",
    retrying: "正重新接續語音聆聽，請稍等。",
    "not-ready": "聽到了，但還沒準備好。請完成畫面檢查及椅子確認，再說一次。",
    unrecognized: setup ? "沒聽到「開始校正」，請再說一次。" : "沒聽清楚，請說「開始訓練」。",
    timeout: setup ? "已停止聆聽。可以重新開啟語音，或手動按「開始校正」。" : "已停止聆聽，可再點一次語音按鈕。",
    unsupported: setup ? "這個瀏覽器不支援語音辨識。" + manual : "這個瀏覽器不支援語音辨識，請手動按「開始訓練」。",
    error: code === "not-allowed" || code === "service-not-allowed"
      ? "無法使用麥克風，請確認瀏覽器權限。"
      : code === "audio-capture" ? "找不到可用的麥克風。"
      : code === "network" ? "語音辨識服務暫時無法連線。" : "無法開啟語音辨識。",
  }[status] ?? "";
  const message = status === "error" && setup ? text + manual : text;
  if (statusEl.textContent !== message) statusEl.textContent = message;
}

function startVoiceCommands(scope) {
  stopVoiceCommands();
  state.voiceScope = scope;
  // Cancel any synthesized cue before turning on the microphone.
  state.voice.cancel();
  state.voiceCommander.start({ retryOnSilence: scope === "setup" });
}

function stopVoiceCommands() {
  state.voiceCommander?.stop();
  state.voiceScope = null;
}

function toggleVoiceCommands(scope) {
  if (scope === "setup" && (!state.running || state.phase !== "setup")) return;
  if (state.voiceScope === scope && state.voiceCommander.listening) stopVoiceCommands();
  else startVoiceCommands(scope);
}

function handleVoiceCommand(transcript) {
  const command = parseVoiceCommand(transcript);
  if (state.voiceScope === "setup" && state.screen === "session" &&
      state.phase === "setup" && state.mode === "train" && state.source === "camera") {
    if (command === "calibrate") {
      // No queued starts: require readiness now rather than unexpectedly
      // starting later when the image or chair setting changes.
      if (!calibrationReady()) renderVoiceStatus("setup", "not-ready");
      else startCalibration();
    } else {
      renderVoiceStatus("setup", "unrecognized");
    }
    return;
  }
  if (state.voiceScope !== "home" || state.screen !== "home") return;
  if (command === "calibrate" || command === "train") {
    startSession("train", "camera");
  } else if (command === "stop") {
    stopVoiceCommands();
  } else if (command === "help") {
    renderVoiceStatus("home", "listening");
  } else {
    renderVoiceStatus("home", "unrecognized");
  }
}

/* ------------------------------------------------------------------ start */
/**
 * Entry point for every session. Camera sessions pass through the one-tap
 * safety gate first (FEAT-03); demos and the researcher hotkey skip it.
 */
function startSession(mode, source, calib, { sameAttempt = false } = {}) {
  stopVoiceCommands();
  // A camera failure falling back to the demo is still the same attempt: keep
  // the timing log (and the safety confirmation) instead of starting over.
  if (!sameAttempt || !state.telemetry || state.telemetry.session_ended !== null) {
    state.telemetry = newTelemetry();
  }
  markTelemetry("mode_selected");
  if (source === "camera" && !state.skipSetup) {
    state.pendingStart = { mode, source, calib };
    state.mode = mode;
    state.source = source;
    $("safety-gate").hidden = false;
    $("safety-voice-note").hidden = mode !== "train" || !state.voiceCommander.supported;
    showScreen("session");
    state.voice.warmup();
    state.voice.speak("請確認椅子穩固、不會滑動。");
    return;
  }
  doStartSession(mode, source, calib);
}

function confirmSafetyGate() {
  const pending = state.pendingStart;
  if (!pending) return;
  state.pendingStart = null;
  $("safety-gate").hidden = true;
  if (!state.telemetry) state.telemetry = newTelemetry();
  state.telemetry.safety_confirmed = Date.now();
  doStartSession(pending.mode, pending.source, pending.calib);
  // Chair confirmation never requests media. The next, explicit tap requests
  // only camera, without triggering speech synthesis or recognition.
}

function doStartSession(mode, source, calib) {
  state.cameraDiagnostic = null;
  if (state.running || state.cameraAttempt) stopResources();
  state.mode = mode;
  state.source = source;
  state.phase = "setup";
  state.sessionEnded = false;
  state.frameIdx = 0;
  state.lastT = 0;
  state.lastDetect = 0;
  state.calib = calib || null;
  state.calibSit = null;
  state.calibStand = null;
  state.pipeline = null;
  state.currentPose = null;
  state.features = null;
  state.quality = {};
  state.exerciseStartT = null;
  state.testT0 = null;
  state.targetReached = false;
  state.successReached = false;
  state.synthetic = null;
  state.synthFeeder = null;
  state.cue = null;
  state.cueCode = null;
  state.cueUntil = 0;
  state.checkUntil = 0;
  state.lastAssessment = null;
  state.guard = new TrackingGuard(CONFIG);
  state.guidance = null;
  state.liveCoach = new LiveCoach(CONFIG);
  state.liveCue = null;
  state.livePending = null;
  state.messageUntil = 0;

  hideCue();
  $("countdown").hidden = true;
  $("stage-empty").hidden = true;
  $("stage-empty").classList.remove("camera-model-loading");
  $("stage-empty-actions").hidden = true;
  $("camera-help").hidden = true;
  $("setup-error").hidden = true;
  $("chair-confirm").checked = false;
  $("hud-reps").textContent = "0";
  $("hud-correct").textContent = "0";
  $("hud-timer").textContent = "";
  $("exercise-progress").style.width = "0%";
  $("calib-progress").style.width = "0%";
  $("session-title").textContent = MODE_LABEL[mode];
  showScreen("session");
  setSessionPanel("setup");
  $("btn-calibrate").textContent = state.calib ? "開始運動（沿用上次校正）" : "開始校正";
  $("btn-calibrate").disabled = true;
  $("btn-skip-calib").disabled = true;
  $("setup-voice").hidden = !(mode === "train" && source === "camera" && !state.skipSetup);
  renderVoiceStatus("setup", state.voiceCommander.supported ? "camera-first" : "unsupported");
  state.voice.warmup();

  if (source === "synthetic") startSynthetic(calib);
  else if (state.skipSetup) startCamera(calib);
  else showCameraStart();
}

function showCameraStart() {
  state.voice.cancel();
  $("stage-wrap").style.aspectRatio = "16 / 9";
  $("camera-spinner").hidden = true;
  $("stage-empty-text").textContent = "接下來只會請求相機，不會開啟麥克風。";
  $("btn-camera-retry").textContent = "開啟相機";
  $("camera-direct-link").hidden = true;
  $("stage-empty-actions").hidden = false;
  $("stage-empty").hidden = false;
  $("btn-camera-retry").focus({ preventScroll: true });
}

async function startCamera(calib) {
  state.cameraDiagnostic = null;
  const attempt = {};
  state.cameraAttempt = attempt;
  const wasCancelled = () => state.cameraAttempt !== attempt;
  let poseEngine = null;
  let initializingModel = false;
  $("stage-empty").hidden = false;
  $("stage-empty").classList.remove("camera-model-loading");
  $("camera-help").hidden = true;
  $("stage-empty-text").textContent = "正在開啟相機…如果瀏覽器詢問，請點「允許」。";
  $("camera-spinner").hidden = false;
  $("stage-empty-actions").hidden = true;
  $("camera-direct-link").hidden = true;
  $("setup-error").hidden = true;
  $("stage-wrap").style.aspectRatio = "16 / 9";
  prepareCanvas($("stage"), 1280, 720);
  $("stage").getContext("2d").clearRect(0, 0, 1280, 720);

  try {
    const { width, height } = await state.camera.start(state.video);
    if (wasCancelled()) return;
    initializingModel = true;
    prepareCanvas($("stage"), width, height);
    $("stage-wrap").style.aspectRatio = `${width} / ${height}`;
    $("stage-empty").classList.add("camera-model-loading");
    $("stage-empty-text").textContent = "相機已開啟，正在載入動作辨識模型…";
    poseEngine = new PoseEngine();
    await poseEngine.init({
      model: state.store.profile.model || "lite",
      config: CONFIG,
    });
    if (wasCancelled()) return;
    $("stage-empty").hidden = true;
    $("stage-empty").classList.remove("camera-model-loading");
    state.pipeline = new AssessmentPipeline(CONFIG, { mode: state.mode, calib });
    state.poseEngine = poseEngine;
    state.clockStart = performance.now();
    state.lastDetect = 0;
    state.running = true;
    state.raf = requestAnimationFrame(loopCamera);
    setSessionPanel("setup");
    updateSetupUI();
    renderVoiceStatus("setup", state.voiceCommander.supported ? "idle" : "unsupported");
    markTelemetry("camera_ready");
    if (state.skipSetup) {
      // Researcher hotkey: skip the setup/calibration ritual, use defaults.
      state.skipSetup = false;
      state.calib = null;
      beginExercise(0, { countdown: false });
    }
  } catch (err) {
    if (wasCancelled()) return;
    console.error(err);
    state.running = false;
    state.camera.stop();
    const message = initializingModel
      ? "相機能開啟，但動作辨識模型沒有載入成功。請確認網路連線，或重新整理網頁再試。"
      : err?.message || "無法開啟相機。";
    $("stage-empty").hidden = false;
    $("stage-empty").classList.remove("camera-model-loading");
    $("stage-wrap").style.aspectRatio = "16 / 9";
    $("stage-empty-text").textContent = message;
    $("camera-spinner").hidden = true;
    $("btn-camera-retry").textContent = "重試相機";
    $("stage-empty-actions").hidden = false;
    const embedded = window.self !== window.top;
    if (embedded && location.protocol === "https:") {
      $("camera-direct-link").href = location.href;
      $("camera-direct-link").hidden = false;
    }
    $("btn-calibrate").disabled = true;
    $("btn-skip-calib").disabled = true;
    if (!$("setup-voice").hidden && state.voiceCommander.supported) {
      renderVoiceStatus("setup", "camera-first");
    }
    if (!initializingModel) {
      // Keep the retry button responsive. A late diagnostic must not replace
      // the current retry or appear after the person has left setup.
      state.cameraAttempt = null;
      const errorState = { code: err?.code, userAgent: navigator.userAgent, embedded };
      const diagnostic = {};
      state.cameraDiagnostic = diagnostic;
      const render = (permission) => {
        if (state.cameraDiagnostic !== diagnostic) return;
        const help = cameraPermissionHelp({ ...errorState, permission });
        if (!help) return;
        $("camera-help-check").textContent = help.status;
        $("camera-help-next").textContent = help.next;
        $("camera-help-code").textContent = `診斷代碼：${help.label}`;
        $("camera-help").hidden = false;
      };
      render("unknown");
      if (errorState.code === "denied") void readCameraPermission().then(render);
    }
  } finally {
    if (state.poseEngine !== poseEngine) poseEngine?.close();
    if (state.cameraAttempt === attempt) state.cameraAttempt = null;
  }
}

function startSynthetic(calib) {
  prepareCanvas($("stage"), 1280, 720);
  $("stage-wrap").style.aspectRatio = "16 / 9";
  if (calib) {
    state.calib = calib;
  } else {
    state.calib = makeCalibration({
      sitKnee: 92,
      standKnee: 172,
      standHip: 170,
      seatHipY: 485,
      bodyPx: 458,
    });
  }
  state.pipeline = new AssessmentPipeline(CONFIG, {
    mode: state.mode,
    calib: state.calib,
  });
  const fiveDemo = state.mode === "5xSTS";
  const testDemo = state.mode === "test";
  const keys = fiveDemo ? FIVE_KEYS : testDemo ? TEST_KEYS : DEMO_KEYS;
  state.synthetic = new SyntheticSource({ keys });
  state.synthFeeder = new TimelineFeeder({ fps: state.synthetic.fps });
  state.synthStart = performance.now();
  state.running = true;
  $("stage-empty").hidden = true;
  setSessionPanel("exercise");
  $("session-title").textContent = "示範模式";
  if (fiveDemo) {
    // Show the real 5xSTS flow: 3 s countdown, timed reps, auto-end at the
    // 5th seat-return (FIVE_KEYS starts with a 3 s seated lead-in).
    state.phase = "countdown";
    state.phaseT0 = 0;
    $("exercise-title").textContent = "五次坐站示範";
    $("exercise-target").textContent = `${CONFIG.fiveMode.targetReps} 下計時`;
    $("exercise-message").textContent = "看一次：倒數、計時、5 次坐站、自動結束。";
    $("exercise-progress").style.width = "0%";
    $("countdown").hidden = false;
    $("countdown").textContent = String(Math.ceil(CONFIG.fiveMode.countdownS));
  } else if (testDemo) {
    // Same 3 s countdown as the camera path (TEST_KEYS starts with a 3 s
    // seated lead-in), then the regular 30 s timer in handleExercise ends the
    // session with the "30 秒完成" stop reason. No calibration: the synthetic
    // pipeline starts with a fixed calibration.
    beginExercise(0, { countdown: true });
  } else {
    state.phase = "exercise";
    state.exerciseStartT = 0;
    state.pipeline.session.startT = 0;
    $("exercise-title").textContent = "示範模式";
    $("exercise-target").textContent = "完整流程";
    $("exercise-message").textContent = "看一次：正確動作、常見錯誤、最後摘要。";
  }
  state.raf = requestAnimationFrame(loopSynthetic);
}

/* ------------------------------------------------------------------- loops */
function loopCamera(now) {
  if (!state.running) return;
  if (now - state.lastDetect >= 33 && state.video.readyState >= 2) {
    state.lastDetect = now;
    const t = (now - state.clockStart) / 1000;
    let pose = null;
    try {
      pose = state.poseEngine.detect(state.video, t);
    } catch (err) {
      console.error(err);
    }
    handleFrame(pose, t);
  }
  state.raf = requestAnimationFrame(loopCamera);
}

function loopSynthetic(now) {
  if (!state.running) return;
  const t = (now - state.synthStart) / 1000;
  // Fixed-timestep catch-up: a hidden or throttled tab gets rAF ticks far
  // less often than once per 30 Hz frame, so feed every unfed step up to now
  // instead of one frame per tick. Feeding one frame per tick would leave the
  // rep counter's debounce without consecutive frames and finish a hidden
  // demo with 0 reps.
  const steps = state.synthFeeder.steps(t);
  const burst = steps.length > SYNTH_RENDER_BURST;
  for (let k = 0; k < steps.length; k += 1) {
    const stepIdx = steps[k];
    const stepT = stepIdx / state.synthetic.fps;
    handleFrame(state.synthetic.poseAt(stepT, stepIdx), stepT, {
      skipRender: burst && k < steps.length - 1,
    });
    // The 5xSTS auto-end (5th seat-return) and the arm-support abort can fire
    // mid-catch-up; finishSession already stopped the loop.
    if (state.sessionEnded) return;
  }
  // Checked after the catch-up feed so a demo that ran entirely inside one
  // throttled tick still counts its reps before finishing.
  if (t > state.synthetic.duration + 0.8) {
    finishSession("示範完成");
    return;
  }
  state.raf = requestAnimationFrame(loopSynthetic);
}

/* ------------------------------------------------------------------- frame */
function handleFrame(pose, t, { skipRender = false } = {}) {
  if (!state.pipeline || state.sessionEnded) return;
  state.lastT = t;
  state.currentPose = pose;
  const out = state.pipeline.update(pose, state.frameIdx++, t);
  state.features = out.features;

  updateQuality(pose, out.features);

  // FEAT-02: composition guidance + tracking-loss accounting. The guard is
  // fed every frame, including setup frames, so the spoken hint can fire
  // before the user presses start.
  const guard = state.guard?.update(pose, out.features, t) ?? null;
  state.guidance = guard && guard.state !== TRACKING_STATE.OK ? guard : null;
  if (guard) {
    if (guard.episode && state.telemetry) state.telemetry.tracking_lost_count += 1;
    applyGuidance(guard, t);
    if (state.phase === "exercise" && usesCountdown(state.mode) && guard.abort) {
      const session = state.pipeline.session;
      session.trackingLost = true;
      finishSession(
        state.mode === "5xSTS" ? STOP_REASONS.fiveLostTracking : STOP_REASONS.testLostTracking,
      );
      return;
    }
  }

  if (state.phase === "setup") {
    if (state.frameIdx % 6 === 0) updateSetupUI();
  } else if (state.phase === "calib_sit" || state.phase === "calib_stand") {
    handleCalibration(out.features, t);
  } else if (state.phase === "countdown") {
    handleCountdown(t);
  } else if (state.phase === "exercise") {
    handleExercise(out, t);
  }

  if (state.sessionEnded) return;
  // HUD and cue expiry stay per-frame; only the canvas draw is skippable.
  if (!skipRender) renderStage(t);
  updateHud(t);
  expireCue(t);
}

/**
 * Environment feedback: one short sentence + one spoken line, throttled. It
 * never corrects exercise form (that would change a standardized measurement);
 * it only helps the person get into the frame.
 */
function applyGuidance(guard, t) {
  const hint = TRACKING_HINT[guard.state];
  if (!hint) return;
  const inTest = usesCountdown(state.mode) && state.phase === "exercise";
  if (inTest) {
    // During a timed test we only say "I can't see you"; no form coaching.
    $("exercise-message").textContent = "看不到你，請回到畫面中。";
  } else if (state.phase === "setup") {
    $("setup-error").textContent = hint;
    $("setup-error").hidden = false;
  } else if (state.phase === "exercise") {
    $("exercise-message").textContent = hint;
  }
  if (guard.episode) {
    state.voice.speakOnce(
      `track:${guard.state}`,
      hint,
      t,
      CONFIG.tracking.voiceCooldownS,
    );
  }
}

function renderStage(t) {
  // A finished-rep cue (bottom banner + arrow) has priority over the live
  // coach line; both stay silent while environment guidance is on screen.
  const repCue = Boolean(state.cue);
  drawFrame($("stage"), state.source === "camera" ? state.video : null, state.currentPose, state.features, {
    cueCode: state.cueCode,
    cueUntil: state.cueUntil,
    cueArrow: repCue ? null : state.liveCue?.arrow ?? null,
    coach: repCue || state.guidance ? null : state.liveCue,
    checkUntil: state.checkUntil,
    now: t,
    mirror: true,
    showNoPerson: state.phase === "setup",
    guidance: state.guidance,
  });
}

function updateHud(t) {
  const session = state.pipeline?.session;
  if (!session) return;
  $("hud-reps").textContent = String(session.reps);
  $("hud-correct").textContent = String(session.correct);

  let timer = "";
  if (state.phase === "countdown") {
    timer = "";
  } else if (state.mode === "test" && state.testT0 !== null) {
    timer = `${Math.max(0, Math.ceil(CONFIG.testMode.durationS - (t - state.testT0)))}s`;
  } else if (state.mode === "5xSTS" && state.testT0 !== null) {
    // 5xSTS counts UP: the score is the time to finish 5 reps.
    timer = `${Math.max(0, t - state.testT0).toFixed(1)}s`;
  } else if (state.exerciseStartT !== null) {
    timer = formatClock(t - state.exerciseStartT);
  }
  $("hud-timer").textContent = timer;
}

/* ----------------------------------------------------------------- quality */
function updateQuality(pose, features) {
  const chair = Boolean($("chair-confirm").checked);
  if (!pose || !features) {
    state.quality = {
      person: false,
      fullBody: false,
      side: false,
      distance: false,
      light: false,
      chair,
      ratio: 0,
    };
    return;
  }

  const P = pose.points;
  const V = pose.visibility;
  const head = (V[0] ?? 0) >= 0.5;
  const ankle = (V[27] ?? 0) >= 0.5 || (V[28] ?? 0) >= 0.5;
  const bodyH = Math.max(P[27][1], P[28][1]) - P[0][1];
  const ratio = bodyH / Math.max(pose.height, 1);
  const shoulderW = Math.abs(P[11][0] - P[12][0]) / Math.max(bodyH, 1);
  const hipW = Math.abs(P[23][0] - P[24][0]) / Math.max(bodyH, 1);
  const side = shoulderW < 0.28 && hipW < 0.28;
  const light = state.source === "synthetic" ? true : estimateLuma() >= CONFIG.pose.minLuma;

  state.quality = {
    person: Boolean(features.valid),
    fullBody: head && ankle && ratio >= CONFIG.pose.minBodyHeightRatio,
    side,
    distance: ratio >= CONFIG.pose.minBodyHeightRatio && ratio <= CONFIG.pose.maxBodyHeightRatio,
    light,
    chair,
    ratio,
  };
}

function estimateLuma() {
  if (!state.video || state.video.readyState < 2) return state.luma;
  if (state.frameIdx % 15 !== 0) return state.luma;
  try {
    const canvas = $("luma-canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(state.video, 0, 0, canvas.width, canvas.height);
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    let sum = 0;
    for (let i = 0; i < data.length; i += 4) {
      sum += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
    }
    state.luma = sum / (data.length / 4);
  } catch {
    // Cross-origin or unsupported canvas read: do not block the session.
  }
  return state.luma;
}

function calibrationReady() {
  const q = state.quality;
  return Boolean(state.screen === "session" && state.phase === "setup" &&
    state.running && state.pipeline && q.person && q.fullBody && q.light &&
    $("safety-gate").hidden && $("chair-confirm").checked);
}

function updateSetupUI() {
  if (state.source === "camera" && !state.running) return;
  const q = state.quality;
  const rows = [
    ["person", q.person, "看到你"],
    ["body", q.fullBody, "全身入鏡"],
    ["side", q.side, "側面姿勢"],
    ["distance", q.distance, "距離適中"],
    ["light", q.light, "光線足夠"],
  ];
  for (const [key, ok] of rows) {
    const li = document.querySelector(`[data-check="${key}"]`);
    if (!li) continue;
    li.classList.remove("pass", "warn", "fail");
    const em = li.querySelector("em");
    if (ok) {
      li.classList.add("pass");
      em.textContent = "完成";
    } else if (q.person && key !== "person") {
      li.classList.add("warn");
      em.textContent = "調整";
    } else {
      li.classList.add("fail");
      em.textContent = "等待";
    }
  }

  $("btn-calibrate").disabled = !calibrationReady();
  $("btn-skip-calib").disabled = !q.person;

  let message = "";
  if (!q.person) message = "請站到畫面中，讓我看見你。";
  else if (!q.fullBody) message = "請往後退，讓頭到腳都在畫面裡。";
  else if (!q.light) message = "光線不足，請開燈或面向窗戶。";
  else if (!q.chair) message = "請確認椅子穩固、沒有輪子與扶手。";
  else if (!q.side) message = "建議轉成側面，較能看清膝蓋與髖部。";
  else if (!q.distance) message = "請調整距離，讓全身大約佔畫面 2/3。";
  const err = $("setup-error");
  if (message) {
    err.textContent = message;
    err.hidden = false;
  } else {
    err.hidden = true;
  }
}

/* ------------------------------------------------------------- calibration */
/** Skip the two-phase ritual using a calibration saved on an earlier visit. */
function startWithSavedCalibration() {
  if (!state.pipeline) return;
  state.pipeline.beginSession(state.mode, state.calib);
  toast("已沿用上次校正。要重新校正請到設定頁清除上次模式。");
  beginExercise(state.lastT, { countdown: usesCountdown(state.mode) });
}

function startCalibration() {
  if (!calibrationReady()) return;
  stopVoiceCommands();
  state.calib = null;
  state.phase = "calib_sit";
  state.phaseT0 = state.lastT;
  state.calibSit = new PhaseRecorder();
  state.calibStand = null;
  state.pipeline.beginSession(state.mode, null);
  setSessionPanel("calib");
  $("calib-title").textContent = "校正 1／2：坐姿";
  $("calib-step").textContent = "坐姿";
  $("calib-message").textContent = "坐到椅子上，雙手抱胸。";
  $("calib-hint").textContent = "看到「保持不動」時，請維持姿勢 2 秒。";
  $("calib-progress").style.width = "0%";
  state.voice.speak("請坐到椅子上，雙手抱胸。");
}

function handleCalibration(features, t) {
  const elapsed = t - state.phaseT0;
  const PREP = 3;
  const HOLD = 2;
  const total = PREP + HOLD;

  if (state.phase === "calib_sit") {
    if (elapsed < PREP) {
      $("calib-message").textContent = "坐到椅子上，雙手抱胸。";
      $("calib-progress").style.width = `${Math.min(100, (elapsed / total) * 100)}%`;
    } else if (elapsed < total) {
      state.calibSit.add(features);
      $("calib-message").textContent = "保持不動…";
      $("calib-progress").style.width = `${Math.min(100, (elapsed / total) * 100)}%`;
    } else if (state.calibSit.size < CONFIG.safety?.minCalibFrames ?? 10) {
      state.phaseT0 = t;
      state.calibSit = new PhaseRecorder();
      $("calib-message").textContent = "看不到全身，請往後退，再試一次。";
      $("calib-progress").style.width = "0%";
      state.voice.speak("看不到全身，請往後退。");
    } else {
      state.calibStand = new PhaseRecorder();
      state.phase = "calib_stand";
      state.phaseT0 = t;
      $("calib-title").textContent = "校正 2／2：站姿";
      $("calib-step").textContent = "站姿";
      $("calib-message").textContent = "站起來，站直，雙手抱胸。";
      $("calib-hint").textContent = "看到「保持不動」時，請維持姿勢 2 秒。";
      $("calib-progress").style.width = "0%";
      state.voice.speak("站起來，站直，雙手抱胸。");
    }
    return;
  }

  if (state.phase === "calib_stand") {
    if (elapsed < PREP) {
      $("calib-message").textContent = "站起來，站直，雙手抱胸。";
      $("calib-progress").style.width = `${Math.min(100, (elapsed / total) * 100)}%`;
    } else if (elapsed < total) {
      state.calibStand.add(features);
      $("calib-message").textContent = "保持不動…";
      $("calib-progress").style.width = `${Math.min(100, (elapsed / total) * 100)}%`;
    } else if (state.calibStand.size < CONFIG.safety?.minCalibFrames ?? 10) {
      state.phaseT0 = t;
      state.calibStand = new PhaseRecorder();
      $("calib-message").textContent = "看不到全身，請往後退，再試一次。";
      $("calib-progress").style.width = "0%";
      state.voice.speak("看不到全身，請往後退。");
    } else {
      const calib = fromPhases(state.calibSit, state.calibStand, CONFIG.safety?.minCalibFrames ?? 10);
      if (!calib) {
        state.phaseT0 = t;
        state.calibStand = new PhaseRecorder();
        $("calib-message").textContent = "校正失敗，請再站直一次。";
        $("calib-progress").style.width = "0%";
        return;
      }
      state.calib = calib;
      state.store.saveResume(state.mode, calib);
      state.pipeline.beginSession(state.mode, calib);
      $("calib-progress").style.width = "100%";
      state.voice.speak("校正完成。");
      beginExercise(t, { countdown: usesCountdown(state.mode) });
    }
  }
}

/* ---------------------------------------------------------------- exercise */
/** Standardized sessions (30 s test, 5xSTS) share the 3 s countdown start. */
function usesCountdown(mode) {
  return mode === "test" || mode === "5xSTS";
}

function countdownSeconds() {
  return state.mode === "5xSTS" ? CONFIG.fiveMode.countdownS : CONFIG.testMode.countdownS;
}

function beginExercise(t, { countdown = false } = {}) {
  stopVoiceCommands();
  if (countdown) {
    const five = state.mode === "5xSTS";
    state.phase = "countdown";
    state.phaseT0 = t;
    setSessionPanel("exercise");
    $("exercise-title").textContent = MODE_LABEL[state.mode];
    $("exercise-target").textContent = five ? `${CONFIG.fiveMode.targetReps} 下計時` : "30 秒";
    $("exercise-message").textContent = "坐好，雙手抱胸。";
    $("exercise-progress").style.width = "0%";
    $("countdown").hidden = false;
    $("countdown").textContent = String(Math.ceil(countdownSeconds()));
    state.voice.speak("坐好，雙手抱胸。");
    return;
  }

  const five = state.mode === "5xSTS";
  state.phase = "exercise";
  state.exerciseStartT = t;
  state.testT0 = usesCountdown(state.mode) ? t : null;
  state.pipeline.beginSession(state.mode, state.calib);
  state.pipeline.session.startT = t;
  state.liveCoach?.reset();
  state.liveCue = null;
  state.livePending = null;
  setSessionPanel("exercise");
  $("exercise-title").textContent = five
    ? MODE_LABEL[state.mode]
    : state.mode === "test"
      ? "30 秒測驗"
      : "訓練中";
  $("exercise-target").textContent = five
    ? `${CONFIG.fiveMode.targetReps} 下計時`
    : state.mode === "test"
      ? "30 秒"
      : `目標 ${CONFIG.feedback.targetRepsTrain} 下`;
  $("exercise-message").textContent = five
    ? "用平常的速度，連續完成 5 次坐站。"
    : state.mode === "test"
      ? "盡力站起，手臂不要撐。"
      : "慢慢站起來，再慢慢坐回去。";
  $("exercise-progress").style.width = "0%";
  if (usesCountdown(state.mode)) state.voice.speak("開始。");
}

function handleCountdown(t) {
  const elapsed = t - state.phaseT0;
  const cd = countdownSeconds();
  const remaining = Math.ceil(cd - elapsed);
  $("countdown").hidden = false;
  $("countdown").textContent = remaining > 0 ? String(remaining) : "";
  $("exercise-message").textContent = "坐好，雙手抱胸。";
  if (elapsed >= cd) {
    $("countdown").hidden = true;
    beginExercise(t, { countdown: false });
  }
}

function handleExercise(out, t) {
  const { features, rep, assessment } = out;
  const session = state.pipeline.session;
  updateLiveCoach(features, t);

  if (rep && assessment) {
    onAssessment(assessment, t);
    if (state.telemetry && state.telemetry.first_rep_counted === null) {
      state.telemetry.first_rep_counted = Date.now();
    }
    if (state.sessionEnded) return;
  }

  if (state.mode === "test") {
    if (state.testT0 === null) return;
    const elapsed = t - state.testT0;
    if (elapsed >= CONFIG.testMode.durationS) {
      if (
        CONFIG.testMode.halfwayBonus &&
        state.pipeline.counter.state === RISING &&
        features.knee !== null &&
        state.pipeline.counter.riseFraction(features.knee) > 0.5
      ) {
        session.halfwayBonus = 1;
      }
      finishSession(STOP_REASONS.testComplete);
      return;
    }
    if (!state.guidance) {
      $("exercise-message").textContent = `剩餘 ${Math.max(0, Math.ceil(CONFIG.testMode.durationS - elapsed))} 秒`;
    }
    $("exercise-progress").style.width = `${Math.min(100, (elapsed / CONFIG.testMode.durationS) * 100)}%`;
    return;
  }

  if (state.mode === "5xSTS") {
    if (state.testT0 === null) return;
    const elapsed = t - state.testT0;
    // Auto-end: the 5th seat-return completes the protocol. A rep that never
    // sat back down (rebound) still counts, so we end at the first
    // seat-return once targetReps are counted.
    if (rep && rep.reachedSeat && session.reps >= CONFIG.fiveMode.targetReps) {
      // Measure to the seat-return itself, not to this render frame.
      session.endT = rep.endT;
      finishSession(STOP_REASONS.fiveComplete);
      return;
    }
    // Safety cap: never leave a timed test running forever.
    if (elapsed >= CONFIG.fiveMode.safetyCapS) {
      finishSession(`超過 ${CONFIG.fiveMode.safetyCapS} 秒未完成`);
      return;
    }
    if (!state.guidance) {
      $("exercise-message").textContent = `已完成 ${session.reps} 下，目標 ${CONFIG.fiveMode.targetReps} 下。`;
    }
    $("exercise-progress").style.width = `${Math.min(100, (session.reps / CONFIG.fiveMode.targetReps) * 100)}%`;
    return;
  }

  const successReps = CONFIG.training.successReps;
  if (session.reps >= CONFIG.feedback.targetRepsTrain && !state.targetReached) {
    state.targetReached = true;
    $("exercise-message").textContent = `已完成 ${session.reps} 下，做得很好。可以按「結束並看成果」。`;
    state.voice.speak("完成目標，做得很好。");
  } else if (
    !state.targetReached &&
    !state.successReached &&
    session.reps >= successReps
  ) {
    // "A little counts as success" (retention): 3 controlled reps already
    // earn positive feedback; the 8-rep target is still shown as the goal.
    state.successReached = true;
    state.messageUntil = t + MESSAGE_HOLD_S;
    $("exercise-message").textContent = `完成 ${session.reps} 下，今天這樣也很好。想繼續就慢慢做。`;
    state.voice.speak("很好，完成三次。");
  } else if (!state.targetReached && !state.guidance) {
    // The live coach line outranks the static progress text: the person needs
    // to know what to do now, and the HUD already shows the rep count.
    if (state.liveCue && t >= state.messageUntil) {
      $("exercise-message").textContent = state.liveCue.text;
    } else {
      $("exercise-message").textContent =
        session.reps === 0
          ? "慢慢站起來，再慢慢坐回去。"
          : `已完成 ${session.reps} 下，目標 ${CONFIG.feedback.targetRepsTrain} 下。`;
    }
  }
  $("exercise-progress").style.width = `${Math.min(100, (session.reps / CONFIG.feedback.targetRepsTrain) * 100)}%`;
}

/**
 * Per-frame instruction for the movement in progress (training mode only).
 * The timed tests stay silent on purpose: coaching during a standardized test
 * would change the measurement. `liveDwellS` stops the line flickering between
 * two adjacent phases of the same repetition.
 */
function updateLiveCoach(features, t) {
  if (!CONFIG.feedback.liveCoach || state.mode !== "train" || !state.liveCoach) return;
  if (!state.pipeline) return;
  const strictArm =
    Boolean(state.store.settings?.strictArm) ||
    FEEDBACK_POLICY[state.mode]?.armSupport === "strict";
  const next = state.liveCoach.update({
    counterState: state.pipeline.counter.state,
    features,
    strictArm,
    t,
  });
  // The tracking message ("cannot see you") owns the screen while it is up.
  if (state.guidance) return;
  const nextKey = next?.key ?? null;
  if (nextKey === (state.liveCue?.key ?? null)) {
    state.livePending = null;
    return;
  }
  if (!state.livePending || state.livePending.key !== nextKey) {
    state.livePending = { key: nextKey, cue: next, since: t };
    return;
  }
  if (t - state.livePending.since < CONFIG.feedback.liveDwellS) return;
  state.liveCue = state.livePending.cue;
  state.livePending = null;
}

function onAssessment(a, t) {
  state.lastAssessment = a;

  // Standardized tests (30 s, 5xSTS) give no corrective cues during the test:
  // it would change the measured performance.
  if (usesCountdown(state.mode)) {
    const stopOnArmSupport =
      state.mode === "5xSTS" ? CONFIG.fiveMode.stopOnArmSupport : CONFIG.testMode.stopOnArmSupport;
    if (stopOnArmSupport && a.errors.includes(ARM_SUPPORT)) {
      state.pipeline.session.armSupportStop = true;
      finishSession(state.mode === "5xSTS" ? STOP_REASONS.fiveArmSupport : STOP_REASONS.testArmSupport);
      return;
    }
    return;
  }

  // Training-mode feedback policy (FEAT-03): arm support is neutral unless a
  // clinician turned the strict prescription on. The rule output is unchanged
  // (the rep is still labelled arm_support in the record); only the red cue and
  // the corrective voice are suppressed, because most home chairs have
  // armrests and constant correction ends the session.
  const strictArm =
    Boolean(state.store.settings.strictArm) ||
    FEEDBACK_POLICY[state.mode]?.armSupport === "strict";
  const shownErrors = strictArm ? a.errors : a.errors.filter((code) => code !== ARM_SUPPORT);

  if (shownErrors.length === 0) {
    if (a.correct) {
      setCue("做得好！", "good", t + CONFIG.feedback.checkHoldS);
      state.cueCode = null;
      state.checkUntil = t + CONFIG.feedback.checkHoldS;
      state.voice.speak("很好");
    } else {
      // Arm-support-only rep: stay quiet and keep the screen calm.
      hideCue();
      state.cue = null;
      state.cueCode = null;
      state.checkUntil = 0;
    }
    return;
  }

  const code = shownErrors[0];
  setCue(CUES[code], "warn", t + CONFIG.feedback.cueHoldS);
  state.cueCode = code;
  state.checkUntil = 0;
  state.voice.speak(CUES[code]);
}

/* ------------------------------------------------------------------- finish */
function stopResources() {
  stopVoiceCommands();
  state.running = false;
  if (state.raf) cancelAnimationFrame(state.raf);
  state.raf = null;
  state.cameraAttempt = null;
  state.cameraDiagnostic = null;
  state.camera.stop();
  state.poseEngine?.close();
  state.poseEngine = null;
  state.voice.cancel();
}

function finishSession(reason) {
  if (state.sessionEnded) return;
  state.sessionEnded = true;
  const session = state.pipeline?.session;
  const visitor = Boolean(state.store.settings.visitor);

  if (session) {
    // A 5xSTS finish pins endT to the 5th seat-return before calling this;
    // keep that precision, fill in only when the caller did not set it.
    if (session.endT === null) session.endT = state.lastT;
    session.stopReason = reason;
    const summary = session.summary({
      age: state.store.profile.age,
      sex: state.store.profile.sex,
    });
    // Visitor mode is presentation state, not a measurement; it decides whether
    // this session joins the personal history and how the next button reads.
    summary.visitor = visitor;
    state.lastSummary = summary;
    state.lastMode = state.mode;
    state.lastSource = state.source;
    if (state.telemetry) {
      state.telemetry.session_ended = Date.now();
      state.telemetry.mode = state.mode;
    }
    // Group screening must not pollute the 60-session personal history.
    if (!visitor) {
      state.store.addSession(summary, telemetrySnapshot());
      // Remember mode + calibration so the next visit is one tap (FEAT-04).
      if (state.calib) state.store.saveResume(state.mode, state.calib);
    }
  }

  stopResources();
  $("countdown").hidden = true;
  $("safety-gate").hidden = true;
  hideCue();
  showScreen("summary");
  if (state.lastSummary) renderSummary(state.lastSummary);
  $("btn-again").textContent = visitor ? "下一位（清空並重新開始）" : "再來一次";

  if (state.lastSummary) {
    if (state.lastSummary.trackingLost) {
      state.voice.speak("這次看不到你，先不計分，休息一下再試。");
    } else if (state.lastSummary.mode === "test") {
      state.voice.speak(`完成 ${state.lastSummary.score} 下。`);
    } else if (state.lastSummary.mode === "5xSTS" && state.lastSummary.timeS !== null) {
      state.voice.speak(`五次坐站完成，${state.lastSummary.timeS.toFixed(1)} 秒。`);
    } else {
      state.voice.speak("結束，做得很好。");
    }
  }
  state.pipeline = null;
  state.currentPose = null;
  state.features = null;
}

function abortSession() {
  stopResources();
  state.sessionEnded = true;
  state.pipeline = null;
  state.currentPose = null;
  state.features = null;
  state.pendingStart = null;
  state.skipSetup = false;
  $("safety-gate").hidden = true;
  hideCue();
  renderHome();
  showScreen("home");
  toast("已結束。");
}

/* ------------------------------------------------------------------ summary */
function renderSummary(summary) {
  const last = state.store.lastSession;
  const when = formatDate(summary.visitor ? new Date().toISOString() : last?.savedAt);
  $("summary-sub").textContent =
    `${MODE_LABEL[summary.mode]} · ${when} · 追蹤品質 ${CONFIDENCE_LABEL[summary.confidence] || "—"}` +
    (summary.visitor ? " · 團體模式（未寫入歷史）" : "");

  $("sum-reps").textContent = String(summary.reps);
  $("sum-correct").textContent = String(summary.correct);
  $("sum-confidence").textContent = CONFIDENCE_LABEL[summary.confidence] || "—";

  const isTest = summary.mode === "test";
  const isFive = summary.mode === "5xSTS";
  const cutoff = CONFIG.fiveMode.cutoffS;
  const armReps = summary.armSupportReps || 0;

  // Neutral headline instead of an exam-style verdict (FEAT-03).
  const headline = $("sum-headline");
  if (summary.trackingLost) {
    headline.textContent = "這次看不到你，所以先不計分。";
  } else if (summary.mode === "train") {
    headline.textContent = `今日完成 ${summary.reps} 下運動${armReps > 0 ? `（其中 ${armReps} 下有扶手協助）` : ""}。`;
  } else if (isTest && summary.completed) {
    headline.textContent = `30 秒完成 ${summary.score} 下。`;
  } else if (isFive && summary.timeS !== null) {
    headline.textContent = `5 次坐站 ${summary.timeS.toFixed(1)} 秒。`;
  } else if (summary.armSupportStop) {
    headline.textContent = "測驗因手臂支撐停止，這次不計分。";
  } else {
    headline.textContent = `這次完成 ${summary.reps} 下。`;
  }

  const scoreCard = $("sum-score-card");
  if (isTest && summary.trackingLost) {
    // Never print a fabricated 0 from missing data.
    scoreCard.hidden = false;
    $("sum-score").textContent = "—";
    $("sum-score-label").textContent = "未計分（看不見你）";
  } else if (isTest && summary.armSupportStop) {
    scoreCard.hidden = false;
    $("sum-score").textContent = "0";
    $("sum-score-label").textContent = "手臂支撐，0 分";
  } else if (isTest && summary.completed) {
    scoreCard.hidden = false;
    $("sum-score").textContent = String(summary.score);
    $("sum-score-label").textContent = "30 秒分數";
  } else if (isFive && summary.trackingLost) {
    scoreCard.hidden = false;
    $("sum-score").textContent = "未完成";
    $("sum-score-label").textContent = "追蹤中斷";
  } else if (isFive && summary.armSupportStop) {
    scoreCard.hidden = false;
    $("sum-score").textContent = "未完成";
    $("sum-score-label").textContent = "手臂支撐停止";
  } else if (isFive && summary.timeS !== null) {
    scoreCard.hidden = false;
    $("sum-score").textContent = summary.timeS.toFixed(1);
    $("sum-score-label").textContent = "5 次坐站（秒）";
  } else {
    scoreCard.hidden = true;
  }

  const cdc = $("sum-cdc");
  cdc.hidden = !isTest && !isFive;
  if (isFive) {
    // AWGS 2019 cutoff, presented as a self-check reference only (never a
    // diagnosis or a sarcopenia screen; see docs/privacy-and-claims.md).
    const parts = [];
    if (summary.trackingLost) {
      parts.push(
        "<strong>測驗中斷</strong><p>「看不到你」超過 2 秒，這次不列入成績，也不做切點比較。請確認光線與站位後再測一次。</p>",
      );
    } else if (summary.armSupportStop) {
      parts.push(
        "<strong>測驗因手臂支撐停止</strong><p>用手撐著站起來的時間不具參考意義，因此不給時間成績，也不做切點比較。</p>",
      );
    } else if (summary.timeS === null) {
      parts.push(
        "<strong>本次未完成</strong><p>沒有完成標準流程，因此不給時間成績，也不做切點比較。</p>",
      );
    } else {
      parts.push(`<strong>5 次坐站 ${summary.timeS.toFixed(1)} 秒</strong>`);
      parts.push(
        `<p>研究常用切點（AWGS 2019）：${cutoff} 秒以上屬「體能表現偏低」，${cutoff} 秒以內屬「體能表現尚可」。</p>`,
      );
      if (summary.lowPerformance === true) {
        parts.push(
          `<p>本次為 ${cutoff} 秒以上，屬「體能表現偏低」。建議與醫師或物理治療師討論。</p>`,
        );
      } else {
        parts.push(`<p>本次為 ${cutoff} 秒以內，屬「體能表現尚可」。保持下去。</p>`);
      }
    }
    parts.push('<p class="muted">僅供自我了解，非診斷；本產品不是醫療器材。</p>');
    cdc.innerHTML = parts.join("");
  } else if (isTest) {
    const parts = [];
    if (summary.trackingLost) {
      parts.push(
        "<strong>測驗中斷</strong><p>「看不到你」超過 2 秒，這次不列入成績，也不做年齡參考值比較。請確認光線與站位後再測一次。</p>",
      );
    } else if (summary.armSupportStop) {
      parts.push("<strong>測試因手臂支撐停止</strong><p>依 CDC 規則，分數以 0 計，且不做年齡參考值比較。</p>");
    } else if (!summary.completed) {
      parts.push(
        `<strong>本次未完成 30 秒</strong><p>已計 ${summary.fullStands} 下。未完成標準流程，因此不做年齡參考值比較。</p>`,
      );
    } else {
      parts.push(`<strong>30 秒完成 ${summary.score} 下</strong>`);
      if (summary.halfwayBonus) parts.push("<p>時間到時已起身過半，依規則加計 1 下。</p>");
      if (summary.cdc) {
        parts.push(`<p>同年齡／性別參考值：低於 ${summary.cdc.below} 下屬於低於平均。</p>`);
      }
      if (summary.belowAverage === true) {
        parts.push("<p>本次低於同年齡／性別參考值，建議與醫師或物理治療師討論。</p>");
      } else if (summary.belowAverage === false) {
        parts.push("<p>本次達到或高於同年齡／性別參考值。</p>");
      } else {
        parts.push("<p>未填年齡／性別，或年齡超出 60–94 歲常模，因此不做比較。</p>");
      }
    }
    parts.push('<p class="muted">參考值只供自我了解，不是診斷，也不預測跌倒風險。</p>');
    cdc.innerHTML = parts.join("");
  }

  const box = $("sum-errors");
  box.innerHTML = "";
  const counts = summary.errors || {};
  const max = Math.max(1, ...Object.values(counts));
  const shown = ERRORS.filter((code) => (counts[code] || 0) > 0);
  if (shown.length === 0) {
    const p = document.createElement("p");
    p.className = "muted";
    p.textContent = summary.reps ? "這次沒有偵測到需要修正的動作。" : "這次沒有完成任何一下。";
    box.appendChild(p);
  } else {
    for (const code of shown) {
      const row = document.createElement("div");
      row.className = "error-row";
      const label = document.createElement("span");
      label.textContent = CUES[code];
      const count = document.createElement("span");
      count.className = "count";
      count.textContent = `${counts[code]} 次`;
      const bar = document.createElement("div");
      bar.className = "bar";
      const fill = document.createElement("i");
      fill.style.width = `${Math.max(6, (counts[code] / max) * 100)}%`;
      bar.appendChild(fill);
      row.append(label, count, bar);
      box.appendChild(row);
    }
  }

  // Compare with this person's own last session of the same mode. This is the
  // primary narrative for an elder (C6): progress against yourself, never
  // against other people.
  const prev = previousSession(summary.mode);
  const lines = [];
  let compared = false;
  if (summary.trackingLost) {
    // Missing data gets its own explanation; "try 1-2 reps" would misread it as
    // a weak performance.
    lines.push("這次追蹤中斷，先不計分；確認光線與站位後再試一次。");
  } else if (summary.mode === "train" && prev && typeof prev.reps === "number") {
    compared = true;
    if (summary.reps > prev.reps) {
      lines.push(`上次 ${prev.reps} 下，這次 ${summary.reps} 下，有進步。`);
    } else if (summary.reps === prev.reps) {
      lines.push(`上次也是 ${prev.reps} 下，很穩。`);
    } else {
      lines.push(`上次 ${prev.reps} 下，這次 ${summary.reps} 下，慢慢來就好。`);
    }
  }
  if (summary.topTip && !summary.trackingLost) lines.push(`下次最需要注意：${summary.topTip}`);
  else if (summary.reps) lines.push("這次做得很好，保持下去。");
  else if (!summary.trackingLost && !compared) lines.push("先從 1–2 下開始，慢慢來就好。");
  if (summary.confidence === "low" && !summary.trackingLost) {
    lines.push("這次追蹤品質偏低，下次請調整光線與站位。");
  }
  if (summary.visitor) lines.push("團體模式：這次沒有寫入個人歷史紀錄。");
  $("sum-tip").textContent = lines.join(" ");

  renderTrend(summary.mode);
}

/** The most recent stored session of a mode, excluding the one just saved. */
function previousSession(mode) {
  const list = state.store.sessions;
  for (let i = list.length - 2; i >= 0; i -= 1) {
    if (list[i]?.mode === mode) return list[i];
  }
  return null;
}

/** What the trend chart plots for each mode, and its axis label. */
const TREND_METRIC = {
  train: { value: (s) => s.reps, label: "完成下數" },
  test: { value: (s) => (typeof s.score === "number" ? s.score : null), label: "30 秒分數" },
  "5xSTS": {
    value: (s) => (typeof s.timeS === "number" ? Number(s.timeS.toFixed(1)) : null),
    label: "秒數",
  },
};

function renderTrend(mode) {
  const canvas = $("trend-canvas");
  // One measurement per mode: mixing reps, scores, and seconds in one line
  // would make the chart meaningless, so sessions are filtered by mode.
  const metric = TREND_METRIC[mode] || TREND_METRIC.train;
  if ($("trend-label")) $("trend-label").textContent = metric.label;
  const sessions = state.store.sessions
    .filter((s) => s.mode === mode && metric.value(s) !== null)
    .slice(-5);
  const w = Math.max(300, canvas.clientWidth || 600);
  const h = 140;
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  if (sessions.length === 0) {
    ctx.fillStyle = "#6f7d80";
    ctx.font = '15px "Noto Sans TC", sans-serif';
    ctx.fillText("還沒有足夠的紀錄。", 10, h / 2);
    return;
  }

  const pad = 26;
  const values = sessions.map((s) => metric.value(s));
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

  // Point values, drawn above each point. A label must never cover the
  // "最近 5 次" caption in the top-left corner or another label: with very few
  // points the leftmost label lands right there (a single point even sits on
  // the caption's baseline). Try above the point, then below it, and skip a
  // label that would still collide so the caption stays readable.
  ctx.fillStyle = "#6f7d80";
  ctx.font = '12px "Noto Sans TC", sans-serif';
  ctx.textAlign = "left";
  const caption = "最近 5 次";
  ctx.fillText(caption, pad, 16);
  const boxes = [
    { x0: pad - 2, x1: pad + ctx.measureText(caption).width + 2, y0: 0, y1: 22 },
  ];
  const overlaps = (a, b) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;

  ctx.font = '700 13px "Noto Sans TC", sans-serif';
  ctx.textAlign = "center";
  values.forEach((v, i) => {
    const x = xAt(i);
    const y = yAt(v);
    ctx.fillStyle = "#0f6b5c";
    ctx.beginPath();
    ctx.arc(x, y, 5, 0, Math.PI * 2);
    ctx.fill();

    const text = String(v);
    const half = ctx.measureText(text).width / 2 + 2;
    const boxAt = (labelY) => ({ x0: x - half, x1: x + half, y0: labelY - 13, y1: labelY + 4 });
    let labelY = y - 10;
    if (boxes.some((b) => overlaps(boxAt(labelY), b))) {
      // Below the point, kept inside the canvas and clear of the axis line.
      labelY = Math.min(h - 4, y + 21);
      if (boxes.some((b) => overlaps(boxAt(labelY), b))) return;
    }
    boxes.push(boxAt(labelY));
    ctx.fillStyle = "#1d2a2f";
    ctx.fillText(text, x, labelY);
  });
  ctx.textAlign = "left";
}

function renderLastSession() {
  const card = $("last-session-card");
  const last = state.store.lastSession;
  if (!last) {
    card.hidden = true;
    return;
  }
  card.hidden = false;
  $("last-session-date").textContent = formatDate(last.savedAt);
  const body = $("last-session-body");
  body.innerHTML = "";
  // A session without usable tracking has no rep count worth showing; saying
  // "0 下" would read as a failed attempt instead of a paused measurement.
  if (last.trackingLost) {
    const lost = document.createElement("strong");
    lost.textContent = "追蹤中斷，未計分";
    body.append(lost);
    return;
  }
  const strong = document.createElement("strong");
  strong.textContent = String(last.reps);
  const unit = document.createElement("span");
  unit.textContent = "下";
  const sep = document.createElement("span");
  sep.textContent = "·";
  const correct = document.createElement("span");
  correct.textContent = `正確 ${last.correct} 下`;
  body.append(strong, unit, sep, correct);
  if (last.mode === "test" && last.score !== null && last.score !== undefined && last.completed !== false) {
    const score = document.createElement("span");
    score.textContent = `· 30 秒 ${last.score} 下`;
    body.appendChild(score);
  }
  if (last.mode === "5xSTS" && typeof last.timeS === "number") {
    const time = document.createElement("span");
    time.textContent = `· 5 次坐站 ${last.timeS.toFixed(1)} 秒`;
    body.appendChild(time);
  }
}

/* ------------------------------------------------------------------ export */
function downloadReport() {
  if (!state.lastSummary) {
    toast("還沒有可以下載的報告。");
    return;
  }
  const stamp = new Date().toISOString().slice(0, 10);
  downloadText(
    `standwell-report-${stamp}.json`,
    JSON.stringify({ app: "standwell", version: 1, summary: state.lastSummary }, null, 2),
    "application/json",
  );
  toast("報告已下載（JSON）。");
}

/** Copy the one-tap deep link a family member can send over LINE (FEAT-04). */
async function copyQuickLink() {
  const link = buildQuickLink(location.href, state.store.settings);
  try {
    await navigator.clipboard.writeText(link);
    toast("已複製一鍵連結，傳給長輩後打開即可。");
  } catch {
    toast(link);
  }
}

async function shareSummary() {
  if (!state.lastSummary) {
    toast("還沒有可以分享的摘要。");
    return;
  }
  const s = state.lastSummary;
  let text;
  if (s.trackingLost) {
    text = "坐站好：這次「看不到你」超過 2 秒，未計分（這不是 0 分），請確認光線與站位後再測一次。";
  } else if (s.mode === "5xSTS") {
    if (s.armSupportStop) {
      text = "坐站好：五次坐站因手臂支撐停止，未完成。";
    } else if (s.timeS !== null) {
      text = `坐站好：5 次坐站完成，時間 ${s.timeS.toFixed(1)} 秒（僅供自我了解，非診斷）。`;
    } else {
      text = "坐站好：本次未完成五次坐站。";
    }
  } else if (s.mode !== "test") {
    const arm = s.armSupportReps ? `，其中 ${s.armSupportReps} 下有扶手協助` : "";
    text = `坐站好：完成 ${s.reps} 下${arm}。`;
  } else if (s.armSupportStop) {
    text = "坐站好：30 秒測驗因手臂支撐停止，分數以 0 計。";
  } else if (s.completed === false) {
    text = `坐站好：本次未完成 30 秒，已計 ${s.fullStands} 下。`;
  } else {
    text = `坐站好：30 秒完成 ${s.score} 下。${
      s.belowAverage === true ? "低於同年齡參考值，建議與專業人員討論。" : ""
    }`;
  }
  try {
    if (navigator.share) {
      await navigator.share({ title: "坐站好摘要", text });
      return;
    }
  } catch {
    // fall through to clipboard
  }
  try {
    await navigator.clipboard.writeText(text);
    toast("摘要已複製，可以貼到 LINE。");
  } catch {
    toast(text);
  }
}

/* -------------------------------------------------------------------- boot */
init();
