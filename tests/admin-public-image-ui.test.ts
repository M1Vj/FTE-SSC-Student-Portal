/* eslint-disable @typescript-eslint/no-explicit-any -- This synthetic React hook-slot/element adapter intentionally accepts heterogeneous values; production components retain strict types. It does not replace real browser/React reconciliation tests. */
import { beforeEach, expect, test, vi } from "vitest";
const lifecycle = vi.hoisted(() => ({
  cleanups: [] as Array<() => void>,
  slots: [] as any[],
  cursor: 0,
}));
vi.mock("react", async (original) => {
  const ref = (current: any) => {
    const i = lifecycle.cursor++;
    return (lifecycle.slots[i] ??= { current });
  };
  const effect = (fn: any, deps?: any[]) => {
    const i = lifecycle.cursor++;
    const old = lifecycle.slots[i];
    if (!old || !deps || deps.some((d, j) => d !== old.deps?.[j])) {
      old?.cleanup?.();
      const cleanup = fn();
      lifecycle.slots[i] = { deps, cleanup };
      if (cleanup) lifecycle.cleanups.push(cleanup);
    }
  };
  return {
    ...(await original<any>()),
    useState: (value: any) => {
      const i = lifecycle.cursor++;
      if (!(i in lifecycle.slots))
        lifecycle.slots[i] = typeof value === "function" ? value() : value;
      return [
        lifecycle.slots[i],
        (next: any) => {
          lifecycle.slots[i] = typeof next === "function" ? next(lifecycle.slots[i]) : next;
        },
      ];
    },
    useRef: ref,
    useId: () => "synthetic-upload",
    useCallback: (fn: any) => fn,
    useEffect: effect,
    useLayoutEffect: effect,
  };
});
vi.mock("@/components/admin/ui", () => ({ Button: "button", Hint: "span", Error: "span" }));
const compressImage = vi.hoisted(() => vi.fn(async (file: File) => file));
vi.mock("@/lib/images/compress-image", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/images/compress-image")>()),
  compressImage,
}));
import {
  PublicImageUpload,
  publicImageFileError,
  useImageUploads,
} from "../src/components/admin/public-image-upload";
class Xhr {
  static instances: Xhr[] = [];
  upload: any = {};
  timeout = 0;
  status = 201;
  responseText = "";
  onload?: () => void;
  onabort?: () => void;
  onerror?: () => void;
  ontimeout?: () => void;
  open = vi.fn();
  setRequestHeader = vi.fn();
  send = vi.fn();
  abort = vi.fn(() => this.onabort?.());
  constructor() {
    Xhr.instances.push(this);
  }
}
const png = new File([new Uint8Array([1, 2])], "synthetic.png", { type: "image/png" });
function find(node: any, type: string): any {
  if (!node || typeof node !== "object") return;
  if (node.type === type) return node;
  for (const n of [node.props?.children].flat(Infinity)) {
    const x = find(n, type);
    if (x) return x;
  }
}
function fixture() {
  const change = vi.fn(),
    busy = vi.fn();
  const tree = PublicImageUpload({
    label: "Synthetic cover",
    section: "payments",
    value: "https://example.invalid/old.png",
    onChange: change,
    onBusyChange: busy,
  });
  const input = find(tree, "input");
  const choose = async (file = png) =>
    input.props.onChange({ currentTarget: { files: [file], value: "chosen" } });
  return { change, busy, choose };
}
beforeEach(() => {
  compressImage.mockReset().mockImplementation(async (file) => file);
  Xhr.instances = [];
  lifecycle.cleanups = [];
  lifecycle.slots = [];
  lifecycle.cursor = 0;
  vi.stubGlobal("XMLHttpRequest", Xhr);
});
test("JSON null does not strand the busy state", async () => {
  const f = fixture();
  await f.choose();
  const x = Xhr.instances[0];
  x.responseText = "null";
  expect(() => x.onload?.()).not.toThrow();
  expect(f.busy.mock.calls.at(-1)).toEqual(["synthetic-upload", false]);
  expect(f.change).not.toHaveBeenCalled();
});
test.each(["{}", "[]", '"text"', "broken"])(
  "malformed success %s preserves prior image and releases saving",
  async (body) => {
    const f = fixture();
    await f.choose();
    const x = Xhr.instances[0];
    x.responseText = body;
    x.onload?.();
    expect(f.busy.mock.calls.at(-1)).toEqual(["synthetic-upload", false]);
    expect(f.change).not.toHaveBeenCalled();
  },
);
test("a pending duplicate selection does not create another request", async () => {
  const f = fixture();
  await Promise.all([f.choose(), f.choose()]);
  expect(Xhr.instances).toHaveLength(1);
});
test("cancel and stale late success do not attach abandoned upload", async () => {
  const f = fixture();
  await f.choose();
  const x = Xhr.instances[0];
  x.abort();
  x.responseText = '{"url":"https://example.invalid/new.png"}';
  x.onload?.();
  expect(f.change).not.toHaveBeenCalled();
  expect(f.busy.mock.calls.at(-1)).toEqual(["synthetic-upload", false]);
});
test("unmount aborts and ignores late completion", async () => {
  const f = fixture();
  await f.choose();
  const x = Xhr.instances[0];
  for (const c of lifecycle.cleanups) c();
  x.responseText = '{"url":"https://example.invalid/new.png"}';
  x.onload?.();
  expect(x.abort).toHaveBeenCalledOnce();
  expect(f.change).not.toHaveBeenCalled();
});
test.each(["onerror", "ontimeout"] as const)(
  "%s permits retry without replacing previous image",
  async (event) => {
    const f = fixture();
    await f.choose();
    Xhr.instances[0][event]?.();
    expect(f.change).not.toHaveBeenCalled();
    await f.choose();
    expect(Xhr.instances).toHaveLength(2);
  },
);
test("bad type and still-oversize compressed files never issue HTTP request", async () => {
  const f = fixture();
  await f.choose(new File(["x"], "a.svg", { type: "image/svg+xml" }));
  await f.choose(new File([new Uint8Array(204801)], "a.png", { type: "image/png" }));
  expect(Xhr.instances).toHaveLength(0);
  expect(compressImage).toHaveBeenCalledOnce();
});
test("the gallery or payable upload sends compressed bytes with their actual MIME", async () => {
  const f = fixture();
  const encoded = new File(["webp"], "encoded.webp", { type: "image/webp" });
  compressImage.mockResolvedValueOnce(encoded);
  await f.choose(new File([new Uint8Array(205000)], "large.heic", { type: "image/heic" }));
  expect(compressImage).toHaveBeenCalledWith(expect.any(File), {
    maxBytes: 204800,
    maxWidth: 1440,
  });
  expect(Xhr.instances[0].setRequestHeader).toHaveBeenCalledWith("Content-Type", "image/webp");
  expect(Xhr.instances[0].send).toHaveBeenCalledWith(encoded);
});
test("a decoder failure releases save and leaves the previously attached image intact", async () => {
  const f = fixture();
  compressImage.mockRejectedValueOnce(new Error("This image could not be opened."));
  await f.choose();
  expect(Xhr.instances).toHaveLength(0);
  expect(f.busy.mock.calls.at(-1)).toEqual(["synthetic-upload", false]);
  expect(f.change).not.toHaveBeenCalled();
});
test("byte limit boundaries and empty files", () => {
  expect(publicImageFileError({ type: "image/png", size: 204800 })).toBe("");
  expect(publicImageFileError({ type: "image/png", size: 204801 })).not.toBe("");
  expect(publicImageFileError({ type: "image/png", size: 0 })).not.toBe("");
});
test("same-tick activity set blocks save and counts concurrent fields", () => {
  const activity = useImageUploads();
  activity.onBusyChange("a", true);
  activity.onBusyChange("b", true);
  activity.onBusyChange("a", false);
  expect(activity.isUploading()).toBe(true);
  activity.onBusyChange("b", false);
  expect(activity.isUploading()).toBe(false);
});

