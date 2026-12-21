import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  addCartItem,
  cartSubtotalCents,
  cartTotalQuantity,
  removeCartItem,
  restoreCartFromDraft,
  stepCartItemQuantity,
  validateCart,
} from "@/components/payments/form-helpers";
import { PaymentForm } from "@/components/payments/payment-form";
import { prepareSubmission, type Payable } from "@/domain/payments";
import { newPayable, paymentFixtures } from "@/domain/payments-fixture";

const shirtPayable = (): Payable => paymentFixtures()[0];
const contributionPayable = (): Payable => paymentFixtures()[1];

describe("PaymentForm placeholders and Order summary Plan visibility", () => {
  it("renders visual fallback placeholders when admin placeholders are unset and keeps exact admin overrides", () => {
    const payable: Payable = {
      ...shirtPayable(),
      identityFields: [
        { key: "studentId", required: true },
        { key: "name", required: true },
        { key: "program", required: true },
        { key: "year", required: true },
        { key: "email", required: false },
        { key: "mobile", required: false },
      ],
      extraFields: [
        { id: "campus", label: "Campus Branch", type: "text", required: false, options: [] },
      ],
    };

    const fallbackHtml = renderToStaticMarkup(createElement(PaymentForm, { payable }));
    expect(fallbackHtml).toContain('placeholder="23-1-00241"');
    expect(fallbackHtml).toContain('placeholder="Dela Cruz, Juan"');
    expect(fallbackHtml).toContain('placeholder="BSEd-English"');
    expect(fallbackHtml).toContain('placeholder="3"');
    expect(fallbackHtml).toContain('placeholder="juan@vsu.edu.ph"');
    expect(fallbackHtml).toContain('placeholder="0917-123-4567"');
    expect(fallbackHtml).toContain('placeholder="1234 567 890123"');
    expect(fallbackHtml).toContain('placeholder="Enter campus branch"');

    const overrideHtml = renderToStaticMarkup(
      createElement(PaymentForm, {
        payable,
        studentPlaceholders: {
          studentId: "23-1-00241",
          name: "DELA CRUZ, JUAN",
        },
      }),
    );
    expect(overrideHtml).toContain('placeholder="23-1-00241"');
    expect(overrideHtml).toContain('placeholder="DELA CRUZ, JUAN"');
    expect(overrideHtml).toContain('placeholder="BSEd-English"');
  });

  it("renders method-aware transactionReference placeholders for maya, bank, and cash", () => {
    const base = shirtPayable();
    const mayaHtml = renderToStaticMarkup(
      createElement(PaymentForm, {
        payable: {
          ...base,
          methods: [
            {
              id: "maya",
              kind: "maya",
              label: "Maya",
              accountName: "Council",
              accountNumber: "09170000000",
              instructions: "",
              qrUrl: "",
            },
          ],
        },
      }),
    );
    expect(mayaHtml).toContain('placeholder="Maya reference ID"');

    const bankHtml = renderToStaticMarkup(
      createElement(PaymentForm, {
        payable: {
          ...base,
          methods: [
            {
              id: "bank",
              kind: "bank",
              label: "LandBank",
              accountName: "Council",
              accountNumber: "1234567890",
              instructions: "",
              qrUrl: "",
            },
          ],
        },
      }),
    );
    expect(bankHtml).toContain('placeholder="Bank reference number"');

    const cashHtml = renderToStaticMarkup(
      createElement(PaymentForm, { payable: base, cash: true }),
    );
    expect(cashHtml).toContain('placeholder="OR-2026-001"');
  });

  it("hides Plan in Order summary on full-only payables and shows it when allowHalfPayment is true", () => {
    const fullShirtHtml = renderToStaticMarkup(
      createElement(PaymentForm, { payable: { ...shirtPayable(), allowHalfPayment: false } }),
    );
    expect(fullShirtHtml).not.toContain("<dt>Plan</dt>");
    expect(fullShirtHtml).not.toContain("Full payment");

    const fullContributionHtml = renderToStaticMarkup(
      createElement(PaymentForm, {
        payable: { ...contributionPayable(), allowHalfPayment: false },
      }),
    );
    expect(fullContributionHtml).not.toContain("<dt>Plan</dt>");
    expect(fullContributionHtml).not.toContain("Full payment");
    expect(fullContributionHtml).not.toContain("<dl></dl>");

    const halfShirtHtml = renderToStaticMarkup(
      createElement(PaymentForm, { payable: { ...shirtPayable(), allowHalfPayment: true } }),
    );
    expect(halfShirtHtml).toContain("<dt>Plan</dt>");
    expect(halfShirtHtml).toContain("<dd>Full payment</dd>");
  });

  it("renders + Add to order only for online multi-variant payables with maxQuantity > 1", () => {
    const shirt = shirtPayable();
    expect(renderToStaticMarkup(createElement(PaymentForm, { payable: shirt }))).toContain(
      "+ Add to order",
    );
    expect(
      renderToStaticMarkup(createElement(PaymentForm, { payable: shirt, cash: true })),
    ).not.toContain("+ Add to order");
    expect(
      renderToStaticMarkup(createElement(PaymentForm, { payable: contributionPayable() })),
    ).not.toContain("+ Add to order");
    expect(
      renderToStaticMarkup(createElement(PaymentForm, { payable: { ...shirt, maxQuantity: 1 } })),
    ).not.toContain("+ Add to order");
    expect(
      renderToStaticMarkup(
        createElement(PaymentForm, {
          payable: { ...shirt, variants: [shirt.variants[0]!] },
        }),
      ),
    ).not.toContain("+ Add to order");
    expect(
      renderToStaticMarkup(
        createElement(PaymentForm, {
          payable: { ...newPayable(), pricing: "fixed", priceCents: 10000, methods: shirt.methods },
        }),
      ),
    ).not.toContain("+ Add to order");
  });
});

