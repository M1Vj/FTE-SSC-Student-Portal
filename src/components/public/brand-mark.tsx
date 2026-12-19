import { useId } from "react";
import { BRAND_MARK_PARTS, BRAND_MARK_VIEW_BOX } from "./brand-mark-paths";

export type BrandMarkTone = "brand" | "light";

type BrandMarkProps = Readonly<{
  size?: number | string;
  animated?: boolean;
  tone?: BrandMarkTone;
  className?: string;
  decorative?: boolean;
  title?: string;
}>;

function Part({ d, part, index }: Readonly<{ d: string; part: string; index: number }>) {
  return (
    <path
      className={`fte-brand-mark-part fte-brand-mark-part--${part}`}
      d={d}
      fill="currentColor"
      fillRule="evenodd"
      style={{ "--part-index": index } as React.CSSProperties}
    />
  );
}

export function BrandMark({
  size,
  animated = false,
  tone = "brand",
  className,
  decorative = true,
  title = "FTE-SSC",
}: BrandMarkProps) {
  const titleId = `${useId()}-brand-title`;
  const classes = [
    "fte-brand-mark",
    `fte-brand-mark--tone-${tone}`,
    animated ? "fte-brand-mark--animated" : "fte-brand-mark--static",
    className,
  ]
    .filter(Boolean)
    .join(" ");
  const dimension = typeof size === "number" ? `${size}px` : size;

  return (
    <svg
      className={classes}
      viewBox={BRAND_MARK_VIEW_BOX}
      xmlns="http://www.w3.org/2000/svg"
      width={dimension}
      height={dimension}
      role={decorative ? undefined : "img"}
      aria-hidden={decorative ? true : undefined}
      aria-labelledby={decorative ? undefined : titleId}
      data-fte-brand-mark={animated ? "animated" : "static"}
      focusable="false"
    >
      {!decorative && <title id={titleId}>{title}</title>}
      {BRAND_MARK_PARTS.columns.map((d, index) => (
        <Part key={`column-${index}`} d={d} part="column" index={index} />
      ))}
      {BRAND_MARK_PARTS.leaves.map((d, index) => (
        <Part
          key={`leaf-${index}`}
          d={d}
          part="leaf"
          index={BRAND_MARK_PARTS.columns.length + index}
        />
      ))}
      {BRAND_MARK_PARTS.ring.map((d, index) => (
        <Part
          key={`ring-${index}`}
          d={d}
          part="ring"
          index={BRAND_MARK_PARTS.columns.length + BRAND_MARK_PARTS.leaves.length + index}
        />
      ))}
      <Part
        d={BRAND_MARK_PARTS.flame[0]}
        part="flame"
        index={
          BRAND_MARK_PARTS.columns.length +
          BRAND_MARK_PARTS.leaves.length +
          BRAND_MARK_PARTS.ring.length
        }
      />
    </svg>
  );
}

export default BrandMark;