test("explicit validation-summary id is preserved on file input", () => {
  const tree = PublicImageUpload({
    id: "evt-images-0-src",
    label: "Image 1",
    section: "events",
    value: "",
    onChange: vi.fn(),
    onBusyChange: vi.fn(),
  });
  expect(find(tree, "input").props.id).toBe("evt-images-0-src");
});

test("reordering changes DOM id without aborting active upload or losing registry identity", async () => {
  const first = vi.fn(),
    latest = vi.fn(),
    busy = vi.fn();
  const props = { label: "Image", section: "events" as const, value: "", onBusyChange: busy };
  const initial = PublicImageUpload({ ...props, id: "evt-images-0-src", onChange: first });
  find(initial, "input").props.onChange({ currentTarget: { files: [png], value: "chosen" } });
  await Promise.resolve();
  const xhr = Xhr.instances[0];
  lifecycle.cursor = 0;
  const rerender = PublicImageUpload({ ...props, id: "evt-images-1-src", onChange: latest });
  expect(find(rerender, "input").props.id).toBe("evt-images-1-src");
  expect(xhr.abort).not.toHaveBeenCalled();
  expect(busy.mock.calls.at(-1)).toEqual(["synthetic-upload", true]);
  xhr.responseText = '{"url":"https://example.invalid/reordered.png"}';
  xhr.onload?.();
  expect(first).not.toHaveBeenCalled();
  expect(latest).toHaveBeenCalledWith("https://example.invalid/reordered.png");
  expect(busy.mock.calls.at(-1)).toEqual(["synthetic-upload", false]);
});

