"use client";

import dynamic from "next/dynamic";
import { useEffect, useState, useSyncExternalStore } from "react";
import { MOBILE_RENDERING_QUERY } from "./mobile-rendering";

const DynamicFluidBackground = dynamic(
  () => import("./fluid-background").then((mod) => mod.FluidBackground),
  { ssr: false },
);

function subscribeToMobileRendering(onChange: () => void) {
  const media = window.matchMedia(MOBILE_RENDERING_QUERY);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

/** Lazy desktop-only loader for the 42 KB Canvas2D fluid background engine.
 *  Keeps the engine out of the initial `/` bundle and skips loading entirely
 *  on mobile / coarse-pointer viewports. */
export function LazyFluidBackground() {
  const mobile = useSyncExternalStore(
    subscribeToMobileRendering,
    () => window.matchMedia(MOBILE_RENDERING_QUERY).matches,
    () => true,
  );
  const [idleReady, setIdleReady] = useState(false);

  useEffect(() => {
    if (mobile || idleReady) return;
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof win.requestIdleCallback === "function") {
      const id = win.requestIdleCallback(() => setIdleReady(true), { timeout: 1200 });
      return () => win.cancelIdleCallback?.(id);
    }
    const timer = window.setTimeout(() => setIdleReady(true), 150);
    return () => window.clearTimeout(timer);
  }, [mobile, idleReady]);

  if (mobile || !idleReady) return null;
  return <DynamicFluidBackground />;
}
