import { MAX_OFFICER_PHOTO_BYTES } from "@/domain/officer-portrait";
import {
  MAX_COMPRESSED_IMAGE_BYTES,
  encodeImageCanvas,
  type DecodedImage,
} from "@/lib/images/compress-image";

const outputSide = 800;
const CROP_QUALITY_STEPS = [0.85, 0.78, 0.7, 0.62, 0.54, 0.45, 0.36] as const;

export async function exportCrop(
  photo: DecodedImage,
  rect: { x: number; y: number; width: number; height: number },
): Promise<File> {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = outputSide;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Photo could not be cropped. Try again.");
  context.imageSmoothingQuality = "high";
  context.drawImage(
    photo.image,
    rect.x,
    rect.y,
    rect.width,
    rect.height,
    0,
    0,
    outputSide,
    outputSide,
  );
  const maxBytes = Math.min(MAX_OFFICER_PHOTO_BYTES, MAX_COMPRESSED_IMAGE_BYTES);
  let best: File | null = null;
  for (const quality of CROP_QUALITY_STEPS) {
    const file = await encodeImageCanvas(canvas, context, "officer-photo", quality);
    if (!best || file.size < best.size) best = file;
    if (file.size <= maxBytes) return file;
  }
  throw new Error("Cropped photo must be under 1 MB.");
}
