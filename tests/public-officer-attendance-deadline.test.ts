import { execFileSync } from "node:child_process";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/server/public/cache", () => ({
  cachePublicRead: (_key: string, _tags: string[], read: unknown) => read,
}));
import { livePublicBoardRepository } from "@/domain/live-public-board";

const term = {
  id: "TERM-deadline",
  council_id: "fte-ssc",
  slug: "deadline",
  academic_year: "2026-2027",
  name: "First Semester",
  starts_on: "2026-08-01",
  ends_on: "2026-12-19",
  publication_status: "published",
  is_current: true,
};
const detail = {
  officer_id: "O-1",
  meeting_id: "M-1",
  meeting_date: "2026-09-01",
  meeting_type: "Regular",
  meeting_title: "Council meeting",
  status: "Present",
};
const aggregate = { officer_id: "O-1", held_count: 8, attended_count: 4 };
const deadlineMs = 5000;
let cleanup: (() => void)[] = [];

function configure(
  details: (url: URL, signal?: AbortSignal | null) => Promise<Response>,
  required?: (table: string | undefined) => Promise<Response> | undefined,
) {
  vi.useFakeTimers();
  vi.stubEnv("SUPABASE_URL", "http://127.0.0.1:54321");
  vi.stubEnv("SUPABASE_ANON_KEY", "local-deadline-anon");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "synthetic-server-key");
  const fetcher = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const table = url.pathname.split("/").at(-1);
    if (table === "public_officer_meeting_attendance") return details(url, init?.signal);
    const response = required?.(table);
    if (response) return response;
    if (table === "academic_terms") return Response.json([term]);
    if (table === "public_officer_attendance") return Response.json([aggregate]);
    return Response.json([]);
  });
  vi.stubGlobal("fetch", fetcher);
  return fetcher;
}

// These local transports honor the same abort signal as fetch, without opening sockets.
function stalledHeaders(signal?: AbortSignal | null): Promise<Response> {
  return new Promise((_, reject) => {
    const abort = () => reject(signal?.reason ?? new Error("Test transport cleanup"));
    if (signal?.aborted) abort();
    else signal?.addEventListener("abort", abort, { once: true });
    cleanup.push(() => {
      signal?.removeEventListener("abort", abort);
      abort();
    });
  });
}
function stalledBody(signal?: AbortSignal | null): Promise<Response> {
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode("["));
      const abort = () => controller.error(signal?.reason ?? new Error("Test stream cleanup"));
      if (signal?.aborted) abort();
      else signal?.addEventListener("abort", abort, { once: true });
      cleanup.push(() => {
        signal?.removeEventListener("abort", abort);
        abort();
      });
    },
  });
  return Promise.resolve(new Response(body, { headers: { "Content-Type": "application/json" } }));
}
function observeBoard() {
  let status = "pending";
  const result = livePublicBoardRepository.getPublicBoard("deadline").then(
    (board) => {
      status = "ready";
      return board;
    },
    (error: unknown) => {
      status = "rejected";
      throw error;
    },
  );
  return { result, status: () => status };
}

afterEach(async () => {
  for (const release of cleanup) release();
  cleanup = [];
  if (vi.isFakeTimers()) await vi.advanceTimersByTimeAsync(0);
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("optional officer attendance deadline on the public home read", () => {
  it("coalesces same-term reads per server render without sharing terms or renders", () => {
    const output = execFileSync(
      process.execPath,
      ["--conditions=react-server", "tests/fixtures/public-officer-attendance-rsc.mjs"],
      { encoding: "utf8", timeout: 15_000 },
    );
    expect(JSON.parse(output)).toEqual({
      sameTermRequests: 1,
      nextRenderRequests: 1,
      differentTermRequests: 2,
    });
  }, 20_000);

  it.each([
    ["headers", stalledHeaders],
    ["JSON body", stalledBody],
  ] as const)("releases the board when optional %s never finish", async (_, stall) => {
    let signal: AbortSignal | null | undefined;
    configure(async (_url, incoming) => {
      signal = incoming;
      return stall(signal);
    });
    const board = observeBoard();
    await vi.advanceTimersByTimeAsync(0);
    expect(board.status()).toBe("pending");
    await vi.advanceTimersByTimeAsync(deadlineMs - 1);
    expect(board.status()).toBe("pending");
    await vi.advanceTimersByTimeAsync(1);
    expect(board.status()).toBe("ready");
    expect(signal?.aborted).toBe(true);
    expect(await board.result).toMatchObject({
      state: "ready",
      publication: {
        meetings: [],
        attendance: [],
        officerAttendanceDetailsAvailable: false,
        officerAttendance: [{ personId: "O-1", heldCount: 8, attendedCount: 4 }],
      },
    });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("shares one deadline across pages and discards incomplete details", async () => {
    const signals: (AbortSignal | null | undefined)[] = [];
    configure(async (url, signal) => {
      signals.push(signal);
      if (url.searchParams.get("offset") === "0") {
        await new Promise((resolve) => setTimeout(resolve, 4000));
        return Response.json(
          Array.from({ length: 1000 }, (_, i) => ({ ...detail, meeting_id: `M-${i}` })),
        );
      }
      return stalledHeaders(signal);
    });
    const board = observeBoard();
    await vi.advanceTimersByTimeAsync(4000);
    expect(signals).toHaveLength(2);
    expect(board.status()).toBe("pending");
    await vi.advanceTimersByTimeAsync(1000);
    expect(board.status()).toBe("ready");
    expect(signals[0]).toBe(signals[1]);
    expect(signals[0]?.aborted).toBe(true);
    expect(await board.result).toMatchObject({
      state: "ready",
      publication: { meetings: [], attendance: [], officerAttendanceDetailsAvailable: false },
    });
  });

  it("preserves timely detail rows and clears the deadline after success", async () => {
    let signal: AbortSignal | null | undefined;
    configure(async (_url, incoming) => {
      signal = incoming;
      await new Promise((resolve) => setTimeout(resolve, deadlineMs - 1));
      return Response.json([detail]);
    });
    const board = observeBoard();
    await vi.advanceTimersByTimeAsync(deadlineMs - 1);
    expect(board.status()).toBe("ready");
    expect(await board.result).toMatchObject({
      state: "ready",
      publication: {
        officerAttendanceDetailsAvailable: true,
        meetings: [{ id: "M-1" }],
        attendance: [{ personId: "O-1", meetingId: "M-1", status: "Present" }],
      },
    });
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(deadlineMs);
    expect(signal?.aborted).toBe(false);
  });

  it("clears the deadline after an immediate optional error", async () => {
    configure(async () => Response.json({}, { status: 503 }));
    const board = observeBoard();
    await vi.advanceTimersByTimeAsync(0);
    expect(await board.result).toMatchObject({
      state: "ready",
      publication: { officerAttendanceDetailsAvailable: false },
    });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("still rejects a required aggregate failure after optional details time out", async () => {
    configure(
      (_url, signal) => stalledHeaders(signal),
      (table) =>
        table === "public_officer_attendance"
          ? new Promise((resolve) =>
              setTimeout(() => resolve(Response.json({}, { status: 503 })), deadlineMs + 1000),
            )
          : undefined,
    );
    const board = observeBoard();
    const rejection = expect(board.result).rejects.toThrow("Supabase REST request failed (503)");
    await vi.advanceTimersByTimeAsync(deadlineMs);
    expect(board.status()).toBe("pending");
    await vi.advanceTimersByTimeAsync(1000);
    await rejection;
    expect(board.status()).toBe("rejected");
    expect(vi.getTimerCount()).toBe(0);
  });
});
