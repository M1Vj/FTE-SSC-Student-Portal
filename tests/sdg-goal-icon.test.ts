import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  SDG_ASSET_SOURCE_COMMIT,
  SDG_GOALS,
  SdgGoalIcon,
  parseSdgGoalNumbers,
  sdgGoalAccessibleName,
  sdgGoalAsset,
  type SdgGoalNumber,
} from "@/components/public/sdg-goal-icon";

const officialGoalColors = [
  "#e5243b",
  "#dda63a",
  "#4c9f38",
  "#c5192d",
  "#ff3a21",
  "#26bde2",
  "#fcc30b",
  "#a21942",
  "#fd6925",
  "#dd1367",
  "#fd9d24",
  "#bf8b2e",
  "#3f7e44",
  "#0a97d9",
  "#56c02b",
  "#00689d",
  "#19486a",
] as const;

describe("official SDG assets", () => {
  it("keeps a complete vector asset for every goal", () => {
    expect(SDG_ASSET_SOURCE_COMMIT).toHaveLength(40);
    expect(Object.keys(SDG_GOALS)).toHaveLength(17);

    for (let goal = 1; goal <= 17; goal += 1) {
      const goalNumber = goal as SdgGoalNumber;
      const assetPath = resolve(process.cwd(), "public", sdgGoalAsset(goalNumber).slice(1));
      const asset = readFileSync(assetPath, "utf8").toLowerCase();

      expect(asset).toContain("<svg");
      expect(asset).toContain('viewbox="0 0 1000 1000"');
      expect(asset).toContain(officialGoalColors[goal - 1]);
      expect(asset).toContain("#fff");
    }
  });
});

describe("SdgGoalIcon", () => {
  it("renders the selected goal with its accessible name", () => {
    const markup = renderToStaticMarkup(createElement(SdgGoalIcon, { goal: 17 }));

    expect(markup).toContain(`alt="${sdgGoalAccessibleName(17)}"`);
    expect(markup).toContain(`src="${sdgGoalAsset(17)}"`);
  });

  it("renders every supported goal number with its matching official asset", () => {
    for (let goal = 1; goal <= 17; goal += 1) {
      const goalNumber = goal as SdgGoalNumber;
      const markup = renderToStaticMarkup(createElement(SdgGoalIcon, { goal: goalNumber }));

      expect(markup).toContain(`alt="${sdgGoalAccessibleName(goalNumber)}"`);
      expect(markup).toContain(`src="${sdgGoalAsset(goalNumber)}"`);
    }
  });

  it("supports decorative use when the surrounding copy already names the goal", () => {
    const markup = renderToStaticMarkup(createElement(SdgGoalIcon, { alt: "", goal: 3 }));

    expect(markup).toContain('alt=""');
  });

  it("parses unique valid goals and rejects out-of-range values", () => {
    expect(parseSdgGoalNumbers("SDG 4 · Goal 17 · SDG 4 · Goal 18")).toEqual([4, 17]);
  });
});
