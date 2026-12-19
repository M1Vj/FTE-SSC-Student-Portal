import { beforeEach, expect, it, vi } from "vitest";
import type { ReactElement } from "react";
import type { Payable } from "../src/domain/payments";
import type { PayableClearanceTerm } from "../src/server/payments/clearance-terms";

// Exercise the real editor's state and event handlers without a browser or a
// mocked network service. Presentational wrappers are not evaluated here.
const h = vi.hoisted(() => ({
  slots: [] as unknown[],
  index: 0,
  save: vi.fn(),
  push: vi.fn(),
  refresh: vi.fn(),
  guard: vi.fn(),
}));
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  useEffect: () => {},
  useRef: (current: unknown) => ({ current }),
  useState: (initial: unknown) => {
    const i = h.index++;
    if (!(i in h.slots)) h.slots[i] = typeof initial === "function" ? initial() : initial;
    return [
      h.slots[i],
      (value: unknown) => {
        h.slots[i] = typeof value === "function" ? value(h.slots[i]) : value;
      },
    ];
  },
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: h.push, refresh: h.refresh }) }));
vi.mock("../src/components/admin/payments/api", () => ({ paymentAction: h.save }));
vi.mock("../src/components/admin/settings/lists-context", async () => {
  const { DEFAULT_SITE_SETTINGS } = await import("../src/domain/site-settings");
  return { useOptionSettings: () => DEFAULT_SITE_SETTINGS };
});
vi.mock("../src/components/admin/ui", () => ({
  Button: "Button",
  ButtonLink: "ButtonLink",
  Card: "Card",
  CheckboxField: "CheckboxField",
  EditorSectionPicker: "EditorSectionPicker",
  TextField: "TextField",
  TextareaField: "TextareaField",
  SelectField: "SelectField",
  NumberField: "NumberField",
  MoneyField: "MoneyField",
  FormGrid: "FormGrid",
  Table: "Table",
  usePageTitle: () => {},
  useUnsavedChangesGuard: h.guard,
}));
vi.mock("../src/components/admin/public-image-upload", () => ({
  PublicImageUpload: "PublicImageUpload",
  useImageUploads: () => ({ isUploading: () => false, onBusyChange: () => {} }),
}));
import { PayableEditor } from "../src/components/admin/payments/payable-editor";
import { newPayable } from "../src/domain/payments-fixture";
let payable: Payable;
let terms: PayableClearanceTerm[] | null;
type El = ReactElement<{
  children?: unknown;
  label?: string;
  value?: unknown;
  disabled?: boolean;
  checked?: boolean;
  valueCents?: number;
  rows?: Payable["variants"];
  className?: string;
  role?: string;
  type?: string;
  variant?: string;
  min?: number;
  hint?: string;
  "aria-current"?: string;
  onClick?: () => void;
  onChange?: (event: unknown) => void;
  onSubmit?: (event: unknown) => Promise<void>;
}>;
function render() {
  h.index = 0;
  return PayableEditor({ payable, clearanceTerms: terms });
}
function all(node: unknown, type: string): El[] {
  if (Array.isArray(node)) return node.flatMap((item) => all(item, type));
  if (!node || typeof node !== "object") return [];
  const e = node as El;
  return [...(e.type === type ? [e] : []), ...all(e.props?.children, type)];
}
function picker() {
  return all(render(), "SelectField").find((e) => e.props.label === "Academic term for clearance")!;
}
function confirmation() {
  return all(render(), "CheckboxField").find((e) =>
    e.props.label?.startsWith("I confirm this entire payable"),
  );
}
function choose(value: string) {
  picker().props.onChange!({ target: { value } });
}
function confirm() {
  confirmation()!.props.onChange!({ target: { checked: true } });
}
function save() {
  return all(render(), "form")[0].props.onSubmit!({
    preventDefault() {},
    currentTarget: { querySelector: () => null },
  });
}
function editStatus() {
  const status = all(render(), "p").find((e) => e.props.className === "pay-editor-save-status");
  return all(status, "strong")[0]?.props.children;
}
beforeEach(() => {
  h.slots = [];
  h.index = 0;
  h.save.mockReset();
  h.push.mockReset();
  h.refresh.mockReset();
  h.guard.mockReset();
  payable = { ...newPayable(), title: "Synthetic dues", slug: "synthetic-dues" };
  terms = [
    { id: "term-a", label: "First semester" },
    { id: "term-b", label: "Second semester" },
  ];
  h.save.mockResolvedValue({ payable: { id: "saved" } });
});
it("shows one current section and changes it when an officer follows a jump", () => {
  expect(
    all(render(), "a").find((a) => a.props["aria-current"] === "location")?.props.children,
  ).toBe("Details");
  const preventDefault = vi.fn();
  const scrollIntoView = vi.fn();
  const pushState = vi.fn();
  vi.stubGlobal("document", { getElementById: vi.fn(() => ({ scrollIntoView })) });
  vi.stubGlobal("window", { history: { state: null, pushState } });
  try {
    const jump = all(render(), "a").find((a) => a.props.children === "Pricing")!.props
      .onClick as (event: { preventDefault: () => void }) => void;
    jump({ preventDefault });
    expect(preventDefault).toHaveBeenCalledTimes(1);
    expect(pushState).toHaveBeenCalledWith(null, "", "#pay-pricing");
    expect(scrollIntoView).toHaveBeenCalledWith({ block: "start", behavior: "instant" });
  } finally {
    vi.unstubAllGlobals();
  }
  expect(
    all(render(), "a")
      .filter((a) => a.props["aria-current"] === "location")
      .map((a) => a.props.children),
  ).toEqual(["Pricing"]);
});
it("disables a clean saved draft and enables Save changes after a visibility edit", async () => {
  payable = { ...payable, id: "saved" };
  const submit = () => all(render(), "Button").find((button) => button.props.type === "submit")!;
  expect(submit().props).toMatchObject({
    children: "Save draft",
    variant: "primary",
    disabled: true,
  });
  await save();
  expect(h.save).not.toHaveBeenCalled();
  const status = all(render(), "SelectField").find((field) => field.props.label === "Status")!;
  status.props.onChange!({ target: { value: "open" } });
  expect(submit().props).toMatchObject({
    children: "Save changes",
    variant: "primary",
    disabled: false,
  });
});
it("rejects a zero fixed price and uses only a positive entered default to build variants", async () => {
  payable = { ...payable, priceCents: 0 };
  const fixedPrice = all(render(), "MoneyField").find(
    (field) => field.props.label === "Fixed price (PHP)",
  );
  expect(fixedPrice?.props).toMatchObject({ min: 0.01, hint: "Enter at least ₱0.01." });
  await save();
  expect(h.save).not.toHaveBeenCalled();
  expect(all(render(), "p").find((p) => p.props.role === "alert")?.props.children).toBe(
    "Enter a fixed price of at least ₱0.01.",
  );
  const pricingMode = all(render(), "SelectField").find(
    (field) => field.props.label === "Pricing mode",
  )!;
  pricingMode.props.onChange!({ target: { value: "variants" } });
  const defaultPrice = () =>
    all(render(), "MoneyField").find((field) => field.props.label?.startsWith("Default price"))!;
  expect(defaultPrice().props.valueCents).toBe(0);
  const build = () =>
    all(render(), "Button").find((button) => button.props.children === "Build variants")!.props
      .onClick!();
  const variantRows = () => all(render(), "Table")[0].props.rows;
  build();
  expect(
    all(render(), "p")
      .filter((p) => p.props.role === "alert")
      .map((p) => p.props.children),
  ).toContain("Enter a default price above ₱0 before building variants.");
  expect(variantRows()).toEqual([]);
  (defaultPrice().props as { onCentsChange: (cents: number) => void }).onCentsChange(12_500);
  all(render(), "Button").find((button) => button.props.children === "Add option group")!.props
    .onClick!();
  all(render(), "TextField").find((field) => field.props.label === "Group 1 name")!.props.onChange!(
    { target: { value: "Size" } },
  );
  all(render(), "TextField").find((field) => field.props.label === "Group 1 values")!.props
    .onChange!({ target: { value: "Small, Large" } });
  build();
  expect(variantRows()?.map(({ priceCents }) => priceCents)).toEqual([12_500, 12_500]);
  const setValues = (value: string) =>
    all(render(), "TextField").find((field) => field.props.label === "Group 1 values")!.props
      .onChange!({ target: { value } });
  const setDefault = (cents: number) =>
    (defaultPrice().props as { onCentsChange: (cents: number) => void }).onCentsChange(cents);
  setValues("Small, Medium, Large");
  setDefault(0);
  build();
  expect(variantRows()?.map(({ priceCents }) => priceCents)).toEqual([12_500, 12_500]);
  await save();
  expect(h.save).not.toHaveBeenCalled();
  expect(
    all(render(), "p").some(
      (p) => p.props.children === "Build variants from the updated option groups before saving.",
    ),
  ).toBe(true);

  setDefault(2_345);
  build();
  await save();
  expect(h.save).toHaveBeenCalledTimes(1);
  expect(
    h.save.mock.calls[0][0].payable.variants.map(
      (variant: { priceCents: number }) => variant.priceCents,
    ),
  ).toEqual([12_500, 2_345, 12_500]);
});
it("does not choose the first term and keeps an ordinary save unmapped", async () => {
  expect(picker().props.value).toBe("");
  expect(confirmation()).toBeUndefined();
  await save();
  expect(h.save.mock.calls[0][0].payable).not.toHaveProperty("termId");
});
it("requires collection-wide confirmation and resets it whenever selection changes", async () => {
  choose("term-a");
  expect(confirmation()!.props.label).toContain("existing receipts");
  await save();
  expect(h.save).not.toHaveBeenCalled();
  expect(all(render(), "p").some((e) => e.props.role === "alert")).toBe(true);
  confirm();
  choose("term-b");
  expect(confirmation()!.props.checked).toBe(false);
  await save();
  expect(h.save).not.toHaveBeenCalled();
  confirm();
  await save();
  expect(h.save).toHaveBeenCalledExactlyOnceWith({
    action: "save_payable",
    payable: expect.objectContaining({
      termId: "term-b",
      councilId: "fte-ssc",
      clearanceTermMappingConfirmed: true,
    }),
  });
  expect(h.push).toHaveBeenCalledWith("/admin/payments/saved");
});
it("disables unavailable terms and preserves the current mapping during ordinary edits", async () => {
  payable = { ...payable, termId: "old-term", councilId: "fte-ssc" };
  terms = null;
  expect(picker().props.disabled).toBe(true);
  expect(picker().props.value).toBe("old-term");
  expect(all(render(), "p").some((e) => e.props.role === "status")).toBe(true);
  expect(all(picker(), "option").some((e) => e.props.value === "old-term")).toBe(true);
  await save();
  expect(h.save.mock.calls[0][0].payable).toMatchObject({
    termId: "old-term",
    councilId: "fte-ssc",
    clearanceTermMappingConfirmed: false,
  });
});
it("explicit unlink needs confirmation and reverting the change restores ordinary-save behavior", async () => {
  payable = { ...payable, termId: "term-a", councilId: "fte-ssc" };
  choose("");
  await save();
  expect(h.save).not.toHaveBeenCalled();
  choose("term-a");
  expect(confirmation()).toBeUndefined();
  await save();
  expect(h.save.mock.calls[0][0].payable).toMatchObject({
    termId: "term-a",
    clearanceTermMappingConfirmed: false,
  });
});
it("a stale or failed save retains the selection and confirmation without navigation or automatic retry", async () => {
  h.save.mockRejectedValue(new Error("This record changed. Reload before retrying."));
  choose("term-b");
  confirm();
  await save();
  expect(picker().props.value).toBe("term-b");
  expect(confirmation()!.props.checked).toBe(true);
  expect(all(render(), "fieldset")[0].props.disabled).toBe(false);
  expect(h.save).toHaveBeenCalledTimes(1);
  expect(h.push).not.toHaveBeenCalled();
  expect(h.refresh).not.toHaveBeenCalled();
});
it("disables the form while an accepted save is pending and ignores a repeated submit after rendering", async () => {
  let finish!: (value: unknown) => void;
  h.save.mockReturnValue(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  choose("term-a");
  confirm();
  const pending = save();
  expect(all(render(), "fieldset")[0].props.disabled).toBe(true);
  await save();
  expect(h.save).toHaveBeenCalledTimes(1);
  finish({ payable: { id: "saved" } });
  await pending;
});

it("registers unsaved-changes guard on persisted or option-group edits and clears it on save", async () => {
  payable = { ...payable, id: "existing" };
  expect(editStatus()).toBe("All saved");
  expect(h.guard).toHaveBeenLastCalledWith(false);

  // Cancel uses ButtonLink (GuardedLink) so navigation respects the guard.
  const cancel = all(render(), "ButtonLink").find((e) => e.props.children === "Cancel");
  expect(cancel).toBeDefined();

  // Editing a persisted field marks the editor dirty; reverting clears it.
  const titleField = all(render(), "TextField").find((e) => e.props.label === "Title")!;
  titleField.props.onChange!({ target: { value: "Edited dues" } });
  expect(editStatus()).toBe("Unsaved changes");
  expect(h.guard).toHaveBeenLastCalledWith(true);

  const editedTitleField = all(render(), "TextField").find((e) => e.props.label === "Title")!;
  editedTitleField.props.onChange!({ target: { value: "Synthetic dues" } });
  expect(editStatus()).toBe("All saved");
  expect(h.guard).toHaveBeenLastCalledWith(false);

  // Editing an unbuilt option group marks the editor dirty even before Build variants.
  const pricing = all(render(), "SelectField").find((e) => e.props.label === "Pricing mode")!;
  pricing.props.onChange!({ target: { value: "variants" } });
  const addGroup = all(render(), "Button").find((e) => e.props.children === "Add option group")!;
  (addGroup.props as { onClick: () => void }).onClick();
  render();
  expect(h.guard).toHaveBeenLastCalledWith(true);
  await save();
  expect(h.save).not.toHaveBeenCalled();
  expect(editStatus()).toBe("Unsaved changes");
  all(render(), "TextField").find((field) => field.props.label === "Group 1 name")!.props.onChange!(
    { target: { value: "Size" } },
  );
  all(render(), "TextField").find((field) => field.props.label === "Group 1 values")!.props
    .onChange!({ target: { value: "Small" } });
  const defaultPrice = all(render(), "MoneyField").find((field) =>
    field.props.label?.startsWith("Default price"),
  )!;
  (defaultPrice.props as { onCentsChange: (cents: number) => void }).onCentsChange(2_345);
  all(render(), "Button").find((button) => button.props.children === "Build variants")!.props
    .onClick!();

  // Failed save preserves dirty guard; confirmed save clears it.
  h.save.mockRejectedValueOnce(new Error("Save failed"));
  await save();
  expect(h.save).toHaveBeenCalledTimes(1);
  expect(editStatus()).toBe("Unsaved changes");
  expect(h.guard).toHaveBeenLastCalledWith(true);

  h.save.mockResolvedValueOnce({ payable: { id: "saved" } });
  await save();
  expect(editStatus()).toBe("All saved");
  expect(h.guard).toHaveBeenLastCalledWith(false);
});

it("shows an unsaved draft until submission succeeds", async () => {
  expect(editStatus()).toBe("Unsaved draft");
  await save();
  expect(editStatus()).toBe("All saved");
});
