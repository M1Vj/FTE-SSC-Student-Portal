"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import { MOBILE_RENDERING_QUERY } from "./mobile-rendering";

export const FLUID_FRAME_INTERVAL_MS = 1000 / 30;
export function syncFluidCanvasSurfaces(
  target: { width: number; height: number },
  backdrop: { width: number; height: number },
  composite: { width: number; height: number },
  width: number,
  height: number,
) {
  if (target.width !== width || target.height !== height) {
    target.width = width;
    target.height = height;
  }
  if (backdrop.width !== width || backdrop.height !== height) {
    backdrop.width = width;
    backdrop.height = height;
  }
  if (composite.width !== width || composite.height !== height) {
    composite.width = width;
    composite.height = height;
  }
}

export function shouldRunFluidBackground(
  visible: boolean,
  hidden: boolean,
  reduced: boolean,
  interacting = false,
  pending = false,
) {
  return visible && !hidden && !reduced && !interacting && pending;
}

type FluidBackgroundDebugApi = {
  hover(x?: number, y?: number): void;
  move(x?: number, y?: number, dx?: number, dy?: number): void;
  click(x?: number, y?: number, strength?: number): void;
  leave(): void;
  status(): {
    engine: "Canvas2D";
    size: [number, number];
    cssSize: [number, number];
    quality: number;
    avgDrawMs: number;
    wakes: number;
    waves: number;
  };
};

