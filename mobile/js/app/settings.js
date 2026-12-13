/**
 * Pure settings/deep-link helpers (FEAT-04).
 *
 * No localStorage, no DOM, no clock reads: everything is passed in, so the app
 * layer can persist these values and the Node test suite can verify them
 * without a browser. The elder-facing quick mode is a single boolean; all the
 * complexity of URL parsing and validation lives here.
 */

export const MODES = ["train", "test", "5xSTS"];

export const DEFAULT_SETTINGS = {
  quick: false, // one-button home for the elder
  strictArm: false, // clinician prescription: correct arm support in training
  visitor: false, // group screening: never write to the 60-session history
  mode: "train", // mode used by the quick-mode start button
  target: 8, // training rep target shown in the UI
};

const INT_RANGE = { target: [1, 20] };

function asBool(value) {
  if (typeof value === "boolean") return value;
  if (value === 1 || value === "1" || value === "true") return true;
  if (value === 0 || value === "0" || value === "false") return false;
  return null;
}

function asInt(value, [lo, hi]) {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  const i = Math.round(n);
  if (i < lo || i > hi) return null;
  return i;
}

/**
 * Keep only known keys with valid values. Unknown keys are dropped so a
 * hand-edited localStorage entry or URL cannot inject arbitrary state.
 * @returns {object} a partial patch (never contains unknown keys)
 */
export function sanitizeSettings(patch) {
  const out = {};
  if (!patch || typeof patch !== "object") return out;
  const bools = ["quick", "strictArm", "visitor"];
  for (const key of bools) {
    const v = asBool(patch[key]);
    if (v !== null) out[key] = v;
  }
  if (typeof patch.mode === "string" && MODES.includes(patch.mode)) out.mode = patch.mode;
  for (const [key, range] of Object.entries(INT_RANGE)) {
    const v = asInt(patch[key], range);
    if (v !== null) out[key] = v;
  }
  return out;
}

/**
 * Parse a deep link such as `?quick=1&mode=train&target=5&strict_arm=0`.
 * Returns null when no recognized parameter is present.
 */
export function parseDeepLink(search) {
  let params;
  try {
    params = new URLSearchParams(search || "");
  } catch {
    return null;
  }
  const raw = {};
  const map = {
    quick: "quick",
    mode: "mode",
    target: "target",
    strict_arm: "strictArm",
    visitor: "visitor",
  };
  let found = false;
  for (const [param, key] of Object.entries(map)) {
    if (!params.has(param)) continue;
    found = true;
    raw[key] = params.get(param);
  }
  if (!found) return null;
  const patch = sanitizeSettings(raw);
  return Object.keys(patch).length ? patch : null;
}

/**
 * Build the one-tap link a therapist or family member can send over LINE.
 * `baseUrl` is normally `location.href`; its query and hash are replaced.
 */
export function buildQuickLink(baseUrl, settings) {
  const url = new URL(baseUrl);
  url.search = "";
  url.hash = "";
  url.searchParams.set("quick", "1");
  url.searchParams.set("mode", settings?.mode ?? DEFAULT_SETTINGS.mode);
  url.searchParams.set("target", String(settings?.target ?? DEFAULT_SETTINGS.target));
  url.searchParams.set("strict_arm", settings?.strictArm ? "1" : "0");
  if (settings?.visitor) url.searchParams.set("visitor", "1");
  return url.toString();
}

/**
 * Mode the quick-start button should use.
 *
 * The configured mode (default "train") wins. It used to be the mode of the
 * last stored session, which meant one 30 s test at the clinic silently turned
 * the elder's single home button into a test with all corrective cues
 * suppressed: they pressed "start", exercised, and the screen said nothing.
 * The history is only consulted for legacy settings that predate the key.
 */
export function resumeMode(sessions, settings) {
  if (MODES.includes(settings?.mode)) return settings.mode;
  const list = Array.isArray(sessions) ? sessions : [];
  for (let i = list.length - 1; i >= 0; i -= 1) {
    const mode = list[i]?.mode;
    if (MODES.includes(mode)) return mode;
  }
  return DEFAULT_SETTINGS.mode;
}

function countBetween(sessions, fromMs, toMs) {
  let n = 0;
  for (const s of Array.isArray(sessions) ? sessions : []) {
    const t = Date.parse(s?.savedAt ?? "");
    if (!Number.isFinite(t)) continue;
    if (t >= fromMs && t < toMs) n += 1;
  }
  return n;
}

/**
 * One-sentence weekly narrative for the home screen (FEAT-04 / retention).
 * Returns { thisWeek, lastWeek, text } or null on a first-ever visit.
 * Deliberately no streak pressure and no comparison with other people.
 */
export function weeklyNarrative(sessions, now = new Date()) {
  const list = Array.isArray(sessions) ? sessions : [];
  if (list.length === 0) return null;
  const nowMs = now.getTime();
  const day = 24 * 60 * 60 * 1000;
  const thisWeek = countBetween(list, nowMs - 7 * day, nowMs + day);
  const lastWeek = countBetween(list, nowMs - 14 * day, nowMs - 7 * day);
  let text;
  if (thisWeek === 0) {
    text = "這週還沒開始，做 3 下就很好。";
  } else if (lastWeek === 0) {
    text = `這週已運動 ${thisWeek} 次，好的開始。`;
  } else if (thisWeek > lastWeek) {
    text = `這週已運動 ${thisWeek} 次，比上週多 ${thisWeek - lastWeek} 次。`;
  } else if (thisWeek === lastWeek) {
    text = `這週已運動 ${thisWeek} 次，和上週一樣穩。`;
  } else {
    text = `這週已運動 ${thisWeek} 次，慢慢來，有做就好。`;
  }
  return { thisWeek, lastWeek, text };
}
