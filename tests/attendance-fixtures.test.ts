import { expect, it, vi } from "vitest";
import type { APIRequestContext } from "@playwright/test";
import { postAttendanceFixture, retryAttendanceFixture } from "./e2e/helpers/attendance-fixtures";

it("paces fixture writes before they can consume the real admin mutation budget", async () => {
  vi.useFakeTimers();
  try {
    const response = { status: () => 200 };
    const post = vi.fn().mockResolvedValue(response);
    const request = { post } as unknown as APIRequestContext;
    const result = postAttendanceFixture(request, "/api/admin/event-attendance", { data: {} });
    await vi.advanceTimersByTimeAsync(2_499);
    expect(post).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(await result).toBe(response);
    expect(post).toHaveBeenCalledTimes(1);
  } finally {
    vi.useRealTimers();
  }
});

it("retries a rejected fixture once after waiting, preserving the successful response", async () => {
  const saved = { status: () => 201 };
  const send = vi
    .fn()
    .mockResolvedValueOnce({ status: () => 429 })
    .mockResolvedValueOnce(saved);
  const wait = vi.fn(async () => {
    expect(send).toHaveBeenCalledTimes(1);
  });
  expect(await retryAttendanceFixture(send, wait)).toBe(saved);
  expect(wait).toHaveBeenCalledTimes(1);
  expect(send).toHaveBeenCalledTimes(2);
});

it.each([200, 400, 403, 503])("does not replay fixture status %s", async (status) => {
  const response = { status: () => status };
  const send = vi.fn().mockResolvedValue(response);
  const wait = vi.fn();
  expect(await retryAttendanceFixture(send, wait)).toBe(response);
  expect(send).toHaveBeenCalledTimes(1);
  expect(wait).not.toHaveBeenCalled();
});

it("does not replay a transport failure with an unknown mutation outcome", async () => {
  const error = new Error("Synthetic response loss");
  const send = vi.fn().mockRejectedValue(error);
  const wait = vi.fn();
  await expect(retryAttendanceFixture(send, wait)).rejects.toBe(error);
  expect(send).toHaveBeenCalledTimes(1);
  expect(wait).not.toHaveBeenCalled();
});

it("bounds a persistent 429 to one retry", async () => {
  const limited = { status: () => 429 };
  const send = vi.fn().mockResolvedValue(limited);
  const wait = vi.fn();
  expect(await retryAttendanceFixture(send, wait)).toBe(limited);
  expect(send).toHaveBeenCalledTimes(2);
  expect(wait).toHaveBeenCalledTimes(1);
});
