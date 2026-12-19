import { describe, expect, it } from "vitest";
import {
  ADMIN_MOTION,
  dismissTransition,
  prefersReducedMotion,
  resolveExitMs,
} from "../src/components/admin/admin-motion";

describe("admin motion contract", () => {
  it("keeps the enter beat longer than the exit beat, both eased", () => {
    expect(ADMIN_MOTION.enterMs).toBeGreaterThan(ADMIN_MOTION.exitMs);
    expect(ADMIN_MOTION.enterMs).toBeLessThanOrEqual(240);
    expect(ADMIN_MOTION.exitMs).toBeGreaterThanOrEqual(120);
    expect(ADMIN_MOTION.enterClass).toBe("admin-motion-enter");
    expect(ADMIN_MOTION.exitClass).toBe("admin-motion-exit");
  });

  it("runs open -> request-close -> closing -> exit-finished -> closed", () => {
    expect(dismissTransition("open", { type: "request-close" })).toBe("closing");
    expect(dismissTransition("closing", { type: "exit-finished" })).toBe("closed");
  });

  it("ignores close requests and exit ticks outside their phase", () => {
    expect(dismissTransition("closed", { type: "request-close" })).toBe("closed");
    expect(dismissTransition("closing", { type: "request-close" })).toBe("closing");
    expect(dismissTransition("open", { type: "exit-finished" })).toBe("open");
  });

  it("re-opens when the user re-selects during the exit beat", () => {
    expect(dismissTransition("closing", { type: "open" })).toBe("open");
    expect(dismissTransition("closing", { type: "cancel" })).toBe("open");
  });

  it("collapses the exit beat to zero under reduced motion", () => {
    expect(resolveExitMs(true)).toBe(0);
    expect(resolveExitMs(false)).toBe(ADMIN_MOTION.exitMs);
    expect(resolveExitMs(null)).toBe(ADMIN_MOTION.exitMs);
  });

  it("reports no reduced-motion preference outside a browser (SSR safe)", () => {
    expect(prefersReducedMotion()).toBe(false);
  });
});