describe("Multi-item payment cart helpers", () => {
  it("adds multiple variants, merges duplicates cleanly, and calculates totals", () => {
    const p = shirtPayable();
    const first = addCartItem(p, [], "S-Polo", 1);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.cart).toHaveLength(1);

    const second = addCartItem(p, first.cart, "M-Round", 2);
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.cart).toHaveLength(2);
    expect(cartTotalQuantity(second.cart)).toBe(3);
    expect(cartSubtotalCents(second.cart)).toBe(105_000);

    const merged = addCartItem(p, second.cart, "S-Polo", 1);
    expect(merged.ok).toBe(true);
    if (!merged.ok) return;
    expect(merged.merged).toBe(true);
    expect(merged.cart).toHaveLength(2);
    expect(merged.cart[0]).toMatchObject({ variantId: "S-Polo", quantity: 2, unitCents: 45_000 });
    expect(cartTotalQuantity(merged.cart)).toBe(4);
    expect(cartSubtotalCents(merged.cart)).toBe(150_000);

    const prepared = prepareSubmission(
      p,
      {
        payableVersion: p.version,
        identity: {
          studentId: "23-1-00241",
          name: "Dela Cruz, Juan",
          program: "BSEd-English",
          year: "3",
        },
        extras: {},
        lines: second.cart.map(({ variantId, quantity, unitCents }) => ({
          variantId,
          quantity,
          unitCents,
        })),
        methodId: "gcash",
        transactionReference: "CART-TEST-1001",
        paidCents: 105_000,
        consent: true,
        website: "",
      },
      [],
    );
    expect(prepared.lines).toHaveLength(2);
    expect(prepared.quantity).toBe(3);
    expect(prepared.totalCents).toBe(105_000);
  });

  it("enforces maxQuantity and per-variant stock limits when adding or stepping", () => {
    const p = shirtPayable();
    const stock = { "S-Polo": 2, "M-Round": 10 };

    const addOne = addCartItem(p, [], "S-Polo", 2, stock);
    expect(addOne.ok).toBe(true);
    if (!addOne.ok) return;

    const overStock = addCartItem(p, addOne.cart, "S-Polo", 1, stock);
    expect(overStock.ok).toBe(false);
    if (!overStock.ok) expect(overStock.reason).toContain("Only 2 left");

    const addThreeRound = addCartItem(p, addOne.cart, "M-Round", 3, stock);
    expect(addThreeRound.ok).toBe(true);
    if (!addThreeRound.ok) return;
    expect(cartTotalQuantity(addThreeRound.cart)).toBe(5);

    const overMax = addCartItem(p, addThreeRound.cart, "L-Round", 1, stock);
    expect(overMax.ok).toBe(false);
    if (!overMax.ok) expect(overMax.reason).toContain("Max 5 items per order reached");

    expect(stepCartItemQuantity(p, addThreeRound.cart, "M-Round", 1, stock)).toEqual(
      addThreeRound.cart,
    );
    const decremented = stepCartItemQuantity(p, addThreeRound.cart, "M-Round", -1, stock);
    expect(cartTotalQuantity(decremented)).toBe(4);

    const removed = removeCartItem(decremented, "S-Polo");
    expect(removed).toHaveLength(1);
    expect(removed[0]!.variantId).toBe("M-Round");
    expect(removeCartItem(removed, "M-Round")).toEqual([]);
  });

  it("validates live stock against cart items and refreshes draft prices on restore", () => {
    const p = shirtPayable();
    const restored = restoreCartFromDraft(p, [
      { variantId: "S-Polo", options: ["Stale"], quantity: 2, unitCents: 1 },
      { variantId: "S-Polo", options: ["Dup"], quantity: 1, unitCents: 1 },
      { variantId: "NOPE", options: ["X"], quantity: 1, unitCents: 100 },
      { variantId: "M-Round", options: ["M", "Round"], quantity: 1, unitCents: 1 },
    ]);
    expect(restored).toEqual([
      { variantId: "S-Polo", options: ["S", "Polo"], quantity: 2, unitCents: 45_000 },
      { variantId: "M-Round", options: ["M", "Round"], quantity: 1, unitCents: 30_000 },
    ]);

    expect(validateCart(p, restored, { "S-Polo": 2, "M-Round": 5 })).toBe("");
    expect(validateCart(p, restored, { "S-Polo": 1, "M-Round": 5 })).toContain(
      "Only 1 left for S · Polo",
    );
    expect(validateCart(p, restored, { "S-Polo": 0, "M-Round": 5 })).toContain(
      "S · Polo is sold out",
    );
  });
});
