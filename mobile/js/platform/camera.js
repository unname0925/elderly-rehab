/** Separate browser/permission failures from playback failures, without recording media. */
const RETRYABLE_CONSTRAINTS = new Set(["OverconstrainedError", "ConstraintNotSatisfiedError", "TypeError"]);

export class CameraError extends Error {
  constructor(code, message, cause) {
    super(message, { cause });
    this.name = "CameraError";
    this.code = code;
  }
}

const cancelled = () => new CameraError("cancelled", "已取消開啟相機。");

function browserSupport() {
  if (!window.isSecureContext) {
    return new CameraError("insecure", "此網址不允許使用相機。請用 Safari 或 Chrome 直接開啟網站的 HTTPS 網址，不要從 ZIP 預覽或 HTTP 網址開啟。");
  }
  const policy = document.permissionsPolicy ?? document.featurePolicy;
  if (typeof policy?.allowsFeature === "function" && !policy.allowsFeature("camera")) {
    return new CameraError("policy", "此預覽或網站禁止使用相機。請離開 App 內的預覽，用 Safari 或 Chrome 直接開啟 HTTPS 網址。");
  }
  if (!navigator.mediaDevices?.getUserMedia) {
    return new CameraError("unsupported", "這個瀏覽環境不能開啟相機。iPhone 請用 Safari、Android 請用 Chrome 直接開啟網址。");
  }
  return null;
}

function captureError(error) {
  switch (error?.name) {
    case "NotAllowedError":
    case "PermissionDeniedError":
    case "SecurityError":
      return new CameraError("denied", "相機沒有取得權限。請到 Safari 或 Chrome 的網站設定允許此網站使用相機，再按「重試相機」。若在 App 內開啟，請改用外部瀏覽器。", error);
    case "NotFoundError":
    case "DevicesNotFoundError":
      return new CameraError("not-found", "找不到可用相機。請確認手機的相機 App 能正常使用，再重試。", error);
    case "NotReadableError":
    case "TrackStartError":
    case "AbortError":
      return new CameraError("unavailable", "相機暫時無法使用。請關閉其他正在使用相機的 App 或分頁後再重試。", error);
    default:
      return new CameraError("capture", "無法啟動相機。請用 Safari 或 Chrome 重新開啟此網站，再按「重試相機」。", error);
  }
}

function stopTracks(stream) {
  stream?.getTracks().forEach((track) => track.stop());
}

// Race a browser operation against a deadline and an explicit app cancellation.
// The getUserMedia prompt can't be aborted by JS; its late result is cleaned up below.
function bounded(operation, signal, ms, timeoutError) {
  if (signal.aborted) return Promise.reject(cancelled());
  return new Promise((resolve, reject) => {
    const onAbort = () => finish(reject, cancelled());
    const finish = (callback, value) => {
      clearTimeout(timer);
      signal.removeEventListener("abort", onAbort);
      callback(value);
    };
    const timer = setTimeout(() => finish(reject, timeoutError), ms);
    signal.addEventListener("abort", onAbort, { once: true });
    Promise.resolve(operation).then(
      (value) => finish(resolve, value),
      (error) => finish(reject, error),
    );
  });
}

function waitForFrame(video, signal) {
  const hasFrame = () => video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0;
  if (hasFrame()) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const events = ["loadeddata", "canplay", "playing", "resize", "timeupdate"];
    const cleanup = () => {
      for (const event of events) video.removeEventListener(event, onFrame);
      signal.removeEventListener("abort", onAbort);
    };
    const onFrame = () => {
      if (!hasFrame()) return;
      cleanup();
      resolve();
    };
    const onAbort = () => {
      cleanup();
      reject(cancelled());
    };
    for (const event of events) video.addEventListener(event, onFrame);
    signal.addEventListener("abort", onAbort, { once: true });
    onFrame();
  });
}

export class Camera {
  constructor({ requestMs = 60_000, previewMs = 10_000 } = {}) {
    this.requestMs = requestMs;
    this.previewMs = previewMs;
    this.request = null;
    this.stream = null;
    this.video = null;
    // Don't stack permission requests while a browser prompt is still open.
    this.pendingCapture = null;
  }

  async start(video) {
    this.stop();
    const incompatible = browserSupport();
    if (incompatible) throw incompatible;
    if (this.pendingCapture) {
      throw new CameraError("permission-pending", "上一次相機權限提示尚未關閉。請先回應瀏覽器的提示，再按「重試相機」。");
    }
    const request = new AbortController();
    const { signal } = request;
    this.request = request;
    this.video = video;
    // Set attributes before attaching the stream so iPhone plays it inline.
    video.muted = true;
    video.defaultMuted = true;
    video.playsInline = true;
    video.autoplay = true;

    const attempts = [
      { video: { facingMode: { ideal: "user" }, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } }, audio: false },
      { video: true, audio: false },
    ];
    try {
      let stream;
      for (const [index, constraints] of attempts.entries()) {
        try {
          const capture = navigator.mediaDevices.getUserMedia(constraints);
          this.pendingCapture = capture;
          const cleanCapture = () => {
            if (this.pendingCapture === capture) this.pendingCapture = null;
          };
          capture.then((value) => {
            cleanCapture();
            if (signal.aborted) stopTracks(value);
          }, cleanCapture);
          stream = await bounded(capture, signal, this.requestMs, new CameraError(
            "permission-timeout", "等候相機權限逾時。請在瀏覽器提示中點「允許」，再按「重試相機」。",
          ));
          break;
        } catch (error) {
          if (error instanceof CameraError) throw error;
          if (index === 0 && RETRYABLE_CONSTRAINTS.has(error?.name)) continue;
          throw captureError(error);
        }
      }
      if (signal.aborted) {
        stopTracks(stream);
        throw cancelled();
      }
      this.stream = stream;
      video.srcObject = stream;
      try {
        await bounded(Promise.all([video.play(), waitForFrame(video, signal)]), signal, this.previewMs,
          new CameraError("preview-timeout", "已取得相機，卻沒有收到畫面。請保持此分頁在前景，再按「重試相機」。"));
      } catch (error) {
        if (error instanceof CameraError) throw error;
        throw new CameraError("preview", "相機已取得權限，但無法顯示畫面。請用 Safari 或 Chrome 重新開啟，再按「重試相機」。", error);
      }
      return { width: video.videoWidth, height: video.videoHeight };
    } catch (error) {
      if (this.request === request) this.stop();
      throw error;
    }
  }

  stop() {
    this.request?.abort();
    this.request = null;
    stopTracks(this.stream);
    this.stream = null;
    if (this.video) {
      this.video.pause();
      this.video.srcObject = null;
      this.video = null;
    }
  }
}