function subscribeToMobileRendering(onChange: () => void) {
  const media = window.matchMedia(MOBILE_RENDERING_QUERY);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

export function FluidBackground() {
  const mobile = useSyncExternalStore(
    subscribeToMobileRendering,
    () => window.matchMedia(MOBILE_RENDERING_QUERY).matches,
    () => false,
  );
  return mobile ? null : <FluidCanvas />;
}

function FluidCanvas() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    // Hydration can commit the server canvas before the capability snapshot.
    // Never allocate even one context/noise buffer or install resize handlers
    // on constrained devices. CSS hides that initial server markup as well.
    if (window.matchMedia(MOBILE_RENDERING_QUERY).matches) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) return;
    const context = ctx;

    const coarse = window.matchMedia("(pointer: coarse)").matches;
    const reducedMql = window.matchMedia("(prefers-reduced-motion: reduce)");
    const debugWindow = window as Window & { __fluidBackground?: FluidBackgroundDebugApi };
    let reduced = reducedMql.matches;

    type Wake = { x: number; y: number; dx: number; dy: number; age: number; strength: number };
    type Wave = { x: number; y: number; age: number; strength: number };

    const S = {
      cssW: window.innerWidth,
      cssH: window.innerHeight,
      dpr: 1,
      quality: 1,
      scale: 1,
      started: performance.now(),
      avgDraw: 10,
      pointer: {
        x: 0.5,
        y: 0.5,
        tx: 0.5,
        ty: 0.5,
        vx: 0,
        vy: 0,
        active: 0,
        down: 0,
        lx: 0.5,
        ly: 0.5,
        lt: performance.now(),
      },
      wakes: [] as Wake[],
      waves: [] as Wave[],
    };

    const MAX_WAKES = 14;
    const MAX_WAVES = 5;
    const backdrop = document.createElement("canvas");
    const backdropContext = backdrop.getContext("2d", { alpha: false });
    const composite = document.createElement("canvas");
    const compositeContext = composite.getContext("2d", { alpha: false });
    let dark = document.documentElement.dataset.theme === "dark";

    const noise = document.createElement("canvas");
    noise.width = noise.height = 96;
    const nctx = noise.getContext("2d");
    if (nctx) {
      const nimg = nctx.createImageData(96, 96);
      for (let i = 0; i < nimg.data.length; i += 4) {
        const v = 116 + ((Math.random() * 28) | 0);
        nimg.data[i] = nimg.data[i + 1] = nimg.data[i + 2] = v;
        nimg.data[i + 3] = 255;
      }
      nctx.putImageData(nimg, 0, 0);
    }

    const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
    const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
    let vortices: { x: number; y: number; s: number }[] = [];

    function resize() {
      if (!canvas) return;
      S.cssW = Math.max(1, window.innerWidth);
      S.cssH = Math.max(1, window.innerHeight);
      S.dpr = Math.min(window.devicePixelRatio || 1, 1);
      const base = coarse ? 0.62 : 0.78;
      S.scale = base * S.quality;
      const w = Math.max(2, Math.round(S.cssW * S.dpr * S.scale));
      const h = Math.max(2, Math.round(S.cssH * S.dpr * S.scale));
      syncFluidCanvasSurfaces(canvas, backdrop, composite, w, h);
      paintBackdrop();
      needsDraw = true;
      if (!hidden && visible) paintStill();
    }
    const cx = (x: number) => x * canvas.width;
    const cy = (y: number) => y * canvas.height;

    function normEvent(e: MouseEvent | PointerEvent) {
      return {
        x: clamp(e.clientX / Math.max(1, window.innerWidth)),
        y: clamp(e.clientY / Math.max(1, window.innerHeight)),
      };
    }
    function addWake(x: number, y: number, dx: number, dy: number, strength = 1) {
      S.wakes.push({ x, y, dx, dy, age: 0, strength });
      if (S.wakes.length > MAX_WAKES) S.wakes.shift();
    }
    function addWave(x: number, y: number, strength = 1) {
      S.waves.push({ x, y, age: 0, strength });
      if (S.waves.length > MAX_WAVES) S.waves.shift();
    }

    function onMove(e: PointerEvent) {
      if (reduced || e.pointerType === "touch" || !canInteract()) return;
      const p = normEvent(e);
      const now = performance.now();
      const dt = Math.max(8, Math.min(80, now - S.pointer.lt));
      const dx = p.x - S.pointer.lx;
      const dy = p.y - S.pointer.ly;
      const d = Math.hypot(dx, dy);
      S.pointer.tx = p.x;
      S.pointer.ty = p.y;
      S.pointer.vx = dx / (dt / 16.67);
      S.pointer.vy = dy / (dt / 16.67);
      S.pointer.active = 1;
      if (d > 0.005 || now - S.pointer.lt > 42) {
        addWake(p.x, p.y, dx, dy, clamp(0.42 + d * 9, 0.42, 1.0));
        S.pointer.lx = p.x;
        S.pointer.ly = p.y;
        S.pointer.lt = now;
      }
      requestDraw();
    }
    function onDown(e: PointerEvent) {
      if (reduced || e.pointerType === "touch" || !canInteract()) return;
      if (
        e.target instanceof Element &&
        e.target.closest("a,button,input,select,textarea,[role=button],.project-showcase-rail")
      ) {
        // Cover the1000ms Stripe deck settle as well as the340ms overlay
        // morph. The previous500ms yield resumed field math mid-carousel.
        pauseForInput(1200);
        return;
      }
      const p = normEvent(e);
      S.pointer.tx = p.x;
      S.pointer.ty = p.y;
      S.pointer.active = 1;
      S.pointer.down = 1;
      addWake(p.x, p.y, S.pointer.vx * 0.04, S.pointer.vy * 0.04, 1.12);
      addWave(p.x, p.y, 1.1);
      requestDraw();
    }
    function onUp() {
      S.pointer.down = 0;
    }
    function onEnter(e: PointerEvent) {
      if (reduced || e.pointerType === "touch" || !canInteract()) return;
      const p = normEvent(e);
      S.pointer.x = S.pointer.tx = p.x;
      S.pointer.y = S.pointer.ty = p.y;
      S.pointer.lx = p.x;
      S.pointer.ly = p.y;
      S.pointer.lt = performance.now();
      S.pointer.active = 1;
    }
    function onLeave() {
      S.pointer.active = 0;
      S.pointer.down = 0;
    }

    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerdown", onDown, { passive: true });
    window.addEventListener("pointerup", onUp, { passive: true });
    window.addEventListener("pointercancel", onUp, { passive: true });
    window.addEventListener("pointerenter", onEnter, { passive: true });
    window.addEventListener("pointerleave", onLeave, { passive: true });
    document.addEventListener("pointerleave", onLeave, { passive: true });
    window.addEventListener("resize", resize, { passive: true });
    const onReducedChange = (e: MediaQueryListEvent) => {
      reduced = e.matches;
      stopDrawing();
      needsDraw = true;
      if (visible && !document.hidden) paintStill();
    };
    if (typeof reducedMql.addEventListener === "function") {
      reducedMql.addEventListener("change", onReducedChange);
    } else {
      reducedMql.addListener(onReducedChange);
    }

    function ellipseGradient(
      nx: number,
      ny: number,
      rx: number,
      ry: number,
      stops: [number, string][],
      mode: GlobalCompositeOperation = "source-over",
      alpha = 1,
    ) {
      if (!ctx || !canvas) return;
      ctx.save();
      ctx.globalCompositeOperation = mode;
      ctx.globalAlpha = alpha;
      ctx.translate(cx(nx), cy(ny));
      ctx.scale(rx * canvas.width, ry * canvas.height);
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
      for (const s of stops) g.addColorStop(s[0], s[1]);
      ctx.fillStyle = g;
      ctx.fillRect(-1.08, -1.08, 2.16, 2.16);
      ctx.restore();
    }

    function field(x: number, y: number, t: number, family = 0) {
      const asp = S.cssW / Math.max(1, S.cssH);
      const phase = family * 1.83;

      let vx =
        1.0 +
        0.18 * Math.sin(y * 5.1 + t * 0.2 + phase) +
        0.08 * Math.sin((x + y) * 7.3 - t * 0.11);
      let vy =
        0.22 * Math.sin(x * 4.0 - t * 0.24 + phase) +
        0.11 * Math.cos(y * 6.2 + t * 0.16 + phase * 0.6);

      for (const v of vortices) {
        const dx = (x - v.x) * asp;
        const dy = y - v.y;
        const r2 = dx * dx + dy * dy + 0.028;
        vx += (-dy / r2) * v.s;
        vy += (dx / r2) * v.s;
      }

      if (S.pointer.active > 0.01) {
        const dx = (x - S.pointer.x) * asp;
        const dy = y - S.pointer.y;
        const r2 = dx * dx + dy * dy + 0.015;
        const fall = Math.exp(-r2 * 10.5);
        const speed = Math.min(0.34, Math.hypot(S.pointer.vx, S.pointer.vy) * 1.7);
        vx += (dx / r2) * fall * (0.014 + speed * 0.024) - (dy / r2) * fall * speed * 0.01;
        vy += (dy / r2) * fall * (0.014 + speed * 0.024) + (dx / r2) * fall * speed * 0.01;
      }

      for (const w of S.wakes) {
        const dx = (x - w.x) * asp;
        const dy = y - w.y;
        const r2 = dx * dx + dy * dy + 0.012;
        const fade = Math.exp(-w.age * 1.95);
        const fall = Math.exp(-r2 * 14.5) * w.strength * fade;
        vx += (w.dx * 1.2 - (dy * 0.02) / r2) * fall;
        vy += (w.dy * 1.2 + (dx * 0.02) / r2) * fall;
      }

      for (const w of S.waves) {
        const dx = (x - w.x) * asp;
        const dy = y - w.y;
        const d = Math.hypot(dx, dy) + 0.0001;
        const radius = w.age * 0.42;
        const ring =
          Math.exp(-Math.pow((d - radius) * 14, 2)) * Math.exp(-w.age * 0.62) * w.strength;
        vx += (dx / d) * ring * 0.52;
        vy += (dy / d) * ring * 0.52;
      }

      const m = Math.hypot(vx, vy) || 1;
      return { x: vx / m, y: vy / m };
    }

    function streamline(
      seedX: number,
      seedY: number,
      t: number,
      family = 0,
      dir = 1,
      steps = 112,
      step = 0.0132,
    ) {
      const pts: { x: number; y: number }[] = [];
      let x = seedX;
      let y = seedY;
      for (let i = 0; i < steps; i++) {
        if (x < -0.26 || x > 1.26 || y < -0.28 || y > 1.28) break;
        pts.push({ x, y });
        const v1 = field(x, y, t, family);
        const mx = x + v1.x * step * dir * 0.5;
        const my = y + v1.y * step * dir * 0.5;
        const v2 = field(mx, my, t, family);
        x += v2.x * step * dir;
        y += v2.y * step * dir;
      }
      return pts;
    }

    function traceSmoothPolyline(pts: { x: number; y: number }[], move = true) {
      if (!ctx || pts.length < 2) return;
      if (move) ctx.moveTo(cx(pts[0].x), cy(pts[0].y));
      else ctx.lineTo(cx(pts[0].x), cy(pts[0].y));
      if (pts.length === 2) {
        ctx.lineTo(cx(pts[1].x), cy(pts[1].y));
        return;
      }
      for (let i = 1; i < pts.length - 1; i++) {
        const xc = (pts[i].x + pts[i + 1].x) * 0.5;
        const yc = (pts[i].y + pts[i + 1].y) * 0.5;
        ctx.quadraticCurveTo(cx(pts[i].x), cy(pts[i].y), cx(xc), cy(yc));
      }
      const last = pts.length - 1;
      ctx.quadraticCurveTo(
        cx(pts[last - 1].x),
        cy(pts[last - 1].y),
        cx(pts[last].x),
        cy(pts[last].y),
      );
    }

    function drawPath(
      pts: { x: number; y: number }[],
      width: number,
      stroke: string | CanvasGradient,
      alpha = 1,
      mode: GlobalCompositeOperation = "screen",
    ) {
      if (!ctx || pts.length < 2) return;
      ctx.globalCompositeOperation = mode;
      ctx.strokeStyle = stroke;
      ctx.lineWidth = width;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      const n = pts.length;
      for (let i = 0; i < n - 1; i++) {
        const t0 = i / Math.max(1, n - 1);
        const t1 = (i + 1) / Math.max(1, n - 1);
        const mid = (t0 + t1) * 0.5;
        const edge = Math.min(mid, 1 - mid);
        const fade = edge < 0.18 ? Math.pow(edge / 0.18, 1.45) : 1;
        const segAlpha = alpha * fade;
        if (segAlpha < 0.003) continue;
        ctx.globalAlpha = segAlpha;
        ctx.beginPath();
        ctx.moveTo(cx(pts[i].x), cy(pts[i].y));
        ctx.lineTo(cx(pts[i + 1].x), cy(pts[i + 1].y));
        ctx.stroke();
      }
    }

    function disturbance2D(x: number, y: number) {
      const asp = S.cssW / Math.max(1, S.cssH);
      let ox = 0;
      let oy = 0;

      if (S.pointer.active > 0.01) {
        const dx = (x - S.pointer.x) * asp;
        const dy = y - S.pointer.y;
        const r = Math.hypot(dx, dy) + 0.0001;
        const fall = Math.exp(-r * r * 12.0);
        const speed = Math.min(0.34, Math.hypot(S.pointer.vx, S.pointer.vy) * 1.8);
        const pressure = (0.011 + speed * 0.022) * fall;
        ox += ((dx / r) * pressure) / asp - ((dy / r) * speed * 0.0045 * fall) / asp;
        oy += (dy / r) * pressure + dx * (1 / r) * speed * 0.0045 * fall;
      }

      for (const w of S.wakes) {
        const dx = (x - w.x) * asp;
        const dy = y - w.y;
        const r = Math.hypot(dx, dy) + 0.0001;
        const fade = Math.exp(-w.age * 2.05) * w.strength;
        const fall = Math.exp(-r * r * 15.5) * fade;
        ox += ((w.dx * 0.72 - (dy / r) * 0.0075) * fall) / asp;
        oy += (w.dy * 0.72 + (dx / r) * 0.0075) * fall;
      }

      for (const w of S.waves) {
        const dx = (x - w.x) * asp;
        const dy = y - w.y;
        const r = Math.hypot(dx, dy) + 0.0001;
        const front = w.age * 0.43;
        const shock =
          Math.exp(-Math.pow((r - front) * 13, 2)) * Math.exp(-w.age * 0.66) * w.strength;
        ox += ((dx / r) * shock * 0.04) / asp;
        oy += (dy / r) * shock * 0.04;
        const trough =
          Math.exp(-Math.pow((r - front * 0.72) * 9.5, 2)) * Math.exp(-w.age * 0.84) * w.strength;
        ox -= ((dx / r) * trough * 0.011) / asp;
        oy -= (dy / r) * trough * 0.011;
      }
      return { x: ox, y: oy };
    }

    type SheetSpec = {
      x0: number;
      y0: number;
      x1: number;
      y1: number;
      bx?: number;
      by?: number;
      wx?: number;
      wy?: number;
      fx?: number;
      fy?: number;
      sx?: number;
      sy?: number;
      phase: number;
      thick?: number;
      driftX?: number;
      driftY?: number;
      driftS?: number;
    };

    function sheetCenter(spec: SheetSpec, u: number, t: number) {
      const ease = Math.sin(Math.PI * u);
      let x = lerp(spec.x0, spec.x1, u);
      let y = lerp(spec.y0, spec.y1, u);
      x +=
        (spec.bx || 0) * ease +
        (spec.wx || 0) * Math.sin(u * (spec.fx || 4.2) + t * (spec.sx || 0.1) + spec.phase) * ease;
      y +=
        (spec.by || 0) * ease +
        (spec.wy || 0) *
          Math.sin(u * (spec.fy || 5.1) - t * (spec.sy || 0.11) + spec.phase * 0.73) *
          ease;
      x += (spec.driftX || 0.012) * Math.sin(t * (spec.driftS || 0.055) + spec.phase);
      y += (spec.driftY || 0.01) * Math.cos(t * (spec.driftS || 0.055) * 0.87 + spec.phase * 1.3);

      const d = disturbance2D(x, y);
      return { x: x + d.x, y: y + d.y };
    }

    function buildSheet(spec: SheetSpec, t: number, offset = 0, segments = 86) {
      const centers: { x: number; y: number }[] = [];
      for (let i = 0; i <= segments; i++) centers.push(sheetCenter(spec, i / segments, t));
      const pts: { x: number; y: number }[] = [];
      for (let i = 0; i <= segments; i++) {
        const a = centers[Math.max(0, i - 1)];
        const b = centers[Math.min(segments, i + 1)];
        const tx = (b.x - a.x) * (S.cssW / Math.max(1, S.cssH));
        const ty = b.y - a.y;
        const m = Math.hypot(tx, ty) || 1;
        const nx = -ty / m / (S.cssW / Math.max(1, S.cssH));
        const ny = tx / m;
        const u = i / segments;
        const breathe =
          1 +
          0.11 * Math.sin(u * 6.2 + t * 0.075 + spec.phase) +
          0.045 * Math.sin(u * 13.1 - t * 0.055);
        const off = offset * (spec.thick || 0.14) * breathe;
        pts.push({ x: centers[i].x + nx * off, y: centers[i].y + ny * off });
      }
      return pts;
    }

    function strokePolyline(
      pts: { x: number; y: number }[],
      width: number,
      stroke: string,
      alpha = 1,
      mode: GlobalCompositeOperation = "screen",
    ) {
      if (!ctx || pts.length < 2) return;
      ctx.globalCompositeOperation = mode;
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      traceSmoothPolyline(pts);
      ctx.strokeStyle = stroke;
      ctx.lineWidth = width;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.stroke();
    }

    function drawSheet(spec: SheetSpec, t: number, fill: CanvasGradient, alpha = 0.2) {
      if (!ctx || !canvas) return;
      const upper = buildSheet(spec, t, -0.52, 86);
      const lower = buildSheet(spec, t, 0.52, 86);
      ctx.globalCompositeOperation = "screen";
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      traceSmoothPolyline(upper, true);
      const rev = [...lower].reverse();
      traceSmoothPolyline(rev, false);
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();

      const fiberOffsets = [-0.46, -0.36, -0.24, -0.1, 0.04, 0.18, 0.31, 0.43];
      for (let j = 0; j < fiberOffsets.length; j++) {
        const pts = buildSheet(spec, t, fiberOffsets[j], 72);
        const center = Math.abs(fiberOffsets[j]) < 0.12;
        const iridescent = (j + Math.round(spec.phase * 10)) % 5 === 0;
        const stroke = iridescent
          ? "rgba(229,139,247,.42)"
          : j % 3 === 0
            ? "rgba(111,219,255,.48)"
            : "rgba(255,255,255,.70)";
        strokePolyline(
          pts,
          Math.max(0.48, canvas.height * (center ? 0.00118 : 0.00058)),
          stroke,
          (center ? 0.36 : 0.23) * (alpha / 0.2),
          "screen",
        );
      }

      const shade = buildSheet(spec, t, 0.49, 72);
      strokePolyline(
        shade,
        Math.max(0.58, canvas.height * 0.00072),
        "rgba(47,68,194,.22)",
        0.26 * (alpha / 0.2),
        "multiply",
      );
    }

    function render(now: number) {
      if (!ctx || !canvas) return;
      const motion = reduced ? 0 : 1;
      const t = ((now - S.started) / 1000) * motion;
      vortices = [
        { x: 0.16 + 0.09 * Math.sin(t * 0.07), y: 0.76 + 0.08 * Math.cos(t * 0.06), s: 0.09 },
        { x: 0.86 + 0.07 * Math.cos(t * 0.055), y: 0.22 + 0.07 * Math.sin(t * 0.065), s: -0.074 },
        {
          x: 0.55 + 0.13 * Math.sin(t * 0.045 + 2.1),
          y: 0.52 + 0.06 * Math.cos(t * 0.05),
          s: 0.038,
        },
      ];
      const W = canvas.width;
      const H = canvas.height;
      const min = Math.min(W, H);

      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = 1;

      const base = ctx.createLinearGradient(0, 0, W, H);
      base.addColorStop(0, "#f8fbff");
      base.addColorStop(0.26, "#edf4ff");
      base.addColorStop(0.56, "#f7faff");
      base.addColorStop(0.82, "#eef5ff");
      base.addColorStop(1, "#fbfdff");
      ctx.fillStyle = base;
      ctx.fillRect(0, 0, W, H);

      ellipseGradient(
        -0.05 + 0.05 * Math.sin(t * 0.062),
        1.02 + 0.028 * Math.cos(t * 0.055),
        0.82,
        0.8,
        [
          [0, "rgba(3,3,138,.98)"],
          [0.3, "rgba(6,20,167,.76)"],
          [0.64, "rgba(24,58,185,.32)"],
          [1, "rgba(20,50,178,0)"],
        ],
      );
      ellipseGradient(
        0.98 + 0.04 * Math.cos(t * 0.072),
        -0.02 + 0.03 * Math.sin(t * 0.06),
        0.8,
        0.7,
        [
          [0, "rgba(0,90,212,.96)"],
          [0.28, "rgba(0,110,228,.72)"],
          [0.6, "rgba(78,160,244,.26)"],
          [1, "rgba(88,166,247,0)"],
        ],
      );
      ellipseGradient(
        0.64 + 0.07 * Math.sin(t * 0.048 + 1.0),
        0.7 + 0.05 * Math.cos(t * 0.044),
        0.76,
        0.66,
        [
          [0, "rgba(0,90,212,.42)"],
          [0.42, "rgba(62,127,229,.17)"],
          [1, "rgba(75,136,234,0)"],
        ],
        "screen",
      );
      ellipseGradient(
        0.18 + 0.06 * Math.cos(t * 0.058 + 2.5),
        0.16 + 0.038 * Math.sin(t * 0.054),
        0.64,
        0.54,
        [
          [0, "rgba(118,186,255,.34)"],
          [0.54, "rgba(181,220,255,.11)"],
          [1, "rgba(193,228,255,0)"],
        ],
        "screen",
      );
      ellipseGradient(
        0.48,
        0.44,
        0.38,
        0.26,
        [
          [0, "rgba(255,255,255,.64)"],
          [0.34, "rgba(255,255,255,.18)"],
          [1, "rgba(255,255,255,0)"],
        ],
        "screen",
      );

      ellipseGradient(
        -0.12,
        0.4,
        0.58,
        0.86,
        [
          [0, "rgba(4,16,110,.28)"],
          [0.55, "rgba(6,22,123,.08)"],
          [1, "rgba(6,22,123,0)"],
        ],
        "multiply",
      );
      ellipseGradient(
        1.04,
        0.98,
        0.56,
        0.54,
        [
          [0, "rgba(0,72,176,.17)"],
          [0.56, "rgba(0,72,176,.05)"],
          [1, "rgba(0,72,176,0)"],
        ],
        "multiply",
      );

      function grad(a: string, b: string, c: string, d: string) {
        const g = context.createLinearGradient(0, 0, W, H);
        g.addColorStop(0, a);
        g.addColorStop(0.33, b);
        g.addColorStop(0.67, c);
        g.addColorStop(1, d);
        return g;
      }

      const sheets: SheetSpec[] = [
        {
          x0: -0.2,
          y0: 0.02,
          x1: 1.14,
          y1: 0.32,
          bx: 0.02,
          by: 0.16,
          wx: 0.022,
          wy: 0.056,
          fx: 4.4,
          fy: 5.2,
          sx: 0.1,
          sy: 0.12,
          phase: 0.45,
          thick: 0.2,
          driftX: 0.015,
          driftY: 0.013,
          driftS: 0.053,
        },
        {
          x0: -0.18,
          y0: 0.28,
          x1: 1.18,
          y1: 0.66,
          bx: 0.08,
          by: -0.12,
          wx: 0.032,
          wy: 0.072,
          fx: 3.2,
          fy: 5.8,
          sx: 0.082,
          sy: 0.1,
          phase: 1.6,
          thick: 0.16,
          driftX: 0.014,
          driftY: 0.015,
          driftS: 0.049,
        },
        {
          x0: -0.14,
          y0: 0.72,
          x1: 1.16,
          y1: 0.96,
          bx: 0.06,
          by: -0.18,
          wx: 0.022,
          wy: 0.058,
          fx: 4.9,
          fy: 6.0,
          sx: 0.11,
          sy: 0.095,
          phase: 2.8,
          thick: 0.22,
          driftX: 0.016,
          driftY: 0.01,
          driftS: 0.058,
        },
        {
          x0: 0.06,
          y0: 1.12,
          x1: 1.1,
          y1: -0.12,
          bx: -0.18,
          by: -0.02,
          wx: 0.054,
          wy: 0.03,
          fx: 4.1,
          fy: 5.4,
          sx: 0.08,
          sy: 0.105,
          phase: 3.95,
          thick: 0.12,
          driftX: 0.01,
          driftY: 0.016,
          driftS: 0.047,
        },
        {
          x0: -0.12,
          y0: 0.92,
          x1: 1.15,
          y1: 0.42,
          bx: 0.1,
          by: 0.08,
          wx: 0.03,
          wy: 0.05,
          fx: 5.0,
          fy: 4.9,
          sx: 0.096,
          sy: 0.115,
          phase: 5.18,
          thick: 0.1,
          driftX: 0.013,
          driftY: 0.01,
          driftS: 0.056,
        },
        {
          x0: 0.28,
          y0: -0.15,
          x1: 1.18,
          y1: 1.06,
          bx: 0.14,
          by: 0.0,
          wx: 0.05,
          wy: 0.022,
          fx: 4.0,
          fy: 5.2,
          sx: 0.073,
          sy: 0.09,
          phase: 6.25,
          thick: 0.08,
          driftX: 0.009,
          driftY: 0.014,
          driftS: 0.052,
        },
        {
          x0: -0.04,
          y0: 0.52,
          x1: 0.78,
          y1: 1.12,
          bx: 0.12,
          by: 0.1,
          wx: 0.04,
          wy: 0.03,
          fx: 3.8,
          fy: 5.1,
          sx: 0.078,
          sy: 0.088,
          phase: 4.62,
          thick: 0.14,
          driftX: 0.011,
          driftY: 0.013,
          driftS: 0.051,
        },
      ];
      const sheetFills = [
        grad(
          "rgba(0,90,212,.24)",
          "rgba(255,255,255,.88)",
          "rgba(172,220,255,.34)",
          "rgba(13,43,189,.18)",
        ),
        grad(
          "rgba(3,3,138,.26)",
          "rgba(123,196,255,.30)",
          "rgba(255,255,255,.78)",
          "rgba(0,90,212,.18)",
        ),
        grad(
          "rgba(0,76,199,.28)",
          "rgba(255,255,255,.72)",
          "rgba(149,214,255,.36)",
          "rgba(25,70,201,.18)",
        ),
        grad(
          "rgba(139,210,255,.18)",
          "rgba(255,255,255,.62)",
          "rgba(84,147,238,.30)",
          "rgba(3,3,138,.12)",
        ),
        grad(
          "rgba(4,30,160,.20)",
          "rgba(165,218,255,.28)",
          "rgba(255,255,255,.70)",
          "rgba(0,90,212,.16)",
        ),
        grad(
          "rgba(167,224,255,.16)",
          "rgba(255,255,255,.56)",
          "rgba(31,86,214,.25)",
          "rgba(3,3,138,.10)",
        ),
        grad(
          "rgba(94,177,247,.17)",
          "rgba(255,255,255,.66)",
          "rgba(0,90,212,.25)",
          "rgba(3,3,138,.10)",
        ),
      ];
      const sheetAlpha = [0.36, 0.27, 0.33, 0.23, 0.24, 0.18, 0.2];
      for (let i = 0; i < sheets.length; i++) drawSheet(sheets[i], t, sheetFills[i], sheetAlpha[i]);

      const lineGroups = [
        {
          seedX: -0.08,
          seedY: 0.1,
          count: 8,
          spread: 0.022,
          family: 0.2,
          dir: 1,
          step: 0.0135,
          alpha: 0.34,
          grad: grad(
            "rgba(95,184,255,.34)",
            "rgba(255,255,255,.92)",
            "rgba(113,191,255,.46)",
            "rgba(32,87,217,.24)",
          ),
        },
        {
          seedX: 0.04,
          seedY: 0.36,
          count: 7,
          spread: 0.028,
          family: 2.0,
          dir: 1,
          step: 0.0138,
          alpha: 0.29,
          grad: grad(
            "rgba(14,66,208,.28)",
            "rgba(152,220,255,.38)",
            "rgba(255,255,255,.84)",
            "rgba(0,90,212,.24)",
          ),
        },
        {
          seedX: 0.18,
          seedY: 0.67,
          count: 9,
          spread: 0.02,
          family: 3.5,
          dir: 1,
          step: 0.0132,
          alpha: 0.32,
          grad: grad(
            "rgba(7,26,173,.34)",
            "rgba(255,255,255,.78)",
            "rgba(118,200,255,.42)",
            "rgba(0,90,212,.20)",
          ),
        },
        {
          seedX: 0.42,
          seedY: 1.08,
          count: 8,
          spread: 0.026,
          family: 5.7,
          dir: -1,
          step: 0.0136,
          alpha: 0.24,
          grad: grad(
            "rgba(255,255,255,.56)",
            "rgba(143,214,255,.28)",
            "rgba(3,3,138,.22)",
            "rgba(255,255,255,.28)",
          ),
        },
        {
          seedX: 0.86,
          seedY: -0.08,
          count: 6,
          spread: 0.03,
          family: 6.4,
          dir: 1,
          step: 0.013,
          alpha: 0.19,
          grad: grad(
            "rgba(255,255,255,.48)",
            "rgba(120,196,255,.22)",
            "rgba(0,90,212,.18)",
            "rgba(255,255,255,.16)",
          ),
        },
      ];
      for (let gi = 0; gi < lineGroups.length; gi++) {
        const g = lineGroups[gi];
        for (let j = 0; j < g.count; j++) {
          const center = (g.count - 1) * 0.5;
          const n = j - center;
          const jitter = Math.sin(j * 1.91 + gi * 2.17) * 0.01 + Math.cos(j * 1.17 + gi) * 0.006;
          const sx = g.seedX + (gi === 4 ? j * 0.01 : 0);
          const sy = g.seedY + n * g.spread + jitter;
          const pts = streamline(sx, sy, t, g.family + j * 0.14, g.dir, 118, g.step);
          const emphasis = j === Math.round(center) || j === Math.round(center) - 1;
          const wBase = emphasis
            ? Math.max(1.1, H * 0.00145)
            : Math.max(0.42, H * (0.00042 + (j % 3) * 0.00008));
          drawPath(pts, wBase, g.grad, g.alpha * (emphasis ? 1 : 0.84), "screen");
          if ((j + gi) % 4 === 0)
            drawPath(
              pts,
              Math.max(0.34, H * 0.00034),
              "rgba(255,255,255,.24)",
              g.alpha * 0.4,
              "screen",
            );
        }
      }

      const accentGrad = grad(
        "rgba(255,255,255,.46)",
        "rgba(156,223,255,.22)",
        "rgba(0,90,212,.18)",
        "rgba(255,255,255,.14)",
      );
      const accents = [
        { x: 0.24, y: 0.18, f: 1.2, d: 1 },
        { x: 0.58, y: 0.23, f: 2.8, d: 1 },
        { x: 0.76, y: 0.61, f: 4.4, d: 1 },
        { x: 0.31, y: 0.84, f: 5.2, d: -1 },
        { x: 0.68, y: 0.79, f: 3.4, d: -1 },
        { x: 0.49, y: 0.51, f: 6.0, d: 1 },
      ];
      for (let i = 0; i < accents.length; i++) {
        const a = accents[i];
        const pts = streamline(a.x, a.y, t, a.f, a.d, 86, 0.0128);
        drawPath(pts, Math.max(0.52, H * 0.00052), accentGrad, 0.16, "screen");
      }

      /* No-glow rule (design-system README): the full-canvas white radial
         wash and the pointer halo read as corner glow in stills. The
         streamline accents above carry the ambient art on their own. */

      for (const w of S.waves) {
        const r = w.age * min * 0.46;
        const a = Math.exp(-w.age * 1.55) * 0.06 * w.strength;
        if (r > 2 && a > 0.002) {
          const g = ctx.createRadialGradient(
            cx(w.x),
            cy(w.y),
            Math.max(0, r * 0.7),
            cx(w.x),
            cy(w.y),
            Math.max(2, r),
          );
          g.addColorStop(0, "rgba(255,255,255,0)");
          g.addColorStop(0.78, `rgba(188,228,255,${(a * 0.42).toFixed(4)})`);
          g.addColorStop(0.92, `rgba(255,255,255,${a.toFixed(4)})`);
          g.addColorStop(1, "rgba(255,255,255,0)");
          ctx.globalCompositeOperation = "screen";
          ctx.globalAlpha = 1;
          ctx.fillStyle = g;
          ctx.fillRect(cx(w.x) - r, cy(w.y) - r, r * 2, r * 2);
        }
      }

      ctx.globalCompositeOperation = "soft-light";
      ctx.globalAlpha = 0.052;
      const pattern = ctx.createPattern(noise, "repeat");
      if (pattern) {
        ctx.fillStyle = pattern;
        ctx.fillRect(0, 0, W, H);
      }

      ctx.globalCompositeOperation = "multiply";
      ctx.globalAlpha = 1;
      const vg = ctx.createRadialGradient(
        W * 0.5,
        H * 0.46,
        0,
        W * 0.5,
        H * 0.5,
        Math.max(W, H) * 0.74,
      );
      vg.addColorStop(0.5, "rgba(255,255,255,0)");
      vg.addColorStop(1, "rgba(24,39,119,.115)");
      ctx.fillStyle = vg;
      ctx.fillRect(0, 0, W, H);

      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = 1;
      compositeOutput();
    }

    let raf = 0;
    let last = performance.now();
    let hidden = document.hidden;
    let visible = false;
    let lastDraw = 0;
    let drawTimer = 0;
    let needsDraw = true;
    let inputUntil = 0;
    let pausedUntil = 0;
    let carouselMoving = false;

    function paintBackdrop() {
      if (!backdropContext) return;
      const W = backdrop.width;
      const H = backdrop.height;
      const angle = (155 * Math.PI) / 180;
      const dx = Math.sin(angle);
      const dy = -Math.cos(angle);
      const length = W * Math.abs(dx) + H * Math.abs(dy);
      const base = backdropContext.createLinearGradient(
        W / 2 - (dx * length) / 2,
        H / 2 - (dy * length) / 2,
        W / 2 + (dx * length) / 2,
        H / 2 + (dy * length) / 2,
      );
      base.addColorStop(0, dark ? "#0b1830" : "#f8fbff");
      base.addColorStop(dark ? 0.52 : 0.54, dark ? "#0b1a32" : "#edf3fc");
      base.addColorStop(1, dark ? "#081529" : "#f5f8ff");
      backdropContext.fillStyle = base;
      backdropContext.fillRect(0, 0, W, H);
      const spots = dark
        ? [
            [0.09, 0.06, 900, 670, 0.7, "rgba(64,103,165,.1)", "rgba(64,103,165,0)"],
            [0.95, 0.57, 900, 720, 0.72, "rgba(33,76,141,.08)", "rgba(33,76,141,0)"],
          ]
        : [
            [0.13, 0.12, 850, 650, 0.68, "rgba(91,140,255,.08)", "rgba(91,140,255,0)"],
            [0.91, 0.54, 900, 700, 0.72, "rgba(31,87,188,.06)", "rgba(31,87,188,0)"],
          ];
      for (const [x, y, rx, ry, end, color, clear] of spots.reverse()) {
        backdropContext.save();
        backdropContext.translate(Number(x) * W, Number(y) * H);
        backdropContext.scale((Number(rx) * W) / S.cssW, (Number(ry) * H) / S.cssH);
        const gradient = backdropContext.createRadialGradient(0, 0, 0, 0, 0, Number(end));
        gradient.addColorStop(0, String(color));
        gradient.addColorStop(1, String(clear));
        backdropContext.fillStyle = gradient;
        backdropContext.fillRect(-1, -1, 2, 2);
        backdropContext.restore();
      }
    }

    function compositeOutput() {
      if (!canvas || !backdropContext || !compositeContext) return;
      if (
        backdrop.width !== canvas.width ||
        backdrop.height !== canvas.height ||
        composite.width !== canvas.width ||
        composite.height !== canvas.height
      ) {
        syncFluidCanvasSurfaces(canvas, backdrop, composite, canvas.width, canvas.height);
        paintBackdrop();
      }
      compositeContext.globalCompositeOperation = "source-over";
      compositeContext.drawImage(backdrop, 0, 0);
      compositeContext.globalCompositeOperation = dark ? "screen" : "multiply";
      compositeContext.filter = dark ? "brightness(0.24) saturate(0.65)" : "none";
      compositeContext.drawImage(canvas, 0, 0);
      compositeContext.filter = "none";
      context.drawImage(composite, 0, 0);
    }

    function stopDrawing() {
      cancelAnimationFrame(raf);
      clearTimeout(drawTimer);
      raf = drawTimer = 0;
      inputUntil = 0;
      S.pointer.active = S.pointer.down = 0;
      S.wakes.length = S.waves.length = 0;
    }

    function paintStill() {
      stopDrawing();
      if (!ctx || !canvas) return;
      render(S.started);
      needsDraw = false;
      lastDraw = performance.now();
    }

    function canInteract() {
      return visible && !document.hidden && !carouselMoving && performance.now() >= pausedUntil;
    }

    function scheduleFrame() {
      if (raf || drawTimer) return;
      drawTimer = window.setTimeout(
        () => {
          drawTimer = 0;
          raf = requestAnimationFrame(frame);
        },
        Math.max(0, FLUID_FRAME_INTERVAL_MS - (performance.now() - lastDraw)),
      );
    }

    function requestDraw() {
      if (reduced || !canInteract()) return;
      inputUntil = performance.now() + 450;
      last = performance.now();
      scheduleFrame();
    }

    function frame(now: number) {
      raf = 0;
      if (
        !shouldRunFluidBackground(
          visible,
          document.hidden,
          reduced,
          !canInteract(),
          now < inputUntil,
        )
      )
        return;
      if (now - lastDraw < FLUID_FRAME_INTERVAL_MS) {
        scheduleFrame();
        return;
      }
      lastDraw = now;
      const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
      last = now;
      const k = 1 - Math.exp(-dt * 15);
      S.pointer.x = lerp(S.pointer.x, S.pointer.tx, k);
      S.pointer.y = lerp(S.pointer.y, S.pointer.ty, k);
      S.pointer.vx *= Math.exp(-dt * 8.5);
      S.pointer.vy *= Math.exp(-dt * 8.5);
      for (const w of S.wakes) w.age += dt;
      for (const w of S.waves) w.age += dt;
      // In-place compaction: Array.filter would allocate two arrays per frame.
      let kept = 0;
      for (let i = 0; i < S.wakes.length; i++) {
        const w = S.wakes[i];
        if (w && w.age < 1.65) S.wakes[kept++] = w;
      }
      S.wakes.length = kept;
      kept = 0;
      for (let i = 0; i < S.waves.length; i++) {
        const w = S.waves[i];
        if (w && w.age < 2.7) S.waves[kept++] = w;
      }
      S.waves.length = kept;

      const st = performance.now();
      render(now);
      needsDraw = false;
      const ms = performance.now() - st;
      S.avgDraw = S.avgDraw * 0.95 + ms * 0.05;
      if (performance.now() < inputUntil) scheduleFrame();
    }

    resize();
    function pauseForInput(duration: number) {
      pausedUntil = performance.now() + duration;
      stopDrawing();
    }
    const onScroll = () => pauseForInput(180);
    const onControl = (event: Event) => {
      if (
        event.target instanceof Element &&
        event.target.closest("button,a,.project-showcase-rail")
      )
        pauseForInput(500);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    document.addEventListener("click", onControl, { passive: true });
    document.addEventListener("keydown", onControl);
    window.addEventListener("wheel", onScroll, { passive: true });
    const onCarouselMotion = (event: Event) => {
      carouselMoving = Boolean((event as CustomEvent<{ moving: boolean }>).detail.moving);
      if (carouselMoving) stopDrawing();
    };
    window.addEventListener("fte-ssc:carousel-motion", onCarouselMotion);
    function syncActivity() {
      hidden = document.hidden;
      stopDrawing();
      if (visible && !hidden && needsDraw) paintStill();
    }
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting && entry.intersectionRatio > 0;
      syncActivity();
    });
    observer.observe(canvas);
    const onVisibilityChange = () => syncActivity();
    document.addEventListener("visibilitychange", onVisibilityChange);
    const themeObserver = new MutationObserver(() => {
      const nextDark = document.documentElement.dataset.theme === "dark";
      if (dark === nextDark) return;
      dark = nextDark;
      paintBackdrop();
      needsDraw = true;
      syncActivity();
    });
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });

    // Test-only control surface: never expose it in production builds.
    if (process.env.NODE_ENV !== "production") {
      debugWindow.__fluidBackground = {
        hover(x = 0.5, y = 0.5) {
          S.pointer.tx = clamp(x);
          S.pointer.ty = clamp(y);
          S.pointer.active = 1;
          addWake(clamp(x), clamp(y), 0.015, -0.008, 1.1);
          requestDraw();
        },
        move(x = 0.5, y = 0.5, dx = 0.06, dy = 0) {
          x = clamp(x);
          y = clamp(y);
          S.pointer.tx = x;
          S.pointer.ty = y;
          S.pointer.active = 1;
          S.pointer.vx = dx;
          S.pointer.vy = dy;
          addWake(x, y, dx, dy, 1.3);
          requestDraw();
        },
        click(x = 0.5, y = 0.5, strength = 1.25) {
          x = clamp(x);
          y = clamp(y);
          S.pointer.tx = x;
          S.pointer.ty = y;
          S.pointer.active = 1;
          addWake(x, y, 0, 0, strength * 1.15);
          addWave(x, y, strength);
          requestDraw();
        },
        leave() {
          S.pointer.active = 0;
        },
        status() {
          return {
            engine: "Canvas2D",
            size: [canvas.width, canvas.height],
            cssSize: [S.cssW, S.cssH],
            quality: +S.quality.toFixed(2),
            avgDrawMs: +S.avgDraw.toFixed(2),
            wakes: S.wakes.length,
            waves: S.waves.length,
          };
        },
      };
    }

    return () => {
      hidden = true;
      stopDrawing();
      observer.disconnect();
      themeObserver.disconnect();
      delete debugWindow.__fluidBackground;
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      window.removeEventListener("pointerenter", onEnter);
      window.removeEventListener("pointerleave", onLeave);
      document.removeEventListener("pointerleave", onLeave);
      window.removeEventListener("resize", resize);
      if (typeof reducedMql.removeEventListener === "function") {
        reducedMql.removeEventListener("change", onReducedChange);
      } else {
        reducedMql.removeListener(onReducedChange);
      }
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("scroll", onScroll);
      document.removeEventListener("click", onControl);
      document.removeEventListener("keydown", onControl);
      window.removeEventListener("wheel", onScroll);
      window.removeEventListener("fte-ssc:carousel-motion", onCarouselMotion);
    };
  }, []);

  return (
    <canvas ref={canvasRef} id="fluid-bg" className="abstract-background" aria-hidden="true" />
  );
}
