import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { isValidElement, type ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  halfPaymentCents,
  parsePayable,
  prepareSubmission,
  publicSubmission,
  type Payable,
} from "../src/domain/payments";
import { paymentReceipt } from "../src/domain/payments-up1";
import { newPayable, paymentFixtures } from "../src/domain/payments-fixture";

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

import { PaymentForm } from "../src/components/payments/payment-form";
import { PayableEditor } from "../src/components/admin/payments/payable-editor";

type Tree = ReactElement<Record<string, unknown>>;

function collect(node: unknown, predicate: (node: Tree) => boolean): Tree[] {
  if (Array.isArray(node)) return node.flatMap((child) => collect(child, predicate));
  if (!isValidElement(node)) {
    if (node && typeof node === "object")
      return Object.values(node).flatMap((child) => collect(child, predicate));
    return [];
  }
  const tree = node as Tree;
  return [...(predicate(tree) ? [tree] : []), ...collect(tree.props?.children, predicate)];
}

function textOf(node: unknown): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (isValidElement(node)) return textOf((node as Tree).props?.children);
  return "";
}

// The public form keys its stateful child by collection to isolate drafts on navigation.
function paymentTree(payable: Payable) {
  const entry = PaymentForm({ payable });
  return entry.type(entry.props);
}

const baseContribution = (): Payable => paymentFixtures()[1];
const baseShirt = (): Payable => paymentFixtures()[0];
const submissionInput = (overrides: Record<string, unknown> = {}) => ({
  identity: {
    studentId: "2026-54321",
    name: "Synthetic Student",
    program: "BSIT",
    year: "3",
    section: "A",
  },
  extras: {},
  lines: [{ variantId: "base", quantity: 1, unitCents: 5000 }],
  methodId: "gcash",
  transactionReference: "HALF-REF-1001",
  paidCents: 5000,
  consent: true,
  website: "",
  ...overrides,
});

beforeEach(() => {
  h.slots = [];
  h.index = 0;
  h.save.mockReset();
  h.push.mockReset();
  h.refresh.mockReset();
  h.guard.mockReset();
});

