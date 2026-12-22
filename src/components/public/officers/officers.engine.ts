import {
  PUBLIC_MORPH_DURATION_MS,
  PUBLIC_CROSSFADE_DURATION_MS,
  PUBLIC_MORPH_OPEN_EASE,
  PUBLIC_MORPH_CLOSE_EASE,
  PUBLIC_MORPH_CONTENT_GATE,
} from "../morph-dialog";
import { officerIndexForKey } from "./officers.geometry";
import { attendanceBreakdown, type AttendanceBreakdown } from "./attendance-breakdown";

export type OfficerMeeting = Readonly<{
  id: string;
  date: string;
  type?: string;
  title?: string;
  status: "Present" | "Late" | "Excused" | "Unexcused" | undefined;
}>;

export type OfficerProfile = Readonly<{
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
  meetings: readonly OfficerMeeting[];
}>;

type Rect = Pick<DOMRect, "left" | "top" | "right" | "bottom" | "width" | "height">;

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

export function initOfficersSection(root: HTMLElement, people: readonly OfficerProfile[]) {
  const rail = required<HTMLElement>(root, "#officersRail");
  const cards = Array.from(rail.querySelectorAll<HTMLElement>("[data-officer-card]"));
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
  let reduced = motionQuery.matches;
  const cleanups: Array<() => void> = [];

  let attendanceExpandable = false;
  let shown = 0;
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

  function statusLabel(meetingStatus: OfficerMeeting["status"]) {
    return meetingStatus ?? "Not recorded";
  }

  function setAttendanceDisclosure(open: boolean, instant = false) {
    if (!attendanceExpandable) open = false;
    clearTimeout(disclosureTimer);
    cancelAnimationFrame(disclosureRAF);
    disclosureRAF = 0;
    if (attendanceExpandable) metricToggle.setAttribute("aria-expanded", String(open));
    metricCtaText.textContent = !attendanceExpandable
      ? people[shown].aggregateAttendance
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
    shown = index;
    const person = people[index];
    const sourceCard = cards[index];
    const image = sourceCard?.querySelector<HTMLImageElement>(".portrait-wrap img");
    const imageSource =
      sourceCard?.dataset.portraitFailed === "true"
        ? undefined
        : image?.currentSrc || image?.getAttribute("src") || person.portraitPath;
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

  function cardRadius(element: HTMLElement) {
    return getComputedStyle(element).borderTopLeftRadius || "28px";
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
    // The name and role sit under the portrait, so the panel grows out of the
    // portrait itself rather than the whole card.
    const sourcePhoto = required<HTMLElement>(sourceCard, ".portrait-wrap");
    const from = rectOf(sourcePhoto),
      to = rectOf(dialog);
    const photoFrom = rectOf(sourcePhoto),
      photoTo = rectOf(required<HTMLElement>(dialog, ".dialog-photo"));
    const surfaceStyle = getComputedStyle(dialog);
    const finalRadius = surfaceStyle.borderTopLeftRadius || "28px";
    const sourceRadius = cardRadius(sourcePhoto);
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

  cards.forEach((card, index) => {
    const button = card.querySelector<HTMLButtonElement>(".officer-name-link");
    if (!button) return;
    onElement(button, "click", () => void openProfile(index));
    onElement(button, "keydown", (event) => {
      const next = officerIndexForKey(event.key, index, cards.length);
      if (next === null) return;
      event.preventDefault();
      cards[next]?.querySelector<HTMLButtonElement>(".officer-name-link")?.focus();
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

  return () => {
    disposed = true;
    cleanups.forEach((cleanup) => cleanup());
    cleanups.length = 0;
    clearTimeout(disclosureTimer);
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
