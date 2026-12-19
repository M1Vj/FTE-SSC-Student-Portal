import Image from "next/image";

export const SDG_GOALS = {
  1: "No Poverty",
  2: "Zero Hunger",
  3: "Good Health and Well-being",
  4: "Quality Education",
  5: "Gender Equality",
  6: "Clean Water and Sanitation",
  7: "Affordable and Clean Energy",
  8: "Decent Work and Economic Growth",
  9: "Industry, Innovation and Infrastructure",
  10: "Reduced Inequalities",
  11: "Sustainable Cities and Communities",
  12: "Responsible Consumption and Production",
  13: "Climate Action",
  14: "Life Below Water",
  15: "Life on Land",
  16: "Peace, Justice and Strong Institutions",
  17: "Partnerships for the Goals",
} as const;

export type SdgGoalNumber = keyof typeof SDG_GOALS;

export const SDG_ASSET_SOURCE_COMMIT = "5d3460fe76c6bf96716d0eb8360a2935a0ba914a";
export const SDG_ASSET_SOURCE_URL =
  "https://github.com/UNStats/CountryProfiles/tree/5d3460fe76c6bf96716d0eb8360a2935a0ba914a/src/assets/goalThumbnails";

export const SDG_GOAL_4_ASSET = "/brand/sdg/goal-04.svg";
export const SDG_GOAL_4_ACCESSIBLE_NAME = "Sustainable Development Goal 4: Quality Education";

export function sdgGoalAsset(goal: SdgGoalNumber): string {
  return `/brand/sdg/goal-${String(goal).padStart(2, "0")}.svg`;
}

export function sdgGoalAccessibleName(goal: SdgGoalNumber): string {
  return `Sustainable Development Goal ${goal}: ${SDG_GOALS[goal]}`;
}

function isSdgGoalNumber(value: number): value is SdgGoalNumber {
  return Number.isInteger(value) && value >= 1 && value <= 17;
}

export function parseSdgGoalNumbers(value: string): SdgGoalNumber[] {
  const goals = new Set<SdgGoalNumber>();

  for (const match of value.matchAll(/\b(?:SDG|Goal)\s*(\d{1,2})\b/giu)) {
    const goal = Number(match[1]);
    if (isSdgGoalNumber(goal)) {
      goals.add(goal);
    }
  }

  return [...goals];
}

type SdgGoalIconProps = Readonly<{
  alt?: string;
  className?: string;
  goal?: SdgGoalNumber;
  height?: number;
  preload?: boolean;
  sizes?: string;
  width?: number;
}>;

/** Renders one unmodified UNStats SDG goal artwork file. */
export function SdgGoalIcon({
  alt,
  className,
  goal = 4,
  height = 1000,
  preload = false,
  sizes,
  width = 1000,
}: SdgGoalIconProps) {
  return (
    <Image
      src={sdgGoalAsset(goal)}
      alt={alt ?? sdgGoalAccessibleName(goal)}
      className={className}
      height={height}
      preload={preload}
      sizes={sizes}
      width={width}
    />
  );
}