describe("Q16 half-or-full payment domain support", () => {
  it("defaults allowHalfPayment to false when omitted and preserves true when enabled", () => {
    expect(newPayable().allowHalfPayment).toBe(false);
    const omitted = { ...baseContribution() };
    delete omitted.allowHalfPayment;
    expect(parsePayable(omitted).allowHalfPayment).toBe(false);
    expect(parsePayable({ ...baseContribution(), allowHalfPayment: true }).allowHalfPayment).toBe(
      true,
    );
    expect(() =>
      parsePayable({ ...baseContribution(), allowHalfPayment: "yes" as unknown as boolean }),
    ).toThrow("Invalid checkbox value");
  });

  it("computes halfPaymentCents with exact 50% for even cents and ceiling rounding for odd cents", () => {
    expect(halfPaymentCents(0)).toBe(0);
    expect(halfPaymentCents(1)).toBe(1);
    expect(halfPaymentCents(101)).toBe(51);
    expect(halfPaymentCents(5000)).toBe(2500);
    expect(halfPaymentCents(45000)).toBe(22500);
    expect(halfPaymentCents(9999)).toBe(5000);
  });

  it("saves a student ID with its dashes, whichever separators were typed", () => {
    const pay = (studentId: string) => {
      const input = submissionInput();
      return prepareSubmission(
        { ...baseContribution(), allowHalfPayment: false },
        { ...input, identity: { ...input.identity, studentId } },
        [],
      ).identity.studentId;
    };
    for (const typed of ["23190241", "23/1/90241", "23 1 90241", "23-1-90241"])
      expect(pay(typed)).toBe("23-1-90241");
    expect(pay("s-01")).toBe("S-01");
    for (const typed of ["23/1/9024", "S/01", "S 01"])
      expect(() => pay(typed)).toThrow("Enter a valid student ID.");
  });

  it("fails closed when paymentPlan is half on a full-only payable or invalid", () => {
    const fullOnly = { ...baseContribution(), allowHalfPayment: false };
    expect(() =>
      prepareSubmission(fullOnly, submissionInput({ paymentPlan: "half", paidCents: 2500 }), []),
    ).toThrow("Half payment is not enabled");
    expect(() =>
      prepareSubmission(
        { ...fullOnly, allowHalfPayment: true },
        submissionInput({ paymentPlan: "quarter", paidCents: 5000 }),
        [],
      ),
    ).toThrow("Choose full or half payment");
  });

  it("accepts half payment when enabled, stores half totalCents & fullTotalCents, and defaults to full", () => {
    const p: Payable = {
      ...baseContribution(),
      minimumCents: 5001,
      allowHalfPayment: true,
    };
    const defaultSub = prepareSubmission(
      p,
      submissionInput({
        lines: [{ variantId: "base", quantity: 1, unitCents: 5001 }],
        paidCents: 5001,
      }),
      [],
    );
    expect(defaultSub.paymentPlan).toBe("full");
    expect(defaultSub.totalCents).toBe(5001);
    expect(defaultSub.fullTotalCents).toBeUndefined();

    const halfSub = prepareSubmission(
      p,
      submissionInput({
        lines: [{ variantId: "base", quantity: 1, unitCents: 5001 }],
        paymentPlan: "half",
        paidCents: 2501,
      }),
      [],
    );
    expect(halfSub.paymentPlan).toBe("half");
    expect(halfSub.fullTotalCents).toBe(5001);
    expect(halfSub.totalCents).toBe(2501);
    expect(halfSub.paidCents).toBe(2501);

    expect(() =>
      prepareSubmission(
        p,
        submissionInput({
          lines: [{ variantId: "base", quantity: 1, unitCents: 5001 }],
          paymentPlan: "half",
          paidCents: 2500,
        }),
        [],
      ),
    ).toThrow("Amount paid must cover");

    const pub = publicSubmission(
      {
        ...halfSub,
        id: "sub-1",
        reference: "PAY-1234-5678",
        proofPath: "proof/a.png",
        audit: [],
      },
      p,
    );
    expect(pub.paymentPlan).toBe("half");
    expect(pub.fullTotalCents).toBe(5001);
    expect(pub.totalCents).toBe(2501);

    const receipt = paymentReceipt(
      {
        ...halfSub,
        id: "sub-1",
        reference: "PAY-1234-5678",
        proofPath: "proof/a.png",
        paymentStatus: "verified",
        audit: [
          { actor: "officer", at: "2026-10-23T10:00:00.000Z", action: "verified", reason: "" },
        ],
      },
      p,
    );
    expect(receipt.paymentPlan).toBe("half");
    expect(receipt.fullTotalCents).toBe(5001);
    expect(receipt.totalCents).toBe(2501);
  });
});

