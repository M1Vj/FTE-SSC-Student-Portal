import { createElement, useId, useLayoutEffect, type RefObject } from "react";
import { ResponsiveDialog, type ResponsiveDialogProps } from "../ui/responsive-dialog";

export const PUBLIC_MORPH_DURATION_MS = 340;
export const PUBLIC_CROSSFADE_DURATION_MS = 150;
export const PUBLIC_MORPH_OPEN_EASE = "cubic-bezier(0.2, 0, 0, 1)";
export const PUBLIC_MORPH_CLOSE_EASE = "cubic-bezier(0.3, 0, 0.8, 0.15)";
/** Brief P5/P6: dialog content stays hidden until the surface has mostly arrived. */
export const PUBLIC_MORPH_CONTENT_GATE = 0.32;
/**
 * Content must be fully opaque before the surface stops moving. Round-3 review
 * found the content fade still running when the surface settled, which read as
 * an unfinished panel; the reveal now completes at 62% of the open.
 */
export const PUBLIC_MORPH_CONTENT_SETTLE = 0.62;

type Motion = {
  animations: Animation[];
  generation: number;
  trigger: HTMLElement | null;
  from: DOMRect | null;
};
const motions = new WeakMap<HTMLElement, Motion>();

function visibleRect(trigger: HTMLElement | null): DOMRect | null {
  if (!trigger?.isConnected) return null;
  const r = trigger.getBoundingClientRect();
  if (
    !r.width ||
    !r.height ||
    r.right <= 0 ||
    r.bottom <= 0 ||
    r.left >= innerWidth ||
    r.top >= innerHeight
  )
    return null;
  return r;
}
export function dialogOriginTransform(
  from: Pick<DOMRect, "left" | "top" | "width" | "height"> | null,
  to: Pick<DOMRect, "left" | "top" | "width" | "height">,
) {
  if (!from || !to.width || !to.height) return "translate(2%, 2%) scale(0.96)";
  return `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width}, ${from.height / to.height})`;
}

