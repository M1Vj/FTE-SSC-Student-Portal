import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { ReceiptView } from "@/components/payments/receipt-view";
import { StatusLookup } from "@/components/payments/status-lookup";
import { PrivacyDisclosure } from "@/components/public/privacy-disclosure";
import { parsePaymentReference } from "@/domain/payments";

it.each([
  ["receipt", createElement(ReceiptView, { reference: "PAY-AAAA-BBBB" })],
  ["legacy receipt", createElement(ReceiptView, { reference: "PAY-AAAAAA-BBBBBB-CCCCCC-DDDDDD" })],
  ["status", createElement(StatusLookup)],
])("the unhydrated %s form keeps student IDs out of native GET URLs", (_, form) => {
  expect(renderToStaticMarkup(form)).toMatch(/<form\b[^>]*\bmethod="post"/);
});

it("normalizes modern codes and keeps the legacy receipt shape available", () => {
  expect(parsePaymentReference(" payaaaabbbb ")).toBe("PAY-AAAA-BBBB");
  expect(parsePaymentReference(" pay-aaaaaa-bbbbbb-cccccc-dddddd ")).toBe(
    "PAY-AAAAAA-BBBBBB-CCCCCC-DDDDDD",
  );
  expect(parsePaymentReference("PAY-AAAAAA-BBBBBB-CCCCCC")).toBeNull();
});

it("renders a closed privacy disclosure only when notice content has been provided", () => {
  const props = {
    summary: "We use these details to check this payment.",
    fields: [{ label: "Why", value: " " }],
    consentId: "test-consent",
    describedById: "test-privacy",
    checked: false,
    onChange: () => {},
  };
  expect(renderToStaticMarkup(createElement(PrivacyDisclosure, props))).toBe("");
  const markup = renderToStaticMarkup(
    createElement(PrivacyDisclosure, {
      ...props,
      fields: [{ label: "Why", value: "Verify payments" }, ...props.fields],
    }),
  );
  expect(markup).not.toMatch(/<details[^>]*\bopen\b/);
  expect(markup).toContain("<dt>Why</dt><dd>Verify payments</dd>");
  expect(markup.match(/<dt>/g)).toHaveLength(1);
  expect(markup).toContain('aria-describedby="test-privacy"');
  expect(markup).toContain("We use these details to check this payment.");
  const noConsent = renderToStaticMarkup(
    createElement(PrivacyDisclosure, {
      summary: "Notice only",
      describedById: "notice-only",
      fields: [{ label: "Why", value: "Attendance" }],
    }),
  );
  expect(noConsent).toContain("<details");
  expect(noConsent).not.toContain('type="checkbox"');
});
