type Point = { x: number; y: number };
type ImageSize = { width: number; height: number };
export type CropView = Point & { zoom: number };

export const MAX_CROP_ZOOM = 4;
const center = { x: 0, y: 0 };

function clamp(value: number, min: number, max: number, fallback: number) {
  return Number.isNaN(value) ? fallback : Math.min(max, Math.max(min, value));
}

export function initialCrop({ width, height }: ImageSize): CropView {
  return { x: width / 2, y: height / 2, zoom: 1 };
}

export function sourceRect(image: ImageSize, view: CropView) {
  const zoom = clamp(view.zoom, 1, MAX_CROP_ZOOM, 1);
  const side = Math.min(image.width, image.height) / zoom;
  return {
    x: clamp(view.x - side / 2, 0, image.width - side, (image.width - side) / 2),
    y: clamp(view.y - side / 2, 0, image.height - side, (image.height - side) / 2),
    width: side,
    height: side,
  };
}

export function adjustCrop(
  image: ImageSize,
  view: CropView,
  requestedZoom: number,
  from: Point = center,
  to: Point = from,
): CropView {
  const before = sourceRect(image, view);
  const zoom = clamp(requestedZoom, 1, MAX_CROP_ZOOM, clamp(view.zoom, 1, MAX_CROP_ZOOM, 1));
  const side = Math.min(image.width, image.height) / zoom;
  const after = sourceRect(image, {
    x: before.x + (0.5 + from.x) * before.width - to.x * side,
    y: before.y + (0.5 + from.y) * before.height - to.y * side,
    zoom,
  });
  return { x: after.x + side / 2, y: after.y + side / 2, zoom };
}
