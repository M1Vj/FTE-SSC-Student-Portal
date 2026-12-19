import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { noticeEvidence, parsePrivacyNotice } from "@/domain/event-attendance-privacy";
import { AttendancePrivacyNotice } from "@/components/event-attendance/privacy-notice";
import type { PublicAttendanceEvent } from "@/domain/event-attendance";

export const notice = {
  version: "synthetic-v1",
  controller: "Synthetic council controller",
  contact: "privacy@example.invalid / attendance desk",
  purposes: "Register participants, record session attendance and correct disputed records.",
  retention:
    "Synthetic policy: 90 days after reconciliation; restricted disputes reviewed separately.",
  basis: "consent" as const,
  authority:
    "Voluntary synthetic event; consent covers educational information. Contact the desk to withdraw.",
  recipients: "Authorized attendance officers and contracted hosting/database processors.",
};
describe("attendance notice and basis", () => {
  it("accepts an empty or partial notice and omits blank text", () => {
    expect(parsePrivacyNotice()).toEqual({});
    expect(parsePrivacyNotice({})).toEqual({});
    expect(parsePrivacyNotice({ contact: "", controller: " Synthetic council " })).toEqual({
      controller: "Synthetic council",
    });
    expect(parsePrivacyNotice(notice)).toEqual(notice);
  });
  it("rejects unrecognized fields, invalid bases and invalid supplied text", () => {
    expect(() => parsePrivacyNotice({ extra: "Example" })).toThrow(/unrecognized/i);
    expect(() => parsePrivacyNotice({ basis: "" })).toThrow(/basis/i);
    expect(() => parsePrivacyNotice({ contact: "first\nsecond" })).toThrow(/contact/i);
    expect(() => parsePrivacyNotice({ purposes: "x".repeat(2001) })).toThrow(/purposes/i);
  });
  it("records the exact notice and server time, separately from consent", () => {
    const time = "2026-10-23T01:00:00.000Z";
    expect(noticeEvidence(notice, { noticeVersion: notice.version, consent: true }, time)).toEqual({
      notice,
      noticeVersion: notice.version,
      action: "consent",
      recordedAt: time,
    });
    expect(() =>
      noticeEvidence(notice, { noticeVersion: notice.version, consent: false }, time),
    ).toThrow(/consent/i);
    const official = { ...notice, basis: "approved-authority" as const };
    expect(
      noticeEvidence(official, { noticeVersion: notice.version, consent: false }, time).action,
    ).toBe("notice-delivered");
    expect(() => noticeEvidence(official, { noticeVersion: "old" }, time)).toThrow(/changed/i);
  });
  it("records only shown fields and leaves an absent version out of evidence", () => {
    const time = "2026-10-23T01:00:00.000Z";
    expect(noticeEvidence({ purposes: "Record attendance", contact: "" }, {}, time)).toEqual({
      notice: { purposes: "Record attendance" },
      action: "notice-delivered",
      recordedAt: time,
    });
    expect(noticeEvidence(undefined, {}, time)).toEqual({
      notice: {},
      action: "notice-delivered",
      recordedAt: time,
    });
  });
  it("renders only supplied fields and hides the notice section when empty", () => {
    const event: PublicAttendanceEvent = {
      code: "synthetic",
      date: "2026-11-30",
      title: "Synthetic event",
      description: "",
      venue: "",
      status: "open",
      fields: [],
      sessions: [],
      privacyNotice: {},
    };
    expect(renderToStaticMarkup(createElement(AttendancePrivacyNotice, { event }))).toBe("");
    const html = renderToStaticMarkup(
      createElement(AttendancePrivacyNotice, {
        event: { ...event, privacyNotice: { purposes: "Record attendance" } },
      }),
    );
    expect(html).toContain("<dt>Why</dt><dd>Record attendance</dd>");
    expect(html).toMatch(/<details[^>]*>/);
    expect(html).not.toMatch(/<details[^>]*\bopen\b/);
    expect(html).toContain("Read the full privacy notice");
    expect(html).not.toMatch(
      /Who collects|Processing basis|Authority|Who receives it|How long we keep it|Your rights and contact|Version/,
    );
  });
});
