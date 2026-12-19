import type { Page } from "@playwright/test";
export const sandboxOrigin: "http://localhost:3002";
export function assertSandbox(base?: string): Promise<void>;
export function installLoginPacing(page: Page): Promise<void>;
export function adminLogin(
  page: Page,
  base?: string,
  options?: { tours?: boolean },
): Promise<boolean>;
