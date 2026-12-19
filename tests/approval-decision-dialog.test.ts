import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { DeletionApproval } from "@/domain/deletion-approvals";
import type { ApprovalDecision } from "@/components/admin/approvals/approval-card";
import { ApprovalDecisionDialog } from "@/components/admin/approvals/approval-decision-dialog";

const reason = "Duplicate of the March general assembly entry.";
const requestedBy = "Ana Cruz";

function render(decision: ApprovalDecision, target: DeletionApproval["target"]) {
  const request: DeletionApproval = {
    id: "0b6f3c2e-6f0e-4a3c-9a55-2d1f3f0a7c11",
    target,
    termId: "term-2026",
    reason,
    requestedBy,
    requestedAt: "2026-12-01T08:00:00.000Z",
    status: "pending",
  };
  return renderToStaticMarkup(
    createElement(ApprovalDecisionDialog, {
      request,
      decision,
      open: true,
      pending: false,
      onClose: () => {},
      onConfirm: () => {},
      returnFocus: () => null,
    }),
  );
}

// The dialog description is announced with the dialog name (aria-describedby).
function description(html: string) {
  expect(html).toMatch(/<dialog[^>]*aria-describedby="[^"]+"/);
  return html.match(/<p id="[^"]+" class="adm-dialog__desc">([^<]*)<\/p>/)?.[1];
}

const event = { kind: "event", id: "evt-1", label: "Sports fest", version: 3 } as const;

describe("approval decision dialog", () => {
  it("states that declining keeps the item and lets officers ask again", () => {
    expect(description(render("decline", event))).toBe(
      "The item stays. Your note is saved under Reviewed requests, and officers can request deletion again.",
    );
  });

  it("names what approval moves to Trash for kinds without specific copy", () => {
    expect(description(render("approve", event))).toBe(
      "This moves the item to Trash. Super admins can restore it from Trash for up to 7 days.",
    );
  });

  it("keeps the specific consequence copy for meetings", () => {
    expect(
      description(render("approve", { kind: "meeting", id: "m-1", label: "Council meeting" })),
    ).toBe(
      "This removes the meeting, recorded officer attendance, and attached documents. Super admins can restore it from Trash for up to 7 days.",
    );
  });

  it.each<ApprovalDecision>(["approve", "decline"])(
    "shows the selected request's requester and reason when deciding (%s)",
    (decision) => {
      const html = render(decision, event);
      expect(html).toContain(`<dt>Requested by</dt><dd>${requestedBy}</dd>`);
      expect(html).toContain(`<dt>Reason for deletion</dt><dd>${reason}</dd>`);
      expect(html).toContain("Sports fest");
      expect(html).toContain("<dd>evt-1</dd>");
    },
  );

  it.each([
    {
      decision: "approve" as const,
      title: "Approve and move to Trash",
      submitLabel: "Move to Trash",
      fieldLabel: "Type the exact title to confirm",
    },
    {
      decision: "decline" as const,
      title: "Decline deletion request",
      submitLabel: "Decline request",
      fieldLabel: "Decline note",
    },
  ])(
    "wires the dialog title, cancel focus target, and disabled submit control (%s)",
    ({ decision, title, submitLabel, fieldLabel }) => {
      const html = render(decision, event);
      const formId = html.match(/<form id="([^"]+)"/)?.[1];
      expect(formId).toBeTruthy();
      expect(html).toContain(`>${title}</span></h2>`);
      expect(html).toMatch(
        /<button[^>]*data-dialog-cancel="true"[^>]*><span>Cancel<\/span><\/button>/,
      );
      expect(html).toContain(`form="${formId}"`);
      expect(html).toContain(`disabled=""`);
      expect(html).toContain(`<span>${submitLabel}</span></button>`);
      expect(html).toContain(fieldLabel);
      if (decision === "approve") {
        expect(html).toContain(`id="${formId}-title"`);
        expect(html).toContain(`aria-describedby="${formId}-title"`);
      } else {
        expect(html).toContain('maxLength="500"');
      }
    },
  );
});
