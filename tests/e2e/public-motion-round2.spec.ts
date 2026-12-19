import { test, expect } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";

const out = "tmp/admin-loop/shots-PUBM/round2";

/** Resolves once the scroll offset has stopped changing for two frames. */
async function settleScroll(page: import("@playwright/test").Page) {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        let last = Number.NaN;
        let stable = 0;
        const tick = () => {
          if (window.scrollY === last) stable += 1;
          else {
            stable = 0;
            last = window.scrollY;
          }
          if (stable >= 2) resolve();
          else requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }),
  );
}
test("R2 carousel frames preserve direction and the visible set across every wrap", async ({
  page,
}) => {
  test.setTimeout(240_000);
  await page.goto("/", { waitUntil: "networkidle" });
  await page.evaluate(() => document.fonts.ready);
  await page.locator("#projectRail").scrollIntoViewIfNeeded();
  const result = await page.evaluate(async () => {
    const rail = document.querySelector<HTMLElement>("#projectRail")!;
    const track = rail.querySelector<HTMLElement>(".project-showcase-track")!;
    const count = track.querySelectorAll("article:not([aria-hidden])").length;
    const frames: {
      time: number;
      x: number;
      widths: { title: string; w: number }[];
      set: { title: string; x: number; w: number }[];
    }[] = [];
    let sampling = true;
    function sample() {
      const bounds = rail.getBoundingClientRect();
      const cards = Array.from(track.querySelectorAll("article:not([aria-hidden])"));
      frames.push({
        time: performance.now(),
        x: new DOMMatrixReadOnly(getComputedStyle(track).transform).m41,
        widths: cards.map((c) => ({
          title: c.querySelector("h3")?.textContent ?? "",
          w: c.getBoundingClientRect().width,
        })),
        set: cards
          .map((c) => {
            const r = c.getBoundingClientRect();
            return { title: c.querySelector("h3")!.textContent!, x: r.x, w: r.width };
          })
          .filter((c) => c.x < bounds.right - 1 && c.x + c.w > bounds.left + 1),
      });
      if (sampling) requestAnimationFrame(sample);
    }
    sample();
    const paint = () => new Promise(requestAnimationFrame);
    const settle = async () => {
      const start = performance.now();
      let stable = 0;
      do {
        await paint();
        if (performance.now() - start > 12_000) throw new Error("carousel did not settle");
        stable =
          rail.dataset.moving !== "true" &&
          track.getAnimations({ subtree: true }).every((a) => a.playState !== "running")
            ? stable + 1
            : 0;
      } while (stable < 3);
    };
    const segments: { direction: number; frames: typeof frames }[] = [];
    for (const direction of [1, -1]) {
      const start = frames.length;
      const button = document.querySelector<HTMLButtonElement>(
        direction === 1 ? "#nextBtn" : "#prevBtn",
      )!;
      for (let i = 0; i < count * 3 + 2; i++) {
        button.click();
        await settle();
      }
      // A second request arrives during the first transition, within 100ms.
      button.click();
      await paint();
      button.click();
      await settle();
      rail.dispatchEvent(
        new WheelEvent("wheel", { deltaX: direction * 120, bubbles: true, cancelable: true }),
      );
      await settle();
      rail.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: direction === 1 ? "ArrowRight" : "ArrowLeft",
          bubbles: true,
        }),
      );
      await settle();
      const r = rail.getBoundingClientRect();
      const x = r.left + r.width / 2;
      rail.dispatchEvent(
        new PointerEvent("pointerdown", {
          pointerId: 41,
          button: 0,
          clientX: x,
          clientY: r.top + 100,
          bubbles: true,
        }),
      );
      // Separate moves across frames so event timestamps produce swipe velocity.
      // A same-tick drag can have zero velocity and correctly snap back.
      for (let moved = 40; moved <= 120; moved += 40) {
        await paint();
        rail.dispatchEvent(
          new PointerEvent("pointermove", {
            pointerId: 41,
            clientX: x - direction * moved,
            clientY: r.top + 100,
            bubbles: true,
            cancelable: true,
          }),
        );
      }
      rail.dispatchEvent(
        new PointerEvent("pointerup", {
          pointerId: 41,
          clientX: x - direction * 120,
          clientY: r.top + 100,
          bubbles: true,
        }),
      );
      await settle();
      segments.push({ direction, frames: frames.slice(start) });
    }
    sampling = false;
    return { count, segments };
  });
  mkdirSync(out, { recursive: true });
  writeFileSync(`${out}/carousel-${test.info().project.name}.json`, JSON.stringify(result));
  let rebases = 0;
  const defects: unknown[] = [];
  for (const segment of result.segments) {
    for (let i = 1; i < segment.frames.length; i++) {
      const before = segment.frames[i - 1],
        after = segment.frames[i];
      const dx = after.x - before.x;
      const elapsed = after.time - before.time;
      // Round-3 review: this guard used to require `elapsed >= 50`, which is
      // exactly when a snap or an instant width swap is most likely. The frame
      // budget is checked instead, so the guard cannot switch itself off.
      if (elapsed < 400) {
        // Cards are paired by TITLE and only while they are VISIBLE in both
        // frames. Two re-indexing effects make an all-children comparison
        // meaningless here: a re-base shifts every child's index by one (the
        // engine keeps a spare copy at each end), and the desktop deck gives
        // each copy's first card the wide slot, so a hidden copy's width can
        // change with nothing on screen changing. Pairing the visible set by
        // title keeps the real guard - a card that is on screen in both frames
        // must not resize by a large fraction of the deck in one paint - and
        // drops the off-screen false positive.
        const beforeByTitle = new Map(before.set.map((card) => [card.title, card] as const));
        for (const card of after.set) {
          const prior = beforeByTitle.get(card.title);
          if (!prior) continue;
          const jump = Math.abs(card.w - prior.w);
          if (jump > Math.max(...after.set.map((c) => c.w)) * 0.35 && defects.length < 20)
            defects.push({
              kind: "width discontinuity",
              direction: segment.direction,
              frame: i,
              card: card.title,
              jump,
            });
        }
      }
      if (dx * segment.direction > 1) {
        // A wrap is allowed only if it is visually identical, not a backwards
        // step. Cards are matched by TITLE so the re-indexing a re-base causes
        // cannot hide a real swap, and the title lists must be equal sets.
        if (after.set.length !== before.set.length)
          defects.push({ kind: "wrap visible count", frame: i });
        const afterByTitle = new Map(after.set.map((card) => [card.title, card] as const));
        before.set.forEach((card) => {
          const next = afterByTitle.get(card.title);
          if (!next || Math.abs(next.x - card.x) > 1 || Math.abs(next.w - card.w) > 1)
            defects.push({
              kind: "backward step or unequal rebase",
              direction: segment.direction,
              frame: i,
              before: card,
              after: next ?? null,
            });
        });
        rebases++;
      }
    }
  }
  expect(defects).toEqual([]);
  expect(rebases).toBeGreaterThanOrEqual(6);
  // Round-3 review: an empty sample would pass every defect check. Require a
  // real frame budget so the monotonicity and rebase guards always bite.
  const evaluatedFrames = result.segments.reduce(
    (total, segment) => total + Math.max(0, segment.frames.length - 1),
    0,
  );
  expect(evaluatedFrames, "evaluated transition frames").toBeGreaterThanOrEqual(60);
});

