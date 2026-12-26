import { act, createElement } from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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

describe.skipIf(!jsdom)("receipt SMTP settings", () => {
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

  it("keeps an incomplete change local and discards it without a write", async () => {
    await fill("host", "new.example.invalid");
    await click("Save email settings");
    expect(request).toHaveBeenCalledTimes(1);
    expect(field("password").required).toBe(true);
    expect(document.activeElement).toBe(field("password"));
    expect(document.body.textContent).toContain(
      "Feedback replies and notifications use the Resend API.",
    );
    expect(field("password").getAttribute("aria-invalid")).toBe("true");
    await click("Discard changes");
    expect(field("host").value).toBe(saved.config.host);
    expect(field("password")).toBeNull();
    expect(button("Send test email").disabled).toBe(false);
  });

  it("never carries a typed replacement across destinations or sends a draft in a test", async () => {
    await click("Replace password");
    await fill("password", "temporary");
    await fill("username", "new");
    expect(field("password").value).toBe("");
    await fill("password", "   ");
    await click("Save email settings");
    expect(request).toHaveBeenCalledTimes(1);
    await fill("password", "replacement");
    request.mockResolvedValueOnce(
      Response.json({
        ...saved,
        version: 5,
        config: { ...saved.config, username: "new" },
      }),
    );
    await click("Save email settings");
    expect(submitted()).toMatchObject({ version: 4, username: "new", password: "replacement" });
    expect(field("password")).toBeNull();
    request.mockResolvedValueOnce(
      Response.json({ status: "sent", recipient: "a@example.invalid" }),
    );
    await click("Send test email");
    expect(submitted()).toEqual({ action: "test", version: 5 });
  });

  it("requires re-entry after changing a preset and leaves sender edits independent", async () => {
    await click("Replace password");
    await fill("password", "temporary");
    await fill("replyTo", "other@example.invalid");
    expect(field("password").value).toBe("temporary");
    const preset = document.querySelector("select")!;
    await act(async () => {
      preset.value = "Brevo";
      preset.dispatchEvent(new window.Event("change", { bubbles: true }));
    });
    expect(field("password").value).toBe("");
    expect(field("password").required).toBe(true);
    expect(button("Send test email").disabled).toBe(true);
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("preserves newer edits during a save and uses the acknowledged version on retry", async () => {
    let release!: (r: Response) => void;
    request.mockReturnValueOnce(
      new Promise((resolve) => {
        release = resolve;
      }),
    );
    await fill("replyTo", "new@example.invalid");
    await click("Save email settings");
    expect(submitted()).not.toHaveProperty("password");
    await fill("host", "next.example.invalid");
    await fill("password", "newer");
    await act(async () =>
      release(
        Response.json({
          ...saved,
          version: 5,
          config: { ...saved.config, replyTo: "new@example.invalid" },
        }),
      ),
    );
    expect(field("password").value).toBe("newer");
    expect(button("Send test email").disabled).toBe(true);
    request.mockResolvedValueOnce(Response.json({ error: "Invalid" }, { status: 400 }));
    await click("Save email settings");
    expect(submitted()).toMatchObject({
      version: 5,
      host: "next.example.invalid",
      password: "newer",
    });
  });

  it("does not apply or replay a stale draft against a different saved server", async () => {
    await fill("host", "draft.example.invalid");
    await fill("password", "private-draft");
    request.mockResolvedValueOnce(
      Response.json(
        {
          code: "smtp_changed",
          settings: {
            ...saved,
            version: 5,
            config: { ...saved.config, host: "other.example.invalid" },
          },
        },
        { status: 409 },
      ),
    );
    await click("Save email settings");
    expect(field("host").value).toBe("draft.example.invalid");
    expect(field("password").value).toBe("private-draft");
    expect(button("Save email settings").disabled).toBe(true);
    await click("Discard changes and review saved settings");
    expect(field("host").value).toBe("other.example.invalid");
    expect(field("password")).toBeNull();
    expect(request).toHaveBeenCalledTimes(2);
  });

  it("requires deliberate review of a masked conflict before another test", async () => {
    request.mockResolvedValueOnce(
      Response.json(
        {
          code: "smtp_changed",
          error: "Settings changed.",
          settings: {
            ...saved,
            version: 6,
            config: { ...saved.config, host: "other.example.invalid" },
          },
        },
        { status: 409 },
      ),
    );
    await click("Send test email");
    expect(button("Send test email").disabled).toBe(true);
    expect(window.sessionStorage.length).toBe(0);
    expect(field("host").value).toBe(saved.config.host);
    await click("Review saved settings");
    expect(field("host").value).toBe("other.example.invalid");
    expect(button("Send test email").disabled).toBe(false);
    expect(request).toHaveBeenCalledTimes(2);
  });
});
