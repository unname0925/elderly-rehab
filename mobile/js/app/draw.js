/** Canvas rendering: mirrored video, skeleton, joint arrow, green check. */
import { ARROWS } from "../core/assess.js";
import { TRACKING_HINT, TRACKING_STATE } from "../core/trackingGuard.js";

const BONES = [
  ["shoulder", "hip"],
  ["hip", "knee"],
  ["knee", "ankle"],
  ["ankle", "heel"],
  ["heel", "foot"],
  ["ankle", "foot"],
  ["shoulder", "elbow"],
  ["elbow", "wrist"],
];

const COLORS = {
  bone: "#f8fbfa",
  boneOutline: "rgba(7, 16, 18, 0.72)",
  joint: "#8fe0c8",
  knee: "#ffd166",
  arrow: "#ffd166",
  arrowOutline: "rgba(7, 16, 18, 0.8)",
  check: "#7fe3a8",
};

export function prepareCanvas(canvas, width, height) {
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
}

export function drawFrame(canvas, video, pose, features, opts = {}) {
  const ctx = canvas.getContext("2d");
  const w = canvas.width;
  const h = canvas.height;
  const mirror = opts.mirror !== false;

  ctx.save();
  ctx.clearRect(0, 0, w, h);

  if (video && video.readyState >= 2) {
    ctx.save();
    if (mirror) {
      ctx.translate(w, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(video, 0, 0, w, h);
    ctx.restore();
  } else {
    const g = ctx.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, "#132326");
    g.addColorStop(1, "#0b1113");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }

  if (features?.joints && Object.keys(features.joints).length > 0) {
    drawSkeleton(ctx, features, w, mirror);
  }

  const now = opts.now ?? 0;
  // `cueArrow` is an explicit [joint, direction] pair (live coaching, which has
  // no error code yet); `cueCode` is a finished-rep error code held for
  // cueHoldS. Never draw both.
  const arrowSpec = opts.cueArrow || (opts.cueCode ? ARROWS[opts.cueCode] : null);
  const arrowAlive = opts.cueArrow ? true : opts.cueUntil > now;
  if (arrowSpec && arrowAlive && features?.joints) {
    drawCueArrow(ctx, features, w, mirror, arrowSpec);
  }

  if (opts.checkUntil > now) {
    drawCheck(ctx, w - 110, 120, 86);
  }

  // Live coaching line (what to do right now). A finished-rep cue and the
  // tracking guidance both outrank it, so the app never shows two orders.
  if (opts.coach?.text) {
    drawCoach(ctx, w, h, opts.coach);
  }

  // Directional composition guidance (FEAT-02): a shape + one short sentence,
  // never colour alone. Drawn last so it stays readable over the skeleton.
  if (opts.guidance && opts.guidance.state && opts.guidance.state !== TRACKING_STATE.OK) {
    drawGuidance(ctx, w, h, opts.guidance);
  }

  if (!pose && opts.showNoPerson) {
    drawNoPerson(ctx, w, h);
  }
  ctx.restore();
}

function screenPoint(p, w, mirror) {
  return [mirror ? w - p[0] : p[0], p[1]];
}

function drawSkeleton(ctx, features, w, mirror) {
  const j = features.joints;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  for (const [a, b] of BONES) {
    if (!j[a] || !j[b]) continue;
    const pa = screenPoint(j[a], w, mirror);
    const pb = screenPoint(j[b], w, mirror);
    ctx.strokeStyle = COLORS.boneOutline;
    ctx.lineWidth = 12;
    ctx.beginPath();
    ctx.moveTo(pa[0], pa[1]);
    ctx.lineTo(pb[0], pb[1]);
    ctx.stroke();
    ctx.strokeStyle = COLORS.bone;
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(pa[0], pa[1]);
    ctx.lineTo(pb[0], pb[1]);
    ctx.stroke();
  }

  for (const [name, p] of Object.entries(j)) {
    if (name === "nose") continue;
    const [x, y] = screenPoint(p, w, mirror);
    ctx.fillStyle = COLORS.boneOutline;
    ctx.beginPath();
    ctx.arc(x, y, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = name === "knee" ? COLORS.knee : COLORS.joint;
    ctx.beginPath();
    ctx.arc(x, y, 7, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawCueArrow(ctx, features, w, mirror, spec) {
  const [jointName, dir] = spec;
  const p = features.joints[jointName];
  if (!p) return;
  const [x, y] = screenPoint(p, w, mirror);
  const facing = mirror ? -features.facing : features.facing;
  const vecs = {
    up: [0, -1],
    down: [0, 1],
    forward: [facing, 0],
    back: [-facing, -0.7],
  };
  const v = vecs[dir] || vecs.up;
  const len = 130;
  const ex = x + v[0] * len;
  const ey = y + v[1] * len;

  ctx.save();
  ctx.lineCap = "round";
  ctx.strokeStyle = COLORS.arrowOutline;
  ctx.lineWidth = 18;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(ex, ey);
  ctx.stroke();

  ctx.strokeStyle = COLORS.arrow;
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(ex, ey);
  ctx.stroke();

  const angle = Math.atan2(ey - y, ex - x);
  const head = 30;
  ctx.fillStyle = COLORS.arrow;
  ctx.beginPath();
  ctx.moveTo(ex, ey);
  ctx.lineTo(ex - head * Math.cos(angle - Math.PI / 7), ey - head * Math.sin(angle - Math.PI / 7));
  ctx.lineTo(ex - head * Math.cos(angle + Math.PI / 7), ey - head * Math.sin(angle + Math.PI / 7));
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawCheck(ctx, x, y, size) {
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.strokeStyle = "rgba(7, 16, 18, 0.7)";
  ctx.lineWidth = size * 0.18;
  ctx.beginPath();
  ctx.moveTo(x - size * 0.5, y);
  ctx.lineTo(x - size * 0.12, y + size * 0.38);
  ctx.lineTo(x + size * 0.55, y - size * 0.42);
  ctx.stroke();
  ctx.strokeStyle = COLORS.check;
  ctx.lineWidth = size * 0.11;
  ctx.beginPath();
  ctx.moveTo(x - size * 0.5, y);
  ctx.lineTo(x - size * 0.12, y + size * 0.38);
  ctx.lineTo(x + size * 0.55, y - size * 0.42);
  ctx.stroke();
  ctx.restore();
}

/* --------------------------------------------------------- live coach band */
const COACH_BAND = {
  fill: "rgba(7, 16, 18, 0.84)",
  text: "#ffffff",
  accent: "#ffd166",
};

/**
 * The instruction for right now, drawn inside the video. Deliberately on the
 * canvas and not only in the panel under it: on a phone the panel is often
 * below the fold, so the elder exercising two metres away never saw it.
 */
function drawCoach(ctx, w, h, coach) {
  const size = Math.max(22, Math.round(h * 0.052));
  const padX = Math.round(size * 0.8);
  const padY = Math.round(size * 0.42);
  const margin = Math.round(h * 0.025);
  const lineH = Math.round(size * 1.22);

  ctx.save();
  ctx.font = `800 ${size}px "Noto Sans TC", sans-serif`;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";

  const lines = wrapText(ctx, coach.text, w - margin * 2 - padX * 2 - size, 2);
  const boxH = lines.length * lineH + padY * 2;
  const y = h - margin - boxH;

  ctx.fillStyle = COACH_BAND.fill;
  roundRect(ctx, margin, y, w - margin * 2, boxH, Math.round(size * 0.5));
  ctx.fill();

  // Accent bar: the shape survives a greyscale screen or colour-blind eye.
  ctx.fillStyle = COACH_BAND.accent;
  roundRect(
    ctx,
    margin + Math.round(size * 0.36),
    y + Math.round(padY * 0.9),
    Math.round(size * 0.16),
    boxH - Math.round(padY * 1.8),
    Math.round(size * 0.08),
  );
  ctx.fill();

  ctx.fillStyle = COACH_BAND.text;
  const textX = margin + padX + Math.round(size * 0.42);
  lines.forEach((line, i) => {
    ctx.fillText(line, textX, y + padY + lineH * (i + 0.5));
  });
  ctx.restore();
}

/** Greedy character wrap; CJK has no spaces, so width decides the break. */
function wrapText(ctx, text, maxW, maxLines) {
  const chars = Array.from(String(text ?? ""));
  const lines = [];
  let line = "";
  for (let i = 0; i < chars.length; i += 1) {
    const next = line + chars[i];
    if (line && ctx.measureText(next).width > maxW) {
      lines.push(line);
      line = chars[i];
      if (lines.length === maxLines - 1) {
        let rest = chars.slice(i).join("");
        while (rest.length > 1 && ctx.measureText(`${rest}…`).width > maxW) {
          rest = rest.slice(0, -1);
        }
        return [...lines, `${rest}…`];
      }
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function drawNoPerson(ctx, w, h) {
  ctx.save();
  ctx.fillStyle = "rgba(8, 16, 18, 0.45)";
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = "#eaf4f0";
  ctx.textAlign = "center";
  ctx.font = `700 ${Math.round(h * 0.045)}px "Noto Sans TC", sans-serif`;
  ctx.fillText("請站到畫面中，讓我看見全身", w / 2, h / 2);
  ctx.restore();
}

/* ------------------------------------------------------- guidance overlay */
const GUIDE = {
  amber: "#ffd166",
  amberSoft: "rgba(255, 209, 102, 0.22)",
  ink: "rgba(7, 16, 18, 0.85)",
};

function guidanceLabel(ctx, text, x, y, w, h, size) {
  ctx.font = `800 ${size}px "Noto Sans TC", sans-serif`;
  const tw = ctx.measureText(text).width;
  const padX = size * 0.7;
  const padY = size * 0.45;
  const boxW = tw + padX * 2;
  const boxH = size + padY * 2;
  const bx = Math.max(8, Math.min(w - boxW - 8, x - boxW / 2));
  const by = Math.max(8, Math.min(h - boxH - 8, y - boxH / 2));
  ctx.fillStyle = GUIDE.ink;
  roundRect(ctx, bx, by, boxW, boxH, boxH / 2);
  ctx.fill();
  ctx.fillStyle = GUIDE.amber;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, bx + boxW / 2, by + boxH / 2);
  ctx.textBaseline = "alphabetic";
}

function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function arrow(ctx, x, y, dx, dy, size) {
  const angle = Math.atan2(dy, dx);
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x - size * Math.cos(angle - Math.PI / 7), y - size * Math.sin(angle - Math.PI / 7));
  ctx.lineTo(x - size * Math.cos(angle + Math.PI / 7), y - size * Math.sin(angle + Math.PI / 7));
  ctx.closePath();
  ctx.fill();
}

function drawGuidance(ctx, w, h, guidance) {
  const state = guidance.state;
  const label = TRACKING_HINT[state] || "";
  ctx.save();
  ctx.lineJoin = "round";

  if (state === TRACKING_STATE.CLIPPED_BOTTOM) {
    const bandH = Math.round(h * 0.14);
    const y = h - bandH;
    ctx.fillStyle = GUIDE.amberSoft;
    ctx.fillRect(0, y, w, bandH);
    ctx.strokeStyle = GUIDE.amber;
    ctx.lineWidth = 8;
    ctx.strokeRect(4, y + 4, w - 8, bandH - 8);
    // Large down arrow = the feet are below the frame; step back.
    ctx.fillStyle = GUIDE.amber;
    const cx = w / 2;
    const ay = y + bandH * 0.58;
    const len = bandH * 0.72;
    ctx.beginPath();
    ctx.moveTo(cx - 12, ay - len / 2);
    ctx.lineTo(cx + 12, ay - len / 2);
    ctx.lineTo(cx + 12, ay + len / 6);
    ctx.lineTo(cx + 34, ay + len / 6);
    ctx.lineTo(cx, ay + len / 2);
    ctx.lineTo(cx - 34, ay + len / 6);
    ctx.lineTo(cx - 12, ay + len / 6);
    ctx.closePath();
    ctx.fill();
    guidanceLabel(ctx, label, w / 2, y + bandH * 0.22, w, h, Math.round(h * 0.036));
  } else if (state === TRACKING_STATE.CLIPPED_SIDE) {
    const side = guidance.side === "right" ? 1 : -1;
    const bandW = Math.round(w * 0.16);
    const x = side > 0 ? w - bandW : 0;
    ctx.fillStyle = GUIDE.amberSoft;
    ctx.fillRect(x, 0, bandW, h);
    ctx.strokeStyle = GUIDE.amber;
    ctx.lineWidth = 8;
    ctx.strokeRect(x + (side > 0 ? 4 : 4), 4, bandW - 8, h - 8);
    // Arrow points toward the centre of the frame.
    ctx.fillStyle = GUIDE.amber;
    const cy = h * 0.5;
    const cx = x + bandW * 0.5;
    const len = Math.min(bandW * 0.9, h * 0.22);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(side > 0 ? Math.PI : 0);
    ctx.fillRect(-len / 2, -14, len, 28);
    arrow(ctx, len / 2 + 18, 0, 1, 0, 44);
    ctx.restore();
    guidanceLabel(ctx, label, x + bandW / 2, h * 0.16, w, h, Math.round(h * 0.032));
  } else if (state === TRACKING_STATE.LOW_VISIBILITY) {
    // Sun icon: a filled circle plus rays.
    const cx = w / 2;
    const cy = h * 0.42;
    const r = Math.max(18, Math.round(h * 0.045));
    ctx.strokeStyle = GUIDE.amber;
    ctx.fillStyle = GUIDE.amber;
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.62, 0, Math.PI * 2);
    ctx.fill();
    for (let i = 0; i < 8; i += 1) {
      const a = (i / 8) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
      ctx.lineTo(cx + Math.cos(a) * r * 1.5, cy + Math.sin(a) * r * 1.5);
      ctx.stroke();
    }
    guidanceLabel(ctx, label, w / 2, cy + r * 2.4, w, h, Math.round(h * 0.034));
  }
  ctx.restore();
}
