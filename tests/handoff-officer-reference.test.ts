import { describe, expect, it } from "vitest";
import {
  officerColumns,
  officerIndexForKey,
} from "../src/components/public/officers/officers.geometry";
import { clipInsetFor } from "../src/components/public/officers/officers.engine";

describe("officer grid geometry", () => {
  it("uses up to six columns and keeps at least four, so a small council is not stretched", () => {
    expect(officerColumns(1)).toBe(4);
    expect(officerColumns(4)).toBe(4);
    expect(officerColumns(5)).toBe(5);
    expect(officerColumns(6)).toBe(6);
    expect(officerColumns(12)).toBe(6);
    expect(officerColumns(18)).toBe(6);
  });

  it("avoids leaving one or two people alone on the last row", () => {
    for (let count = 7; count <= 24; count += 1) {
      const columns = officerColumns(count);
      expect([4, 5, 6]).toContain(columns);
      expect((count % columns || columns) / columns, `${count} officers`).toBeGreaterThanOrEqual(
        0.5,
      );
    }
  });

  it("leaves vertical keys to the page; only horizontal keys move the focus", () => {
    expect(officerIndexForKey("ArrowRight", 1, 4)).toBe(2);
    expect(officerIndexForKey("ArrowLeft", 1, 4)).toBe(0);
    expect(officerIndexForKey("Home", 2, 4)).toBe(0);
    expect(officerIndexForKey("End", 0, 4)).toBe(3);
    expect(officerIndexForKey("ArrowDown", 1, 4)).toBeNull();
    expect(officerIndexForKey("PageUp", 1, 4)).toBeNull();
    expect(officerIndexForKey("ArrowLeft", 0, 4)).toBe(0);
    expect(officerIndexForKey("ArrowRight", 3, 4)).toBe(3);
    expect(officerIndexForKey("ArrowRight", 0, 0)).toBeNull();
  });

  it("clips the profile dialog to the source card rect for the open/close morph", () => {
    const card = { left: 100, top: 200, right: 400, bottom: 700, width: 300, height: 500 };
    const dialog = { left: 50, top: 100, right: 1050, bottom: 800, width: 1000, height: 700 };
    expect(clipInsetFor(card, dialog, "28px")).toBe(
      "inset(100.0px 650.0px 100.0px 50.0px round 28px)",
    );
  });
});
