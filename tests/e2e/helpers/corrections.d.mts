import type { Page } from "@playwright/test";

export type CorrectionsSandboxHealth = {
  service: string;
  supabaseConfigured: boolean;
  adminMode: string;
  adminWriteReason: string;
  settingsSource: string;
  e2eLoginLimit: number;
};

export function assertCorrectionsSandboxHealth(health: unknown): CorrectionsSandboxHealth;
export function withCorrections<T>(page: Page, fn: () => T | Promise<T>): Promise<T>;