// Round-7 review: the geometry oracle lived in the unit suite and launched a
// browser there. It belongs here, where a browser is expected, so the assertion
// is independent of projectDeckGeometry and measures the rendered deck.
test("R2 rendered deck fills its own rail with one expanded card and three copies", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.goto("/", { waitUntil: "networkidle" });
  await page.evaluate(() => document.fonts.ready);
  await page.locator("#projectRail").scrollIntoViewIfNeeded();
  const measured = await page.evaluate(() => {
    const rail = document.querySelector<HTMLElement>("#projectRail");
    const track = rail?.querySelector<HTMLElement>(".project-showcase-track");
    if (!rail || !track) return null;
    const shells = Array.from(track.querySelectorAll("article"));
    const cards = shells.map((child) => child.getBoundingClientRect().width);
    const edges = shells.map((child) => child.getBoundingClientRect().x);
    return {
      railWidth: rail.getBoundingClientRect().width,
      clientWidth: rail.clientWidth,
      cards,
      edges,
      scrollWidth: rail.scrollWidth,
    };
  });
  expect(measured).not.toBeNull();
  const data = measured!;
  const widest = Math.max(...data.cards);
  // The rail is the live box; the deck fills it rather than a fixed canvas.
  expect(data.railWidth).toBeCloseTo(data.clientWidth, 0);
  expect(data.cards.length % 3).toBe(0);
  expect(widest).toBeGreaterThan(data.railWidth * 0.25);
  expect(data.scrollWidth).toBeGreaterThanOrEqual(data.railWidth);
  expect(data.cards.slice(0, 3).every((width) => width > 0)).toBe(true);
  // One deck period measured from the DOM: the distance between two cards that
  // share a title is one collapsed pitch plus the gap, never the expanded card.
  const titles = await page.evaluate(() =>
    Array.from(document.querySelectorAll("#projectRail .project-showcase-track article")).map(
      (child) => child.querySelector("h3")?.textContent ?? "",
    ),
  );
  const first = titles.indexOf(titles[0]);
  const sameTitleNext = titles.indexOf(titles[0], first + 1);
  expect(sameTitleNext).toBeGreaterThan(first);
  // The measured period must equal one copy of the deck: the sum of that copy's
  // widths plus one gap per card. This is an oracle computed only from measured
  // boxes, never from the geometry helper, so a change in the engine's period
  // arithmetic fails here.
  const period = data.edges[sameTitleNext] - data.edges[first];
  const perCopy = data.cards.length / 3;
  let copyWidth = 0;
  const gaps: number[] = [];
  for (let i = 0; i < perCopy; i += 1) {
    copyWidth += data.cards[i];
    const next = i + 1 < data.cards.length ? data.edges[i + 1] - data.edges[i] : 0;
    gaps.push(next - data.cards[i]);
  }
  const gap = Math.max(...gaps);
  expect(Math.abs(period - (copyWidth + gap * perCopy))).toBeLessThanOrEqual(1);
  // One period spans the whole copy, so it is many card widths wide.
  expect(period).toBeGreaterThan(Math.min(...data.cards) * perCopy);
  expect(period).toBeGreaterThan(widest);
});

