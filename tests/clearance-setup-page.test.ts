import { act, createElement as h, type ReactElement } from "react";
import type { Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const m = vi.hoisted(() => ({
  access: vi.fn(),
  setup: vi.fn(),
  setupScope: vi.fn(),
  release: vi.fn(),
  operator: vi.fn(),
  deskAccess: vi.fn(),
  setupAccess: vi.fn(),
  rosterAccess: vi.fn(),
}));
vi.mock("../src/server/admin/permissions", () => ({ getAdminAccess: m.access }));
vi.mock("../src/server/clearance/installed-runtime", () => ({
  clearanceSetupAvailable: m.setup,
  clearanceSetupScope: m.setupScope,
  clearanceReleaseAvailable: m.release,
  hasClearanceOfficerAccess: m.deskAccess,
  hasClearanceSetupAccess: m.setupAccess,
}));
vi.mock("../src/server/clearance/operator-session", () => ({
  readClearanceOperatorSession: m.operator,
}));
vi.mock("../src/server/clearance/roster-settings-runtime", () => ({
  hasRosterOperatorAccess: m.rosterAccess,
}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw Error("not-found");
  },
  redirect: (target: string) => {
    throw Error(`redirect:${target}`);
  },
  usePathname: () => "/admin",
  useRouter: () => ({ prefetch() {} }),
  useSearchParams: () => new URLSearchParams(),
}));
import ClearancePage from "../app/(admin)/admin/clearance/page";
import SetupPage from "../app/(admin)/admin/clearance/setup/page";
import SetupNotFound from "../app/(admin)/admin/clearance/setup/not-found";
import SigningOfficesPage from "../app/(admin)/admin/clearance/setup/offices/page";
import { AdminShell } from "../src/components/admin/admin-shell";
import { ClearanceOperatorSetup } from "../src/components/admin/clearance/operator-setup";
import { PageTitleProvider, useCurrentPageTitle } from "../src/components/admin/ui/page-title";
import { PublicThemeProvider } from "../src/components/public/theme-provider";

const jsdomModule = process.env.CLEARANCE_JSDOM_MODULE;
const officeScope = { termId: "term", templateId: "template", termLabel: "Synthetic term" };
const primarySession = {
  subject: "primary:00000000-0000-4000-8000-000000000071",
  primaryEpoch: 3,
};
const officerSession = {
  subject: "officer:00000000-0000-4000-8000-000000000072",
  officerEpoch: 2,
};
const deskQuery = { searchParams: Promise.resolve({ view: "desk" }) };
let dom: { window: Window & typeof globalThis } | undefined;
let root: Root | undefined;

function setupProps(page: ReactElement) {
  const fragment = page as ReactElement<{ children: Array<ReactElement | false> }>;
  const setup = fragment.props.children[1] as ReactElement<
    React.ComponentProps<typeof ClearanceOperatorSetup>
  >;
  expect(setup.type).toBe(ClearanceOperatorSetup);
  return setup.props;
}

