"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Decorative ambient background — pale-blue flowing curves (Sept-10 reference).
 *
 * Finding #4 repair: the previous particle network ran a continuous
 * full-viewport canvas redraw with sinusoidal drift + ripples even under
 * `prefers-reduced-motion`. This replacement:
 * - paints an ice-blue CSS base (no green tint) so the viewport base is
 *   composited once, not re-filled every frame;
 * - draws only a handful of alpha curve strokes per frame (no full-viewport
 *   fillRect, no connective-line O(n^2) network);
 * - gates all motion on prefers-reduced-motion (with change listener),
 *   IntersectionObserver visibility, document.hidden, and pagehide;
 * - caps DPR at 1.5, debounces resize via rAF, caps entities per breakpoint,
 *   caps ripples at 3, and performs no DOM writes inside the frame loop.
 * Decorative only: aria-hidden + pointer-events none, never required for
 * comprehension or navigation.
 */

const MAX_RIPPLES = 3;

// Total animated-entity ceilings per breakpoint (curves + glints + ripples).
const COUNT_CAPS = {
  desktop: 60,
  tablet: 36,
  mobile: 24,
  compact: 18,
} as const;

type Curve = {
  baseYRatio: number;
  amplitude: number;
  frequency: number;
  phase: number;
  speed: number;
  softWidth: number;
  coreWidth: number;
  alpha: number;
};

type Glint = {
  x: number;
  y: number;
  r: number;
  drift: number;
  bobPhase: number;
  alpha: number;
};

type Ripple = {
  x: number;
  y: number;
  born: number;
};

type NavigatorPowerHints = Navigator & {
  deviceMemory?: unknown;
  connection?: { saveData?: unknown } | null;
};

function isLowPower(): boolean {
  if (typeof navigator === "undefined") return false;
  const nav: NavigatorPowerHints = navigator;
  const cores = typeof nav.hardwareConcurrency === "number" ? nav.hardwareConcurrency : 4;
  const memory = typeof nav.deviceMemory === "number" ? nav.deviceMemory : 4;
  const saveData = nav.connection?.saveData === true;
  return saveData || cores <= 2 || memory <= 2;
}

