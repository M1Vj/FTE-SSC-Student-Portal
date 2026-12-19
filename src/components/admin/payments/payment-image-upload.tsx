"use client";

import type { ComponentProps } from "react";
import { PublicImageUpload } from "../public-image-upload";

export function PaymentImageUpload({
  kind,
  ...props
}: Omit<ComponentProps<typeof PublicImageUpload>, "section" | "label"> & {
  kind: "cover" | "qr";
}) {
  return (
    <div className={`pay-editor-upload pay-editor-upload--${kind}`}>
      <p className="pay-upload-warning">
        {kind === "cover" ? "Cover images" : "QR images"} upload to public storage immediately, even
        while the payable is a draft.
      </p>
      <PublicImageUpload
        {...props}
        label={kind === "cover" ? "Upload public cover image" : "QR image (optional)"}
        section="payments"
      />
      <p className="pay-admin-hint">
        Any image up to 25 MB (auto-compressed to WebP, up to 200 KiB and 1440 pixels wide; no SVG).
        Save to attach the image. Unattached and removed uploads stay public. Keep payment proof and
        private documents out of this picker.
      </p>
    </div>
  );
}
