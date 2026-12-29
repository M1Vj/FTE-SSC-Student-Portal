import {
  PUBLIC_MORPH_DURATION_MS,
  PUBLIC_CROSSFADE_DURATION_MS,
  PUBLIC_MORPH_OPEN_EASE,
  PUBLIC_MORPH_CLOSE_EASE,
  PUBLIC_MORPH_CONTENT_GATE,
} from "../morph-dialog";
import { deckProgressFromDrag, officerIndexForKey, snapDeckIndex } from "./officers.geometry";
import { MOBILE_RENDERING_QUERY } from "../mobile-rendering";
import { attendanceBreakdown, type AttendanceBreakdown } from "./attendance-breakdown";

export type OfficerDeckMeeting = Readonly<{
  id: string;
  date: string;
  type?: string;
  title?: string;
  status: "Present" | "Late" | "Excused" | "Unexcused" | undefined;
}>;

export type OfficerDeckPerson = Readonly<{
  name: string;
  role: string;
  committee?: string;
  email?: string;
  officeHours?: string;
  portraitPath?: string;
  percentage: number;
  attendanceBreakdown?: AttendanceBreakdown;
  attended: number;
  aggregateAttendance?: Readonly<{ heldCount: number; attendedCount: number }>;
  meetings: readonly OfficerDeckMeeting[];
}>;

type Rect = Pick<DOMRect, "left" | "top" | "right" | "bottom" | "width" | "height">;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const easeOut = (value: number) => 1 - Math.pow(1 - value, 3);

function required<T extends Element>(root: ParentNode, selector: string): T {
  const element = root.querySelector<T>(selector);
  if (!element) throw new Error(`Officer directory is missing ${selector}`);
  return element;
}

function rectOf(element: Element): Rect {
  const { left, top, right, bottom, width, height } = element.getBoundingClientRect();
  return { left, top, right, bottom, width, height };
}

export function clipInsetFor(card: Rect, dialog: Rect, radius: string): string {
  const top = card.top - dialog.top;
  const right = dialog.right - card.right;
  const bottom = dialog.bottom - card.bottom;
  const left = card.left - dialog.left;
  return `inset(${top.toFixed(1)}px ${right.toFixed(1)}px ${bottom.toFixed(1)}px ${left.toFixed(1)}px round ${radius})`;
}

