/**
 * Offline app shell for the PWA.
 *
 * Only same-origin GET requests are handled. Videos, camera frames, and any
 * future report uploads never pass through this worker, and no image data is
 * cached: the app stores only numeric session summaries in localStorage.
 */
const VERSION = "standwell-v1.13-public";
// Precache trade-off: with the vendored MediaPipe runtime and both pose models
// the full shell is ~44 MB, which is heavy for a first install. We still
// precache everything: the app must open offline on first launch and every
// mode (camera, 30 s test, demo) must work — e.g. demoing at a venue with no
// reliable Wi-Fi. A runtime warm-up strategy would keep the install light but
// risks an offline session failing on an uncached .wasm/.task fetch, which is
// the worst possible failure in a live demo. The cost is paid once, on install.
const SHELL = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./css/app.css",
  "./css/app.css?v=1.13",
  "./css/report.css",
  "./report.html",
  "./assets/icons/icon-192.png",
  "./assets/icons/icon-512.png",
  "./assets/icons/icon-maskable-192.png",
  "./assets/icons/icon-maskable-512.png",
  "./assets/icons/icon.svg",
  "./assets/icons/icon-maskable.svg",
  "./js/config.js",
  "./js/core/geometry.js",
  "./js/core/oneEuro.js",
  "./js/core/landmarks.js",
  "./js/core/types.js",
  "./js/core/features.js",
  "./js/core/calibration.js",
  "./js/core/counter.js",
  "./js/core/assess.js",
  "./js/core/session.js",
  "./js/core/trackingGuard.js",
  "./js/core/coach.js",
  "./js/core/pipeline.js",
  "./js/core/synthetic.js",
  "./js/platform/camera.js",
  "./js/platform/camera.js?v=1.13",
  "./js/platform/pose.js",
  "./js/app/storage.js",
  "./js/app/settings.js",
  "./js/app/voice.js",
  "./js/app/voice.js?v=1.13",
  "./js/app/draw.js",
  "./js/app/app.js",
  "./js/app/app.js?v=1.13",
  "./js/app/report.js",
  // MediaPipe Tasks Vision runtime (vendored, no CDN). FilesetResolver picks
  // vision_wasm_internal.* for this app; the *_module_internal.* build is not
  // requested anywhere today, but it is vendored, so precache both wasm builds
  // and every code path keeps working offline.
  "./vendor/mediapipe/vision_bundle.mjs",
  "./vendor/mediapipe/wasm/vision_wasm_internal.js",
  "./vendor/mediapipe/wasm/vision_wasm_internal.wasm",
  "./vendor/mediapipe/wasm/vision_wasm_module_internal.js",
  "./vendor/mediapipe/wasm/vision_wasm_module_internal.wasm",
  // Pose models: lite is the default, full is a user option in settings.
  "./assets/models/pose_landmarker_lite.task",
  "./assets/models/pose_landmarker_full.task",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(VERSION)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key.startsWith("standwell-") && key !== VERSION).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Revalidate every navigation online. Keep separate offline copies of
  // the app and report, so visiting the report won't replace the home screen.
  if (request.mode === "navigate") {
    const scope = new URL(self.registration.scope);
    const path = url.pathname.slice(scope.pathname.length);
    const shell = path === "" || path === "index.html" || path === "index"
      ? "./index.html" : /^report(?:\.html)?$/.test(path) ? "./report.html" : null;
    if (!shell) return;
    event.respondWith(fetch(request, { cache: "no-cache" }).catch(async () => {
      const cache = await caches.open(VERSION);
      return (await cache.match(shell)) || Response.error();
    }));
    return;
  }

  event.respondWith(
    caches.match(request).then(
      (cached) =>
        cached ||
        fetch(request)
          .then((response) => {
            if (response.ok && response.type === "basic") {
              const copy = response.clone();
              caches.open(VERSION).then((cache) => cache.put(request, copy)).catch(() => {});
            }
            return response;
          })
          .catch(() => cached),
    ),
  );
});
