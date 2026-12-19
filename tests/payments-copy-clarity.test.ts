import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { payablePrice } from "@/components/payments/format";
import { PaymentForm } from "@/components/payments/payment-form";
import { newPayable, paymentFixtures } from "@/domain/payments-fixture";
import type { Payable } from "@/domain/payments";

describe("Payment review guidance", () => {
  it("explains verification and tracking before students submit proof", () => {
    const payable = { ...paymentFixtures()[0], verifyWithinDays: 2 };
    const html = renderToStaticMarkup(createElement(PaymentForm, { payable }));
    expect(html).toContain('aria-describedby="pay-submit-note"');
    expect(html).toContain("An officer will check your proof.");
    expect(html).toContain("PAY code");
    expect(html).toContain("won’t charge you");
    expect(html).toContain("Officers usually check payments within 2 days.");
    expect(html.indexOf('id="pay-submit-note"')).toBeGreaterThan(0);
    expect(html.indexOf('id="pay-submit-note"')).toBeLessThan(html.indexOf("Submit payment"));
  });

  it("omits the time estimate when none is configured and skips the cue for cash", () => {
    const payable = { ...paymentFixtures()[0], verifyWithinDays: null };
    const student = renderToStaticMarkup(createElement(PaymentForm, { payable }));
    const draftNote = "This tab may keep unfinished details";
    expect(student.indexOf(draftNote)).toBeGreaterThan(0);
    expect(student.indexOf(draftNote)).toBeLessThan(student.indexOf("<legend>Your details"));
    expect(student).not.toContain("only until you close this tab");
    expect(student).toContain('id="pay-submit-note"');
    expect(student).not.toContain("Officers usually check payments within");
    const cash = renderToStaticMarkup(createElement(PaymentForm, { payable, cash: true }));
    expect(cash).not.toContain(draftNote);
    expect(cash).not.toContain("pay-submit-note");
    expect(cash).toContain("Record cash payment");
  });
});

describe("payablePrice formatting", () => {
  it("omits From for fixed and equal-price variants, keeps it for mixed and contributions", () => {
    const [shirt, contribution] = paymentFixtures();
    const fixed: Payable = { ...newPayable(), pricing: "fixed", priceCents: 12500 };
    const equalVariants: Payable = {
      ...shirt,
      variants: [
        { id: "S-Polo", options: ["S", "Polo"], priceCents: 35000, stock: 10 },
        { id: "M-Polo", options: ["M", "Polo"], priceCents: 35000, stock: 10 },
      ],
    };
    const singleVariant: Payable = {
      ...shirt,
      variants: [{ id: "L-Polo", options: ["L", "Polo"], priceCents: 35000, stock: 10 }],
    };

    expect(payablePrice(fixed)).toBe("₱125.00");
    expect(payablePrice(equalVariants)).toBe("₱350.00");
    expect(payablePrice(singleVariant)).toBe("₱350.00");
    expect(payablePrice(shirt)).toBe("From ₱300.00");
    expect(payablePrice(contribution)).toBe("From ₱50.00");
  });
});
