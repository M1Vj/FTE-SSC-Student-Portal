import { isValidElement, type ChangeEvent, type ReactElement } from "react";
import { beforeEach, expect, it, vi } from "vitest";

const runtime = vi.hoisted(() => ({ slots: [] as unknown[], index: 0 }));
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  useState: (initial: unknown) => {
    const index = runtime.index++;
    if (!(index in runtime.slots)) runtime.slots[index] = initial;
    return [
      runtime.slots[index],
      (value: unknown) => {
        runtime.slots[index] = value;
      },
    ];
  },
  useRef: () => ({ current: null }),
  useEffect: vi.fn(),
}));
vi.mock("@/components/admin/ui", () => ({
  Button: "Button",
  Dialog: "Dialog",
  FileField: "FileField",
  ScrollTable: "ScrollTable",
  TextareaField: "TextareaField",
}));
vi.mock("@/server/admin/actions/payment-settings-roster", () => ({
  loadSettingsRoster: vi.fn(),
  loadSettingsRosterSummary: vi.fn(),
}));
import { RosterImport } from "@/components/admin/payments/roster-import";

type Tree = ReactElement<Record<string, unknown> & { children?: unknown }>;
function find(node: unknown, type: string): Tree | undefined {
  if (Array.isArray(node)) return node.map((child) => find(child, type)).find(Boolean);
  if (!isValidElement(node)) return;
  const tree = node as Tree;
  return tree.type === type ? tree : find(tree.props.children, type);
}
function render() {
  runtime.index = 0;
  return RosterImport({
    open: true,
    onOpenChange: vi.fn(),
    current: [],
    onImport: vi.fn(),
    onImportSettings: vi.fn(),
  });
}
beforeEach(() => {
  runtime.slots = [];
});

it("Scenario: Given a wrong file type, Then the roster-specific error belongs to the file field", () => {
  const file = find(render(), "FileField")!;
  expect(file.props.onChangeCapture).toBeTypeOf("function");
  const stopPropagation = vi.fn();
  const input = { files: [{ name: "wrong.txt", size: 3 }], value: "wrong.txt" };
  (file.props.onChangeCapture as (event: ChangeEvent<HTMLInputElement>) => void)({
    currentTarget: input,
    stopPropagation,
  } as unknown as ChangeEvent<HTMLInputElement>);
  expect(stopPropagation).toHaveBeenCalledOnce();
  expect(input.value).toBe("");
  expect(find(render(), "FileField")!.props.error).toBe("Choose a .csv file.");
  expect(find(render(), "TextareaField")!.props.error).toBe("");
});
