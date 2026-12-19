/** These images are intentionally PUBLIC. Never use this for receipts or excuse files. */
export const MAX_PUBLIC_MEDIA_BYTES = 200 * 1024;
export const MAX_PUBLIC_MEDIA_WIDTH = 1440;
export const MAX_PUBLIC_MEDIA_PIXELS = 12_000_000;
export const PUBLIC_MEDIA_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export type PublicMediaSection = "events" | "payments";
export const PUBLIC_MEDIA_PATH =
  /^(events|payments)\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$/;
export function isSandboxPublicMediaUrl(value: string, section: PublicMediaSection): boolean {
  const prefix = "/api/sandbox/admin-media/";
  return (
    value.startsWith(prefix + section + "/") && PUBLIC_MEDIA_PATH.test(value.slice(prefix.length))
  );
}