export function initOfficersSection(root: HTMLElement, people: readonly OfficerDeckPerson[]) {
  const rail = required<HTMLElement>(root, "#officersRail");
  const cards = Array.from(rail.querySelectorAll<HTMLElement>("[data-officer-card]"));
  const previousButton = root.querySelector<HTMLButtonElement>("[data-officers-previous]");
  const nextButton = root.querySelector<HTMLButtonElement>("[data-officers-next]");
  const status = root.querySelector<HTMLElement>("[data-officers-status]");
  const dialog = required<HTMLDialogElement>(root, "#profileDialog");
  const dialogClose = required<HTMLButtonElement>(dialog, "#dialogClose");
  const dialogImage = required<HTMLImageElement>(dialog, "#dialogImage");
  const dialogName = required<HTMLElement>(dialog, "#dialogName");
  const dialogRole = required<HTMLElement>(dialog, "#dialogRole");
  const dialogCommittee = required<HTMLElement>(dialog, "#dialogCommittee");
  const dialogEmail = required<HTMLAnchorElement>(dialog, "#dialogEmail");
  const dialogHours = required<HTMLElement>(dialog, "#dialogHours");
  const dialogTerm = required<HTMLElement>(dialog, "#dialogTerm");
  const dialogAttendanceCount = required<HTMLElement>(dialog, "#dialogAttendanceCount");
  const dialogBreakdown = required<HTMLElement>(dialog, "#dialogBreakdown");
  const attendanceDisclosure = required<HTMLElement>(dialog, "#attendanceDisclosure");
  const originalMetricToggle = required<HTMLButtonElement>(dialog, "#dialogMetricToggle");
  let metricToggle: HTMLElement = originalMetricToggle;
  const metricCtaText = required<HTMLElement>(dialog, "#metricCtaText");
  const metricChevron = required<SVGElement>(metricToggle, "svg");
  const attendancePanel = required<HTMLElement>(dialog, "#attendancePanel");
  const attendanceList = required<HTMLElement>(dialog, "#attendanceList");
  const dialogPanel = required<HTMLElement>(dialog, ".dialog-panel");
  const dialogGrid = required<HTMLElement>(dialog, ".dialog-grid");
  const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
  const mobileRendering = window.matchMedia(MOBILE_RENDERING_QUERY);
  let reduced = motionQuery.matches;
  let isMobileRender = mobileRendering.matches;
  const cleanups: Array<() => void> = [];

  let attendanceExpandable = false;
  let active = 0;
  let visualProgress = 0;
  let targetProgress = 0;
  let pendingProfileIndex: number | null = null;
  let renderRAF = 0;
  let resizeRAF = 0;
  let lastFrame = 0;
  let stepPx = 280;
  let drag: {
    pointerId: number;
    x: number;
    y: number;
    startProgress: number;
    lastX: number;
    lastT: number;
    velocity: number;
    moved: boolean;
  } | null = null;
  let suppressClick = false;
  let wheelAccumulator = 0;
  let wheelTimer = 0;
  let disclosureTimer = 0;
  let disclosureRAF = 0;
  let disposed = false;
  let returnFocus: HTMLElement | null = null;

  const on = <K extends keyof WindowEventMap>(
    target: Window,
    type: K,
    listener: (event: WindowEventMap[K]) => void,
    options?: AddEventListenerOptions,
  ) => {
    target.addEventListener(type, listener as EventListener, options);
    cleanups.push(() => target.removeEventListener(type, listener as EventListener, options));
  };
  const onElement = <K extends keyof HTMLElementEventMap>(
    target: HTMLElement,
    type: K,
    listener: (event: HTMLElementEventMap[K]) => void,
    options?: AddEventListenerOptions,
  ) => {
    target.addEventListener(type, listener as EventListener, options);
    cleanups.push(() => target.removeEventListener(type, listener as EventListener, options));
  };

  /** Deck geometry snapshot: measured on init/resize, never inside the rAF loop. */
  function deckSpread(baseWidth: number, viewport: number, mobile: boolean, tablet: boolean) {
    return mobile
      ? Math.min(baseWidth * 0.63, viewport * 0.47)
      : tablet
        ? Math.min(baseWidth * 0.76, viewport * 0.34)
        : Math.min(baseWidth * 0.88, viewport * 0.3);
  }

  // Layout reads (offsetWidth/clientWidth/innerWidth/querySelector) happen once
  // per measure, never per animation frame: the rAF loop only consumes caches.
  const cardParts = cards.map((card) => ({
    card,
    nameLink: card.querySelector<HTMLButtonElement>(".officer-name-link"),
    identity: card.querySelector<HTMLElement>(".identity"),
    role: card.querySelector<HTMLElement>(".role"),
    attendance: card.querySelector<HTMLElement>(".attendance-row"),
    attendanceBar: card.querySelector<HTMLElement>(".attendance-stacked-bar"),
    portraitImg: card.querySelector<HTMLImageElement>(".portrait-wrap img"),
    farApplied: false,
    lastTransform: "",
    lastOpacity: "",
    lastZIndex: "",
    lastActive: null as boolean | null,
    lastLeft: null as boolean | null,
    lastRight: null as boolean | null,
    lastIdentityEngage: "",
    lastAttendanceReveal: "",
  }));
  const deckMetrics = { baseWidth: 360, spread: 280, viewport: 1200, mobile: false, tablet: false };
  let lastWindowWidth = 0;
  let lastRailWidth = 0;
  function hydratePortrait(portraitImg: HTMLImageElement | null) {
    if (!portraitImg || portraitImg.getAttribute("src")) return;
    const deferredSrcset = portraitImg.dataset.deferredSrcset;
    if (deferredSrcset) portraitImg.srcset = deferredSrcset;
    const deferredSrc = portraitImg.dataset.deferredSrc;
    if (deferredSrc) portraitImg.src = deferredSrc;
  }
  function measureDeck() {
    const baseWidth = cards[active]?.offsetWidth || cards[0]?.offsetWidth || 360;
    const viewport = rail.clientWidth || window.innerWidth;
    const mobile = window.innerWidth <= 560;
    const tablet = window.innerWidth <= 900;
    lastWindowWidth = window.innerWidth;
    lastRailWidth = rail.clientWidth;
    deckMetrics.baseWidth = baseWidth;
    deckMetrics.viewport = viewport;
    deckMetrics.mobile = mobile;
    deckMetrics.tablet = tablet;
    deckMetrics.spread = deckSpread(baseWidth, viewport, mobile, tablet);
    stepPx = Math.max(120, deckMetrics.spread);
    for (const part of cardParts) part.farApplied = false;
    renderDeck(visualProgress);
  }

  function renderDeck(progress: number) {
    if (!cards.length) return;
    const nearest = clamp(Math.round(progress), 0, cards.length - 1);
    active = nearest;
    const { baseWidth, spread, viewport, mobile, tablet } = deckMetrics;

    cardParts.forEach((part, index) => {
      const { card, nameLink, identity, role, attendance, attendanceBar, portraitImg } = part;
      const position = index - progress;
      const distance = Math.abs(position);
      const sign = Math.sign(position);
      const near = clamp(distance, 0, 1);
      const beyond = Math.max(distance - 1, 0);
      const visible = mobile ? distance < 1.6 : distance < 2.58;
      const isActive = index === nearest;
      const isLeft = position < -0.035;
      const isRight = position > 0.035;

      if (!visible) {
        if (part.farApplied) return;
        part.farApplied = true;
        card.classList.add("is-far");
        if (part.lastActive !== false) {
          part.lastActive = false;
          card.classList.remove("is-active");
        }
        if (part.lastLeft !== isLeft) {
          part.lastLeft = isLeft;
          card.classList.toggle("is-left", isLeft);
        }
        if (part.lastRight !== isRight) {
          part.lastRight = isRight;
          card.classList.toggle("is-right", isRight);
        }
        if (part.lastOpacity !== "0") {
          part.lastOpacity = "0";
          card.style.opacity = "0";
        }
        if (card.getAttribute("aria-current") !== "false") {
          card.setAttribute("aria-current", "false");
        }
        if (card.getAttribute("aria-hidden") !== "true") {
          card.setAttribute("aria-hidden", "true");
        }
        if (card.tabIndex !== -1) card.tabIndex = -1;
        if (nameLink && !nameLink.disabled) nameLink.disabled = true;
        if (attendance && attendance.getAttribute("aria-hidden") !== "true") {
          attendance.setAttribute("aria-hidden", "true");
        }
        return;
      }

      part.farApplied = false;
      if (card.classList.contains("is-far")) card.classList.remove("is-far");
      hydratePortrait(portraitImg);

      const x = sign * (easeOut(near) * spread + beyond * spread * 0.42);
      let y: number;
      let scale: number;
      let rotateZ: number;
      let rotateY: number;
      if (mobile) {
        y = near * 34 + beyond * 20;
        scale = clamp(1 - near * 0.14 - beyond * 0.05, 0.76, 1);
        rotateZ = sign * near * 1.05;
        rotateY = sign * near * -1.25;
      } else if (tablet) {
        y = near * 48 + beyond * 28;
        scale = clamp(1.02 - near * 0.15 - beyond * 0.05, 0.77, 1.02);
        rotateZ = sign * near * 1.3;
        rotateY = sign * near * -1.9;
      } else {
        y = near * 52 + beyond * 30;
        scale = clamp(1.03 - near * 0.13 - beyond * 0.045, 0.78, 1.03);
        rotateZ = sign * near * 1.4;
        rotateY = sign * near * -2.3;
      }

      const maxShift = Math.max(0, viewport / 2 - (baseWidth / 2) * scale + (mobile ? 40 : 0));
      const clampedX = Math.max(Math.min(x, maxShift), -maxShift);
      const depth = Math.round((1 - Math.min(distance, 2.3) / 2.3) * 54);
      const opacity = clamp(
        1 - Math.max(distance - (mobile ? 0.35 : 1), 0) * (mobile ? 0.7 : 0.24),
        0.4,
        1,
      );
      const nextTransform = isMobileRender
        ? `translate(calc(-50% + ${clampedX.toFixed(2)}px),calc(-50% + ${y.toFixed(2)}px)) scale(${scale.toFixed(4)}) rotate(${rotateZ.toFixed(2)}deg)`
        : `translate3d(calc(-50% + ${clampedX.toFixed(2)}px),calc(-50% + ${y.toFixed(2)}px),${depth}px) scale(${scale.toFixed(4)}) rotateY(${rotateY.toFixed(2)}deg) rotateZ(${rotateZ.toFixed(2)}deg)`;
      if (part.lastTransform !== nextTransform) {
        part.lastTransform = nextTransform;
        card.style.transform = nextTransform;
      }
      const nextOpacity = opacity.toFixed(3);
      if (part.lastOpacity !== nextOpacity) {
        part.lastOpacity = nextOpacity;
        card.style.opacity = nextOpacity;
      }
      const nextZIndex = String(1000 - Math.round(distance * 100));
      if (part.lastZIndex !== nextZIndex) {
        part.lastZIndex = nextZIndex;
        card.style.zIndex = nextZIndex;
      }
      const identityEngage = clamp(1 - distance / 0.96, 0, 1);
      const identityKey = identityEngage.toFixed(3);
      if (identity && part.lastIdentityEngage !== identityKey) {
        part.lastIdentityEngage = identityKey;
        const engage = Number(identityKey);
        identity.style.transform = `translateY(${((1 - engage) * 48).toFixed(2)}px) scale(${(0.72 + engage * 0.28).toFixed(4)})`;
        if (role) {
          role.style.transform = `translateY(${((1 - engage) * -6).toFixed(2)}px) scale(${(1 + (1 - engage) * 0.68).toFixed(4)})`;
        }
      }
      const rawAttendance = clamp((0.32 - distance) / (0.32 - 0.1), 0, 1);
      const attendanceReveal = rawAttendance * rawAttendance * (3 - 2 * rawAttendance);
      const attendanceKey = attendanceReveal.toFixed(3);
      if (part.lastAttendanceReveal !== attendanceKey) {
        part.lastAttendanceReveal = attendanceKey;
        const reveal = Number(attendanceKey);
        if (attendance) {
          attendance.style.opacity = attendanceKey;
          attendance.style.transform = `translateY(${((1 - reveal) * 8).toFixed(2)}px)`;
        }
        if (attendanceBar) {
          attendanceBar.style.transform = `scaleX(${attendanceKey})`;
        }
      }
      if (part.lastActive !== isActive) {
        part.lastActive = isActive;
        card.classList.toggle("is-active", isActive);
      }
      if (part.lastLeft !== isLeft) {
        part.lastLeft = isLeft;
        card.classList.toggle("is-left", isLeft);
      }
      if (part.lastRight !== isRight) {
        part.lastRight = isRight;
        card.classList.toggle("is-right", isRight);
      }
      const activeState = String(isActive);
      const nextTabIndex = isActive ? 0 : -1;
      if (card.getAttribute("aria-current") !== activeState) {
        card.setAttribute("aria-current", activeState);
      }
      if (card.getAttribute("aria-hidden") !== "false") {
        card.setAttribute("aria-hidden", "false");
      }
      if (card.tabIndex !== nextTabIndex) card.tabIndex = nextTabIndex;
      if (nameLink && nameLink.disabled) nameLink.disabled = false;
      const attendanceHiddenState = String(!isActive);
      if (attendance && attendance.getAttribute("aria-hidden") !== attendanceHiddenState) {
        attendance.setAttribute("aria-hidden", attendanceHiddenState);
      }
    });

    if (previousButton) previousButton.disabled = nearest <= 0;
    if (nextButton) nextButton.disabled = nearest >= cards.length - 1;
  }

  function animateRender(now: number) {
    renderRAF = 0;
    if (!lastFrame) lastFrame = now;
    const delta = Math.min(48, Math.max(8, now - lastFrame));
    lastFrame = now;
    if (reduced || drag) {
      visualProgress = targetProgress;
    } else {
      const alpha = 1 - Math.exp(-delta / 70);
      visualProgress += (targetProgress - visualProgress) * alpha;
      if (Math.abs(targetProgress - visualProgress) < 0.002) visualProgress = targetProgress;
    }
    renderDeck(visualProgress);
    if (Math.abs(targetProgress - visualProgress) > 0.002) {
      renderRAF = requestAnimationFrame(animateRender);
    } else {
      lastFrame = 0;
      if (pendingProfileIndex !== null) {
        const index = pendingProfileIndex;
        pendingProfileIndex = null;
        void openProfile(index);
      }
    }
  }

  function startRenderLoop() {
    if (!renderRAF) renderRAF = requestAnimationFrame(animateRender);
  }

  function announce(index: number) {
    const person = people[index];
    if (status && person) {
      status.textContent = `${person.name}, ${person.role}. Officer ${index + 1} of ${cards.length}.`;
    }
  }

  function goTo(index: number, focus = false) {
    if (!cards.length) return;
    pendingProfileIndex = null;
    const next = clamp(index, 0, cards.length - 1);
    const changed = next !== Math.round(targetProgress);
    targetProgress = next;
    startRenderLoop();
    if (changed) announce(next);
    if (focus) rail.focus({ preventScroll: true });
  }

  function statusLabel(meetingStatus: OfficerDeckMeeting["status"]) {
    return meetingStatus ?? "Not recorded";
  }

  function setAttendanceDisclosure(open: boolean, instant = false) {
    if (!attendanceExpandable) open = false;
    clearTimeout(disclosureTimer);
    cancelAnimationFrame(disclosureRAF);
    disclosureRAF = 0;
    if (attendanceExpandable) metricToggle.setAttribute("aria-expanded", String(open));
    metricCtaText.textContent = !attendanceExpandable
      ? people[active].aggregateAttendance
        ? "Published totals only"
        : "No meetings"
      : open
        ? "Hide meeting log"
        : "Open meeting log";
    if (open) {
      attendancePanel.hidden = false;
      if (!instant && !reduced) attendancePanel.getBoundingClientRect();
      attendanceDisclosure.classList.add("is-open");
      if (!instant) {
        disclosureRAF = requestAnimationFrame(() => {
          disclosureRAF = 0;
          if (
            disposed ||
            !dialog.open ||
            dialog.dataset.morphPhase === "closing" ||
            metricToggle.getAttribute("aria-expanded") !== "true"
          )
            return;
          const top = Math.max(0, attendanceDisclosure.offsetTop - 18);
          dialogPanel.scrollTo({ top, behavior: reduced ? "auto" : "smooth" });
        });
      }
    } else {
      attendanceDisclosure.classList.remove("is-open");
      if (instant || reduced) attendancePanel.hidden = true;
      else {
        disclosureTimer = window.setTimeout(() => {
          attendancePanel.hidden = true;
        }, 600);
      }
    }
  }

  function appendTextElement(parent: HTMLElement, className: string, text: string) {
    const element = document.createElement("span");
    element.className = className;
    element.textContent = text;
    parent.appendChild(element);
    return element;
  }

  function renderAttendanceDetails(index: number) {
    const person = people[index];
    attendanceExpandable = person.meetings.length > 0;
    const tag = attendanceExpandable ? "BUTTON" : "DIV";
    if (metricToggle.tagName !== tag) {
      const metric = document.createElement(attendanceExpandable ? "button" : "div");
      metric.id = metricToggle.id;
      metric.className = metricToggle.className;
      metric.append(...metricToggle.childNodes);
      metricToggle.replaceWith(metric);
      metricToggle = metric;
    }
    if (metricToggle instanceof HTMLButtonElement) {
      metricToggle.type = "button";
      metricToggle.setAttribute("aria-controls", attendancePanel.id);
      metricCtaText.parentElement?.append(metricChevron);
    } else {
      metricToggle.removeAttribute("aria-expanded");
      metricToggle.removeAttribute("aria-controls");
      metricChevron.remove();
    }
    metricToggle.style.cursor = attendanceExpandable ? "" : "default";
    metricToggle.style.pointerEvents = attendanceExpandable ? "" : "none";
    const breakdown =
      person.attendanceBreakdown ??
      attendanceBreakdown(
        person.meetings.map((meeting) => meeting.status),
        person.aggregateAttendance,
      );
    dialogAttendanceCount.textContent = `${breakdown.total} held ${breakdown.total === 1 ? "meeting" : "meetings"}`;
    dialogBreakdown.replaceChildren();
    if (breakdown.total) {
      dialogBreakdown.className = "attendance-breakdown";
      const bar = appendTextElement(dialogBreakdown, "attendance-stacked-bar", "");
      bar.setAttribute("aria-hidden", "true");
      const legend = appendTextElement(dialogBreakdown, "attendance-legend", "");
      for (const category of breakdown.categories.filter((category) => category.count > 0)) {
        const segment = appendTextElement(bar, "", "");
        segment.dataset.attendanceCategory = category.key;
        segment.style.width = `${category.percentage}%`;
        const item = appendTextElement(legend, "", "");
        item.dataset.attendanceCategory = category.key;
        const dot = document.createElement("i");
        dot.setAttribute("aria-hidden", "true");
        item.append(dot, `${category.label} ${category.count} · ${category.percentage}%`);
      }
    } else {
      dialogBreakdown.className = "";
      dialogBreakdown.textContent = "—";
    }
    if (!attendanceExpandable) {
      attendanceList.replaceChildren();
      return;
    }
    const fragment = document.createDocumentFragment();
    for (const [meetingIndex, meeting] of person.meetings.entries()) {
      const item = document.createElement("li");
      item.className = "attendance-item";
      item.style.setProperty("--row-delay", `${90 + meetingIndex * 28}ms`);
      const meta = document.createElement("div");
      meta.className = "attendance-item-meta";
      const code = document.createElement("strong");
      code.textContent = meeting.title?.trim() || meeting.id;
      const descriptor = document.createElement("span");
      descriptor.textContent = meeting.type?.trim() || "Council meeting";
      meta.append(code, descriptor);
      const date = document.createElement("span");
      date.className = "attendance-item-date";
      date.textContent = meeting.date;
      const pill = document.createElement("span");
      pill.className = `status-pill ${(meeting.status ?? "unrecorded").toLocaleLowerCase()}`;
      pill.textContent = statusLabel(meeting.status);
      item.append(meta, date, pill);
      fragment.appendChild(item);
    }
    attendanceList.replaceChildren(fragment);
  }

  function populateProfile(index: number) {
    const person = people[index];
    const sourceCard = cards[index];
    const image = sourceCard?.querySelector<HTMLImageElement>(".portrait-wrap img");
    const imageSource =
      sourceCard?.dataset.portraitFailed === "true"
        ? undefined
        : image?.currentSrc ||
          image?.getAttribute("src") ||
          image?.dataset.deferredSrc ||
          person.portraitPath;
    if (imageSource) dialogImage.src = imageSource;
    else dialogImage.removeAttribute("src");
    dialogImage.hidden = !imageSource;
    dialogImage.alt = `Portrait of ${person.name}`;
    const fallback = dialog.querySelector<HTMLElement>("#dialogImageFallback");
    if (fallback) {
      const nameParts = person.name.trim().split(/\s+/u);
      fallback.textContent =
        nameParts.length > 1
          ? `${nameParts[0]?.[0] ?? "?"}${nameParts[nameParts.length - 1]?.[0] ?? ""}`
          : (nameParts[0]?.[0] ?? "?");
      fallback.hidden = Boolean(imageSource);
    }
    dialogName.textContent = person.name;
    dialogRole.textContent = person.role;
    dialogCommittee.textContent = person.committee || "Not published";
    const email = person.email ?? "";
    const at = email.lastIndexOf("@");
    if (at > 0) {
      dialogEmail.replaceChildren(
        email.slice(0, at),
        document.createElement("wbr"),
        email.slice(at),
      );
    } else {
      dialogEmail.textContent = person.email || "Not published";
    }
    if (person.email) {
      dialogEmail.href = `mailto:${person.email}`;
      dialogEmail.removeAttribute("tabindex");
    } else {
      dialogEmail.removeAttribute("href");
      // An anchor without an href is still tabbable: remove the unpublished
      // address from the keyboard path entirely.
      dialogEmail.tabIndex = -1;
    }
    dialogEmail.setAttribute("aria-disabled", String(!person.email));
    dialogHours.textContent = person.officeHours || "Not published";
    dialogTerm.textContent = root.dataset.termLabel || "Academic term";
    renderAttendanceDetails(index);
    setAttendanceDisclosure(false, true);
    dialogPanel.scrollTo({ top: 0, behavior: "instant" });
  }

  function lockPage() {
    document.documentElement.classList.add("profile-scroll-locked");
  }

  function unlockPage() {
    document.documentElement.classList.remove("profile-scroll-locked");
  }

  function cardRadius(card: HTMLElement) {
    return getComputedStyle(card).borderTopLeftRadius || "28px";
  }

  let profileAnimations: Animation[] = [];
  let profileGeneration = 0;
  let layers: {
    surface: HTMLElement;
    photo: HTMLElement;
    sourceCard: HTMLElement;
    from: Rect;
    to: Rect;
    photoTransform: string;
    photoClip: string;
    sourceRadius: string;
    finalRadius: string;
  } | null = null;

  function buildMorph(sourceCard: HTMLElement) {
    const from = rectOf(sourceCard),
      to = rectOf(dialog);
    const sourcePhoto = required<HTMLElement>(sourceCard, ".portrait-wrap");
    const photoFrom = rectOf(sourcePhoto),
      photoTo = rectOf(required<HTMLElement>(dialog, ".dialog-photo"));
    const surfaceStyle = getComputedStyle(dialog);
    const finalRadius = surfaceStyle.borderTopLeftRadius || "28px";
    const sourceRadius = cardRadius(sourceCard);
    const sourcePhotoBg = getComputedStyle(sourcePhoto).backgroundColor;
    const surface = document.createElement("div");
    surface.className = "officer-morph-surface";
    surface.inert = true;
    surface.setAttribute("aria-hidden", "true");
    Object.assign(surface.style, {
      position: "fixed",
      left: `${to.left}px`,
      top: `${to.top}px`,
      width: `${to.width}px`,
      height: `${to.height}px`,
      background: surfaceStyle.backgroundColor,
      border: surfaceStyle.border,
      boxShadow: surfaceStyle.boxShadow,
      borderRadius: finalRadius,
      transformOrigin: "top left",
      pointerEvents: "none",
      zIndex: "0",
    });
    const photo = document.createElement("div");
    photo.className = "officer-morph-photo";
    photo.inert = true;
    photo.setAttribute("aria-hidden", "true");
    Object.assign(photo.style, {
      position: "fixed",
      left: `${photoFrom.left}px`,
      top: `${photoFrom.top}px`,
      width: `${photoFrom.width}px`,
      height: `${photoFrom.height}px`,
      overflow: "hidden",
      transformOrigin: "top left",
      pointerEvents: "none",
      zIndex: "1",
      background: sourcePhotoBg,
    });
    const sourceImage = sourcePhoto.querySelector("img");
    const image = sourceImage
      ? (sourceImage.cloneNode(true) as HTMLImageElement)
      : (sourcePhoto.querySelector(".officer-initials")?.cloneNode(true) as
          HTMLElement | undefined);
    if (image) {
      if (image instanceof HTMLImageElement) {
        image.alt = "";
        image.removeAttribute("id");
      }
      Object.assign(image.style, {
        width: "100%",
        height: "100%",
        display: sourceImage ? "block" : "grid",
        placeItems: "center",
        objectFit: "cover",
        objectPosition: "center 30%",
        transform: "none",
        transition: "none",
      });
      photo.appendChild(image);
    }
    // A single uniform scale preserves the original wrapper aspect. The crop,
    // rather than a nonuniform image transform, fits the destination photo slot.
    const scale = Math.max(photoTo.width / photoFrom.width, photoTo.height / photoFrom.height);
    const excessX = photoFrom.width * scale - photoTo.width,
      excessY = photoFrom.height * scale - photoTo.height;
    // Portraits retain their approved face anchor. Initials use a symmetric
    // crop so their centre follows the visible photo slot in both directions.
    const anchorY = sourceImage ? 0.3 : 0.5;
    const left = photoTo.left - excessX / 2,
      top = photoTo.top - excessY * anchorY;
    const photoTransform = `translate(${left - photoFrom.left}px,${top - photoFrom.top}px) scale(${scale})`;
    const photoClip = `inset(${(excessY * anchorY) / scale}px ${excessX / 2 / scale}px ${(excessY * (1 - anchorY)) / scale}px ${excessX / 2 / scale}px round ${finalRadius})`;
    dialog.append(surface, photo);
    return {
      surface,
      photo,
      sourceCard,
      from,
      to,
      photoTransform,
      photoClip,
      sourceRadius,
      finalRadius,
    };
  }

  function finishClose() {
    setAttendanceDisclosure(false, true);
    dialog.close();
    profileAnimations.forEach((a) => a.cancel());
    profileAnimations = [];
    layers?.sourceCard.classList.remove("is-morph-source");
    layers?.surface.remove();
    layers?.photo.remove();
    layers = null;
    dialog.classList.remove("is-morphing", "is-opening", "is-closing");
    dialog.dataset.morphPhase = "closed";
    unlockPage();
    returnFocus?.focus({ preventScroll: true });
    returnFocus = null;
  }

  async function animateProfile(opening: boolean) {
    const generation = ++profileGeneration;
    const interrupted = profileAnimations.length > 0;
    const snapshot = (element: HTMLElement) => {
      const s = getComputedStyle(element);
      return { transform: s.transform, opacity: s.opacity, clipPath: s.clipPath };
    };
    const surfaceState = interrupted && layers ? snapshot(layers.surface) : null;
    const photoState = interrupted && layers ? snapshot(layers.photo) : null;
    const panelState = interrupted ? snapshot(dialogPanel) : null;
    const backdropOpacity = interrupted ? getComputedStyle(dialog, "::backdrop").opacity : null;
    profileAnimations.forEach((a) => a.cancel());
    profileAnimations = [];
    dialog.dataset.morphPhase = opening ? "opening" : "closing";
    dialog.classList.toggle("is-closing", !opening);
    const duration = reduced ? PUBLIC_CROSSFADE_DURATION_MS : PUBLIC_MORPH_DURATION_MS;
    const options = {
      duration,
      fill: "both" as FillMode,
      easing: reduced ? "linear" : opening ? PUBLIC_MORPH_OPEN_EASE : PUBLIC_MORPH_CLOSE_EASE,
    };
    if (reduced || !layers) {
      profileAnimations.push(
        dialogGrid.animate([{ opacity: opening ? 0 : 1 }, { opacity: opening ? 1 : 0 }], options),
      );
    } else {
      const { from, to, surface, photo, sourceRadius, finalRadius } = layers;
      const origin = `translate(${from.left - to.left}px,${from.top - to.top}px) scale(${from.width / to.width},${from.height / to.height})`;
      profileAnimations.push(
        surface.animate(
          [
            interrupted
              ? surfaceState!
              : {
                  transform: opening ? origin : "none",
                  clipPath: `inset(0 round ${opening ? sourceRadius : finalRadius})`,
                },
            {
              transform: opening ? "none" : origin,
              clipPath: `inset(0 round ${opening ? finalRadius : sourceRadius})`,
            },
          ],
          options,
        ),
      );
      profileAnimations.push(
        photo.animate(
          [
            interrupted
              ? photoState!
              : {
                  transform: opening ? "none" : layers.photoTransform,
                  clipPath: opening ? `inset(0 round ${sourceRadius})` : layers.photoClip,
                },
            {
              transform: opening ? layers.photoTransform : "none",
              clipPath: opening ? layers.photoClip : `inset(0 round ${sourceRadius})`,
            },
          ],
          options,
        ),
      );
      const contentFrames: Keyframe[] = opening
        ? [
            { opacity: 0, transform: "translateY(8px)", offset: 0 },
            {
              opacity: 0,
              transform: "translateY(8px)",
              offset: PUBLIC_MORPH_CONTENT_GATE,
              easing: "cubic-bezier(0.2, 0, 0, 1)",
            },
            { opacity: 1, transform: "none", offset: 1 },
          ]
        : [
            {
              opacity: interrupted ? panelState!.opacity : 1,
              transform: interrupted ? panelState!.transform : "none",
              offset: 0,
            },
            { opacity: 0, transform: "translateY(8px)", offset: 0.4 },
            { opacity: 0, transform: "translateY(8px)", offset: 1 },
          ];
      profileAnimations.push(dialogPanel.animate(contentFrames, { duration, fill: "both" }));
      // The close control is chrome on the morphing surface: it travels with
      // the content gate so it never floats detached from the panel mid-morph.
      profileAnimations.push(dialogClose.animate(contentFrames, { duration, fill: "both" }));
    }
    profileAnimations.push(
      dialog.animate(
        [
          { opacity: interrupted ? backdropOpacity! : opening ? 0 : 1 },
          { opacity: opening ? 1 : 0 },
        ],
        { duration, fill: "both", pseudoElement: "::backdrop" },
      ),
    );
    const primary = profileAnimations[0];
    await primary.finished.catch(() => undefined);
    if (generation !== profileGeneration) return;
    if (!opening) {
      finishClose();
      return;
    }
    profileAnimations.forEach((a) => a.cancel());
    profileAnimations = [];
    layers?.surface.remove();
    layers?.photo.remove();
    dialog.classList.remove("is-opening", "is-morphing");
    dialog.dataset.morphPhase = "open";
  }

  async function openProfile(index: number) {
    if (dialog.open || !cards[index]) return;

    const sourceCard = cards[index];
    hydratePortrait(cardParts[index]?.portraitImg ?? null);
    returnFocus = sourceCard.querySelector<HTMLElement>(".officer-name-link") ?? sourceCard;
    populateProfile(index);
    dialog.dataset.morphPhase = "opening";
    dialog.showModal();
    // Measure in the native top layer before toggling html.profile-scroll-locked
    // or paint-only morph state to avoid an extra forced document reflow.
    layers = reduced ? null : buildMorph(sourceCard);
    lockPage();
    if (!reduced) {
      sourceCard.classList.add("is-morph-source");
      dialog.classList.add("is-morphing");
    }
    dialogClose.focus({ preventScroll: true });
    await animateProfile(true);
  }

  async function closeProfile() {
    if (!dialog.open || dialog.dataset.morphPhase === "closing") return;
    // Dismissal owns the next movement; retire disclosure scrolling immediately.
    cancelAnimationFrame(disclosureRAF);
    disclosureRAF = 0;
    if (!reduced && layers && !layers.surface.isConnected) {
      layers = buildMorph(layers.sourceCard);
      dialog.classList.add("is-morphing");
    }
    await animateProfile(false);
  }

  function endDrag(event: PointerEvent) {
    if (!drag || drag.pointerId !== event.pointerId) return;
    const { moved, velocity } = drag;
    drag = null;
    rail.classList.remove("is-dragging");
    if (moved) {
      visualProgress = targetProgress;
      suppressClick = true;
      window.setTimeout(() => {
        suppressClick = false;
      }, 0);
    }
    goTo(snapDeckIndex(visualProgress, velocity, cards.length));
  }

  onElement(rail, "pointerdown", (event) => {
    if (event.button !== 0 || dialog.open) return;
    if ((event.target as Element | null)?.closest("button,a,summary")) return;
    pendingProfileIndex = null;
    drag = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      startProgress: visualProgress,
      lastX: event.clientX,
      lastT: event.timeStamp,
      velocity: 0,
      moved: false,
    };
  });
  onElement(rail, "pointermove", (event) => {
    if (!drag || drag.pointerId !== event.pointerId) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (!drag.moved) {
      if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
      if (Math.abs(dy) > Math.abs(dx)) {
        drag = null;
        return;
      }
      drag.moved = true;
      rail.classList.add("is-dragging");
      rail.setPointerCapture(event.pointerId);
    }
    const dt = Math.max(1, event.timeStamp - drag.lastT);
    drag.velocity = (event.clientX - drag.lastX) / dt;
    drag.lastX = event.clientX;
    drag.lastT = event.timeStamp;
    targetProgress = deckProgressFromDrag(drag.startProgress, dx, stepPx, cards.length);
    startRenderLoop();
  });
  onElement(rail, "pointerup", endDrag);
  onElement(rail, "pointercancel", endDrag);
  onElement(
    rail,
    "wheel",
    (event) => {
      if (
        cards.length < 2 ||
        event.ctrlKey ||
        event.metaKey ||
        Math.abs(event.deltaX) <= Math.abs(event.deltaY) ||
        dialog.open
      )
        return;
      event.preventDefault();
      wheelAccumulator += event.deltaX;
      clearTimeout(wheelTimer);
      if (Math.abs(wheelAccumulator) > 60) {
        goTo(Math.round(targetProgress) + Math.sign(wheelAccumulator));
        wheelAccumulator = 0;
      }
      wheelTimer = window.setTimeout(() => {
        wheelAccumulator = 0;
      }, 180);
    },
    { passive: false },
  );
  onElement(rail, "keydown", (event) => {
    if (event.defaultPrevented || event.altKey || event.metaKey || event.ctrlKey || event.shiftKey)
      return;
    if (event.key === "Escape" && pendingProfileIndex !== null) {
      pendingProfileIndex = null;
      event.preventDefault();
      return;
    }
    const destination = Math.round(targetProgress);
    if (event.key === "Enter" && (event.target === rail || event.target === cards[active])) {
      event.preventDefault();
      if (visualProgress === targetProgress) void openProfile(destination);
      else pendingProfileIndex = destination;
      return;
    }
    if (cards.length < 2) return;
    const next = officerIndexForKey(event.key, destination, cards.length);
    if (next === null) return;
    event.preventDefault();
    goTo(next, true);
  });
  onElement(rail, "focusout", (event) => {
    if (!(event.relatedTarget instanceof Node) || !rail.contains(event.relatedTarget)) {
      pendingProfileIndex = null;
    }
  });
  if (previousButton)
    onElement(previousButton, "click", () => goTo(Math.round(targetProgress) - 1));
  if (nextButton) onElement(nextButton, "click", () => goTo(Math.round(targetProgress) + 1));

  // URL-bar resize bursts must not queue one full-deck render per event, and
  // height-only mobile browser-chrome resizes skip redundant deck recomputes.
  on(
    window,
    "resize",
    () => {
      if (resizeRAF) return;
      resizeRAF = requestAnimationFrame(() => {
        resizeRAF = 0;
        if (window.innerWidth === lastWindowWidth && rail.clientWidth === lastRailWidth) return;
        measureDeck();
      });
    },
    { passive: true },
  );
  // A rotation mid-morph would leave FLIP geometry stale: settle instantly in
  // the current direction instead of animating from dead rects.
  on(window, "resize", () => {
    if (!dialog.open || reduced || !layers?.surface.isConnected) return;
    // Preserve the current continuation so finishing also cleans up the modal,
    // scroll lock and focus. Only a new transition or disposal supersedes it.
    profileAnimations.forEach((animation) => animation.finish());
  });

  const onMotionChange = () => {
    reduced = motionQuery.matches;
  };
  motionQuery.addEventListener("change", onMotionChange);
  cleanups.push(() => motionQuery.removeEventListener("change", onMotionChange));

  const onMobileRenderingChange = () => {
    isMobileRender = mobileRendering.matches;
    renderDeck(visualProgress);
  };
  mobileRendering.addEventListener("change", onMobileRenderingChange);
  cleanups.push(() => mobileRendering.removeEventListener("change", onMobileRenderingChange));

  cards.forEach((card, index) => {
    onElement(card, "click", (event) => {
      if (suppressClick) {
        event.preventDefault();
        return;
      }
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest("button,a,input,textarea,select") || index === active) return;
      goTo(index);
    });
    onElement(card, "pointermove", (event) => {
      if (reduced || event.pointerType === "touch" || !card.classList.contains("is-active")) return;
      const bounds = card.getBoundingClientRect();
      card.style.setProperty("--mx", `${((event.clientX - bounds.left) / bounds.width) * 100}%`);
      card.style.setProperty("--my", `${((event.clientY - bounds.top) / bounds.height) * 100}%`);
    });
  });

  root.querySelectorAll<HTMLButtonElement>(".officer-name-link").forEach((button) => {
    onElement(button, "focus", () => {
      const index = Number(button.dataset.person);
      if (
        Number.isInteger(index) &&
        cards[index] &&
        !dialog.open &&
        index !== Math.round(targetProgress)
      ) {
        goTo(index);
      }
    });
    onElement(button, "click", (event) => {
      event.stopPropagation();
      const index = Number(button.dataset.person);
      if (!Number.isInteger(index) || !cards[index] || suppressClick || dialog.open) return;
      if (index === active && visualProgress === targetProgress) {
        void openProfile(index);
      } else {
        goTo(index);
        pendingProfileIndex = index;
      }
    });
  });
  onElement(attendanceDisclosure, "click", (event) => {
    if ((event.target as Element | null)?.closest("button#dialogMetricToggle"))
      setAttendanceDisclosure(!attendanceDisclosure.classList.contains("is-open"));
  });
  onElement(dialogClose, "click", () => void closeProfile());
  onElement(dialog, "keydown", (event) => {
    if (event.key !== "Tab") return;
    const focusable = Array.from(
      dialog.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ),
    ).filter(
      (element) =>
        element.tabIndex >= 0 &&
        element.getClientRects().length > 0 &&
        !element.closest('[hidden], [inert], [aria-hidden="true"]') &&
        getComputedStyle(element).visibility !== "hidden",
    );
    const first = focusable[0];
    const last = focusable.at(-1);
    if (!first || !last) return;
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  });
  onElement(dialog, "cancel", (event) => {
    event.preventDefault();
    void closeProfile();
  });
  onElement(dialog, "click", (event) => {
    // Backdrop clicks target the dialog itself; anything else is panel content.
    if (event.target === dialog) void closeProfile();
  });

  measureDeck();
  startRenderLoop();

  return () => {
    disposed = true;
    cleanups.forEach((cleanup) => cleanup());
    cleanups.length = 0;
    clearTimeout(disclosureTimer);
    clearTimeout(wheelTimer);
    if (renderRAF) cancelAnimationFrame(renderRAF);
    if (resizeRAF) cancelAnimationFrame(resizeRAF);
    if (disclosureRAF) cancelAnimationFrame(disclosureRAF);
    if (metricToggle !== originalMetricToggle) {
      originalMetricToggle.append(...metricToggle.childNodes);
      metricToggle.replaceWith(originalMetricToggle);
    }
    originalMetricToggle.style.removeProperty("cursor");
    originalMetricToggle.style.removeProperty("pointer-events");
    originalMetricToggle.setAttribute("aria-expanded", "false");
    metricCtaText.parentElement?.append(metricChevron);
    unlockPage();
    profileGeneration++;
    profileAnimations.forEach((a) => a.cancel());
    layers?.surface.remove();
    layers?.photo.remove();
    layers?.sourceCard.classList.remove("is-morph-source");
    if (dialog.open) dialog.close();
  };
}
