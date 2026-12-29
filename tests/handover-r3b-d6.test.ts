import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import {
  createProjectCarouselMotion,
  projectDragClickSuppressed,
} from "../src/components/public/project-carousel-motion";

const read = (path: string) => readFileSync(path, "utf8");

describe("project access after a drag", () => {
  it("blocks only a pointer release within its suppression window", () => {
    expect(projectDragClickSuppressed(0, 100, 250)).toBe(false);
    expect(projectDragClickSuppressed(1, 100, 250)).toBe(true);
    expect(projectDragClickSuppressed(1, 250, 250)).toBe(false);
    expect(projectDragClickSuppressed(1, 101, 0)).toBe(false);
    const source = read("src/components/public/reference-projects-carousel.tsx");
    expect(source).toMatch(/onPointerDown=\{\(event\) => \{[\s\S]*?suppressClickRef\.current = 0/);
    expect(source).toMatch(
      /projectDragClickSuppressed\(event\.detail, performance\.now\(\), suppressClickRef\.current\)[\s\S]*?suppressClickRef\.current = 0;\s*event\.preventDefault\(\)/,
    );
  });

  it("keeps non-featured project summaries available at narrow widths", () => {
    const source = read("src/components/public/all-projects.tsx");
    const css = read("styles/reference-projects-carousel.css");
    expect(source).toContain('<p className="all-projects-summary">{project.summary}</p>');
    expect(css).not.toMatch(
      /\.all-projects-card:not\(\[data-featured="true"\]\)\s+p\s*\{[^}]*display:\s*none/,
    );
    expect(css).toMatch(
      /\.all-projects-card \.all-projects-summary\s*\{\s*overflow-wrap: anywhere/,
    );
  });
});

const jsdomModule = process.env.FTE_JSDOM_MODULE;

it.skipIf(!jsdomModule)("settles a move without WAAPI and preserves focus ownership", async () => {
  const { JSDOM } = await import(/* @vite-ignore */ jsdomModule!);
  const win = new JSDOM(
    "<button id='outside'>Outside</button><div id='rail'><div id='track'></div></div>",
    { pretendToBeVisual: true },
  ).window;
  const rail = win.document.getElementById("rail") as HTMLElement;
  const track = win.document.getElementById("track") as HTMLElement;
  for (let i = 0; i < 6; i++) {
    const card = win.document.createElement("article") as HTMLElement;
    card.dataset.projectIndex = String(i % 2);
    card.style.width = "100px";
    card.getBoundingClientRect = () => ({ width: 100, height: 50 }) as DOMRect;
    card.innerHTML = '<button class="project-card-disclosure">Details</button>';
    track.append(card);
  }
  Object.defineProperty(win.document, "fonts", { value: new win.EventTarget() });
  Object.defineProperty(rail, "clientWidth", { value: 300 });
  vi.stubGlobal("window", win);
  vi.stubGlobal("document", win.document);
  vi.stubGlobal("HTMLElement", win.HTMLElement);
  vi.stubGlobal("CustomEvent", win.CustomEvent);
  vi.stubGlobal("getComputedStyle", win.getComputedStyle.bind(win));
  vi.stubGlobal("requestAnimationFrame", win.requestAnimationFrame.bind(win));
  vi.stubGlobal("cancelAnimationFrame", win.cancelAnimationFrame.bind(win));
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.stubGlobal("matchMedia", () => Object.assign(new win.EventTarget(), { matches: false }));
  vi.stubGlobal("DOMMatrixReadOnly", undefined);
  let engine: ReturnType<typeof createProjectCarouselMotion> | undefined;
  try {
    engine = createProjectCarouselMotion(rail, track, 2, 0, () => {});
    const active = () => track.querySelector('[data-active="true"] button') as HTMLElement;
    active().focus();
    engine.move(1);
    expect(engine.step()).toBe(1);
    expect(active().closest("article")?.dataset.projectIndex).toBe("1");
    expect(rail.dataset.moving).toBe("false");
    expect(document.activeElement).toBe(active());
    const outside = document.getElementById("outside")!;
    outside.focus();
    engine.move(1);
    expect(engine.step()).toBe(2);
    expect(active().closest("article")?.dataset.projectIndex).toBe("0");
    expect(document.activeElement).toBe(outside);
  } finally {
    engine?.dispose();
    vi.unstubAllGlobals();
    win.close();
  }
});
