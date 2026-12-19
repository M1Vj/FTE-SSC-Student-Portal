import { afterEach, beforeEach, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  search: "login=admin&term=term-one&signout=partial",
  pathname: "/publication/term-one",
  ref: { current: null as string | null },
  effects: [] as (() => void)[],
  routerReplace: vi.fn(),
  historyReplace: vi.fn(),
  href: "http://localhost:3002/",
  open: vi.fn(),
  dataset: {} as { pendingSectionHash?: string },
}));
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  useEffect: (effect: () => void) => state.effects.push(effect),
  useRef: () => state.ref,
}));
vi.mock("next/navigation", () => ({
  usePathname: () => state.pathname,
  useSearchParams: () => new URLSearchParams(state.search),
  useRouter: () => ({ replace: state.routerReplace }),
}));
vi.mock("@/components/public/admin-login-dialog", () => ({ requestAdminLoginDialog: state.open }));

beforeEach(() => {
  state.search = "login=admin&term=term-one&signout=partial";
  state.ref.current = null;
  state.dataset = {};
  state.effects.length = 0;
  vi.clearAllMocks();
  state.href = `http://localhost:3002/?${state.search}#keep-me`;
  state.historyReplace.mockImplementation((_data, _unused, target: string) => {
    state.href = new URL(target, state.href).href;
  });
  vi.stubGlobal("window", {
    location: {
      get href() {
        return state.href;
      },
    },
    history: { replaceState: state.historyReplace },
  });
  vi.stubGlobal("document", {
    querySelector: () => null,
    documentElement: { dataset: state.dataset },
  });
});
afterEach(() => vi.unstubAllGlobals());

async function render() {
  const { LoginIntentOpener } = await import("../src/components/public/login-route-bridge");
  LoginIntentOpener();
  return state.effects.at(-1)!;
}

it("Given an internal publication rewrite, Then consumes intent on the visible homepage", async () => {
  const effect = await render();
  effect();
  effect();
  expect(state.open).toHaveBeenCalledOnce();
  expect(state.open).toHaveBeenCalledWith(expect.objectContaining({ signoutPartial: true }));
  expect(state.historyReplace).toHaveBeenCalledExactlyOnceWith(
    null,
    "",
    "/?term=term-one&signout=partial#keep-me",
  );
  expect(state.routerReplace).not.toHaveBeenCalled();
});

it("Given consumed intent, When an identical fresh intent arrives, Then opens again", async () => {
  (await render())();
  state.search = "term=term-one&signout=partial";
  (await render())();
  state.search = "login=admin&term=term-one&signout=partial";
  state.href = `http://localhost:3002/?${state.search}#keep-me`;
  (await render())();
  expect(state.open).toHaveBeenCalledTimes(2);
  expect(state.historyReplace).toHaveBeenCalledTimes(2);
});

it("consumes an identical fresh intent before a clean render runs", async () => {
  const first = await render();
  first();
  // A new intent can arrive before Next's hook sees the clean address.
  state.href = `http://localhost:3002/?${state.search}#keep-me`;
  const second = await render();
  second();
  second();
  expect(state.open).toHaveBeenCalledTimes(2);
  expect(state.historyReplace).toHaveBeenCalledTimes(2);
  expect(state.href).toBe("http://localhost:3002/?term=term-one&signout=partial#keep-me");
});

it("Given another login intent, Then never opens or consumes it", async () => {
  state.search = "login=other";
  state.href = "http://localhost:3002/?login=other";
  (await render())();
  expect(state.open).not.toHaveBeenCalled();
  expect(state.historyReplace).not.toHaveBeenCalled();
});

it("does not apply a stale hook intent to a newer visible URL", async () => {
  state.href = "http://localhost:3002/?term=term-two&login=other#keep-me";
  (await render())();
  expect(state.open).not.toHaveBeenCalled();
  expect(state.historyReplace).not.toHaveBeenCalled();
  expect(state.href).toBe("http://localhost:3002/?term=term-two&login=other#keep-me");
});

it.each([
  { path: "/", fragment: "", expected: "#documents" },
  { path: "/", fragment: "#funds", expected: "#funds" },
  { path: "/pay/status", fragment: "", expected: "" },
])(
  "uses a pending section only when the homepage has no live fragment: $path$fragment",
  async ({ path, fragment, expected }) => {
    state.href = `http://localhost:3002${path}?${state.search}${fragment}`;
    state.dataset.pendingSectionHash = "documents";
    (await render())();
    expect(state.historyReplace).toHaveBeenCalledExactlyOnceWith(
      null,
      "",
      `${path}?term=term-one&signout=partial${expected}`,
    );
    expect(state.routerReplace).not.toHaveBeenCalled();
  },
);
