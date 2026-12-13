/** Camera wrapper with elder-friendly error messages. */
export class Camera {
  constructor() {
    this.stream = null;
  }

  async start(video) {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error("這個瀏覽器不支援相機。請用 Chrome、Edge 或 Safari 開啟。");
    }
    if (!window.isSecureContext) {
      throw new Error("相機需要 HTTPS 或 localhost。請用 https:// 或本機伺服器開啟。");
    }

    const attempts = [
      { video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30, max: 30 } }, audio: false },
      { video: { facingMode: { ideal: "user" } }, audio: false },
      { video: { facingMode: { ideal: "environment" } }, audio: false },
      { video: true, audio: false },
    ];

    let lastError = null;
    for (const constraints of attempts) {
      try {
        this.stream = await navigator.mediaDevices.getUserMedia(constraints);
        break;
      } catch (err) {
        lastError = err;
      }
    }
    if (!this.stream) {
      const name = lastError?.name || "";
      if (name === "NotAllowedError") throw new Error("相機權限被拒絕。請在瀏覽器設定允許相機。");
      if (name === "NotFoundError") throw new Error("找不到相機。請確認裝置有鏡頭。");
      if (name === "NotReadableError") throw new Error("相機被其他程式占用。請關閉其他相機 App。");
      throw new Error(`無法開啟相機：${lastError?.message || "未知錯誤"}`);
    }

    video.srcObject = this.stream;
    video.muted = true;
    video.playsInline = true;
    await video.play();
    await new Promise((resolve) => {
      if (video.readyState >= 1) return resolve();
      video.onloadedmetadata = () => resolve();
    });
    return { width: video.videoWidth, height: video.videoHeight };
  }

  stop() {
    if (this.stream) {
      for (const track of this.stream.getTracks()) track.stop();
      this.stream = null;
    }
  }
}
