import { DecorativeCircleAlignment } from "./decorative-circle-alignment";

export function BrandBackdrop() {
  return (
    <div className="brand-backdrop" aria-hidden="true" data-brand-backdrop>
      <DecorativeCircleAlignment />
      <span className="brand-backdrop-glow brand-backdrop-glow--a" />
      <span className="brand-backdrop-glow brand-backdrop-glow--b" />
      <span className="brand-backdrop-glow brand-backdrop-glow--c" />
      <span className="brand-backdrop-grain" />
    </div>
  );
}
