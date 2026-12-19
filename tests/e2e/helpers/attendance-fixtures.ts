import type { APIRequestContext, APIResponse, Locator, Page, Response } from "@playwright/test";

// Leave headroom under 30 writes/minute for the few mutations driven directly
// through the UI. The attendance route currently maps guard failures to 403.
const paceFixture = () => new Promise<void>((resolve) => setTimeout(resolve, 2_500));

// Only synthetic fixture writes are retried, and only after a confirmed 429
// (the admin guard rejected the mutation before it reached the store).
export async function retryAttendanceFixture<T extends { status(): number }>(
  send: () => Promise<T>,
  wait = () => new Promise<void>((resolve) => setTimeout(resolve, 61_000)),
): Promise<T> {
  const response = await send();
  if (response.status() !== 429) return response;
  console.info("Attendance fixture received 429; waiting for the unchanged admin write window.");
  await wait();
  return send();
}

export function postAttendanceFixture(
  request: APIRequestContext,
  url: string,
  options: Parameters<APIRequestContext["post"]>[1],
): Promise<APIResponse> {
  return retryAttendanceFixture(async () => {
    await paceFixture();
    return request.post(url, options);
  });
}

export function saveAttendanceFixture(
  page: Page,
  button: Locator,
  path = "/api/admin/event-attendance",
): Promise<Response> {
  return retryAttendanceFixture(async () => {
    await paceFixture();
    const [response] = await Promise.all([
      page.waitForResponse(
        (r) => r.request().method() === "POST" && new URL(r.url()).pathname === path,
      ),
      button.click(),
    ]);
    return response;
  });
}
