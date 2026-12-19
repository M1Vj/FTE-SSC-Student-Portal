import type { Page } from "@playwright/test";

export type ReactWarningGuard = {
  warnings: string[];
  expectNone(where: string): Promise<void>;
  stop(): void;
};

export function collectReactWarnings(page: Page): ReactWarningGuard;
