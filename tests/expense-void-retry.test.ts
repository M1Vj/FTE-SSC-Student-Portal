import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AdminExpense } from "../src/domain/admin-data";
import type { ReasonDialogProps } from "../src/components/admin/ui/reason-dialog";
const state = vi.hoisted(() => ({
  action: vi.fn(),
  refresh: vi.fn(),
  notify: vi.fn(),
  props: null as ReasonDialogProps | null,
}));
vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: state.refresh }) }));
vi.mock("@/server/admin/actions/expenses", () => ({
  voidExpenseAction: state.action,
  createExpenseAction: vi.fn(),
  publishExpenseAction: vi.fn(),
  updateExpenseAction: vi.fn(),
}));
vi.mock("@/components/admin/ui", async (original) => ({
  ...(await original<object>()),
  useToast: () => state.notify,
  ReasonDialog: (props: ReasonDialogProps) => {
    state.props = props;
    return null;
  },
}));
import { ExpenseVoidDialog } from "../src/components/admin/finances/expense-sheets";
const expense = {
  receipt: "OR-TEST-001",
  description: "Synthetic expense",
  amountCents: 100,
  status: "Approved",
  updatedAt: "2026-11-09T00:00:00Z",
} as AdminExpense;
function setup() {
  const onVoided = vi.fn();
  renderToStaticMarkup(
    createElement(ExpenseVoidDialog, { expense, open: true, onOpenChange: vi.fn(), onVoided }),
  );
  return { confirm: state.props!.onConfirm, onVoided };
}
beforeEach(() => {
  vi.clearAllMocks();
});
describe("expense void reason confirmation contract", () => {
  it.each(["Conflict: reload the expense", "Permission denied"])(
    "preserves the reason on refused action: %s",
    async (message) => {
      state.action.mockResolvedValue({ ok: false, error: { message } });
      const { confirm, onVoided } = setup();
      expect(await confirm("A valid synthetic reason")).toEqual({ ok: false, error: message });
      expect(onVoided).not.toHaveBeenCalled();
      expect(state.refresh).not.toHaveBeenCalled();
    },
  );
  it("preserves the reason on uncertain network outcome and permits a later retry", async () => {
    state.action.mockRejectedValueOnce(new Error("network"));
    const { confirm, onVoided } = setup();
    expect(await confirm("A valid synthetic reason")).toMatchObject({
      ok: false,
      error: expect.stringContaining("Reload to check its status"),
    });
    expect(onVoided).not.toHaveBeenCalled();
    state.action.mockResolvedValueOnce({ ok: true, mode: "sandbox" });
    expect(await confirm("A valid synthetic reason")).toEqual({ ok: true });
    expect(onVoided).toHaveBeenCalledTimes(1);
  });
  it("prefers actionable field errors", async () => {
    state.action.mockResolvedValue({
      ok: false,
      error: {
        message: "Validation failed",
        fieldErrors: { reason: "Provide a more specific reason" },
      },
    });
    const { confirm } = setup();
    expect(await confirm("A valid synthetic reason")).toEqual({
      ok: false,
      error: "Provide a more specific reason",
    });
  });
  it("rejects a concurrent confirmation without sending a duplicate action", async () => {
    let resolve!: (value: unknown) => void;
    state.action.mockImplementationOnce(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    const { confirm } = setup();
    const first = confirm("A valid synthetic reason");
    expect(await confirm("Another synthetic reason")).toEqual({
      ok: false,
      error: "A void is already pending.",
    });
    expect(state.action).toHaveBeenCalledTimes(1);
    resolve({ ok: true, mode: "sandbox" });
    expect(await first).toEqual({ ok: true });
  });
  it("preserves an overlength reason rather than clearing it as a successful save", async () => {
    const { confirm } = setup();
    expect(await confirm("x".repeat(201))).toEqual({
      ok: false,
      error: "Use no more than 200 characters.",
    });
    expect(state.action).not.toHaveBeenCalled();
  });
});
