/** Short, slow zh-TW voice cues. Never the only feedback channel. */
export class Voice {
  constructor(enabled = true) {
    this.enabled = enabled;
    this.voice = null;
    this.ready = false;
    // Cooldown map for repeated guidance ("請往後退一步") so a shaky pose does
    // not turn into a nagging loop. Keyed by a caller-chosen string.
    this.lastSpoken = {};
  }

  warmup() {
    if (this.ready || !("speechSynthesis" in window)) return;
    this.ready = true;
    const pick = () => {
      const voices = window.speechSynthesis.getVoices();
      this.voice =
        voices.find((v) => /zh[-_]TW/i.test(v.lang)) ||
        voices.find((v) => /^zh/i.test(v.lang)) ||
        null;
    };
    pick();
    window.speechSynthesis.onvoiceschanged = pick;
  }

  setEnabled(enabled) {
    this.enabled = enabled;
    if (!enabled) this.cancel();
  }

  speak(text) {
    if (!this.enabled || !text || !("speechSynthesis" in window)) return;
    this.warmup();
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = this.voice?.lang || "zh-TW";
      if (this.voice) utter.voice = this.voice;
      utter.rate = 0.88;
      utter.pitch = 1.0;
      utter.volume = 1.0;
      window.speechSynthesis.speak(utter);
    } catch {
      // Voice is an enhancement; ignore failures.
    }
  }

  cancel() {
    try {
      window.speechSynthesis?.cancel();
    } catch {
      // ignore
    }
  }

  /**
   * Speak at most once per key per cooldown window. Used for environment
   * guidance where the same sentence would otherwise repeat every frame.
   * @returns {boolean} whether speech was attempted
   */
  speakOnce(key, text, now, cooldownS) {
    const last = this.lastSpoken[key];
    if (typeof last === "number" && now - last < cooldownS) return false;
    this.lastSpoken[key] = now;
    this.speak(text);
    return true;
  }
}

/** Recognize whole commands only, never a substring of a negated sentence. */
export function parseVoiceCommand(transcript) {
  const text = String(transcript).normalize("NFKC").replace(/[\s\p{P}]/gu, "");
  if (/^(請|请)?(開始|开始)(校正|校準|校准)$/.test(text)) return "calibrate";
  if (/^(請|请)?(開始|开始)(訓練|训练|運動|运动)$/.test(text)) return "train";
  if (/^(請|请)?(結束|结束|停止)$/.test(text)) return "stop";
  if (/^(幫助|帮助)$/.test(text)) return "help";
  return null;
}

/**
 * Opt-in Web Speech listener. The app does not store voice recordings, but
 * depending on browser, its speech service may process audio remotely.
 * One bounded listening window; a browser ending in silence may be retried.
 */
export class VoiceCommander {
  constructor({
    Recognition = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition,
    timeoutMs = 60_000,
    retryDelayMs = 350,
    maxAttempts = 9,
  } = {}) {
    this.Recognition = Recognition;
    this.supported = typeof Recognition === "function";
    this.timeoutMs = timeoutMs;
    this.retryDelayMs = retryDelayMs;
    this.maxAttempts = maxAttempts;
    this.recognition = null;
    this.listening = false;
    this.onCommand = null;
    this.onState = null;
    this.timeout = null;
    this.retry = null;
    this.attempts = 0;
    this.retryOnSilence = false;
  }

  start({ retryOnSilence = false } = {}) {
    if (this.listening) return false;
    if (!this.supported) {
      this.onState?.("unsupported");
      return false;
    }
    this.listening = true;
    this.retryOnSilence = retryOnSilence;
    this.attempts = 0;
    this.timeout = setTimeout(() => this.stop("timeout"), this.timeoutMs);
    return this.open();
  }

  open() {
    this.attempts += 1;
    this.onState?.(this.attempts === 1 ? "starting" : "retrying");
    try {
      const recognition = new this.Recognition();
      this.recognition = recognition;
      const current = () => this.listening && this.recognition === recognition;
      recognition.lang = "zh-TW";
      recognition.continuous = true;
      recognition.interimResults = false;
      recognition.onstart = () => { if (current()) this.onState?.("listening"); };
      recognition.onresult = (event) => {
        for (let i = event.resultIndex ?? 0; current() && i < event.results.length; i++) {
          const result = event.results[i];
          if (result.isFinal === false) continue;
          const transcript = result[0]?.transcript?.trim();
          if (transcript) this.onCommand?.(transcript);
        }
      };
      recognition.onerror = (event) => {
        if (!current()) return;
        // A no-speech error is immediately followed by an end event. Wait
        // for end before retrying rather than starting a second capture.
        if (event.error === "no-speech" && this.retryOnSilence) return;
        this.stop(event.error === "no-speech" ? "timeout" : "error", event.error);
      };
      recognition.onend = () => {
        if (!current()) return;
        this.recognition = null;
        if (this.retryOnSilence && this.attempts < this.maxAttempts) {
          this.onState?.("retrying");
          this.retry = setTimeout(() => {
            if (this.listening) this.open();
          }, this.retryDelayMs);
        } else {
          this.stop("timeout");
        }
      };
      recognition.start();
      return true;
    } catch {
      this.stop("error");
      return false;
    }
  }

  stop(status = "idle", code) {
    if (!this.listening) return;
    this.listening = false;
    clearTimeout(this.timeout);
    clearTimeout(this.retry);
    this.timeout = null;
    this.retry = null;
    const recognition = this.recognition;
    this.recognition = null;
    try {
      // Abort, not stop-to-transcribe: ignore late audio after the user exits.
      if (recognition?.abort) recognition.abort();
      else recognition?.stop();
    } catch {
      // A recognizer may have ended before we explicitly close it.
    }
    this.onState?.(status, code);
  }
}
