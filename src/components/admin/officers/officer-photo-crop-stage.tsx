import {
  useEffect,
  useLayoutEffect,
  useRef,
  type Dispatch,
  type KeyboardEvent,
  type PointerEvent,
  type SetStateAction,
} from "react";
import { adjustCrop, sourceRect, type CropView } from "./photo-crop-math";
import type { DecodedImage } from "@/lib/images/compress-image";
import styles from "./officer-photo-crop.module.css";

type Point = { x: number; y: number };
const stagePixels = 600;
const cropPixels = 468;
const frameInset = (stagePixels - cropPixels) / 2;
const step = 0.05;
const zoomStep = 1.1;

function gesture(pointers: Map<number, Point>) {
  const [first, second] = pointers.values();
  return second
    ? {
        x: (first.x + second.x) / 2,
        y: (first.y + second.y) / 2,
        distance: Math.hypot(first.x - second.x, first.y - second.y),
      }
    : { ...first, distance: 0 };
}

function relativePoint(point: Point, stage: HTMLElement) {
  const { left, top, width, height } = stage.getBoundingClientRect();
  const cropWidth = (width * cropPixels) / stagePixels;
  return {
    x: (point.x - left - width / 2) / cropWidth,
    y: (point.y - top - height / 2) / cropWidth,
  };
}

const keyControls: Record<string, [x: number, y: number, zoom: number]> = {
  ArrowLeft: [-step, 0, 1],
  ArrowRight: [step, 0, 1],
  ArrowUp: [0, -step, 1],
  ArrowDown: [0, step, 1],
  "+": [0, 0, zoomStep],
  "=": [0, 0, zoomStep],
  "-": [0, 0, 1 / zoomStep],
};

export function OfficerPhotoCropStage({
  photo,
  view,
  setView,
  instructions,
  disabled,
}: {
  photo: DecodedImage;
  view: CropView;
  setView: Dispatch<SetStateAction<CropView>>;
  instructions: string;
  disabled: boolean;
}) {
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const pointers = useRef(new Map<number, Point>());

  useLayoutEffect(() => {
    const context = canvas.current?.getContext("2d");
    if (!context) return;
    const crop = sourceRect(photo, view);
    const scale = cropPixels / crop.width;
    context.clearRect(0, 0, stagePixels, stagePixels);
    context.imageSmoothingQuality = "high";
    context.drawImage(
      photo.image,
      frameInset - crop.x * scale,
      frameInset - crop.y * scale,
      photo.width * scale,
      photo.height * scale,
    );
  }, [photo, view]);

  useEffect(() => {
    const element = stage.current;
    if (!element || disabled) return;
    function wheel(event: WheelEvent) {
      event.preventDefault();
      const anchor = relativePoint({ x: event.clientX, y: event.clientY }, element!);
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? stagePixels : 1;
      const factor = Math.exp(-event.deltaY * unit * 0.002);
      setView((current) => adjustCrop(photo, current, current.zoom * factor, anchor));
    }
    element.addEventListener("wheel", wheel, { passive: false });
    return () => element.removeEventListener("wheel", wheel);
  }, [disabled, photo, setView]);

  function pointerDown(event: PointerEvent<HTMLDivElement>) {
    if (disabled || event.button !== 0 || pointers.current.size >= 2) return;
    const target = event.currentTarget;
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    target.setPointerCapture(event.pointerId);
  }

  function pointerMove(event: PointerEvent<HTMLDivElement>) {
    const active = pointers.current;
    if (disabled || !active.has(event.pointerId)) return;
    const previous = gesture(active);
    active.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const next = gesture(active);
    const from = relativePoint(previous, event.currentTarget);
    const to = relativePoint(next, event.currentTarget);
    const factor = previous.distance && next.distance ? next.distance / previous.distance : 1;
    setView((current) => adjustCrop(photo, current, current.zoom * factor, from, to));
  }

  function releasePointer(event: PointerEvent<HTMLDivElement>) {
    pointers.current.delete(event.pointerId);
  }

  function keyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (
      disabled ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      !Object.hasOwn(keyControls, event.key)
    )
      return;
    event.preventDefault();
    const [x, y, factor] = keyControls[event.key];
    setView((current) =>
      adjustCrop(photo, current, current.zoom * factor, { x: 0, y: 0 }, { x, y }),
    );
  }

  return (
    <div
      ref={stage}
      className={styles.stage}
      role="group"
      aria-label="Photo crop area"
      aria-describedby={instructions}
      tabIndex={0}
      onKeyDown={keyDown}
      onPointerDown={pointerDown}
      onPointerMove={pointerMove}
      onPointerUp={releasePointer}
      onPointerCancel={releasePointer}
      onLostPointerCapture={releasePointer}
      style={{ "--crop-inset": `${(frameInset * 100) / stagePixels}%` } as React.CSSProperties}
    >
      <canvas ref={canvas} width={stagePixels} height={stagePixels} aria-hidden="true" />
      <div className={styles.frame} aria-hidden="true">
        <div className={styles.avatarGuide} />
      </div>
    </div>
  );
}
