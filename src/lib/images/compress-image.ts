export const MAX_LONG_SIDE = 2048;
export const MAX_COMPRESSED_IMAGE_BYTES = 950 * 1024;
export const MAX_RAW_IMAGE_BYTES = 25 * 1024 * 1024;

const DEFAULT_QUALITY = 0.85;
const MIN_LONG_SIDE = 320;
const QUALITY_STEPS = [0.85, 0.78, 0.7, 0.62, 0.54, 0.45] as const;
const MIN_QUALITY_STEPS = [0.38, 0.32] as const;
const RASTER_IMAGE_EXTENSIONS =
  /\.(?:jpe?g|jfif|pjpeg|pjp|png|webp|gif|bmp|avif|heic|heif|tiff?|ico)$/i;
const SVG_EXTENSION = /\.svgz?$/i;

export type DecodedImage = {
  image: ImageBitmap | HTMLImageElement;
  width: number;
  height: number;
  release: () => void;
};

export function isCompressibleImageFile(file: Pick<File, "type" | "name">): boolean {
  const mime = file.type.trim().toLowerCase();
  const name = file.name.trim();
  if (mime === "image/svg+xml" || mime.startsWith("image/svg") || SVG_EXTENSION.test(name)) {
    return false;
  }
  if (mime.startsWith("image/")) return true;
  if (!mime || mime === "application/octet-stream") {
    return RASTER_IMAGE_EXTENSIONS.test(name);
  }
  return false;
}

export function looksLikeSvg(bytes: Uint8Array): boolean {
  const prefix = new TextDecoder("utf-8", { fatal: false })
    .decode(bytes.subarray(0, 512))
    .replace(/^\uFEFF/, "")
    .trimStart();
  if (!prefix.startsWith("<")) return false;
  return /^<(?:!doctype\s+svg|\?xml[\s\S]*?<svg|svg)[\s/>]/i.test(prefix);
}

export async function decodeImage(file: Blob): Promise<DecodedImage> {
  try {
    const bitmap = await globalThis.createImageBitmap?.(file, { imageOrientation: "from-image" });
    if (bitmap)
      return {
        image: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        release: () => bitmap.close(),
      };
  } catch {
    // Some browsers only support decoding an image through an image element.
  }
  const image = new Image();
  try {
    image.src = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });
    await image.decode();
    return {
      image,
      width: image.naturalWidth,
      height: image.naturalHeight,
      release: () => image.removeAttribute("src"),
    };
  } catch {
    image.removeAttribute("src");
    throw new Error(
      "This image format could not be opened in your browser. Try converting it to JPG, PNG, or WebP.",
    );
  }
}

export async function encodeImageCanvas(
  canvas: HTMLCanvasElement,
  context: CanvasRenderingContext2D,
  filename: string,
  quality = DEFAULT_QUALITY,
): Promise<File> {
  const encode = (type: string) =>
    new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
  let blob = await encode("image/webp");
  if (blob?.type !== "image/webp") {
    const previousComposite = context.globalCompositeOperation;
    context.globalCompositeOperation = "destination-over";
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.globalCompositeOperation = previousComposite || "source-over";
    blob = await encode("image/jpeg");
    if (blob?.type !== "image/jpeg") throw new Error("This image could not be compressed.");
  }
  const extension = blob.type === "image/webp" ? "webp" : "jpg";
  return new File([blob], `${filename.replace(/\.[^.]+$/, "")}.${extension}`, { type: blob.type });
}

export async function compressImage(
  file: File,
  {
    maxBytes = MAX_COMPRESSED_IMAGE_BYTES,
    maxWidth = MAX_LONG_SIDE,
    maxLongSide = MAX_LONG_SIDE,
  }: { maxBytes?: number; maxWidth?: number; maxLongSide?: number } = {},
): Promise<File> {
  if (!isCompressibleImageFile(file)) return file;
  if (file.size > MAX_RAW_IMAGE_BYTES) {
    throw new Error("Choose an image up to 25 MB.");
  }
  if (typeof file.slice === "function") {
    const head = new Uint8Array(await file.slice(0, 512).arrayBuffer());
    if (looksLikeSvg(head)) {
      throw new Error("SVG images are not allowed. Choose a JPG, PNG, or WebP image.");
    }
  }
  const effectiveMaxBytes = Math.min(maxBytes, MAX_COMPRESSED_IMAGE_BYTES);
  const photo = await decodeImage(file);
  try {
    const { width, height } = photo;
    const longSide = Math.max(width, height);
    let scale = Math.min(1, maxLongSide / longSide, maxWidth / width);
    const isAlreadyWebp = file.type.trim().toLowerCase() === "image/webp";
    const fitsOriginalWebp = isAlreadyWebp && scale === 1 && file.size <= effectiveMaxBytes;
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");
    if (!context) throw new Error("This image could not be compressed.");
    const minimumScale = Math.min(scale, MIN_LONG_SIDE / longSide);
    let best: File | null = null;
    for (;;) {
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      context.imageSmoothingQuality = "high";
      context.drawImage(photo.image, 0, 0, canvas.width, canvas.height);

      const qualities =
        scale <= minimumScale ? [...QUALITY_STEPS, ...MIN_QUALITY_STEPS] : QUALITY_STEPS;
      for (let i = 0; i < qualities.length; i++) {
        const encoded = await encodeImageCanvas(canvas, context, file.name, qualities[i]);
        if (i === 0 && fitsOriginalWebp && file.size <= encoded.size) {
          return file;
        }
        if (!best || encoded.size < best.size) best = encoded;
        if (encoded.size <= effectiveMaxBytes) return encoded;
      }
      if (scale <= minimumScale) return best!;
      const nextScale = Math.max(minimumScale, scale * 0.8);
      if (nextScale === scale) return best!;
      scale = nextScale;
    }
  } finally {
    photo.release();
  }
}
