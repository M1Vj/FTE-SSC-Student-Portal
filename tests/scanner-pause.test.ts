import { describe, expect, it } from "vitest";
import { createScannerPause } from "../src/components/admin/event-attendance/scanner-pause";

describe("scanner pause", () => {
  it("releases only the temporary pause when a sign-out does not finish", () => {
    const pause = createScannerPause();
    expect(pause.isBlocked()).toBe(false);
    pause.setSigningOut(true);
    expect(pause.isBlocked()).toBe(true);
    pause.setSigningOut(false);
    expect(pause.isBlocked()).toBe(false);
  });

  it.each([false, true])("keeps authorization denied across sign-out changes (%s)", (during) => {
    const pause = createScannerPause();
    if (during) pause.setSigningOut(true);
    pause.denyAccess();
    expect(pause.isBlocked()).toBe(true);
    if (!during) pause.setSigningOut(true);
    pause.setSigningOut(false);
    expect(pause.isBlocked()).toBe(true);
    pause.setSigningOut(false);
    expect(pause.isBlocked()).toBe(true);
    expect(createScannerPause().isBlocked()).toBe(false);
  });
});
