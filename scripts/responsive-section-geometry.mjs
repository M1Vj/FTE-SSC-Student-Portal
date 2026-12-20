export function auditSection(
  { secId, vpWidth },
  root = document,
  computedStyle = (node) => window.getComputedStyle(node),
) {
  const el = root.getElementById(secId);
  if (!el) return { found: false, secId };
  const r = el.getBoundingClientRect();

  // Check horizontal overflow of children
  const overflows = [];
  const leftOverflows = [];
  const descendants = el.querySelectorAll("*");
  for (const child of descendants) {
    const cr = child.getBoundingClientRect();
    if (cr.width === 0 || cr.height === 0) continue;
    const style = computedStyle(child);
    if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0")
      continue;

    // Exclude intentional card motion, not the visible rail's own left edge.
    const scrollRail = child.closest(
      "[data-carousel-rail], .carousel-rail, .project-rail, [data-horizontal-scroll]",
    );
    const sideOfficer =
      secId === "officers" &&
      child.closest('#officersRail [data-officer-card][aria-current="false"]');

    if (
      cr.left < -2 &&
      leftOverflows.length < 10 &&
      (!scrollRail || scrollRail === child) &&
      !sideOfficer
    ) {
      leftOverflows.push({ left: Math.round(cr.left), overflowAmount: Math.round(-cr.left) });
    }
    if (!scrollRail && cr.right > vpWidth + 2) {
      overflows.push({
        tag: child.tagName.toLowerCase(),
        className: (typeof child.className === "string" ? child.className : "").slice(0, 60),
        right: Math.round(cr.right),
        overflowAmount: Math.round(cr.right - vpWidth),
        text: (child.textContent || "").trim().slice(0, 30),
      });
    }
  }

  // Check internal horizontal scrollers
  const hScrollers = [];
  for (const child of descendants) {
    const style = computedStyle(child);
    if (
      (style.overflowX === "auto" || style.overflowX === "scroll") &&
      child.scrollWidth > child.clientWidth + 1
    ) {
      hScrollers.push({
        tag: child.tagName.toLowerCase(),
        className: (typeof child.className === "string" ? child.className : "").slice(0, 60),
        scrollWidth: child.scrollWidth,
        clientWidth: child.clientWidth,
        diff: child.scrollWidth - child.clientWidth,
      });
    }
  }

  // Check touch targets in section
  const interactive = el.querySelectorAll('button, a, input, select, [role="button"], summary');
  const touchFailures = [];
  for (const btn of interactive) {
    const br = btn.getBoundingClientRect();
    if (br.width === 0 || br.height === 0) continue;
    const style = computedStyle(btn);
    if (style.display === "none" || style.visibility === "hidden") continue;
    if (btn.tagName === "A" && style.display === "inline") continue;

    if (br.width < 44 || br.height < 44) {
      touchFailures.push({
        tag: btn.tagName.toLowerCase(),
        className: (typeof btn.className === "string" ? btn.className : "").slice(0, 60),
        text: (btn.textContent || "").trim().slice(0, 30),
        ariaLabel: btn.getAttribute("aria-label"),
        width: Math.round(br.width * 10) / 10,
        height: Math.round(br.height * 10) / 10,
        isSub24: br.width < 24 || br.height < 24,
      });
    }
  }

  return {
    found: true,
    secId,
    bounds: {
      top: Math.round(r.top),
      width: Math.round(r.width),
      height: Math.round(r.height),
    },
    overflows: overflows.slice(0, 10),
    leftOverflows,
    hScrollers,
    touchFailuresCount: touchFailures.length,
    touchFailuresSample: touchFailures.slice(0, 12),
  };
}

export function auditFooter({ vpWidth }, root = document) {
  const footer = root.querySelector("footer, .public-footer");
  if (!footer) return { found: false };
  const r = footer.getBoundingClientRect();
  const interactive = footer.querySelectorAll("a, button");
  const touchFailures = [];
  for (const btn of interactive) {
    const br = btn.getBoundingClientRect();
    if (br.width === 0 || br.height === 0) continue;
    if (br.width < 44 || br.height < 44) {
      touchFailures.push({
        text: (btn.textContent || "").trim().slice(0, 30),
        width: Math.round(br.width),
        height: Math.round(br.height),
      });
    }
  }
  return {
    found: true,
    bounds: { width: Math.round(r.width), height: Math.round(r.height) },
    overflows: r.left < 0 || r.right > vpWidth,
    overflowLeft: Math.max(0, -r.left),
    overflowRight: Math.max(0, r.right - vpWidth),
    touchFailures,
  };
}
