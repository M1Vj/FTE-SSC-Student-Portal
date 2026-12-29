export const PROJECT_STEP_DURATION_MS = 1000;
export const PROJECT_MOBILE_STEP_DURATION_MS = 480;
export const PROJECT_STEP_EASE = "cubic-bezier(0.19, 1, 0.22, 1)";
/** @deprecated Retained for consumers of the old timing API. Reduced motion snaps. */
export const PROJECT_REDUCED_DURATION_MS = 180;

export function projectCardCrossesViewport(
  start: number,
  startWidth: number,
  end: number,
  endWidth: number,
  viewport: number,
) {
  return (
    Math.max(start + startWidth, end + endWidth) >= -32 && Math.min(start, end) <= viewport + 32
  );
}

export function projectDeckGeometry(
  count: number,
  selected: number,
  collapsed: number,
  expanded: number,
  gap: number,
) {
  // A deck with no cards (an empty filter result) has no period and no valid
  // slot arithmetic, so it renders an empty deck instead of NaN geometry.
  if (!Number.isFinite(count) || count < 1) return { widths: [], offsets: [], period: 0 };
  // A card width or gap that is not a finite, non-negative number would poison
  // every offset downstream, so it is measured as zero instead of propagated.
  const safeWidth = (value: number) => (Number.isFinite(value) && value > 0 ? value : 0);
  const safeGap = (value: number) => (Number.isFinite(value) && value > 0 ? value : 0);
  selected = ((selected % count) + count) % count;
  const widths = Array.from({ length: count * 3 }, (_, i) =>
    i % count === selected ? safeWidth(expanded) : safeWidth(collapsed),
  );
  let left = 0;
  const offsets = widths.map((width) => {
    const x = left;
    left += width + safeGap(gap);
    return x;
  });
  return {
    widths,
    offsets,
    period:
      count * (safeWidth(collapsed) + safeGap(gap)) + safeWidth(expanded) - safeWidth(collapsed),
  };
}
const modulo = (index: number, count: number) => ((index % count) + count) % count;
const nearest = (from: number, to: number, count: number) => {
  const distance = modulo(to - from, count);
  return distance > count / 2 ? distance - count : distance;
};

export function projectSwipeStep(delta: number, velocity: number, stride: number) {
  if (Math.abs(velocity) > 0.5) return -Math.sign(velocity);
  return Math.round(-(delta + velocity * 120) / Math.max(1, stride));
}

// Native keyboard and assistive activation may produce clicks with detail 0.
export function projectDragClickSuppressed(detail: number, now: number, until: number) {
  return detail > 0 && now < until;
}

type Card = {
  index: number;
  node: HTMLElement;
  toggle: HTMLButtonElement | null;
  layer: HTMLElement | null;
  detail: HTMLElement | null;
  link: HTMLAnchorElement | null;
  summary: HTMLElement | null;
  lastTransform: string;
  lastWidth: string;
  lastFar: boolean;
};
type Geometry = ReturnType<typeof projectDeckGeometry>;
type Segment = {
  animation: Animation;
  cards: Animation[];
  cardIndices: Set<number>;
};

/** Mount/resize measures the resting deck; inputs snapshot drawn geometry before writes.
 * The card tree stays mounted; React owns content and the engine owns motion,
 * selection attributes and the single accessible instance of each project. */
