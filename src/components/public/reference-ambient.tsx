"use client";

import { useEffect, useRef } from "react";

export function ReferenceAmbient() {
  const ambientRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const ambient = ambientRef.current;
    const shell = ambient?.parentElement;
    if (!ambient || !shell) return;

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const finePointer = window.matchMedia("(pointer: fine)");
    let visible = true;
    let frame: number | undefined;
    let targetX = 0;
    let targetY = 0;
    let currentX = 0;
    let currentY = 0;
    let viewportWidth = window.innerWidth;
    let viewportHeight = window.innerHeight;

    const enabled = () => visible && !document.hidden && !reducedMotion.matches;
    const cancel = () => {
      if (frame !== undefined) window.cancelAnimationFrame(frame);
      frame = undefined;
    };
    const paint = () => {
      frame = undefined;
      if (!enabled()) return;
      currentX += (targetX - currentX) * 0.1;
      currentY += (targetY - currentY) * 0.1;
      const settled = Math.abs(targetX - currentX) + Math.abs(targetY - currentY) < 0.1;
      if (settled) {
        currentX = targetX;
        currentY = targetY;
      }
      ambient.style.setProperty("--ambient-x", `${currentX.toFixed(2)}px`);
      ambient.style.setProperty("--ambient-y", `${currentY.toFixed(2)}px`);
      if (!settled) frame = window.requestAnimationFrame(paint);
    };
    const schedule = () => {
      if (enabled() && frame === undefined) frame = window.requestAnimationFrame(paint);
    };
    const aim = (clientX: number, clientY: number) => {
      targetX = (Math.min(1, Math.max(0, clientX / viewportWidth)) - 0.5) * 32;
      targetY = (Math.min(1, Math.max(0, clientY / viewportHeight)) - 0.5) * 24;
      schedule();
    };
    const onPointerMove = (event: PointerEvent) => {
      if (finePointer.matches && event.pointerType !== "touch" && enabled()) {
        aim(event.clientX, event.clientY);
      }
    };
    const onInteraction = (event: Event) => {
      if (!enabled() || !(event.target instanceof Element)) return;
      const target = event.target.closest("a, button, input, select, [role='option']");
      if (!target) return;
      const bounds = target.getBoundingClientRect();
      aim(bounds.left + bounds.width / 2, bounds.top + bounds.height / 2);
    };
    const reset = () => {
      targetX = 0;
      targetY = 0;
      schedule();
    };
    const syncActivity = () => {
      cancel();
      if (reducedMotion.matches) {
        currentX = 0;
        currentY = 0;
        targetX = 0;
        targetY = 0;
        ambient.style.removeProperty("--ambient-x");
        ambient.style.removeProperty("--ambient-y");
      }
      schedule();
    };
    const onResize = () => {
      viewportWidth = window.innerWidth;
      viewportHeight = window.innerHeight;
      reset();
    };
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      syncActivity();
    });
    observer.observe(ambient);
    shell.addEventListener("pointermove", onPointerMove, { passive: true });
    shell.addEventListener("pointerleave", reset);
    shell.addEventListener("focusin", onInteraction);
    shell.addEventListener("click", onInteraction);
    shell.addEventListener("change", onInteraction);
    window.addEventListener("resize", onResize, { passive: true });
    document.addEventListener("visibilitychange", syncActivity);
    reducedMotion.addEventListener("change", syncActivity);

    return () => {
      cancel();
      observer.disconnect();
      shell.removeEventListener("pointermove", onPointerMove);
      shell.removeEventListener("pointerleave", reset);
      shell.removeEventListener("focusin", onInteraction);
      shell.removeEventListener("click", onInteraction);
      shell.removeEventListener("change", onInteraction);
      window.removeEventListener("resize", onResize);
      document.removeEventListener("visibilitychange", syncActivity);
      reducedMotion.removeEventListener("change", syncActivity);
    };
  }, []);

  return (
    <div ref={ambientRef} className="reference-ambient" aria-hidden="true">
      <span className="reference-ambient-ribbon reference-ambient-ribbon-left" />
      <span className="reference-ambient-ribbon reference-ambient-ribbon-right" />
    </div>
  );
}
