"use client";

import { useEffect, useRef, type ReactNode } from "react";

type Box = Readonly<{ top: number; right: number; bottom: number; left: number }>;

/** The floating button only parks where it could sit on top of a tile. */
export function shouldParkFeedbackButton(tiles: Box, button: Box, viewportHeight: number) {
  const onScreen = tiles.bottom > 0 && tiles.top < viewportHeight;
  const sharesColumn = button.right > tiles.left && button.left < tiles.right;
  return onScreen && sharesColumn;
}

/**
 * The tiles include one for Feedback, so while they are on screen the floating
 * feedback button steps aside instead of covering a tile. The body flag works
 * like the footer's data-footer-in-view.
 */
export function ServiceTileGrid({ count, children }: { count: number; children?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const grid = ref.current;
    if (!grid || typeof IntersectionObserver === "undefined") return;
    const sync = () => {
      const button = document.getElementById("feedback");
      document.body.dataset.serviceTilesInView = String(
        button !== null &&
          shouldParkFeedbackButton(
            grid.getBoundingClientRect(),
            button.getBoundingClientRect(),
            window.innerHeight,
          ),
      );
    };
    sync();
    const intersection = new IntersectionObserver(sync);
    intersection.observe(grid);
    // The button changes width as the header scrolls, and both move on resize.
    const resize = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(sync);
    resize?.observe(grid);
    const button = document.getElementById("feedback");
    if (button) resize?.observe(button);
    return () => {
      intersection.disconnect();
      resize?.disconnect();
      delete document.body.dataset.serviceTilesInView;
    };
  }, []);

  return (
    <div className="service-tiles" data-count={count} ref={ref}>
      {children}
    </div>
  );
}