export function createProjectCarouselMotion(
  rail: HTMLElement,
  track: HTMLElement,
  count: number,
  initial: number,
  announce: (step: number) => void,
) {
  const cards: Card[] = Array.from(track.children)
    .filter((node) => !(node as HTMLElement).dataset.projectSizer)
    .map((node) => ({
      index: Number((node as HTMLElement).dataset.projectIndex),
      node: node as HTMLElement,
      toggle: node.querySelector(".project-card-disclosure"),
      layer: node.querySelector(".card-title-layer"),
      detail: node.querySelector(".card-details"),
      link: node.querySelector(".project-card-title-link"),
      summary: node.querySelector(".card-summary"),
      lastTransform: "",
      lastWidth: "",
      lastFar: false,
    }));
  // An empty track has nothing to measure: `measure` would dereference the
  // first card. The engine stays idle until the caller renders cards again.
  if (cards.length === 0) {
    return {
      move: () => false,
      step: () => 0,
      details: (() => undefined) as (open?: boolean) => void,
      drag: (() => undefined) as (delta: number) => void,
      release: (() => undefined) as (delta: number, velocity: number, cancelled?: boolean) => void,
      measure: () => undefined,
      dispose: () => undefined,
    };
  }
  // An empty or non-finite deck must not divide by its length or build NaN
  // geometry. One synthetic slot keeps every invariant (period, offsets,
  // re-bases, modulo) well defined while the caller renders its own empty
  // state, so the engine keeps a single return shape.
  count = Number.isFinite(count) && count >= 1 ? Math.floor(count) : 1;
  const instancesByIndex = Array.from({ length: count }, () => [] as number[]);
  cards.forEach(({ index }, i) => instancesByIndex[index]?.push(i));
  let step = initial,
    wanted = initial,
    slot = count + modulo(initial, count);
  let collapsed = 0,
    expanded = 0,
    gap = 0,
    geometry: Geometry;
  let segment: Segment | null = null,
    width = 0,
    dragX: number | null = null;
  let detailsOpen = false;
  let restingLayers = new Map<string, number>();
  const pinned = new Set<HTMLElement>();
  let announcementFrame = 0;
  let announcementTimer = 0;
  const notify = () => {
    cancelAnimationFrame(announcementFrame);
    clearTimeout(announcementTimer);
    announcementFrame = requestAnimationFrame(() => {
      announcementTimer = window.setTimeout(() => announce(wanted), 0);
    });
  };
  let offsets: number[] = [];
  let cardSlots = cards.map((_, i) => i);
  let dragSnapshot: { x: number; geometry: Geometry; offsets: number[] } | null = null;
  let dragRAF = 0;
  let pendingDragDelta = 0;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const canAnimate = () =>
    !reduced.matches &&
    typeof track.animate === "function" &&
    cards.every(({ node }) => typeof node.animate === "function") &&
    typeof DOMMatrixReadOnly === "function";
  const translateTrack = (x: number) => `translate3d(${x}px,0,0)`;
  const isUniformCardWidth = () => collapsed === expanded || Math.abs(collapsed - expanded) < 0.5;
  const offsetAt = (slot: number) =>
    geometry.offsets[modulo(slot, count)] + Math.floor(slot / count) * geometry.period;
  const setCardGeometry = (card: Card, offset: number, cardWidth: number) => {
    const nextTransform = `translateX(${offset}px)`;
    if (card.lastTransform !== nextTransform) {
      card.lastTransform = nextTransform;
      card.node.style.transform = nextTransform;
    }
    const nextWidth = `${cardWidth}px`;
    if (card.lastWidth !== nextWidth) {
      card.lastWidth = nextWidth;
      card.node.style.width = nextWidth;
    }
  };
  const setCardFar = (card: Card, far: boolean) => {
    if (card.lastFar === far) return;
    card.lastFar = far;
    if (far) card.node.dataset.far = "true";
    else delete card.node.dataset.far;
  };
  const busy = (value: boolean) => {
    if (rail.dataset.moving === String(value)) return;
    rail.dataset.moving = String(value);
    window.dispatchEvent(new CustomEvent("fte-ssc:carousel-motion", { detail: { moving: value } }));
  };
  const syncDisclosure = () =>
    cards.forEach(({ node, toggle, detail, summary }) => {
      const active = node.dataset.active === "true";
      const open = active && detailsOpen && !node.inert;
      if (node.classList.contains("details-open") !== open)
        node.classList.toggle("details-open", open);
      if (node.dataset.detailsOpen !== String(open)) node.dataset.detailsOpen = String(open);
      if (toggle && toggle.getAttribute("aria-expanded") !== String(open))
        toggle.setAttribute("aria-expanded", String(open));
      for (const content of [detail, summary]) {
        if (!content) continue;
        if (content.getAttribute("aria-hidden") !== String(!open))
          content.setAttribute("aria-hidden", String(!open));
        if (content.inert === open) content.inert = !open;
      }
    });
  const select = () => {
    const selected = modulo(step, count);
    const focusedElement =
      document.activeElement instanceof HTMLElement && track.contains(document.activeElement)
        ? document.activeElement
        : null;
    const focused = focusedElement?.closest<HTMLElement>("[data-project-index]");
    cards.forEach(({ node, toggle, link, index }, i) => {
      const active = cardSlots[i] === slot;
      const duplicate = cardSlots[i] !== slot + nearest(selected, index, count);
      if (node.classList.contains("is-active") !== (index === selected))
        node.classList.toggle("is-active", index === selected);
      if (node.dataset.expanded !== String(index === selected))
        node.dataset.expanded = String(index === selected);
      if (node.dataset.active !== String(active)) node.dataset.active = String(active);
      if (node.inert !== duplicate) node.inert = duplicate;
      const tabIndex = active && !duplicate ? 0 : -1;
      if (toggle && toggle.tabIndex !== tabIndex) toggle.tabIndex = tabIndex;
      if (duplicate && !node.hasAttribute("aria-hidden")) node.setAttribute("aria-hidden", "true");
      else if (!duplicate && node.hasAttribute("aria-hidden")) node.removeAttribute("aria-hidden");
      if (active && !node.hasAttribute("aria-current")) node.setAttribute("aria-current", "true");
      else if (!active && node.hasAttribute("aria-current")) node.removeAttribute("aria-current");
      if (link && link.tabIndex !== tabIndex) link.tabIndex = tabIndex;
    });
    syncDisclosure();
    if (
      focused &&
      focused.dataset.active !== "true" &&
      (document.activeElement === focusedElement || document.activeElement === document.body)
    ) {
      const selectedCard = cards.find(({ node }) => node.dataset.active === "true");
      const target =
        focusedElement?.matches(".project-card-title-link") && selectedCard?.link
          ? selectedCard.link
          : selectedCard?.toggle;
      target?.focus({ preventScroll: true });
    }
  };
  const place = () => {
    offsets = cardSlots.map(offsetAt);
    const trackX = -offsetAt(slot);
    cards.forEach((card, i) => {
      setCardGeometry(card, offsets[i], geometry.widths[i]);
      const far =
        Math.abs(cardSlots[i] - slot) > 2 &&
        !projectCardCrossesViewport(
          offsets[i] + trackX,
          geometry.widths[i],
          offsets[i] + trackX,
          geometry.widths[i],
          width,
        );
      setCardFar(card, far);
    });
  };
  const layerRole = (node: HTMLElement, expandedTarget: boolean, kind: "layer" | "detail") =>
    `${kind}:${expandedTarget}:${node.dataset.active === "true"}`;
  const unpin = () =>
    pinned.forEach((layer) => {
      layer.style.removeProperty("width");
      pinned.delete(layer);
    });
  const cancel = () => {
    const current = segment;
    segment = null;
    current?.animation.cancel();
    current?.cards.forEach((a) => a.cancel());
    unpin();
  };
  const finish = () => {
    track.style.transform = translateTrack(-offsetAt(slot));
    cancel();
    slot = count + modulo(step, count);
    cardSlots = cards.map((_, i) => i);
    select();
    place();
    track.style.transform = translateTrack(-geometry.offsets[slot]);
    busy(false);
  };
  const snapshot = () => {
    if (segment === null) {
      return {
        x: -offsetAt(slot),
        geometry: {
          widths: geometry.widths.slice(),
          offsets: geometry.offsets,
          period: geometry.period,
        },
        offsets: offsets.slice(),
      };
    }
    const x = new DOMMatrixReadOnly(getComputedStyle(track).transform).m41;
    if (isUniformCardWidth()) {
      return {
        x,
        geometry: {
          widths: geometry.widths.slice(),
          offsets: geometry.offsets,
          period: geometry.period,
        },
        offsets: offsets.slice(),
      };
    }
    const animatedIndices = segment.cardIndices;
    const widths = geometry.widths.slice();
    const drawnOffsets = offsets.slice();
    for (const index of animatedIndices) {
      const card = cards[index];
      if (!card) continue;
      const style = getComputedStyle(card.node);
      widths[index] = parseFloat(style.width);
      drawnOffsets[index] = new DOMMatrixReadOnly(style.transform).m41;
    }
    return {
      x,
      geometry: {
        widths,
        offsets: geometry.offsets,
        period: geometry.period,
      },
      offsets: drawnOffsets,
    };
  };
  const retarget = () => {
    // Selection still changes when WAAPI is unavailable, but the capability
    // check must happen before snapshotting animated geometry or starting a
    // segment. This keeps reduced-motion and older browsers deterministic.
    if (!canAnimate()) {
      dragX = null;
      dragSnapshot = null;
      rail.scrollLeft = 0;
      step = wanted;
      geometry = projectDeckGeometry(count, modulo(step, count), collapsed, expanded, gap);
      detailsOpen = false;
      finish();
      notify();
      return;
    }
    const drawn = dragSnapshot ?? snapshot();
    const fromX = dragX ?? drawn.x;
    const from = drawn.geometry;
    const fromOffsets = drawn.offsets;
    dragX = null;
    dragSnapshot = null;
    if (rail.scrollLeft !== 0) rail.scrollLeft = 0;
    cancel();
    slot += wanted - step;
    step = wanted;
    for (let index = 0; index < count; index++) {
      const instances = instancesByIndex[index];
      const candidates = [-1, 0, 1].map(
        (copy) => (Math.floor(slot / count) + copy) * count + index,
      );
      const visible = instances.filter(
        (i) => fromOffsets[i] + fromX < width + 32 && fromOffsets[i] + fromX + from.widths[i] > -32,
      );
      const used = new Set(visible.map((i) => cardSlots[i]));
      for (const i of instances.filter((i) => !visible.includes(i))) {
        const next = candidates
          .filter((s) => !used.has(s))
          .sort((a, b) => Math.abs(a - slot) - Math.abs(b - slot))[0];
        if (next === undefined) continue;
        fromOffsets[i] += Math.floor((next - cardSlots[i]) / count) * geometry.period;
        cardSlots[i] = next;
        used.add(next);
      }
    }
    geometry = projectDeckGeometry(count, modulo(step, count), collapsed, expanded, gap);
    detailsOpen = false;
    select();
    const toOffsets = cardSlots.map(offsetAt);
    offsets = toOffsets;
    const toX = -offsetAt(slot);
    if (Math.abs(toX - fromX) < 0.001) {
      track.style.transform = translateTrack(toX);
      place();
      notify();
      finish();
      return;
    }
    const duration = isUniformCardWidth()
      ? PROJECT_MOBILE_STEP_DURATION_MS
      : PROJECT_STEP_DURATION_MS;
    const easing = PROJECT_STEP_EASE;
    busy(true);
    const timelineTime = document.timeline?.currentTime;
    const timelineStart = (typeof timelineTime === "number" ? timelineTime : performance.now()) - 1;
    const animation = track.animate(
      [{ transform: translateTrack(fromX) }, { transform: translateTrack(toX) }],
      { duration, easing, fill: "both" },
    );
    animation.startTime = timelineStart;
    const transforms: Animation[] = [];
    const animatedIndices = new Set<number>();
    cards.forEach((card, i) => {
      const { node, layer, detail } = card;
      const start = fromOffsets[i] + fromX,
        end = toOffsets[i] + toX;
      const targetTransform = toOffsets[i];
      setCardGeometry(card, targetTransform, geometry.widths[i]);
      const crosses = projectCardCrossesViewport(
        start,
        from.widths[i],
        end,
        geometry.widths[i],
        width,
      );
      setCardFar(card, Math.abs(cardSlots[i] - slot) > 2 && !crosses);
      // Cached swept bounds exclude copies that cannot enter the viewport.
      // They take their final resting geometry without allocating animations.
      if (!crosses) return;
      const dx = fromOffsets[i];
      const morphs = Math.abs(from.widths[i] - geometry.widths[i]) > 0.001;
      if (Math.abs(dx - targetTransform) < 0.001 && !morphs) return;
      if (morphs)
        for (const [element, kind] of [
          [layer, "layer"],
          [detail, "detail"],
        ] as const) {
          const pin =
            element && restingLayers.get(layerRole(node, i % count === modulo(step, count), kind));
          if (!element || pin === undefined) continue;
          if (element.style.width !== `${pin}px`) element.style.width = `${pin}px`;
          pinned.add(element);
        }
      const a = node.animate(
        [
          { transform: `translateX(${dx}px)`, ...(morphs ? { width: `${from.widths[i]}px` } : {}) },
          {
            transform: `translateX(${targetTransform}px)`,
            ...(morphs ? { width: `${geometry.widths[i]}px` } : {}),
          },
        ],
        { duration, easing, fill: "both" },
      );
      a.startTime = timelineStart;
      transforms.push(a);
      animatedIndices.add(i);
    });
    const current: Segment = {
      animation,
      cards: transforms,
      cardIndices: animatedIndices,
    };
    segment = current;
    void animation.finished
      .then(() => {
        if (segment === current) finish();
      })
      .catch(() => {
        // A cancelled current segment still needs a resting layout; obsolete segments do not.
        if (segment === current) finish();
      });
    notify();
  };
  const measure = (force = false) => {
    const nextWidth = rail.clientWidth;
    if (!force && nextWidth === width) {
      if (segment) finish();
      else unpin();
      return;
    }
    width = nextWidth;
    if (dragRAF) {
      cancelAnimationFrame(dragRAF);
      dragRAF = 0;
    }
    cancel();
    dragX = null;
    dragSnapshot = null;
    slot = count + modulo(wanted, count);
    cardSlots = cards.map((_, i) => i);
    step = wanted;
    select();
    track.removeAttribute("data-motion-ready");
    track.style.removeProperty("width");
    cards.forEach((card) => {
      card.node.style.removeProperty("transform");
      card.node.style.removeProperty("width");
      delete card.node.dataset.far;
      card.lastTransform = "";
      card.lastWidth = "";
      card.lastFar = false;
    });
    rail.style.removeProperty("height");
    track.style.removeProperty("--project-card-height");
    const uniqueCards = cards.slice(0, count);
    const firstCardWidth = uniqueCards[0]?.node.getBoundingClientRect().width ?? 0;
    const collapsedWidth =
      uniqueCards.find(({ node }) => node.dataset.expanded !== "true")?.node.getBoundingClientRect()
        .width ?? firstCardWidth;
    // An expanded card can be missing while the deck settles; fall back to the
    // widest measured card instead of dereferencing undefined.
    const expandedWidth =
      uniqueCards.find(({ node }) => node.dataset.expanded === "true")?.node.getBoundingClientRect()
        .width ?? Math.max(...uniqueCards.map(({ node }) => node.getBoundingClientRect().width), 0);
    collapsed = collapsedWidth;
    expanded = expandedWidth;
    gap = parseFloat(getComputedStyle(track).columnGap) || 0;
    geometry = projectDeckGeometry(count, modulo(step, count), collapsed, expanded, gap);
    // Capture the approved natural resting height once per size/font change
    // across only the first `count` unique cards (3x fewer layout reads).
    // Every slot shares it; active content cannot resize the mobile grid.
    const cardHeight = Math.max(
      ...uniqueCards.map(({ node }) => node.getBoundingClientRect().height),
    );
    restingLayers = new Map();
    cards.forEach(({ node, layer, detail }) => {
      const expandedCard = node.dataset.expanded === "true";
      for (const [element, kind] of [
        [layer, "layer"],
        [detail, "detail"],
      ] as const) {
        const role = layerRole(node, expandedCard, kind);
        if (element && !restingLayers.has(role))
          restingLayers.set(role, element.getBoundingClientRect().width);
      }
    });
    track.style.setProperty("--project-card-height", `${cardHeight}px`);
    // P21: preserve the already-rendered resting block, including padding.
    rail.style.height = `${rail.getBoundingClientRect().height}px`;
    track.style.width = `${geometry.period * 3 - gap}px`;
    track.dataset.motionReady = "true";
    place();
    track.style.transform = translateTrack(-geometry.offsets[slot]);
    rail.scrollLeft = 0;
    busy(false);
  };
  measure(true);
  const observer = new ResizeObserver(() => measure());
  observer.observe(rail);
  const fonts = () => measure(true);
  document.fonts.addEventListener("loadingdone", fonts);
  const motionPreference = () => {
    if (!reduced.matches) return;
    if (dragRAF) cancelAnimationFrame(dragRAF);
    dragRAF = 0;
    if (segment || dragX !== null) finish();
    dragX = null;
    dragSnapshot = null;
  };
  reduced.addEventListener("change", motionPreference);
  const flushDrag = () => {
    dragRAF = 0;
    if (dragX === null || reduced.matches) return;
    const x = dragX + pendingDragDelta;
    track.style.transform = translateTrack(x);
    cards.forEach((card, i) => {
      const far =
        Math.abs(cardSlots[i] - slot) > 2 &&
        !projectCardCrossesViewport(
          offsets[i] + x,
          geometry.widths[i],
          offsets[i] + x,
          geometry.widths[i],
          width,
        );
      setCardFar(card, far);
    });
  };
  return {
    move(delta: number) {
      if (count < 2 || !delta) return;
      wanted += delta;
      retarget();
    },
    drag(delta: number) {
      if (count < 2 || reduced.matches) return;
      if (dragX === null) {
        const drawn = snapshot();
        dragX = drawn.x;
        dragSnapshot = drawn;
        cancel();
        cards.forEach((card, i) => {
          setCardGeometry(card, drawn.offsets[i], drawn.geometry.widths[i]);
        });
        busy(true);
      }
      pendingDragDelta = delta;
      if (!dragRAF) dragRAF = requestAnimationFrame(flushDrag);
    },
    release(delta: number, velocity: number, cancelled = false) {
      if (dragRAF) {
        cancelAnimationFrame(dragRAF);
        dragRAF = 0;
      }
      if (reduced.matches) {
        const change = cancelled ? 0 : projectSwipeStep(delta, velocity, collapsed + gap);
        if (count > 1 && change) {
          // With no drag preview, a long swipe must not silently wrap to the same card.
          wanted += Math.sign(change);
          retarget();
        }
        return;
      }
      if (dragX === null) return;
      dragX += delta;
      const displacement = dragX + offsetAt(slot);
      wanted += cancelled ? 0 : projectSwipeStep(displacement, velocity, collapsed + gap);
      retarget();
    },
    step: () => wanted,
    details(open?: boolean) {
      detailsOpen = open ?? !detailsOpen;
      syncDisclosure();
    },
    dispose() {
      if (dragRAF) {
        cancelAnimationFrame(dragRAF);
        dragRAF = 0;
      }
      cancelAnimationFrame(announcementFrame);
      clearTimeout(announcementTimer);
      cancel();
      observer.disconnect();
      document.fonts.removeEventListener("loadingdone", fonts);
      reduced.removeEventListener("change", motionPreference);
      cards.forEach((card) => {
        card.node.style.removeProperty("transform");
        card.node.style.removeProperty("width");
        delete card.node.dataset.far;
        card.lastTransform = "";
        card.lastWidth = "";
        card.lastFar = false;
      });
      rail.style.removeProperty("height");
      track.style.removeProperty("--project-card-height");
      track.style.removeProperty("transform");
      track.style.removeProperty("width");
      track.removeAttribute("data-motion-ready");
      busy(false);
    },
  };
}
