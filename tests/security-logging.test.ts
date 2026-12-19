import { describe, expect, it, vi } from "vitest";
import { logger, redactDetail } from "../src/lib/logger";

describe("security logging", () => {
  it("redacts email addresses and credential-shaped fields", () => {
    expect(redactDetail("contact Admin@Example.edu for help")).toBe("contact [redacted] for help");
    const write = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    try {
      logger.warn("auth_failure", { email: "admin@example.edu", password: "short", status: 401 });
      const line = String(write.mock.calls[0]?.[0] ?? "");
      expect(line).not.toContain("admin@example.edu");
      expect(line).not.toContain("short");
      expect(line).toContain("401");
    } finally {
      write.mockRestore();
    }
  });
});
