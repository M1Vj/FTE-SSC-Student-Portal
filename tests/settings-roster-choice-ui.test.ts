import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { AdminIdentityProvider } from "@/components/admin/ui/admin-identity";
import { SettingsRosterChoice } from "@/components/admin/shared/settings-roster-choice";
import type {
  CurrentRosterStudent,
  SettingsRoster,
  SettingsRosterSummary,
} from "@/domain/settings-roster-reuse";
import type { AdminResult } from "@/server/admin/result";

const jsdomModule = process.env.FTE_JSDOM_MODULE;
const success = <T>(data: T): AdminResult<T> => ({ ok: true, mode: "sandbox", data });

async function mounted(
  summary: SettingsRosterSummary,
  loadRoster: () => Promise<AdminResult<SettingsRoster>>,
  check: (container: HTMLElement, document: Document) => void | Promise<void>,
  isSuperAdmin = false,
  current: readonly CurrentRosterStudent[] = [],
) {
  const { JSDOM } = await import(/* @vite-ignore */ jsdomModule!);
  const dom = new JSDOM("<div id='root'></div>", { url: "http://localhost:3002" });
  const document = dom.window.document;
  vi.stubGlobal("window", dom.window);
  vi.stubGlobal("self", dom.window);
  vi.stubGlobal("document", document);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.getElementById("root")!;
  const root = createRoot(container);
  try {
    await act(async () =>
      root.render(
        createElement(
          AdminIdentityProvider,
          { identity: { displayName: "", email: "", isSuperAdmin } },
          createElement(SettingsRosterChoice, {
            current,
            loadSummary: async () => success(summary),
            loadRoster,
            onApply: vi.fn(),
          }),
        ),
      ),
    );
    await check(container, document);
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
    vi.unstubAllGlobals();
  }
}

it.skipIf(!jsdomModule)("links only council admins to an empty roster", async () => {
  await mounted(
    { count: 0 },
    vi.fn(),
    (container) => {
      expect(container.textContent).toContain("The student roster is empty.");
      const link = container.querySelector("a");
      expect(link?.textContent).toBe("Open student roster");
      expect(link?.getAttribute("href")).toBe("/admin/roster");
      expect(container.querySelector("button")).toBeNull();
    },
    true,
  );
  await mounted({ count: 0 }, vi.fn(), (container) => {
    expect(container.textContent).toContain("Ask a council admin or an officer with Clearance");
    expect(container.querySelector("a")).toBeNull();
  });
});

it.skipIf(!jsdomModule)(
  "shows the cap and skipped IDs alongside the accepted roster preview",
  async () => {
    const rows = Array.from({ length: 2999 }, (_, i) => ({
      studentId: `S-${i + 1}`,
      name: `Synthetic Student ${i + 1}`,
      program: i ? "BSIT" : "",
      year: i ? "2" : "",
    }));
    await mounted(
      { count: 3002 },
      async () => success({ count: 3002, rows, skippedIds: ["SKIP-1"] }),
      async (container) => {
        const button = container.querySelector("button")!;
        expect(button.textContent).toBe("Use student roster (3,002)");
        await act(async () => button.click());
        expect(container.textContent).toContain("Loaded 3,000 of 3,002 students.");
        expect(container.textContent).toContain("The remaining 2 were not loaded.");
        expect(container.querySelector("details summary")?.textContent).toContain(
          "1 student skipped: name longer than 120 characters",
        );
        expect(container.querySelector("details li")?.textContent).toBe("SKIP-1");
        expect(container.querySelectorAll("tbody tr")).toHaveLength(5);
        expect(container.querySelector("[role=status]")?.textContent).toBe("Adds 2,999");
      },
    );
  },
);

it.skipIf(!jsdomModule)(
  "focuses the inline alert when the on-demand roster read fails",
  async () => {
    await mounted(
      { count: 3 },
      async () => ({ ok: false, error: { code: "upstream_error", message: "Try again." } }),
      async (container, document) => {
        await act(async () => container.querySelector("button")!.click());
        const alert = container.querySelector("[role=alert]");
        expect(alert?.textContent).toBe("Try again.");
        expect(document.activeElement).toBe(alert);
      },
    );
  },
);

it.skipIf(!jsdomModule)("shows the program and year each student will be saved with", async () => {
  const student = (n: number, program = "", year = "") => ({
    studentId: `23-1-9000${n}`,
    name: `Synthetic ${n}`,
    program,
    year,
  });
  await mounted(
    { count: 3 },
    async () => success({ count: 3, rows: [student(1, "BSIT", "2"), student(2), student(3)] }),
    async (container) => {
      await act(async () => container.querySelector("button")!.click());
      const cells = [...container.querySelectorAll("tbody tr")].map((row) =>
        [...row.querySelectorAll("td")].slice(2).map((cell) => cell.textContent),
      );
      expect(cells).toEqual([
        ["BSIT", "2"],
        ["BSEd", "4"],
        ["—", "—"],
      ]);
      expect(container.textContent).toContain(
        "1 student keeps the program or year already in this list.",
      );
    },
    false,
    [{ studentId: "23-1-90002", program: "BSEd", year: "4" }],
  );
});
