import type { ChangeEvent, FocusEvent } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({ values: [] as unknown[], index: 0 }));
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  useState: (initial: unknown) => {
    const index = state.index++;
    if (!(index in state.values))
      state.values[index] = typeof initial === "function" ? initial() : initial;
    return [
      state.values[index],
      (value: unknown) => {
        state.values[index] = value;
      },
    ];
  },
}));
import { MoneyField } from "../src/components/admin/ui/fields";

function input(value: string, badInput = false) {
  return { value, validity: { badInput } } as HTMLInputElement;
}
describe("MoneyField committed values", () => {
  beforeEach(() => {
    state.values = [];
    state.index = 0;
  });
  function field(onCentsChange = vi.fn(), extra = {}) {
    state.index = 0;
    return MoneyField({ label: "Amount", valueCents: 12345, onCentsChange, ...extra }).props as {
      onChange: (event: ChangeEvent<HTMLInputElement>) => void;
      onBlur: (event: FocusEvent<HTMLInputElement>) => void;
      error?: string;
      value: string;
    };
  }
  it.each(["19.99", "0.29", "90071992547409.91"])(
    "commits exact safe decimal cents for %s",
    (raw) => {
      const commit = vi.fn();
      field(commit, { maxCents: Number.MAX_SAFE_INTEGER }).onChange({
        currentTarget: input(raw),
      } as ChangeEvent<HTMLInputElement>);
      const [whole, fraction] = raw.split(".");
      expect(commit).toHaveBeenCalledWith(Number(BigInt(whole!) * 100n + BigInt(fraction!)));
    },
  );
  it.each(["3.999", "90071992547409.92", "9999999999999999999999999", "1e", "-"])(
    "keeps the last amount on invalid %s through change and blur",
    (raw) => {
      const commit = vi.fn();
      field(commit).onChange({ currentTarget: input(raw) } as ChangeEvent<HTMLInputElement>);
      field(commit).onBlur({ currentTarget: input(raw) } as FocusEvent<HTMLInputElement>);
      expect(commit).not.toHaveBeenCalled();
      expect(field(commit).error).toMatch(/Enter an amount/);
    },
  );
  it.each([{ allowNegative: false }, { minCents: 100 }])(
    "does not commit policy-rejected amounts %j",
    (policy) => {
      const commit = vi.fn();
      field(commit, policy).onChange({
        currentTarget: input("-1.00"),
      } as ChangeEvent<HTMLInputElement>);
      field(commit, policy).onBlur({
        currentTarget: input("-1.00"),
      } as FocusEvent<HTMLInputElement>);
      expect(commit).not.toHaveBeenCalled();
      expect(field(commit, policy).error).toBeTruthy();
    },
  );
  it("distinguishes a sanitized bad number from a deliberate clear", () => {
    const commit = vi.fn();
    field(commit).onChange({ currentTarget: input("", true) } as ChangeEvent<HTMLInputElement>);
    field(commit).onBlur({ currentTarget: input("", true) } as FocusEvent<HTMLInputElement>);
    expect(commit).not.toHaveBeenCalled();
    expect(field(commit).error).toMatch(/Enter an amount/);
    field(commit).onBlur({ currentTarget: input("") } as FocusEvent<HTMLInputElement>);
    expect(commit).toHaveBeenCalledWith(null);
  });
});