test("R2 spending mobile baseline and common sheet bounds", async ({ page }) => {
  mkdirSync(out, { recursive: true });
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    for (const theme of ["light", "dark"]) {
      await page.addInitScript((t) => localStorage.setItem("fte-ssc-theme", t), theme);
      await page.goto("/", { waitUntil: "networkidle" });
      await page.locator(".funds-view-all").evaluate((b: HTMLButtonElement) => b.click());
      await expect(page.locator(".funds-explorer-dialog")).toHaveAttribute(
        "data-morph-phase",
        "open",
      );
      await page.screenshot({
        path: `${out}/spending-${width}-${theme}-${process.env.PUBM_R2_STAGE ?? "after"}.png`,
      });
      const layout = await page.locator(".funds-explorer-dialog").evaluate((d) => {
        const r = d.getBoundingClientRect();
        const close = d.querySelector(".funds-explorer-close")!.getBoundingClientRect();
        return {
          x: r.x,
          bottom: r.bottom,
          width: r.width,
          height: r.height,
          viewport: innerHeight,
          close: close.width,
          scrollWidth: d.scrollWidth,
          clientWidth: d.clientWidth,
        };
      });
      expect(layout.x).toBe(0);
      expect(layout.width).toBe(width);
      expect(layout.bottom).toBeCloseTo(layout.viewport, 0);
      expect(layout.height).toBeLessThanOrEqual(layout.viewport * 0.92 + 1);
      expect(layout.scrollWidth).toBeLessThanOrEqual(layout.clientWidth + 1);
      expect(layout.close).toBeGreaterThanOrEqual(44);
    }
  }
});

test("R2 empty deck reaches the caller as an empty state, not a phantom card", async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto("/", { waitUntil: "networkidle" });
  await page.evaluate(() => document.fonts.ready);
  await expect(page.locator("header.public-site-header")).toHaveAttribute(
    "data-public-shell-ready",
    "true",
  );
  await page.locator("#searchInput").fill("zz-pubm-no-such-project");
  const empty = page.locator("#emptyState");
  await expect(empty).toBeVisible();
  await expect(empty).toContainText("No matching projects.");
  // No phantom card and no geometry: the rail is unmounted, the live region
  // reports the search miss, and the next press has nothing to move.
  const state = await page.evaluate(() => ({
    cards: document.querySelectorAll("#projectRail .project-showcase-card").length,
    rail: Boolean(document.querySelector("#projectRail")),
    status: document.querySelector("[data-project-status]")?.textContent?.trim() ?? "",
  }));
  expect(state.cards).toBe(0);
  expect(state.rail).toBe(false);
  expect(state.status).toBe("No matching projects.");
  // The empty state can move while its section finishes scrolling.
  const rail = page.locator("#projectRail");
  await page.locator("#resetSearch").evaluate((node) => {
    node.scrollIntoView({ behavior: "instant", block: "center" });
  });
  await settleScroll(page);
  await page.locator(".project-showcase-heading").evaluate(async (node) => {
    await Promise.all(
      node
        .getAnimations()
        .filter((animation) => animation.playState === "running")
        .map((animation) => animation.finished),
    );
  });
  await page.locator("#resetSearch").click();
  await expect(rail).toBeVisible();
  await expect(page.locator("#projectRail .project-showcase-card").first()).toBeVisible();
});
