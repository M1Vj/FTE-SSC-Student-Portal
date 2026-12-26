import { beforeEach, expect, it, vi } from "vitest";
import { paymentFixtures } from "@/domain/payments-fixture";
import { GET } from "../app/api/pay/receiver/route";
import { receiverReply } from "./receiver-fixture";

vi.mock("server-only", () => ({}));
const current = vi.hoisted(() => vi.fn());
vi.mock("@/server/payments/store", () => ({ getPayable: current }));
const p = paymentFixtures()[0];
const read = (method = "gcash") =>
  GET(new Request(`https://example.invalid/api/pay/receiver?slug=${p.slug}&method=${method}`));

beforeEach(() => {
  current.mockReset();
});

it("confirms only the requested live public receiver without caching or other collection data", async () => {
  current.mockResolvedValueOnce({
    ...p,
    methods: [{ ...p.methods[0], internal: "private" }, p.methods[1]],
  });
  const response = await read();
  expect(current).toHaveBeenCalledWith(p.slug, true);
  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toContain("no-store");
  expect(await response.json()).toEqual(await receiverReply(p).json());
});

it.each([
  null,
  { ...p, slug: "another" },
  { ...p, status: "draft" },
  { ...p, status: "closed" },
  { ...p, closedOutAt: "2025-01-01" },
  { ...p, closesAt: "2025-01-01" },
  { ...p, methods: [] },
])("withholds unavailable or mismatched collections %#", async (value) => {
  current.mockResolvedValueOnce(value);
  const response = await read();
  expect(response.status).toBe(404);
  expect(await response.text()).not.toContain(p.methods[0].accountNumber);
});

it("does not disclose invalid methods or backend errors", async () => {
  expect((await read("bad%20method")).status).toBe(400);
  expect(current).not.toHaveBeenCalled();
  current.mockResolvedValueOnce(p).mockRejectedValueOnce(new Error("private"));
  expect((await read("cash")).status).toBe(404);
  const response = await read();
  expect(response.status).toBe(503);
  expect(await response.text()).not.toContain("private");
});
