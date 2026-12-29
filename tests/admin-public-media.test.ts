import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const guard = vi.hoisted(() => vi.fn());
const payment = vi.hoisted(() => vi.fn());
vi.mock("../src/server/admin/guard", () => ({ guardMutation: guard }));
vi.mock("../src/server/payments/http", () => ({
  paymentAdmin: payment,
  PAYMENT_HEADERS: { "Cache-Control": "no-store, private" },
}));
import { POST } from "../app/api/admin/media/route";
import { GET } from "../app/api/sandbox/admin-media/[section]/[filename]/route";
import { PaymentError, parsePayable } from "../src/domain/payments";
import { paymentFixtures } from "../src/domain/payments-fixture";
import { isEventImageSource, validateEvent } from "../src/domain/events";
import { CURRENT_EVENTS } from "../src/domain/events-fixture";
import { MAX_PUBLIC_MEDIA_BYTES, isSandboxPublicMediaUrl } from "../src/domain/admin-public-media";
import {
  publicMediaType,
  validatePublicMediaDimensions,
  readPublicMedia,
  savePublicMedia,
  readSandboxPublicMedia,
} from "../src/server/admin/public-media";

// A real synthetic 1x1 PNG, no private data.
const png = new Uint8Array(
  Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a9ZkAAAAASUVORK5CYII=",
    "base64",
  ),
);
function request(section = "events", body: Uint8Array = png, type = "image/png") {
  return new Request(`http://localhost/api/admin/media?section=${section}`, {
    method: "POST",
    body: new Uint8Array(body),
    headers: { "Content-Type": type },
  });
}
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});
describe("public media boundaries", () => {
  it.each(["development", "production"])(
    "validates sandbox event cover and gallery saves in %s",
    (environment) => {
      vi.stubEnv("NODE_ENV", environment);
      const image = "/api/sandbox/admin-media/events/00000000-0000-0000-0000-000000000000.png";
      const event = CURRENT_EVENTS[0]!;
      expect(isSandboxPublicMediaUrl(image, "events")).toBe(true);
      expect(isEventImageSource(image)).toBe(environment !== "production");
      for (const candidate of [
        { ...event, cover: image },
        { ...event, images: [{ src: image, alt: "Synthetic cover", isCover: true }] },
      ]) {
        if (environment === "production") expect(() => validateEvent(candidate)).toThrow();
        else expect(() => validateEvent(candidate)).not.toThrow();
      }
      expect(isEventImageSource("https://example.invalid/legacy.png")).toBe(true);
    },
  );
  it.each(["development", "production"])(
    "validates sandbox payment cover and QR saves in %s",
    (environment) => {
      vi.stubEnv("NODE_ENV", environment);
      const image = "/api/sandbox/admin-media/payments/00000000-0000-0000-0000-000000000000.png";
      const payable = paymentFixtures()[0]!;
      expect(isSandboxPublicMediaUrl(image, "payments")).toBe(true);
      for (const candidate of [
        { ...payable, coverUrl: image },
        { ...payable, methods: payable.methods.map((method) => ({ ...method, qrUrl: image })) },
      ]) {
        if (environment === "production") expect(() => parsePayable(candidate)).toThrow("HTTPS");
        else expect(() => parsePayable(candidate)).not.toThrow();
      }
      expect(
        parsePayable({ ...payable, coverUrl: "https://example.invalid/legacy.png" }).coverUrl,
      ).toBe("https://example.invalid/legacy.png");
    },
  );
  it("accepts synthetic JPEG/WebP containers and their header dimensions", async () => {
    for (const [mime, base64] of [
      [
        "image/jpeg",
        "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAACAAIDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD3+iiigD//2Q==",
      ],
      ["image/webp", "UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoCAAIAAUAmJaQAA3AA/vz0AAA="],
    ]) {
      const bytes = new Uint8Array(Buffer.from(base64!, "base64"));
      expect(publicMediaType(bytes, mime!).mime).toBe(mime);
      await expect(validatePublicMediaDimensions(bytes)).resolves.toBeUndefined();
    }
  });
  it("allows sandbox media only for payment images, not privacy notices or another section", () => {
    const image = "/api/sandbox/admin-media/payments/00000000-0000-0000-0000-000000000000.png";
    const p = paymentFixtures()[0]!;
    expect(
      parsePayable({
        ...p,
        coverUrl: image,
        methods: p.methods.map((m) => ({ ...m, qrUrl: image })),
      }).coverUrl,
    ).toBe(image);
    expect(() => parsePayable({ ...p, privacyNoticeUrl: image })).toThrow("HTTPS");
    expect(() => parsePayable({ ...p, coverUrl: image.replace("/payments/", "/events/") })).toThrow(
      "HTTPS",
    );
    expect(isEventImageSource(image)).toBe(false);
    expect(parsePayable({ ...p, coverUrl: "https://example.invalid/legacy.png" }).coverUrl).toBe(
      "https://example.invalid/legacy.png",
    );
  });
  it("uses the pinned image header parser to bound dimensions and reject header-only JPEG", async () => {
    await expect(validatePublicMediaDimensions(png)).resolves.toBeUndefined();
    const edge = Buffer.from(png);
    edge.writeUInt32BE(1440, 16);
    await expect(validatePublicMediaDimensions(edge)).resolves.toBeUndefined();
    const wide = Buffer.from(png);
    wide.writeUInt32BE(1441, 16);
    await expect(validatePublicMediaDimensions(wide)).rejects.toThrow("1440");
    const tall = Buffer.from(png);
    tall.writeUInt32BE(8193, 20);
    await expect(validatePublicMediaDimensions(tall)).rejects.toThrow("8192");
    await expect(
      validatePublicMediaDimensions(new Uint8Array([255, 216, 255, 217])),
    ).rejects.toThrow();
  });
  it("accepts the synthetic PNG and rejects empty/truncated/mismatched/active content", () => {
    expect(publicMediaType(png, "image/png").ext).toBe("png");
    for (const [bytes, type] of [
      [new Uint8Array(), "image/png"],
      [png.slice(0, 20), "image/png"],
      [png, "image/jpeg"],
      [new TextEncoder().encode('<svg onload="alert(1)"/>'), "image/svg+xml"],
    ] as const)
      expect(() => publicMediaType(bytes, type)).toThrow();
  });
  it("rejects over-limit bytes even with missing or dishonest Content-Length", async () => {
    const bytes = new Uint8Array(MAX_PUBLIC_MEDIA_BYTES + 1);
    await expect(readPublicMedia(request("events", bytes))).rejects.toMatchObject({ status: 413 });
    const liar = request("events", bytes);
    liar.headers.set("Content-Length", "1");
    await expect(readPublicMedia(liar)).rejects.toMatchObject({ status: 413 });
    const malformed = request();
    malformed.headers.set("Content-Length", "-1");
    await expect(readPublicMedia(malformed)).rejects.toMatchObject({ status: 413 });
    await expect(readPublicMedia(request("events", new Uint8Array()))).rejects.toThrow("nonempty");
  });
  it("round trips a development image with a narrowly validated path", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("FTE_DATA_MODE", "sandbox");
    const url = await savePublicMedia("events", png, "image/png");
    expect(isSandboxPublicMediaUrl(url, "events")).toBe(true);
    expect(isEventImageSource(url)).toBe(true);
    expect(isSandboxPublicMediaUrl(url, "payments")).toBe(false);
    const path = url.replace("/api/sandbox/admin-media/", "");
    expect(await readSandboxPublicMedia(path)).toEqual(png);
    const [section, filename] = path.split("/");
    const response = await GET(new Request("http://localhost" + url), {
      params: Promise.resolve({ section: section!, filename: filename! }),
    });
    expect(response.headers.get("content-type")).toBe("image/png");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(png);
    for (const bad of [
      "events/../../secret",
      "events/%2e%2e/secret",
      path + "?x=1",
      "payments/invalid.png",
    ])
      expect(await readSandboxPublicMedia(bad)).toBeNull();
  });
  it("fails closed in production, non-sandbox development, and partial live configuration", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("FTE_DATA_MODE", "sandbox");
    const seededUrl = await savePublicMedia("events", png, "image/png");
    const seededPath = seededUrl.replace("/api/sandbox/admin-media/", "");
    const [section, filename] = seededPath.split("/");
    const params = Promise.resolve({ section: section!, filename: filename! });

    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("FTE_DATA_MODE", "sandbox");
    await expect(savePublicMedia("events", png, "image/png")).rejects.toMatchObject({
      status: 503,
    });
    expect(await readSandboxPublicMedia(seededPath)).toBeNull();
    expect((await GET(new Request("http://localhost" + seededUrl), { params })).status).toBe(404);

    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("FTE_DATA_MODE", "");
    await expect(savePublicMedia("events", png, "image/png")).rejects.toMatchObject({
      status: 503,
    });
    expect(await readSandboxPublicMedia(seededPath)).toBeNull();
    expect((await GET(new Request("http://localhost" + seededUrl), { params })).status).toBe(404);

    vi.stubEnv("FTE_DATA_MODE", "sandbox");
    vi.stubEnv("SUPABASE_URL", "https://fixture.invalid");
    await expect(savePublicMedia("payments", png, "image/png")).rejects.toMatchObject({
      status: 503,
    });
    expect(await readSandboxPublicMedia(seededPath)).toBeNull();
    expect((await GET(new Request("http://localhost" + seededUrl), { params })).status).toBe(404);
  });
  it("writes only to the distinct bucket with server-only authentication and no overwrite", async () => {
    vi.stubEnv("SUPABASE_URL", "https://fixture.invalid");
    vi.stubEnv("SUPABASE_ANON_KEY", "fixture-anon");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "fixture-service");
    const transport = vi.fn().mockResolvedValue(new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", transport);
    const url = await savePublicMedia("payments", png, "image/png");
    expect(url).toMatch(
      /^https:\/\/fixture.invalid\/storage\/v1\/object\/public\/admin-public-media\/payments\/[a-f0-9-]+\.png$/,
    );
    const [target, init] = transport.mock.calls[0]!;
    expect(target).toContain("/storage/v1/object/admin-public-media/payments/");
    expect(init.headers).toMatchObject({
      Authorization: "Bearer fixture-service",
      "x-upsert": "false",
      "Content-Type": "image/png",
    });
    expect(init.redirect).toBe("error");
    expect(init.method).toBe("POST");
    transport.mockResolvedValue(new Response(null, { status: 403 }));
    await expect(savePublicMedia("payments", png, "image/png")).rejects.toMatchObject({
      status: 503,
    });
  });
});
describe("public media route authorization", () => {
  it("denies events before consuming body and preserves section guard status", async () => {
    guard.mockResolvedValue({
      ok: false,
      error: { code: "forbidden", message: "Events access required." },
    });
    const req = request();
    const read = vi.spyOn(req.body!, "getReader");
    const response = await POST(req);
    expect(response.status).toBe(403);
    expect(read).not.toHaveBeenCalled();
    expect(guard).toHaveBeenCalledWith("admin-events");
    expect(payment).not.toHaveBeenCalled();
  });
  it("uses Payments authorization rather than Events authorization", async () => {
    payment.mockRejectedValue(new PaymentError("Payments access required.", 403));
    const req = request("payments");
    const read = vi.spyOn(req.body!, "getReader");
    expect((await POST(req)).status).toBe(403);
    expect(read).not.toHaveBeenCalled();
    expect(payment).toHaveBeenCalledWith(req, true);
    expect(guard).not.toHaveBeenCalled();
  });
  it("rejects unknown sections without reading or storing", async () => {
    expect((await POST(request("proofs"))).status).toBe(400);
    expect(guard).not.toHaveBeenCalled();
    expect(payment).not.toHaveBeenCalled();
  });
  it("returns a successful URL only after authorized storage completes", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("FTE_DATA_MODE", "sandbox");
    guard.mockResolvedValue({ ok: true, mode: "sandbox", data: { actor: "fixture" } });
    const response = await POST(request());
    expect(response.status).toBe(201);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect((await response.json()).url).toMatch(/^\/api\/sandbox\/admin-media\/events\//);
  });
});
