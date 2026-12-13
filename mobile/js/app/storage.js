/** Local-only storage. No video, no raw landmarks, no account. */
import { DEFAULT_SETTINGS } from "./settings.js";

const SESSIONS_KEY = "standwell.sessions.v1";
const PROFILE_KEY = "standwell.profile.v1";
const SETTINGS_KEY = "standwell.settings.v1";
// One saved "resume" record: last mode + calibration, so a returning user can
// start in one tap (FEAT-04). Cleared explicitly when the next person uses it.
const RESUME_KEY = "standwell.resume.v1";
const MAX_SESSIONS = 60;

const DEFAULT_PROFILE = {
  age: null,
  sex: "",
  voice: true,
  model: "lite",
};

function read(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function write(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage can be full or disabled (private mode). The app still works in-memory.
  }
}

export class Store {
  constructor() {
    this.sessions = read(SESSIONS_KEY, []);
    this.profile = { ...DEFAULT_PROFILE, ...read(PROFILE_KEY, {}) };
    this.settings = { ...DEFAULT_SETTINGS, ...read(SETTINGS_KEY, {}) };
  }

  get lastSession() {
    return this.sessions.length ? this.sessions[this.sessions.length - 1] : null;
  }

  /** Last mode + calibration to resume from, or null. */
  get resume() {
    const r = read(RESUME_KEY, null);
    return r && typeof r === "object" ? r : null;
  }

  saveResume(mode, calib) {
    if (!mode) return null;
    const entry = { mode, calib: calib ?? null, at: new Date().toISOString() };
    write(RESUME_KEY, entry);
    return entry;
  }

  clearResume() {
    try {
      localStorage.removeItem(RESUME_KEY);
    } catch {
      // ignore
    }
  }

  /**
   * @param {object} summary Session.summary() output (numbers + short labels).
   * @param {object|null} telemetry optional anonymous timing log (FEAT-01).
   */
  addSession(summary, telemetry = null) {
    const entry = {
      savedAt: new Date().toISOString(),
      ...summary,
    };
    if (telemetry) entry.telemetry = telemetry;
    this.sessions.push(entry);
    if (this.sessions.length > MAX_SESSIONS) this.sessions = this.sessions.slice(-MAX_SESSIONS);
    write(SESSIONS_KEY, this.sessions);
    return entry;
  }

  setProfile(patch) {
    this.profile = { ...this.profile, ...patch };
    write(PROFILE_KEY, this.profile);
    return this.profile;
  }

  setSettings(patch) {
    this.settings = { ...this.settings, ...patch };
    write(SETTINGS_KEY, this.settings);
    return this.settings;
  }

  clearSessions() {
    this.sessions = [];
    write(SESSIONS_KEY, this.sessions);
  }

  clearAll() {
    this.sessions = [];
    this.profile = { ...DEFAULT_PROFILE };
    try {
      localStorage.removeItem(SESSIONS_KEY);
      localStorage.removeItem(PROFILE_KEY);
    } catch {
      // ignore
    }
  }

  exportJSON() {
    return JSON.stringify(
      {
        exportedAt: new Date().toISOString(),
        app: "standwell",
        version: 1,
        settings: this.settings,
        sessions: this.sessions,
      },
      null,
      2,
    );
  }

  exportCSV() {
    const fields = [
      "savedAt", "mode", "reps", "correct", "fullStands", "armSupportReps", "score", "timeS",
      "lowPerformance", "confidence", "validRatio", "topTip", "armSupportStop", "trackingLost",
      "halfwayBonus", "timeToFirstRepS", "trackingLostCount", "assistedSteps",
    ];
    const lines = [fields.join(",")];
    for (const s of this.sessions) {
      const tel = s.telemetry || {};
      const row = {
        ...s,
        timeToFirstRepS: tel.timeToFirstRepS ?? null,
        trackingLostCount: tel.tracking_lost_count ?? null,
        assistedSteps: Array.isArray(tel.assisted_steps) ? tel.assisted_steps.join("|") : null,
      };
      lines.push(
        fields
          .map((f) => {
            const v = row[f];
            if (v === null || v === undefined) return "";
            const str = String(v).replace(/"/g, '""');
            return /[",\n]/.test(str) ? `"${str}"` : str;
          })
          .join(","),
      );
    }
    return lines.join("\n");
  }
}

export function downloadText(filename, text, type = "text/plain;charset=utf-8") {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