test("default preview remains visible for payment covers and QR images", () => {
  const tree = PublicImageUpload({
    label: "Payment cover",
    section: "payments",
    value: "https://example.invalid/cover.png",
    onChange: vi.fn(),
    onBusyChange: vi.fn(),
  });
  expect(find(tree, "img").props.src).toBe("https://example.invalid/cover.png");
  expect(find(tree, "img").props.alt).toBe("Payment cover preview");
  expect(find(tree, "input").props.type).toBe("file");
});

test("parent-owned preview can hide duplicate image and failed-preview notice without hiding upload", async () => {
  const props = {
    label: "Image 1",
    section: "events" as const,
    value: "https://example.invalid/event.png",
    onChange: vi.fn(),
    onBusyChange: vi.fn(),
  };
  const initial = PublicImageUpload(props);
  find(initial, "img").props.onError();
  lifecycle.cursor = 0;
  const failed = PublicImageUpload(props);
  expect(find(failed, "p").props.children).toContain("could not be previewed");
  lifecycle.cursor = 0;
  const hidden = PublicImageUpload({ ...props, showPreview: false });
  expect(find(hidden, "img")).toBeUndefined();
  expect(find(hidden, "p")).toBeUndefined();
  const input = find(hidden, "input");
  expect(input.props.type).toBe("file");
  expect(input.props.disabled).toBe(false);
  expect(find(hidden, "button")).toBeDefined();
  input.props.onChange({ currentTarget: { files: [png], value: "chosen" } });
  await Promise.resolve();
  expect(Xhr.instances).toHaveLength(1);
  expect(props.onBusyChange).toHaveBeenCalledWith("synthetic-upload", true);
});

test("native file picker uses the shrinkable standard field control in narrow grids", () => {
  const tree = PublicImageUpload({
    id: "evt-images-0-src",
    label: "Image 1",
    section: "events",
    value: "",
    onChange: vi.fn(),
    onBusyChange: vi.fn(),
  });
  const input = find(tree, "input");
  expect(input.props.className).toBe("admin-kit-field__control");
  expect(input.props.type).toBe("file");
  expect(find(tree, "label").props.htmlFor).toBe(input.props.id);
});
