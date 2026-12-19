import { afterEach, expect, it, vi } from "vitest";

const recovery = vi.hoisted(() => ({ refresh: vi.fn(), reload: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/components/admin/ui/admin-identity", () => ({
  useAdminIdentity: () => ({ isSuperAdmin: false }),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: recovery.refresh, replace: vi.fn() }),
}));
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  useState: (initial: unknown) => [
    initial === "" ? "Someone changed this item. Reload and review." : initial,
    vi.fn(),
  ],
  useRef: (current: unknown) => ({ current }),
  useMemo: (fn: () => unknown) => fn(),
  useCallback: (fn: unknown) => fn,
  useActionState: (_action: unknown, initial: unknown) => [initial, vi.fn(), false],
}));
vi.mock("@/components/admin/ui", async (original) => ({
  ...(await original<typeof import("@/components/admin/ui")>()),
  useToast: () => vi.fn(),
  usePageTitle: () => undefined,
  useUnsavedChangesGuard: () => undefined,
}));
import { ProjectEditorClient } from "@/components/admin/projects/project-editor-client";

afterEach(() => vi.unstubAllGlobals());

it("all project conflict recovery buttons reload the document, including the footer and dialogs", () => {
  vi.stubGlobal("window", { location: { reload: recovery.reload } });
  const tree = ProjectEditorClient({
    project: {
      id: "project-reload",
      name: "Reload project",
      slug: "reload-project",
      status: "Proposed",
      published: false,
      version: "2026-10-01T00:00:00Z",
    },
    source: {
      name: "Reload project",
      slug: "reload-project",
      status: "Proposed",
      summary: "",
      detailsPublic: false,
      cardMetaPublic: false,
      description: "",
      objectives: [],
      owner: "",
      budgetPlannedCents: null,
      budgetSpentCents: null,
      linkedReceipt: "",
      timeline: "",
      sdgsText: "",
      milestones: [],
      currentStatus: "",
      publicSections: null,
      photos: [],
      documents: [],
    },
    committees: [],
    expenses: [],
    records: [],
    coverSrc: "",
    allowCorrections: true,
  });
  const buttons: (() => void)[] = [];
  const footerButtons: (() => void)[] = [];
  function visit(node: unknown, inFooter = false): void {
    if (Array.isArray(node)) {
      node.forEach((child) => visit(child, inFooter));
      return;
    }
    if (!node || typeof node !== "object" || !("props" in node)) return;
    const props = (node as { props: Record<string, unknown> }).props;
    const insideSaveBar =
      inFooter || String(props.className).split(" ").includes("project-editor-savebar");
    if (props.children === "Reload") {
      const click = props.onClick as () => void;
      buttons.push(click);
      if (insideSaveBar) footerButtons.push(click);
    }
    for (const slot of ["children", "summary", "footer"]) visit(props[slot], insideSaveBar);
  }
  visit(tree);
  expect(buttons).toHaveLength(3);
  expect(footerButtons).toHaveLength(1);
  for (const click of buttons) click();
  expect(recovery.reload).toHaveBeenCalledTimes(3);
  expect(recovery.refresh).not.toHaveBeenCalled();
});
