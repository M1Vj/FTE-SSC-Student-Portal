import { act, createElement } from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { spendingByCategory } from "@/components/admin/dashboard/dashboard-data";
import { SpendingBars } from "@/components/admin/dashboard/spending-bars";

vi.mock("server-only", () => ({}));
vi.mock("@/components/admin/ui", async (original) => ({
  ...(await original<typeof import("@/components/admin/ui")>()),
  useAnnounce: () => vi.fn(),
}));

const jsdom = process.env.FTE_JSDOM_MODULE;
const saved = {
  source: "database",
  version: 4,
  passwordSaved: true,
  encryptionAvailable: true,
  config: {
    host: "smtp.example.invalid",
    username: "original",
    port: 465,
    security: "tls",
    fromName: "Council",
    fromAddress: "a@example.invalid",
    replyTo: "",
  },
};
const request = vi.fn<typeof fetch>();
let root: Root;
function button(text: string) {
  return [...document.querySelectorAll("button")].find((b) => b.textContent === text)!;
}
async function click(text: string) {
  await act(async () => button(text).click());
}
function field(key: string) {
  return document.querySelector<HTMLInputElement>(`[data-smtp-field="${key}"] input`)!;
}
async function fill(key: string, value: string) {
  const input = field(key);
  await act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!.call(
      input,
      value,
    );
    input.dispatchEvent(new window.Event("input", { bubbles: true }));
  });
}
function submitted() {
  return JSON.parse(String(request.mock.calls.at(-1)?.[1]?.body));
}
function delaySave() {
  let release!: (response: Response) => void;
  request.mockReturnValueOnce(
    new Promise((resolve) => {
      release = resolve;
    }),
  );
  return () => release(Response.json({ ...saved, version: 5 }));
}

describe.skipIf(!jsdom)("r3b SMTP delayed acknowledgement", () => {
  beforeEach(async () => {
    const { JSDOM } = await import(/* @vite-ignore */ jsdom!);
    const dom = new JSDOM("<main></main>", { url: "https://site.invalid/admin/settings" });
    for (const key of ["window", "document", "HTMLElement", "HTMLInputElement", "Node", "Element"])
      vi.stubGlobal(key, dom.window[key]);
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.stubGlobal("requestAnimationFrame", (fn: () => void) => fn());
    vi.stubGlobal("fetch", request.mockReset().mockResolvedValueOnce(Response.json(saved)));
    const { createRoot } = await import("react-dom/client");
    const { EmailSettingsSection } = await import("@/components/admin/settings/email-section");
    root = createRoot(document.querySelector("main")!);
    await act(async () => root.render(createElement(EmailSettingsSection)));
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    window.close();
    vi.unstubAllGlobals();
  });

  it.each([true, false])(
    "retains explicitly retyped password (new destination: %s)",
    async (moved) => {
      await click("Replace password");
      await fill("password", "fixture-password");
      const release = delaySave();
      await click("Save email settings");
      expect(submitted()).toMatchObject({ version: 4, password: "fixture-password" });
      if (moved) await fill("host", "next.example.invalid");
      else await fill("password", "");
      await fill("password", "fixture-password");
      await act(async () => release());
      expect(field("password").value).toBe("fixture-password");
      expect(button("Send test email").disabled).toBe(true);
      expect(request).toHaveBeenCalledTimes(2);
      request.mockResolvedValueOnce(Response.json({ error: "Invalid" }, { status: 400 }));
      await click("Save email settings");
      expect(submitted()).toMatchObject({
        version: 5,
        host: moved ? "next.example.invalid" : saved.config.host,
        password: "fixture-password",
      });
    },
  );

  it("clears the acknowledged password without erasing a later sender edit", async () => {
    await click("Replace password");
    await fill("password", "fixture-password");
    const release = delaySave();
    await click("Save email settings");
    await fill("replyTo", "later@example.invalid");
    await act(async () => release());
    expect(field("password")).toBeNull();
    expect(field("replyTo").value).toBe("later@example.invalid");
    request.mockResolvedValueOnce(Response.json({ error: "Invalid" }, { status: 400 }));
    await click("Save email settings");
    expect(submitted()).toMatchObject({ version: 5, replyTo: "later@example.invalid" });
    expect(submitted()).not.toHaveProperty("password");
  });
});

type ElementNode = { type?: unknown; key?: string; props?: { children?: unknown } };
function findList(node: unknown): ElementNode | undefined {
  if (Array.isArray(node)) {
    for (const child of node) {
      const list = findList(child);
      if (list) return list;
    }
  }
  if (!node || typeof node !== "object") return;
  const element = node as ElementNode;
  return element.type === "ul" ? element : findList(element.props?.children);
}

describe("r3b spending roll-up identity", () => {
  it("keeps colliding real labels and exact amounts with one distinct roll-up", () => {
    const names = ["Other", "Other categories", "Other categories (2)", "A", "B", "C", "D"];
    const rows = spendingByCategory(
      names.map((category, i) => ({ category, amountCents: 700 - i * 100, status: "Approved" })),
    );
    expect(rows.map((row) => row.name)).toEqual([...names.slice(0, 5), "Other categories (3)"]);
    expect(rows.slice(0, 5).map((row) => row.totalCents)).toEqual([700n, 600n, 500n, 400n, 300n]);
    expect(rows[5]?.totalCents).toBe(300n);
    expect(rows.reduce((sum, row) => sum + row.percent, 0)).toBe(100);
    expect(rows.every((row) => row.share === row.percent)).toBe(true);
    const list = findList(SpendingBars({ rows, balanceCents: 0, hasLoggedExpenses: true }));
    const children = list?.props?.children as ElementNode[];
    expect(children.map((child) => child.key)).toEqual([
      ...names.slice(0, 5).map((name) => `category:${name}`),
      "rollup",
    ]);
  });
});
