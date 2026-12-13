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
      return new CameraError("denied", "瀏覽器沒有授予相機權限。請看下方的檢查步驟。", error);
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

// This is a read-only query, not a permission request. Some browser versions
// do not expose the camera permission or combine OS and site policy here.
export async function readCameraPermission(permissions = globalThis.navigator?.permissions) {
  if (typeof permissions?.query !== "function") return "unknown";
  let timer;
  try {
    const result = await Promise.race([
      permissions.query({ name: "camera" }),
      new Promise((resolve) => { timer = setTimeout(() => resolve(null), 400); }),
    ]);
    return ["granted", "prompt", "denied"].includes(result?.state) ? result.state : "unknown";
  } catch {
    return "unknown";
  } finally {
    clearTimeout(timer);
  }
}

export function cameraPermissionHelp({ code, permission, userAgent = "", embedded = false }) {
  if (!["denied", "policy", "unsupported", "insecure", "foreground"].includes(code)) return null;
  const apple = /iPhone|iPad|iPod/i.test(userAgent);
  const android = /Android/i.test(userAgent);
  const chromeOnApple = apple && /CriOS/i.test(userAgent);
  const status = {
    denied: {
      denied: "瀏覽器回報相機權限目前是「拒絕」，因此可能不會再彈出詢問。",
      granted: "瀏覽器回報此頁有相機權限，但這次仍被裝置或瀏覽環境拒絕。",
      prompt: "瀏覽器尚未取得許可。若按了仍沒跳出提示，請檢查手機給瀏覽器的相機權限。",
      unknown: "無法單靠此頁辨認是網站設定、手機設定，還是 App 內預覽擋住相機。",
    }[permission],
    policy: "這個頁面所在的環境禁止使用相機，重試也不會跳出詢問。",
    unsupported: "目前的頁面不能提出相機請求，請換成手機的正式瀏覽器。",
    insecure: "此頁不是可使用相機的安全網頁，請直接開啟公開的 HTTPS 網址。",
    foreground: "瀏覽器分頁不在前景。請切回坐站好，再按「重試相機」。",
  }[code];
  let next;
  if (code === "foreground") {
    next = "回到這個分頁後，先不要切換 App，等相機畫面出現。";
  } else if (embedded || ["policy", "unsupported", "insecure"].includes(code)) {
    next = "複製坐站好的 HTTPS 網址，直接貼到 Safari 或 Chrome 的網址列。不要從其他 App 的預覽畫面開啟。";
  } else if (apple && !chromeOnApple) {
    next = "Safari：從網址列旁的頁面選單打開「網站設定」，把此站的「相機」設成「允許」。若相機 App 本身不能用，請檢查手機是否有限制。";
  } else if (chromeOnApple) {
    next = "iPhone：到手機的「設定 → App → Chrome」，確認已允許相機。也可以把同一網址貼到 Safari 後重試。";
  } else if (android) {
    next = permission === "denied"
      ? "先檢查 Chrome 的「設定 → 網站設定 → 攝影機」，解除對這個網址的封鎖。\n再到手機「設定 → 應用程式 → Chrome → 權限 → 相機」，選擇使用 App 時允許。"
      : "先到手機「設定 → 應用程式 → Chrome → 權限 → 相機」，選擇使用 App 時允許。若快速設定有「相機存取權」，也要開啟。\n回到 Chrome 網站設定確認此網址沒有被封鎖。";
  } else {
    next = "先確認這個網站的相機權限，再檢查系統有沒有允許目前的瀏覽器使用相機。";
  }
  const label = code === "denied" ? `CAM-DENIED / ${permission}` : `CAM-${code.toUpperCase()}`;
  return { status, next, label };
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
    if (document.visibilityState === "hidden") {
      throw new CameraError("foreground", "請切回這個瀏覽器分頁，再重試相機。");
    }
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
      { video: { facingMode: { ideal: "user" } }, audio: false },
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
