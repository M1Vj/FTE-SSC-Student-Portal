import type { Page } from "@playwright/test";

export async function afterPaymentRateLimit<T extends { status(): number }>(
  page: Page,
  send: () => Promise<T>,
): Promise<T> {
  const response = await send();
  if (response.status() !== 429) return response;
  // The sandbox shares the real client budget. Only an explicit pre-write rejection is retried.
  await page.waitForTimeout(60_000);
  return send();
}

export function paymentUiWrite(page: Page, path: string, activate: () => Promise<unknown>) {
  return afterPaymentRateLimit(page, async () => {
    const response = page.waitForResponse(
      (r) => new URL(r.url()).pathname === path && r.request().method() === "POST",
    );
    await activate();
    return response;
  });
}
