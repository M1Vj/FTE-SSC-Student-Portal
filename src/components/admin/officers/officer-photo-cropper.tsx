import { useId, useLayoutEffect, useRef, useState } from "react";
import { Button, Error as FieldError, Hint } from "@/components/admin/ui";
import type { DecodedImage } from "@/lib/images/compress-image";
import { exportCrop } from "./photo-crop-image";
import { adjustCrop, initialCrop, MAX_CROP_ZOOM, sourceRect } from "./photo-crop-math";
import { OfficerPhotoCropStage } from "./officer-photo-crop-stage";
import styles from "./officer-photo-crop.module.css";

export function OfficerPhotoCropper({
  photo,
  onCancel,
  onSave,
  onRelease,
}: {
  photo: DecodedImage;
  onCancel: () => void;
  onSave: (file: File) => Promise<string | null>;
  onRelease: () => void;
}) {
  const [view, setView] = useState(() => initialCrop(photo));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const zoomId = useId();
  const instructions = useId();
  const errorId = useId();
  const mounted = useRef(false);

  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      queueMicrotask(() => {
        if (!mounted.current) onRelease();
      });
    };
  }, [onRelease]);

  async function save() {
    setSaving(true);
    setError("");
    try {
      const file = await exportCrop(photo, sourceRect(photo, view));
      if (!mounted.current) return;
      const failure = await onSave(file);
      if (!mounted.current) return;
      if (failure) setError(failure);
      else onCancel();
    } catch (failure) {
      if (mounted.current)
        setError(failure instanceof Error ? failure.message : "Photo could not be cropped.");
    } finally {
      if (mounted.current) setSaving(false);
    }
  }

  return (
    <div className={styles.cropper}>
      <OfficerPhotoCropStage
        photo={photo}
        view={view}
        setView={setView}
        instructions={instructions}
        disabled={saving}
      />
      <Hint id={instructions}>
        Drag or use the arrow keys to move the photo. Use + or − to zoom on the keyboard.
      </Hint>
      <div className={styles.zoom}>
        <label htmlFor={zoomId}>Zoom</label>
        <input
          id={zoomId}
          type="range"
          min={1}
          max={MAX_CROP_ZOOM}
          step="any"
          value={view.zoom}
          disabled={saving}
          aria-valuetext={`${Math.round(view.zoom * 100)}%`}
          onChange={(event) => {
            const zoom = event.currentTarget.valueAsNumber;
            setView((current) => adjustCrop(photo, current, zoom));
          }}
        />
        <Button
          type="button"
          variant="secondary"
          disabled={saving}
          onClick={() => setView(initialCrop(photo))}
        >
          Reset
        </Button>
      </div>
      {error ? <FieldError id={errorId}>{error}</FieldError> : null}
      <div className="admin-kit-form-actions__buttons">
        <Button type="button" variant="secondary" disabled={saving} onClick={onCancel}>
          Cancel
        </Button>
        <Button type="button" variant="primary" loading={saving} onClick={save}>
          {saving ? "Compressing and saving photo…" : "Save photo"}
        </Button>
      </div>
    </div>
  );
}