/** Native modal semantics stay in the caller. This owns only reversible motion. */
function morphPublicSurface(
  dialog: HTMLElement,
  trigger: HTMLElement | null,
  opening: boolean,
  onFinish?: () => void,
  reducedMotion?: boolean,
  showModal?: () => void,
) {
  const previous = motions.get(dialog);
  // A completed open leaves an empty animation list behind; only a live
  // animation means this call interrupts one already in flight.
  const interrupted =
    !!previous && previous.animations.length > 0 && dialog.dataset.morphPhase !== "open";
  const contents = Array.from(dialog.children).filter(
    (node): node is HTMLElement => node instanceof HTMLElement,
  );
  const content = contents[0] ?? null;
  const current = interrupted || !opening ? getComputedStyle(dialog) : null;
  const contentStyle = interrupted && content ? getComputedStyle(content) : null;
  const snapshot = {
    transform: current?.transform ?? "none",
    opacity: current?.opacity ?? "1",
    clipPath: current?.clipPath ?? "none",
    contentOpacity: contentStyle?.opacity ?? "1",
    contentTransform: contentStyle?.transform ?? "none",
    backdrop:
      interrupted && dialog instanceof HTMLDialogElement
        ? getComputedStyle(dialog, "::backdrop").opacity
        : "0",
  };
  const sourceRect = opening ? visibleRect(trigger) : visibleRect(previous?.trigger ?? trigger);
  const triggerRadius = trigger ? getComputedStyle(trigger).borderTopLeftRadius : null;
  const reduced = reducedMotion ?? matchMedia("(prefers-reduced-motion: reduce)").matches;
  const needsShowModal = opening && dialog instanceof HTMLDialogElement && !dialog.open;
  let final: DOMRect;
  let finalRadius: string;
  if (needsShowModal) {
    previous?.animations.forEach((a) => a.cancel());
    dialog.dataset.morph = "true";
    if (showModal) showModal();
    else dialog.showModal();
    // Batch all post-showModal layout/style reads before further dataset writes.
    final = dialog.getBoundingClientRect();
    finalRadius = getComputedStyle(dialog).borderTopLeftRadius;
  } else {
    // Cancel active morph animations only when interrupting so final geometry
    // reflects the settled box; otherwise read before mutating dataset.
    if (interrupted) previous?.animations.forEach((a) => a.cancel());
    final = dialog.getBoundingClientRect();
    finalRadius = getComputedStyle(dialog).borderTopLeftRadius;
  }
  const motion: Motion = {
    animations: [],
    generation: (previous?.generation ?? 0) + 1,
    trigger,
    from: sourceRect,
  };
  motions.set(dialog, motion);
  dialog.dataset.morphPhase = opening ? "opening" : "closing";
  dialog.dataset.morph = "true";
  const duration = reduced ? PUBLIC_CROSSFADE_DURATION_MS : PUBLIC_MORPH_DURATION_MS;
  const origin = dialogOriginTransform(motion.from, final);
  const sourceRadius = triggerRadius ?? finalRadius;
  const from: Keyframe = reduced
    ? { opacity: opening ? 0 : snapshot.opacity }
    : {
        transform: interrupted ? snapshot.transform : opening ? origin : "none",
        opacity: interrupted ? snapshot.opacity : opening && !motion.from ? 0 : 1,
        clipPath: interrupted
          ? snapshot.clipPath
          : `inset(0 round ${opening ? sourceRadius : finalRadius})`,
      };
  const to: Keyframe = reduced
    ? { opacity: opening ? 1 : 0 }
    : {
        transform: opening ? "none" : origin,
        opacity: opening || motion.from ? 1 : 0,
        clipPath: `inset(0 round ${opening ? finalRadius : sourceRadius})`,
      };
  const surface = dialog.animate([from, to], {
    duration,
    easing: reduced ? "linear" : opening ? PUBLIC_MORPH_OPEN_EASE : PUBLIC_MORPH_CLOSE_EASE,
    fill: "both",
  });
  motion.animations.push(surface);
  for (const content of contents) {
    const frames: Keyframe[] =
      opening && !interrupted && !reduced
        ? [
            { opacity: 0, transform: "translateY(6px)", offset: 0 },
            {
              opacity: 0,
              transform: "translateY(6px)",
              offset: PUBLIC_MORPH_CONTENT_GATE,
              easing: "cubic-bezier(0.2, 0, 0, 1)",
            },
            { opacity: 1, transform: "none", offset: PUBLIC_MORPH_CONTENT_SETTLE },
          ]
        : [
            {
              opacity: interrupted ? snapshot.contentOpacity : opening ? 0 : 1,
              ...(reduced ? {} : { transform: interrupted ? snapshot.contentTransform : "none" }),
            },
            {
              opacity: opening ? 1 : 0,
              ...(reduced ? {} : { transform: opening ? "none" : "translateY(8px)" }),
              offset: opening ? 1 : 0.4,
            },
            ...(opening
              ? []
              : [{ opacity: 0, ...(reduced ? {} : { transform: "translateY(8px)" }), offset: 1 }]),
          ];
    motion.animations.push(content.animate(frames, { duration, fill: "both", easing: "linear" }));
  }
  if (dialog instanceof HTMLDialogElement)
    motion.animations.push(
      dialog.animate(
        [
          { opacity: interrupted ? snapshot.backdrop : opening ? 0 : 1 },
          { opacity: opening ? 1 : 0 },
        ],
        { duration, fill: "both", easing: "linear", pseudoElement: "::backdrop" },
      ),
    );
  void surface.finished
    .then(() => {
      if (motions.get(dialog) !== motion) return;
      // Close while the end frame is still applied, avoiding a final-size flash.
      if (!opening) onFinish?.();
      motion.animations.forEach((a) => a.cancel());
      motion.animations = [];
      dialog.dataset.morphPhase = opening ? "open" : "closed";
      if (opening) onFinish?.();
    })
    .catch(() => undefined);
}

/** Native modal semantics stay in the caller. Shared surface/content timeline. */
export function morphPublicDialog(
  dialog: HTMLDialogElement,
  trigger: HTMLElement | null,
  opening: boolean,
  onFinish?: () => void,
  reducedMotion?: boolean,
  showModal?: () => void,
) {
  morphPublicSurface(dialog, trigger, opening, onFinish, reducedMotion, showModal);
}

export function morphPublicPopover(
  surface: HTMLElement,
  trigger: HTMLElement | null,
  opening: boolean,
  onFinish?: () => void,
) {
  if (opening) {
    surface.hidden = false;
    surface.style.visibility = "visible";
  }
  surface.style.transition = "none";
  surface.style.transformOrigin = "top left";
  morphPublicSurface(surface, trigger, opening, () => {
    surface.hidden = !opening;
    if (!opening) surface.style.visibility = "hidden";
    onFinish?.();
  });
}

/** Keep closing menus mounted until the same morph timeline finishes. */
export function usePublicPopoverMotion(
  surface: RefObject<HTMLElement | null>,
  trigger: RefObject<HTMLElement | null>,
  open: boolean,
) {
  useLayoutEffect(() => {
    const node = surface.current;
    if (!node || (!open && !node.dataset.morphPhase)) return;
    morphPublicPopover(node, trigger.current, open);
  }, [open, surface, trigger]);
}