export function AbstractBackground() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  // SSR-safe default: assume reduced motion until the client effect measures.
  const [reduced, setReduced] = useState(true);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d", { alpha: true });
    if (!ctx) return;

    let destroyed = false;
    let running = false;
    let raf = 0;
    let resizeRaf = 0;
    let reducedMotion = true;
    let visible = true;
    let width = 0;
    let height = 0;

    let curves: Curve[] = [];
    let glints: Glint[] = [];
    const ripples: Ripple[] = [];
    const pointer = { x: 0, y: 0, active: false };

    const motionAllowed = () => !destroyed && !reducedMotion && visible && !document.hidden;

    const budgetForWidth = (w: number) => {
      const lowPower = isLowPower();
      if (w <= 360 || (lowPower && w <= 768)) {
        const cap = COUNT_CAPS.compact; // 18
        const curveCount = 2;
        return { cap, curveCount, glintCount: cap - curveCount - MAX_RIPPLES };
      }
      if (w <= 768) {
        const cap = COUNT_CAPS.mobile; // 24
        const curveCount = 3;
        return { cap, curveCount, glintCount: cap - curveCount - MAX_RIPPLES };
      }
      if (w <= 1200) {
        const cap = COUNT_CAPS.tablet; // 36
        const curveCount = 4;
        return { cap, curveCount, glintCount: cap - curveCount - MAX_RIPPLES };
      }
      const cap = COUNT_CAPS.desktop; // 60
      const curveCount = 5;
      return { cap, curveCount, glintCount: cap - curveCount - MAX_RIPPLES };
    };

    const seedScene = () => {
      const { curveCount, glintCount } = budgetForWidth(width);
      curves = Array.from({ length: curveCount }, (_, i) => {
        const t = curveCount === 1 ? 0.5 : i / (curveCount - 1);
        return {
          baseYRatio: 0.18 + t * 0.64,
          amplitude: Math.min(90, Math.max(28, height * 0.06)) * (0.7 + t * 0.6),
          frequency: (1.1 + t * 1.4) / Math.max(320, width),
          phase: i * 1.7,
          speed: 0.00016 + t * 0.00012,
          softWidth: 26 - t * 8,
          coreWidth: 2.2 - t * 0.5,
          alpha: 0.16 + t * 0.1,
        };
      });
      glints = Array.from({ length: Math.max(0, glintCount) }, (_, i) => ({
        x: ((i * 197.3) % 1000) / 1000,
        y: ((i * 311.7) % 1000) / 1000,
        r: 1 + ((i * 7) % 3) * 0.6,
        drift: 4 + ((i * 13) % 5) * 2,
        bobPhase: (i * 0.9) % (Math.PI * 2),
        alpha: 0.05 + ((i * 11) % 5) * 0.012,
      }));
    };

    const resizeImmediate = () => {
      // DPR cap: never render above 1.5x.
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      // DOM writes happen here (debounced), never inside the frame loop.
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      seedScene();
    };

    const curveY = (curve: Curve, x: number, t: number) => {
      let y =
        curve.baseYRatio * height +
        Math.sin(x * curve.frequency * Math.PI * 2 + curve.phase + t * curve.speed * 1000) *
          curve.amplitude;
      // Pointer repulsion: gentle local offset, only while motion is allowed.
      if (pointer.active && motionAllowed()) {
        const dx = x - pointer.x;
        const dy = y - pointer.y;
        const dist = Math.hypot(dx, dy);
        if (dist < 180 && dist > 0.5) {
          const push = ((180 - dist) / 180) * 26;
          y += (dy / dist) * push;
        }
      }
      return y;
    };

    const strokeCurves = (t: number) => {
      const segments = Math.max(48, Math.min(110, Math.floor(width / 14)));
      for (const curve of curves) {
        // Soft under-stroke (wide, very low alpha).
        ctx.globalAlpha = 1;
        ctx.lineWidth = curve.softWidth;
        ctx.lineCap = "round";
        ctx.strokeStyle = `rgba(127, 180, 255, ${(curve.alpha * 0.45).toFixed(3)})`;
        ctx.beginPath();
        for (let s = 0; s <= segments; s++) {
          const x = (s / segments) * width;
          const y = curveY(curve, x, t);
          if (s === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();

        // Core flowing line (thin, royal/sky alpha gradient).
        const grad = ctx.createLinearGradient(0, 0, width, 0);
        grad.addColorStop(0, `rgba(0, 90, 212, ${(curve.alpha + 0.12).toFixed(3)})`);
        grad.addColorStop(0.5, `rgba(64, 140, 255, ${(curve.alpha + 0.06).toFixed(3)})`);
        grad.addColorStop(1, `rgba(127, 180, 255, ${curve.alpha.toFixed(3)})`);
        ctx.lineWidth = curve.coreWidth;
        ctx.strokeStyle = grad;
        ctx.beginPath();
        for (let s = 0; s <= segments; s++) {
          const x = (s / segments) * width;
          const y = curveY(curve, x, t);
          if (s === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    };

    const paintGlints = (t: number, animate: boolean) => {
      for (const g of glints) {
        const gx = (((g.x * width + (animate ? t * g.drift : 0)) % width) + width) % width;
        const gy = g.y * height + (animate ? Math.sin(t * 0.6 + g.bobPhase) * 5 : 0);
        ctx.globalAlpha = g.alpha;
        ctx.fillStyle = "rgb(43, 107, 255)";
        ctx.beginPath();
        ctx.arc(gx, gy, g.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    };

    const paintRipples = (now: number) => {
      for (let i = ripples.length - 1; i >= 0; i--) {
        const age = now - ripples[i].born;
        if (age > 900) {
          ripples.splice(i, 1);
          continue;
        }
        const p = age / 900;
        ctx.globalAlpha = 0.22 * (1 - p);
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = "rgb(35, 105, 255)";
        ctx.beginPath();
        ctx.arc(ripples[i].x, ripples[i].y, 20 + p * 110, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    };

    // Composed still frame: no loop, no sinusoidal travel, no ripples.
    const paintStill = () => {
      ctx.clearRect(0, 0, width, height);
      strokeCurves(0);
      paintGlints(0, false);
    };

    const draw = (now: number) => {
      if (!motionAllowed()) {
        running = false;
        return;
      }
      // Transparent clear only — the ice-blue base is CSS, never re-filled here,
      // so JS does not continuously repaint the whole viewport.
      ctx.clearRect(0, 0, width, height);
      const t = now / 1000;
      strokeCurves(t);
      paintGlints(t, true);
      paintRipples(now);
      // Canvas transform/alpha ops only above; no DOM writes per frame.
      raf = requestAnimationFrame(draw);
    };

    const start = () => {
      if (running || !motionAllowed()) return;
      running = true;
      raf = requestAnimationFrame(draw);
    };

    const stop = () => {
      running = false;
      cancelAnimationFrame(raf);
    };

    const syncReduced = (matches: boolean) => {
      reducedMotion = matches;
      setReduced(matches);
      ripples.length = 0;
      if (matches) {
        stop();
        paintStill();
      } else if (motionAllowed()) {
        start();
      }
    };

    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onMqChange = (event: MediaQueryListEvent) => syncReduced(event.matches);

    const scheduleResize = () => {
      cancelAnimationFrame(resizeRaf);
      resizeRaf = requestAnimationFrame(() => {
        if (destroyed) return;
        resizeImmediate();
        if (reducedMotion) paintStill();
      });
    };

    // Pointer repulsion + click ripples only while motion is allowed.
    const onMove = (event: PointerEvent) => {
      if (!motionAllowed()) return;
      pointer.x = event.clientX;
      pointer.y = event.clientY;
      pointer.active = true;
    };
    const onLeave = () => {
      pointer.active = false;
    };
    const onDown = (event: PointerEvent) => {
      if (!motionAllowed()) return;
      ripples.push({ x: event.clientX, y: event.clientY, born: performance.now() });
      if (ripples.length > MAX_RIPPLES) {
        ripples.splice(0, ripples.length - MAX_RIPPLES);
      }
    };

    const onVisibility = () => {
      if (document.hidden) stop();
      else if (motionAllowed()) start();
    };
    const onPageHide = () => {
      destroyed = true;
      stop();
      cancelAnimationFrame(resizeRaf);
      observer.disconnect();
    };

    const observer = new IntersectionObserver(
      (entries) => {
        visible = entries[0]?.isIntersecting ?? true;
        if (!visible) stop();
        else if (motionAllowed()) start();
      },
      { threshold: 0 },
    );

    // Init (DOM writes only here, not per frame).
    pointer.x = window.innerWidth / 2;
    pointer.y = window.innerHeight / 3;
    resizeImmediate();
    observer.observe(canvas);
    syncReduced(mq.matches);

    window.addEventListener("resize", scheduleResize);
    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerleave", onLeave);
    window.addEventListener("pointerdown", onDown, { passive: true });
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onPageHide);
    if (typeof mq.addEventListener === "function") {
      mq.addEventListener("change", onMqChange);
    } else {
      mq.addListener(onMqChange);
    }

    return () => {
      destroyed = true;
      stop();
      cancelAnimationFrame(resizeRaf);
      observer.disconnect();
      window.removeEventListener("resize", scheduleResize);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerleave", onLeave);
      window.removeEventListener("pointerdown", onDown);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", onPageHide);
      if (typeof mq.removeEventListener === "function") {
        mq.removeEventListener("change", onMqChange);
      } else {
        mq.removeListener(onMqChange);
      }
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className="abstract-background"
      aria-hidden="true"
      data-reduced-motion={reduced ? "true" : "false"}
      style={
        {
          background: "linear-gradient(180deg, #eef5ff 0%, #e2eeff 42%, #f6faff 100%)",
          pointerEvents: "none",
          "--ambient-curve-royal": "0, 90, 212",
          "--ambient-curve-sky": "127, 180, 255",
          "--ambient-ice-base": "#e9f1ff",
        } as React.CSSProperties
      }
    />
  );
}
