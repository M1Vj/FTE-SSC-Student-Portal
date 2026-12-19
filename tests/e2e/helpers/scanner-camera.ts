import type { Page } from "@playwright/test";

export async function injectCamera(page: Page, worker = false) {
  await page.addInitScript(
    ({ worker }) => {
      const state = window as typeof window & {
        __decode?: string;
        __qrImage?: string;
        __cameraStopped?: boolean;
      };
      Object.defineProperty(navigator, "userAgentData", { value: undefined, configurable: true });
      class Detector {
        static async getSupportedFormats() {
          return ["qr_code"];
        }
        async detect() {
          const rawValue = state.__decode;
          state.__decode = undefined;
          return rawValue
            ? [
                {
                  rawValue,
                  cornerPoints: [
                    { x: 20, y: 20 },
                    { x: 500, y: 20 },
                    { x: 500, y: 500 },
                    { x: 20, y: 500 },
                  ],
                },
              ]
            : [];
        }
      }
      Object.defineProperty(window, "BarcodeDetector", {
        value: worker ? undefined : Detector,
        configurable: true,
      });
      if (worker) delete (window as unknown as Record<string, unknown>).BarcodeDetector;
      Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
        value: async () => {
          const canvas = document.createElement("canvas");
          canvas.width = canvas.height = 640;
          const ctx = canvas.getContext("2d")!;
          // Load once before publishing frames. Asynchronous onload draws after
          // each white clear can otherwise deliver empty frames to the decoder.
          let image: HTMLImageElement | undefined;
          if (state.__qrImage) {
            image = new Image();
            image.src = state.__qrImage;
            await image.decode();
          }
          state.__cameraStopped = false;
          let timer: ReturnType<typeof setTimeout>;
          const draw = () => {
            ctx.fillStyle = "#fff";
            ctx.fillRect(0, 0, 640, 640);
            if (image) ctx.drawImage(image, 100, 100, 440, 440);
            timer = setTimeout(draw, 50);
          };
          draw();
          const stream = canvas.captureStream(12);
          for (const track of stream.getTracks()) {
            const stop = track.stop.bind(track);
            track.stop = () => {
              clearTimeout(timer);
              state.__cameraStopped = true;
              stop();
            };
          }
          return stream;
        },
        configurable: true,
      });
    },
    { worker },
  );
}
