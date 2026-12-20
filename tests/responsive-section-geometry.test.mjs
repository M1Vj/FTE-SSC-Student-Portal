import assert from "node:assert/strict";
import { test } from "node:test";
import { auditFooter, auditSection } from "../scripts/responsive-section-geometry.mjs";

const width = 390;
const box = (left, right) => ({ left, right, top: 0, width: right - left, height: 44 });
const style = { display: "block", visibility: "visible", opacity: "1", overflowX: "visible" };
function node(rect, { rail = false, css = style } = {}) {
  return {
    tagName: "BUTTON",
    className: "",
    textContent: "",
    css,
    clientWidth: rect.width,
    scrollWidth: rect.width,
    getBoundingClientRect: () => rect,
    getAttribute: () => null,
    closest: () => (rail ? {} : null),
  };
}
function rootFor(targets, bounds = box(0, width)) {
  const section = {
    getBoundingClientRect: () => bounds,
    querySelectorAll: () => targets,
  };
  return { getElementById: () => section, querySelector: () => section };
}
const options = { secId: "projects", vpWidth: width };
const getStyle = (n) => n.css;
const section = (targets) => auditSection(options, rootFor(targets), getStyle);

for (const [name, rect, left, right] of [
  ["inside", box(0, 44), [], []],
  ["left only", box(-12, 32), [12], []],
  ["right only", box(367, 411), [], [21]],
  ["both edges", box(-20, 395), [20], [5]],
  ["at the two-pixel tolerance", box(-2, 392), [], []],
  ["beyond tolerance on both edges", box(-3, 393), [3], [3]],
]) {
  test(`section: ${name}`, () => {
    const out = section([node(rect)]);
    assert.deepEqual(
      out.leftOverflows.map((r) => r.overflowAmount),
      left,
    );
    assert.deepEqual(
      out.overflows.map((r) => r.overflowAmount),
      right,
    );
    assert.equal(out.touchFailuresCount, 0);
  });
}

test("left-only findings contain geometry, not previously unreported text or classes", () => {
  const control = node(box(-12, 32));
  control.textContent = "fictional-text-sentinel";
  control.className = "fictional-class-sentinel";
  const out = section([control]);
  assert.deepEqual(out.leftOverflows, [{ left: -12, overflowAmount: 12 }]);
  assert.equal(out.overflows.length, 0);
  assert.doesNotMatch(JSON.stringify(out), /fictional-(?:text|class)-sentinel/u);
});

test("an earlier full left list cannot evict an existing right-edge record", () => {
  const right = node(box(367, 411));
  right.textContent = "existing-right";
  const out = section([...Array.from({ length: 11 }, () => node(box(-12, 32))), right]);
  assert.equal(out.leftOverflows.length, 10);
  assert.deepEqual(out.overflows, [
    { tag: "button", className: "", right: 411, overflowAmount: 21, text: "existing-right" },
  ]);
});

test("intentionally scrolling rails and hidden or collapsed descendants remain excluded", () => {
  const rect = box(-12, 32);
  const out = section([
    node(rect, { rail: true }),
    node(rect, { css: { ...style, visibility: "hidden" } }),
    node(rect, { css: { ...style, opacity: "0" } }),
    node(box(-12, -12)),
  ]);
  assert.deepEqual(out.overflows, []);
  assert.deepEqual(out.leftOverflows, []);
});

test("intentional rail children are excluded, but its own edge is eligible", () => {
  const rect = box(-12, 32);
  const rail = node(box(-12, 405));
  rail.closest = (selector) => (selector.includes("[data-carousel-rail]") ? rail : null);
  const internalCard = node(rect, { rail: true });
  const out = section([rail, internalCard]);
  assert.deepEqual(out.leftOverflows, [{ left: -12, overflowAmount: 12 }]);
  assert.deepEqual(out.overflows, []);
});

test("officer side-preview descendants are excluded, not active cards or arrow controls", () => {
  const rect = box(-12, 32);
  const sidePreview = node(rect);
  const sideChild = node(rect);
  const active = node(box(-7, 37));
  const arrow = node(box(-15, 29));
  const expectedSelector = '#officersRail [data-officer-card][aria-current="false"]';
  sidePreview.closest = (selector) => (selector === expectedSelector ? sidePreview : null);
  sideChild.closest = sidePreview.closest;
  const out = auditSection(
    { secId: "officers", vpWidth: width },
    rootFor([sidePreview, sideChild, active, arrow]),
    getStyle,
  );
  assert.deepEqual(out.leftOverflows, [
    { left: -7, overflowAmount: 7 },
    { left: -15, overflowAmount: 15 },
  ]);
});

for (const [name, bounds, left, right] of [
  ["inside", box(0, width), 0, 0],
  ["left only below section tolerance", box(-1, width - 1), 1, 0],
  ["right only below section tolerance", box(0, width + 1), 0, 1],
  ["both", box(-3, width + 4), 3, 4],
]) {
  test(`footer: ${name}`, () => {
    const result = auditFooter({ vpWidth: width }, rootFor([], bounds));
    assert.equal(result.overflows, left > 0 || right > 0);
    assert.deepEqual([result.overflowLeft, result.overflowRight], [left, right]);
  });
}

test("browser callback serialization needs no Node imports or passed DOM argument", () => {
  const document = rootFor([node(box(-12, 32))], box(-1, width));
  const simulate = (fn) =>
    new Function("document", "window", `return (${fn.toString()});`)(document, {
      getComputedStyle: getStyle,
    });
  assert.equal(simulate(auditSection)(options).leftOverflows[0].overflowAmount, 12);
  assert.equal(simulate(auditFooter)({ vpWidth: width }).overflows, true);
});