afterEach(async () => {
  await act(async () => root?.unmount());
  root = undefined;
  dom?.window.close();
  dom = undefined;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
beforeEach(() => {
  m.access.mockResolvedValue({ isSuperAdmin: true, sections: ["dashboard", "settings"] });
  m.setup.mockReturnValue(true);
  m.setupScope.mockReset().mockReturnValue(officeScope);
  m.release.mockReturnValue(false);
  m.operator.mockReset().mockResolvedValue(primarySession);
  m.deskAccess.mockReset().mockResolvedValue(false);
  m.setupAccess.mockReset().mockResolvedValue(false);
  m.rosterAccess.mockReset().mockResolvedValue(true);
});
it("explains the hosted account requirement on direct visits by env-only admins", async () => {
  m.access.mockResolvedValue({
    accountId: "env:local-admin",
    isSuperAdmin: true,
    sections: ["dashboard", "clearance"],
  });
  m.release.mockReturnValue(true);
  for (const html of [
    renderToStaticMarkup(await ClearancePage(deskQuery)),
    renderToStaticMarkup(await SetupPage()),
  ]) {
    expect(html).toContain("Clearance requires a hosted officer or primary administrator account.");
    expect(html).toMatch(/<ol[^>]*aria-label="Switch accounts"/);
    const items = [...html.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/g)].map((match) => match[1]);
    expect(items).toHaveLength(3);
    expect(items[0]).toContain("On a computer:");
    expect(items[0]).toContain("select your initial at the top right, then choose Sign out.");
    expect(items[0]).toContain("Or on a phone:");
    expect(items[0]).toContain("tap More in the bottom bar, then Sign out under Account.");
    expect(items[1]).toContain("unsynced attendance");
    expect(items[1]).toContain("choose Cancel and sync first.");
    expect(items[2]).toContain(
      "Sign in with your officer or primary administrator account, then open Clearance.",
    );
    // Guidance only: the shell's Sign out keeps its offline attendance check.
    expect(html).not.toMatch(/<form|<button|href=|logout/i);
    expect(html.match(/role="status"/g)).toHaveLength(1);
  }
  expect(m.deskAccess).not.toHaveBeenCalled();
  expect(m.operator).not.toHaveBeenCalled();
});
it("renders a usable primary menu and setup link before officer release", async () => {
  const landing = renderToStaticMarkup(await ClearancePage());
  expect(landing).toContain('href="/admin/clearance/setup"');
  expect(landing).toMatch(/officer (?:signing )?desk is not (?:enabled|active)/i);
  const setupHtml = renderToStaticMarkup(await SetupPage());
  expect(setupHtml).toContain('<h2 tabindex="-1">Set up clearance</h2>');
  expect(setupHtml).not.toContain("<h1");
  const menu = renderToStaticMarkup(
    h(
      PublicThemeProvider,
      null,
      h(AdminShell, {
        identity: "Synthetic primary",
        clearanceSetupVisible: true,
        children: h("p", null, "Content"),
      }),
    ),
  );
  expect(menu).toContain('href="/admin/clearance"');
  const officerMenu = renderToStaticMarkup(
    h(
      PublicThemeProvider,
      null,
      h(AdminShell, {
        identity: "Synthetic officer",
        allowedSections: ["dashboard"],
        children: h("p", null, "Content"),
      }),
    ),
  );
  expect(officerMenu).not.toContain('href="/admin/clearance"');
});

it("opens the desk for an officer with the Clearance section and gates the setup link on operator authorization", async () => {
  m.access.mockResolvedValue({ isSuperAdmin: false, sections: ["dashboard", "clearance"] });
  m.release.mockReturnValue(true);
  m.deskAccess.mockResolvedValue(true);
  m.setupAccess.mockResolvedValueOnce(false);
  m.rosterAccess.mockResolvedValue(false);
  const nonOperatorDesk = await ClearancePage();
  expect(nonOperatorDesk.props).toEqual({ setupAvailable: false });
  expect(renderToStaticMarkup(nonOperatorDesk)).toContain("Checking clearance access");
  expect(m.rosterAccess).not.toHaveBeenCalled();

  m.setupAccess.mockResolvedValueOnce(true);
  const operatorDesk = await ClearancePage();
  expect(operatorDesk.props).toEqual({ setupAvailable: true });

  m.setupAccess.mockRejectedValueOnce(new Error("unavailable"));
  const failedCheckDesk = await ClearancePage();
  expect(failedCheckDesk.props).toEqual({ setupAvailable: false });
});

it("offers the desk link and opens the requested desk for a super administrator with officer access", async () => {
  m.release.mockReturnValue(true);
  m.deskAccess.mockResolvedValue(true);
  const overview = renderToStaticMarkup(await ClearancePage());
  expect(overview).toContain("Set up this term");
  expect(overview).toContain("Signing desk");
  expect(overview).toContain('href="/admin/clearance?view=desk"');
  expect(overview).toContain("Open signing desk");
  expect(overview).not.toContain("Checking clearance access");

  const desk = renderToStaticMarkup(await ClearancePage(deskQuery));
  expect(desk).toContain("Checking clearance access");
  expect(desk).not.toContain("Set up this term");
});

it("keeps the desk closed before release even when a super administrator requests it", async () => {
  m.deskAccess.mockResolvedValue(true);
  const overview = renderToStaticMarkup(await ClearancePage(deskQuery));
  expect(overview).toContain("Set up this term");
  expect(overview).not.toContain('href="/admin/clearance?view=desk"');
  expect(overview).not.toContain("Checking clearance access");
  expect(m.deskAccess).not.toHaveBeenCalled();
});

it.each(["denied", "rejected"])(
  "keeps a super administrator on the overview when officer access is %s",
  async (access) => {
    m.release.mockReturnValue(true);
    if (access === "rejected") m.deskAccess.mockRejectedValue(Error("Access check failed"));
    const overview = renderToStaticMarkup(await ClearancePage(deskQuery));
    expect(overview).toContain("Set up this term");
    expect(overview).toContain("Signing desk");
    expect(overview).not.toContain('href="/admin/clearance?view=desk"');
    expect(overview).not.toContain("Open signing desk");
    expect(overview).not.toContain("Checking clearance access");
    expect(m.deskAccess).toHaveBeenCalledTimes(1);
  },
);

it("rejects the signing offices route without setup scope before reading the session", async () => {
  m.setupScope.mockReturnValue(null);
  await expect(SigningOfficesPage()).rejects.toThrow("not-found");
  expect(m.operator).not.toHaveBeenCalled();
});

it("rejects non-primary and unavailable operator sessions on the signing offices route", async () => {
  m.operator
    .mockResolvedValueOnce(officerSession)
    .mockResolvedValueOnce(null)
    .mockRejectedValueOnce(Error("Session check failed"));
  await expect(SigningOfficesPage()).rejects.toThrow("not-found");
  await expect(SigningOfficesPage()).rejects.toThrow("not-found");
  await expect(SigningOfficesPage()).rejects.toThrow("not-found");
});

it("redirects the retired signing offices page to clearance setup", async () => {
  await expect(SigningOfficesPage()).rejects.toThrow(/^redirect:\/admin\/clearance\/setup$/);
});

it("opens setup for a clearance officer while the desk is unavailable", async () => {
  m.access.mockResolvedValue({ isSuperAdmin: false, sections: ["dashboard", "clearance"] });
  m.release.mockReturnValue(true);
  await expect(ClearancePage()).rejects.toThrow("redirect:/admin/clearance/setup");
  expect(renderToStaticMarkup(await SetupPage())).toContain('href="/admin/roster"');
});

it("denies desk and setup to a signed-in officer without Clearance", async () => {
  m.access.mockResolvedValue({ isSuperAdmin: false, sections: ["dashboard", "settings"] });
  m.release.mockReturnValue(true);
  m.rosterAccess.mockResolvedValue(false);
  await expect(ClearancePage()).rejects.toThrow("not-found");
  await expect(SetupPage()).rejects.toThrow("not-found");
  expect(m.deskAccess).not.toHaveBeenCalled();
});
it("keeps setup disabled and officer release independent", async () => {
  m.setup.mockReturnValue(false);
  m.release.mockReturnValue(true);
  const landing = renderToStaticMarkup(await ClearancePage());
  expect(landing).not.toContain('href="/admin/clearance/setup"');
  expect(landing).not.toContain('href="/admin/clearance?view=desk"');
  expect(landing).toContain("Clearance setup is unavailable");
  expect(landing).toContain("SSC system administrator");
  expect(landing).toContain('href="/admin/settings"');
  expect(landing).toContain("Open Settings");
  await expect(SetupPage()).rejects.toThrow("not-found");
  m.setup.mockReturnValue(true);
  m.operator.mockResolvedValue(null);
  await expect(SetupPage()).rejects.toThrow("not-found");
});
it("links a primary signer to the released desk even when setup is disabled", async () => {
  m.setup.mockReturnValue(false);
  m.release.mockReturnValue(true);
  m.deskAccess.mockResolvedValue(true);
  const landing = renderToStaticMarkup(await ClearancePage());
  expect(landing).toContain('href="/admin/clearance?view=desk"');
  expect(landing).toContain("Open signing desk");
  expect(landing).not.toContain('href="/admin/clearance/setup"');
  expect(landing).not.toContain("isn’t set up for this term");
  expect(renderToStaticMarkup(await ClearancePage(deskQuery))).toContain(
    "Checking clearance access",
  );
});
it("keeps unavailable desk and account links out of a restricted officer’s recovery path", async () => {
  m.access.mockResolvedValue({ isSuperAdmin: false, sections: ["dashboard", "clearance"] });
  m.setup.mockReturnValue(false);
  m.release.mockReturnValue(true);
  m.deskAccess.mockRejectedValue(Error("Access check failed"));
  const landing = renderToStaticMarkup(await ClearancePage(deskQuery));
  expect(landing).not.toContain('href="/admin/settings');
  expect(landing).not.toContain('href="/admin/clearance?view=desk"');
  expect(landing).toContain("SSC system administrator");
  expect(landing).toContain('href="/admin"');
});
it("offers only shared recovery links when setup cannot verify an officer’s access", () => {
  const html = renderToStaticMarkup(h(SetupNotFound));
  expect(html).toContain("Clearance setup unavailable");
  expect(html).toContain('href="/admin/clearance"');
  expect(html).toContain("Back to Clearance");
  expect(html).toContain('href="/admin"');
  expect(html).toContain("Go to Dashboard");
  expect(html).not.toContain('href="/admin/settings');
  expect(html).toContain("SSC system administrator");
});
it.each([
  { operator: "primary", isSuperAdmin: true, session: primarySession },
  { operator: "officer", isSuperAdmin: false, session: officerSession },
])(
  "opens setup for $operator and gates Officer accounts when isSuperAdmin=$isSuperAdmin",
  async ({ isSuperAdmin, session }) => {
    m.access.mockResolvedValue({ isSuperAdmin, sections: ["dashboard", "clearance"] });
    m.operator.mockResolvedValue(session);
    const page = await SetupPage();

    const html = renderToStaticMarkup(page);
    expect(html).not.toContain('href="/admin/clearance/setup/offices"');
    expect(html).toContain('href="/admin/roster">Student roster</a>');
    expect(html).toContain('<h2 tabindex="-1">Set up clearance</h2>');
    expect(html).not.toContain("<h1");
    if (isSuperAdmin) {
      expect(html).toContain(
        'href="/admin/settings?tab=accounts"><span>Officer accounts</span></a>',
      );
      expect(html).toContain("admin-ui-button--ghost");
    } else {
      expect(html).not.toContain('href="/admin/settings?tab=accounts"');
    }
  },
);

it("links to the roster only for operators, whatever other sections they have", async () => {
  // Officer without isSuperAdmin, and hasRosterOperatorAccess -> false
  m.access.mockResolvedValueOnce({ isSuperAdmin: false, sections: ["dashboard", "clearance"] });
  m.operator.mockResolvedValueOnce(officerSession);
  m.rosterAccess.mockResolvedValueOnce(false);
  const deniedHtml = renderToStaticMarkup(await SetupPage());
  expect(m.rosterAccess).toHaveBeenCalledWith(officerSession);
  expect(deniedHtml).not.toContain('href="/admin/roster"');
  expect(deniedHtml).toContain("Student roster");
  expect(deniedHtml).toContain('<h2 tabindex="-1">Set up clearance</h2>');

  // Officer without isSuperAdmin, and hasRosterOperatorAccess -> true
  m.access.mockResolvedValueOnce({ isSuperAdmin: false, sections: ["dashboard", "clearance"] });
  m.operator.mockResolvedValueOnce(officerSession);
  m.rosterAccess.mockResolvedValueOnce(true);
  const allowedHtml = renderToStaticMarkup(await SetupPage());
  expect(m.rosterAccess).toHaveBeenLastCalledWith(officerSession);
  expect(allowedHtml).toContain('href="/admin/roster">Student roster</a>');

  // Settings access no longer opens the roster.
  m.access.mockResolvedValueOnce({
    isSuperAdmin: false,
    sections: ["dashboard", "settings", "clearance"],
  });
  m.operator.mockResolvedValueOnce(officerSession);
  m.rosterAccess.mockResolvedValueOnce(false);
  expect(renderToStaticMarkup(await SetupPage())).not.toContain('href="/admin/roster"');
});

it("passes deskAvailable to ClearanceOperatorSetup for super-admins or officers with desk access", async () => {
  const superProps = setupProps(await SetupPage());
  expect(superProps.deskAvailable).toBe(true);
  expect(superProps.deskHref).toBeNull();

  m.release.mockReturnValue(true);
  m.deskAccess.mockResolvedValueOnce(true);
  expect(setupProps(await SetupPage()).deskHref).toBe("/admin/clearance?view=desk");

  m.release.mockReturnValue(false);
  m.deskAccess.mockResolvedValueOnce(true);
  expect(setupProps(await SetupPage()).deskHref).toBeNull();

  m.deskAccess.mockRejectedValueOnce(new Error("unavailable"));
  expect(setupProps(await SetupPage()).deskHref).toBeNull();

  m.access.mockResolvedValue({ isSuperAdmin: false, sections: ["dashboard", "clearance"] });
  m.release.mockReturnValue(true);
  m.operator.mockResolvedValue(officerSession);
  const officerProps = setupProps(await SetupPage());
  expect(officerProps.deskAvailable).toBe(false);
  expect(officerProps.deskHref).toBeNull();

  m.deskAccess.mockResolvedValueOnce(true);
  const deskProps = setupProps(await SetupPage());
  expect(deskProps.deskAvailable).toBe(true);
  expect(deskProps.deskHref).toBe("/admin/clearance");
});

describe.skipIf(!jsdomModule)("mounted ClearanceOperatorSetup deskAvailable behavior", () => {
  function TitleProbe() {
    const { title, parent } = useCurrentPageTitle();
    return h(
      "output",
      { "data-testid": "page-title" },
      `${title}|${parent?.label ?? ""}|${parent?.href ?? ""}`,
    );
  }

  it.each([false, true])(
    "gates /admin/clearance parent title and Open the signing desk link when deskAvailable=%s",
    async (deskAvailable) => {
      const { JSDOM } = await import(/* @vite-ignore */ jsdomModule!);
      const instance = new JSDOM("<!doctype html><html><body></body></html>", {
        url: "https://synthetic.example.test",
      });
      dom = instance;
      vi.stubGlobal("window", instance.window);
      vi.stubGlobal("self", instance.window);
      vi.stubGlobal("document", instance.window.document);
      vi.stubGlobal("navigator", instance.window.navigator);
      vi.stubGlobal("sessionStorage", instance.window.sessionStorage);
      vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

      const sessionKey = "a".repeat(64);
      const payload = (result: unknown) =>
        new Response(JSON.stringify({ sessionKey, result }), {
          headers: { "Content-Type": "application/json" },
        });
      const send = vi.fn(async (_url: unknown, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body)) as { action: string };
        if (body.action === "bootstrap") {
          return payload({
            termId: "term",
            templateId: "template",
            termLabel: "Synthetic term",
            configuration: {
              versions: [],
              approvals: [],
              active: { revision: 1, digest: "b".repeat(64) },
              audit: [],
            },
          });
        }
        if (body.action === "plan_initialization") {
          return payload({
            termId: "term",
            templateId: "template",
            generation: 1,
            revision: 1,
            digest: "b".repeat(64),
            rosterRevision: 1,
            studentIds: ["26-0001"],
            template: {},
          });
        }
        if (body.action === "initialize") {
          return payload({ insertedCases: 1 });
        }
        throw Error(`Unexpected action: ${body.action}`);
      });
      vi.stubGlobal("fetch", send);

      const { createRoot } = await import("react-dom/client");
      const container: HTMLDivElement = instance.window.document.createElement("div");
      instance.window.document.body.append(container);
      root = createRoot(container);

      await act(async () =>
        root!.render(
          h(
            PageTitleProvider,
            null,
            h(TitleProbe),
            h(ClearanceOperatorSetup, {
              deskAvailable,
              deskHref: deskAvailable ? "/admin/clearance?view=desk" : null,
            }),
          ),
        ),
      );

      expect(container.querySelector('[data-testid="page-title"]')?.textContent).toBe(
        deskAvailable ? "Clearance setup|Clearance|/admin/clearance" : "Clearance setup||",
      );
      expect(
        [...container.querySelectorAll('[aria-label="Setup progress"] ol a')].map((link) =>
          link.getAttribute("href"),
        ),
      ).toEqual(["roster", "checklist", "approve", "records"].map((id) => `#clearance-step-${id}`));
      expect(container.querySelector("details.clearance-setup-advanced")).toBeNull();
      expect(container.querySelector('a[href*="/clearance/setup/offices"]')).toBeNull();
      expect(container.textContent).not.toMatch(/signing offices|choose who can sign|signer/i);

      const button = (label: string) =>
        [...container.querySelectorAll("button")].find((el) => el.textContent?.trim() === label)!;
      await act(async () => button("Preview students").click());
      const checkbox = [...container.querySelectorAll("label")]
        .find((el) => el.textContent?.includes("I checked these students"))!
        .querySelector("input")!;
      await act(async () => checkbox.click());
      await act(async () => button("Create clearance records").click());

      expect(container.querySelector('[role="status"]')?.textContent).toBe(
        "Clearance records created. Officers review students and sign off from the desk once requirements are met.",
      );
      expect(container.textContent).toContain("Clearance records are ready.");
      const deskLink = container.querySelector('a[href="/admin/clearance?view=desk"]');
      if (deskAvailable) {
        expect(deskLink?.textContent).toBe("Open the signing desk");
      } else {
        expect(deskLink).toBeNull();
        expect(container.textContent).not.toContain("Open the signing desk");
      }
    },
  );

  it("disables the step-3 live confirmation checkbox once the approved revision is already active", async () => {
    const { JSDOM } = await import(/* @vite-ignore */ jsdomModule!);
    const instance = new JSDOM("<!doctype html><html><body></body></html>", {
      url: "https://synthetic.example.test",
    });
    dom = instance;
    vi.stubGlobal("window", instance.window);
    vi.stubGlobal("self", instance.window);
    vi.stubGlobal("document", instance.window.document);
    vi.stubGlobal("navigator", instance.window.navigator);
    vi.stubGlobal("sessionStorage", instance.window.sessionStorage);
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

    const sessionKey = "c".repeat(64);
    const liveDigest = "d".repeat(64);
    const send = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            sessionKey,
            result: {
              termId: "term",
              templateId: "template",
              termLabel: "Synthetic term",
              rosterSummary: { revision: 1, verifiedStudentCount: 5 },
              sourceCatalog: { payments: [], attendance: [] },
              configuration: {
                versions: [
                  {
                    revision: 1,
                    digest: liveDigest,
                    draft: {
                      template: {
                        id: "template",
                        revision: 1,
                        termId: "term",
                        requirements: [
                          {
                            id: "req-1",
                            label: "General Fee",
                            kind: "manual",
                            sourceId: "manual-1",
                          },
                        ],
                        signoffRoles: ["FTE SSC"],
                        sourcePlan: {
                          templateId: "template",
                          templateRevision: 1,
                          termId: "term",
                          status: "draft",
                          authorityReference: "",
                          approvedBy: "",
                          reviewedStudentIds: [],
                          bindings: [],
                        },
                      },
                      planning: {
                        termLabel: "Synthetic term",
                        applicableGroupLabels: ["All verified students imported for this term"],
                        manualVerificationProposals: [
                          { requirementId: "req-1", enabled: true, guidance: "Check receipt" },
                        ],
                      },
                      publishable: false,
                    },
                  },
                ],
                approvals: [{ revision: 1, digest: liveDigest }],
                active: { revision: 1, digest: liveDigest },
                audit: [],
              },
            },
          }),
          { headers: { "Content-Type": "application/json" } },
        ),
    );
    vi.stubGlobal("fetch", send);

    const { createRoot } = await import("react-dom/client");
    const container: HTMLDivElement = instance.window.document.createElement("div");
    instance.window.document.body.append(container);
    root = createRoot(container);

    await act(async () =>
      root!.render(
        h(
          PageTitleProvider,
          null,
          h(ClearanceOperatorSetup, {
            deskAvailable: true,
            deskHref: "/admin/clearance?view=desk",
          }),
        ),
      ),
    );

    const liveCheckbox = [...container.querySelectorAll("label")]
      .find((el) => el.textContent?.includes("Use approved version 1 for this term"))
      ?.querySelector<HTMLInputElement>("input[type=checkbox]");
    const liveButton = [...container.querySelectorAll("button")].find(
      (el) => el.textContent?.trim() === "Make checklist live",
    );
    expect(liveCheckbox?.disabled).toBe(true);
    expect(liveButton?.disabled).toBe(true);
  });
});