describe("Q16 PaymentForm alignment, no manual amount input, and half/full selector", () => {
  it("renders read-only contribution & amount-to-pay for online students with zero manual amount inputs", () => {
    const p = { ...baseContribution(), allowHalfPayment: false };
    h.index = 0;
    const tree = paymentTree(p);

    const editablePaidInputs = collect(
      tree,
      (el) => el.type === "input" && el.props.name === "paid" && el.props.type !== "hidden",
    );
    expect(editablePaidInputs).toHaveLength(0);

    const hiddenPaid = collect(
      tree,
      (el) => el.type === "input" && el.props.name === "paid" && el.props.type === "hidden",
    );
    expect(hiddenPaid).toHaveLength(1);
    expect(hiddenPaid[0].props.value).toBe("50.00");

    const editableContribution = collect(
      tree,
      (el) => el.type === "input" && el.props.id === "pay-contribution",
    );
    expect(editableContribution).toHaveLength(0);

    const staticContribution = collect(
      tree,
      (el) => el.type === "output" && el.props.id === "pay-contribution",
    );
    expect(staticContribution).toHaveLength(1);
    expect(textOf(staticContribution[0])).toBe("₱50.00");

    const staticPaid = collect(
      tree,
      (el) => el.type === "output" && el.props.id === "pay-paid-display",
    );
    expect(staticPaid).toHaveLength(1);
    expect(textOf(staticPaid[0])).toBe("₱50.00");

    const planGroups = collect(
      tree,
      (el) => el.props.role === "radiogroup" && el.props["aria-label"] === "Payment option",
    );
    expect(planGroups).toHaveLength(0);
  });

  it("shows Half/Full payment selector only when allowHalfPayment is true, defaults to Full, and updates due amount", () => {
    const p = { ...baseShirt(), allowHalfPayment: true };
    const renderForm = () => {
      h.index = 0;
      return paymentTree(p);
    };

    const initial = renderForm();
    const groups = collect(
      initial,
      (el) => el.props.role === "radiogroup" && el.props["aria-label"] === "Payment option",
    );
    expect(groups).toHaveLength(1);

    const radios = collect(
      groups[0],
      (el) => el.type === "input" && el.props.type === "radio" && el.props.name === "paymentPlan",
    );
    expect(radios).toHaveLength(2);
    const fullRadio = radios.find((r) => r.props.value === "full")!;
    const halfRadio = radios.find((r) => r.props.value === "half")!;
    expect(fullRadio.props.checked).toBe(true);
    expect(halfRadio.props.checked).toBe(false);

    expect(
      textOf(
        collect(initial, (el) => el.type === "output" && el.props.id === "pay-paid-display")[0],
      ),
    ).toBe("₱450.00");

    (halfRadio.props.onChange as () => void)();
    const afterHalf = renderForm();
    const afterRadios = collect(
      afterHalf,
      (el) => el.type === "input" && el.props.type === "radio" && el.props.name === "paymentPlan",
    );
    expect(afterRadios.find((r) => r.props.value === "half")!.props.checked).toBe(true);
    expect(
      textOf(
        collect(afterHalf, (el) => el.type === "output" && el.props.id === "pay-paid-display")[0],
      ),
    ).toBe("₱225.00");
    const hiddenPaid = collect(
      afterHalf,
      (el) => el.type === "input" && el.props.name === "paid" && el.props.type === "hidden",
    );
    expect(hiddenPaid[0].props.value).toBe("225.00");
  });

  it("hides the Quantity field when maxQuantity is 1 (e.g. contributions) and shows it when maxQuantity > 1 (e.g. shirt orders)", () => {
    const singleContribution = baseContribution();
    expect(singleContribution.maxQuantity).toBe(1);
    h.index = 0;
    const singleTree = paymentTree(singleContribution);
    expect(
      collect(singleTree, (el) => el.type === "input" && el.props.id === "pay-quantity"),
    ).toHaveLength(0);

    const multiShirt = baseShirt();
    expect(multiShirt.maxQuantity).toBeGreaterThan(1);
    h.index = 0;
    const multiTree = paymentTree(multiShirt);
    expect(
      collect(multiTree, (el) => el.type === "input" && el.props.id === "pay-quantity"),
    ).toHaveLength(1);
  });

  it("enforces align-items: start on .pay-grid and align-content: start on .pay-form labels in styles/payments.css", () => {
    const css = readFileSync(resolve(process.cwd(), "styles/payments.css"), "utf8");
    expect(css).toMatch(/\.pay-grid\s*\{[^}]*align-items:\s*start;/s);
    expect(css).toMatch(/\.pay-form\s+label:not\(\.pay-honeypot\)[^}]*align-content:\s*start;/s);
  });
});

describe("Q16 PayableEditor Allow half payment checkbox", () => {
  it("renders unchecked by default, marks form dirty on toggle, and persists allowHalfPayment on save", async () => {
    const payable: Payable = {
      ...baseContribution(),
      allowHalfPayment: false,
    };
    const renderEditor = () => {
      h.index = 0;
      return PayableEditor({ payable });
    };

    const checkbox = () =>
      collect(renderEditor(), (el) => el.type === "CheckboxField").find(
        (el) => el.props.label === "Allow half payment (50%)",
      );

    const initial = checkbox();
    expect(initial).toBeDefined();
    expect(initial!.props.checked).toBe(false);

    (initial!.props.onChange as (event: { target: { checked: boolean } }) => void)({
      target: { checked: true },
    });

    const updated = checkbox();
    expect(updated!.props.checked).toBe(true);

    h.save.mockResolvedValueOnce({ payable: { ...payable, allowHalfPayment: true } });
    const form = collect(renderEditor(), (el) => el.type === "form")[0];
    await (form.props.onSubmit as (event: unknown) => Promise<void>)({
      preventDefault() {},
      currentTarget: { querySelector: () => null },
    });
    expect(h.save).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "save_payable",
        payable: expect.objectContaining({ allowHalfPayment: true }),
      }),
    );
  });
});