/** Customizable native pickers retain browser selection and keyboard semantics.
 * Their pseudo-element timeline consumes the same tokens as the WAAPI surfaces. */
export function usePublicPickerMotion(select: RefObject<HTMLSelectElement | null>) {
  useLayoutEffect(() => {
    const node = select.current;
    if (!node || !CSS.supports("appearance", "base-select")) return;
    node.classList.add("public-motion-select");
    node.style.setProperty("--public-morph-duration", `${PUBLIC_MORPH_DURATION_MS}ms`);
    node.style.setProperty("--public-morph-open-ease", PUBLIC_MORPH_OPEN_EASE);
    node.style.setProperty("--public-morph-close-ease", PUBLIC_MORPH_CLOSE_EASE);
    node.style.setProperty("--public-crossfade-duration", `${PUBLIC_CROSSFADE_DURATION_MS}ms`);
    node.style.setProperty(
      "--public-morph-content-delay",
      `${PUBLIC_MORPH_DURATION_MS * PUBLIC_MORPH_CONTENT_GATE}ms`,
    );
    const preservePickerEscape = (event: KeyboardEvent) => {
      // Let the native picker consume Escape before a surrounding public
      // dialog/menu interprets the same keystroke as its own dismissal.
      if (event.key === "Escape" && node.matches(":open")) event.stopPropagation();
    };
    node.addEventListener("keydown", preservePickerEscape);
    return () => {
      node.classList.remove("public-motion-select");
      node.removeEventListener("keydown", preservePickerEscape);
    };
  }, [select]);
}

export function disposePublicDialogMotion(dialog: HTMLDialogElement) {
  motions.get(dialog)?.animations.forEach((a) => a.cancel());
  motions.delete(dialog);
}

/** Connect the existing primitive to the public timeline. Its focus trap,
 * scroll lock, stack and onClose handling stay in ResponsiveDialog. These
 * instance-local hooks never change the global prototype or admin dialogs. */
export function PublicResponsiveDialog(props: ResponsiveDialogProps) {
  const hostId = useId();
  useLayoutEffect(() => {
    const dialog = document.getElementById(hostId)?.querySelector("dialog");
    if (!dialog) return;
    const showModal = dialog.showModal;
    const close = dialog.close;
    let opener: HTMLElement | null = null;
    let returnValue: string | undefined;
    const startClose = () => {
      if (!dialog.open || dialog.dataset.morphPhase === "closing") return;
      // Reduced motion gets the crossfade, never a translate/scale exit.
      morphPublicDialog(
        dialog,
        opener,
        false,
        () => close.call(dialog, returnValue),
        matchMedia("(prefers-reduced-motion: reduce)").matches,
      );
    };
    dialog.showModal = function () {
      opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      morphPublicDialog(dialog, opener, true, undefined, undefined, () => showModal.call(dialog));
    };
    dialog.close = function (value) {
      returnValue = value;
      // An old exit timer can fire after reopening; the closing class tells
      // whether this is still a current request. Reduced exits have no timer.
      if (
        dialog.classList.contains("is-closing") ||
        matchMedia("(prefers-reduced-motion: reduce)").matches
      ) {
        startClose();
        return;
      }
      // A bare close() outside a morph is a real request (form reset, unmount,
      // an ESC the browser handled), so honour it instead of swallowing it.
      // Only an OPEN animation is worth reversing into the shared close.
      if (dialog.open && dialog.dataset.morphPhase === "opening") {
        startClose();
        return;
      }
      // Round-5 review rejected animating a bare close() on an OPEN surface.
      // Those callers are the consumers' own morph finish callbacks
      // (document-viewer-dialog, projects-list, project-details), which close
      // the element inside the callback and then tear the surface down; a second
      // deferred exit would leave a mounted dialog open for another 340ms. A
      // consumer that wants the shared exit sets `is-closing`, which the
      // observer path below already animates, and an interrupted open still
      // reverses above.
      close.call(dialog, returnValue);
    };
    const observer = new MutationObserver(() => {
      if (dialog.classList.contains("is-closing")) startClose();
      else if (dialog.open && dialog.dataset.morphPhase === "closing")
        morphPublicDialog(dialog, opener, true);
    });
    observer.observe(dialog, { attributes: true, attributeFilter: ["class"] });
    return () => {
      observer.disconnect();
      disposePublicDialogMotion(dialog);
      dialog.showModal = showModal;
      dialog.close = close;
    };
  }, [hostId]);
  return createElement(
    "div",
    { id: hostId, style: { display: "contents" } },
    createElement(ResponsiveDialog, props),
  );
}
