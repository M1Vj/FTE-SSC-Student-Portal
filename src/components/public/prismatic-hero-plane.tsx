import { FteSscMark } from "@/components/brand/fte-ssc-mark";
import { GradientCanvas } from "@/components/public/gradient-canvas";

export function PrismaticHeroPlane() {
  return (
    <div className="hero-visual" data-hero-visual data-hero-art-surface aria-hidden="true">
      <div className="prismatic-hero-plane" data-prismatic-hero-plane>
        <GradientCanvas className="prismatic-hero-art" />

        <div className="prismatic-hero-mark" aria-hidden="true">
          <FteSscMark decorative />
        </div>
      </div>
    </div>
  );
}
