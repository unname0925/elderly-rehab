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

/**
 * Voice-command listener for hands-free operation (accessibility).
 *
 * Uses the browser's Web Speech API (SpeechRecognition). Some browsers send
 * audio to a cloud service for recognition; the app never stores or uploads
 * audio itself. This is opt-in: the elder taps the microphone button to begin
 * listening, and tapping again stops it. A pulsing ring shows when active.
 *
 * Commands (zh-Hant):
 *   "開始校正" / "開始訓練" / "開始運動"  → open safety gate → calibration
 *   "結束" / "停止"                        → end the current session
 *   "幫助"                                 → speak available commands
 *
 * Display only: nothing here reaches Session/assess. Commands route through
 * the existing startSession/finishSession flows, so the safety gate and chair
 * confirmation still apply.
 */
export class VoiceCommander {
  constructor(voice) {
    this.voice = voice;
    this.recognition = null;
    this.listening = false;
    this.supported = false;
    this.onCommand = null;

    const Constructor =
      typeof globalThis !== "undefined" &&
      (globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition);
    if (Constructor) {
      this.supported = true;
      this.recognition = new Constructor();
      this.recognition.lang = "zh-TW";
      this.recognition.continuous = true;
      this.recognition.interimResults = false;
      this.recognition.onresult = (event) => {
        const transcript = Array.from(event.results)
          .map((r) => r[0].transcript)
          .join("")
          .trim();
        if (!transcript || !this.onCommand) return;
        this.onCommand(transcript);
      };
      this.recognition.onerror = () => {
        // Recognition errors (no mic, network, not allowed) are not failures:
        // voice is an enhancement. Stop listening silently.
        this.stop();
      };
      this.recognition.onend = () => {
        if (this.listening) this.stop();
      };
    }
  }

  /** Start listening for commands. Returns false if unsupported. */
  start() {
    if (!this.supported || !this.recognition || this.listening) return false;
    try {
      this.recognition.start();
      this.listening = true;
      return true;
    } catch {
      return false;
    }
  }

  /** Stop listening. */
  stop() {
    if (!this.recognition) return;
    try {
      this.recognition.stop();
    } catch {
      // ignore
    }
    this.listening = false;
  }

  toggle() {
    return this.listening ? this.stop() || false : this.start();
  }
}
