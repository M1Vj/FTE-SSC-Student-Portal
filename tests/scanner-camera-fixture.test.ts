import { runInNewContext } from "node:vm";
import type { Page } from "@playwright/test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { injectCamera } from "./e2e/helpers/scanner-camera";

async function fixture(worker = true, qrImage: string | undefined = "data:image/png;synthetic") {
  let resolveImage!: () => void;
  let rejectImage!: (error: Error) => void;
  const loaded = new Promise<void>((resolve, reject) => {
    resolveImage = resolve;
    rejectImage = reject;
  });
  const images: Image[] = [];
  class Image {
    src = "";
    constructor() {
      images.push(this);
    }
    decode = vi.fn(() => loaded);
  }
  const drawImage = vi.fn();
  const fillRect = vi.fn();
  const stop = vi.fn();
  const track = { stop };
  const stream = { getTracks: () => [track] };
  const captureStream = vi.fn(() => stream);
  const canvas = { getContext: () => ({ drawImage, fillRect }), captureStream };
  const state: {
    __qrImage?: string;
    __decode?: string;
    __cameraStopped?: boolean;
    BarcodeDetector?: new () => { detect: () => Promise<Array<{ rawValue: string }>> };
  } = { __qrImage: qrImage };
  const navigator = { mediaDevices: {} as { getUserMedia: () => Promise<typeof stream> } };
  const sandbox = {
    window: state,
    navigator,
    document: { createElement: () => canvas },
    Image,
    setTimeout,
    clearTimeout,
  };
  const page = {
    addInitScript: async (script: (...args: unknown[]) => unknown, argument: unknown) => {
      runInNewContext(`(${script.toString()})(${JSON.stringify(argument)})`, sandbox);
    },
  } as unknown as Page;
  await injectCamera(page, worker);
  return {
    state,
    images,
    resolveImage,
    rejectImage,
    drawImage,
    fillRect,
    captureStream,
    stop,
    getUserMedia: () => navigator.mediaDevices.getUserMedia(),
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("scanner camera fixture", () => {
  it("publishes only fully drawn QR frames and reuses the decoded image", async () => {
    vi.useFakeTimers();
    const camera = await fixture();
    const pending = camera.getUserMedia();
    expect(camera.images).toHaveLength(1);
    expect(camera.captureStream).not.toHaveBeenCalled();
    expect(camera.drawImage).not.toHaveBeenCalled();
    camera.resolveImage();
    const stream = await pending;
    expect(camera.images[0].src).toBe(camera.state.__qrImage);
    expect(camera.images[0].decode).toHaveBeenCalledOnce();
    expect(camera.drawImage).toHaveBeenCalledWith(camera.images[0], 100, 100, 440, 440);
    expect(camera.drawImage.mock.invocationCallOrder[0]).toBeLessThan(
      camera.captureStream.mock.invocationCallOrder[0],
    );
    vi.advanceTimersByTime(200);
    expect(camera.images).toHaveLength(1);
    expect(camera.fillRect).toHaveBeenCalledTimes(5);
    expect(camera.drawImage).toHaveBeenCalledTimes(5);
    expect("BarcodeDetector" in camera.state).toBe(false);
    stream.getTracks()[0].stop();
  });

  it("does not publish a camera stream if the QR image cannot decode", async () => {
    vi.useFakeTimers();
    const camera = await fixture();
    const pending = camera.getUserMedia();
    const rejected = expect(pending).rejects.toThrow("Synthetic invalid image");
    camera.rejectImage(new Error("Synthetic invalid image"));
    await rejected;
    expect(camera.captureStream).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("cancels drawing and resets the stopped flag for each camera session", async () => {
    vi.useFakeTimers();
    const camera = await fixture(false, undefined);
    camera.state.__qrImage = undefined;
    camera.state.__cameraStopped = true;
    const stream = await camera.getUserMedia();
    expect(camera.state.__cameraStopped).toBe(false);
    stream.getTracks()[0].stop();
    expect(camera.state.__cameraStopped).toBe(true);
    expect(camera.stop).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
    const frames = camera.fillRect.mock.calls.length;
    vi.advanceTimersByTime(200);
    expect(camera.fillRect).toHaveBeenCalledTimes(frames);
    const restarted = await camera.getUserMedia();
    expect(camera.state.__cameraStopped).toBe(false);
    restarted.getTracks()[0].stop();
  });

  it("consumes each synthetic barcode only once", async () => {
    const camera = await fixture(false);
    const detector = new camera.state.BarcodeDetector!();
    camera.state.__decode = "FTE1:synthetic";
    expect(await detector.detect()).toMatchObject([{ rawValue: "FTE1:synthetic" }]);
    expect(await detector.detect()).toEqual([]);
  });
});
