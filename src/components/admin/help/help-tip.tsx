"use client";
import { useEffect, useId, useState } from "react";
import { Popover } from "../ui/popover";
import { helpContent } from "./help-content";

export const conciseHelp: Record<string, string> = {
  "finances.balance":
    "Opening funds plus inflows, minus spending and the Semestral Budget. Approved private expenses count too.",
  "dashboard.balance":
    "Opening funds plus inflows, minus spending and the Semestral Budget. Approved private expenses count too.",
  "finances.committed":
    "Money set aside for approved plans. It reduces the balance available to spend.",
  "projects.new-slug":
    "This becomes the project's web address. Use lowercase letters, numbers and hyphens.",
  "project-editor.slug": "This is the project's web address. Changing it breaks old links.",
  "events.slug": "This is the event's web address. Changing it breaks old links.",
  "finances.publish":
    "Published expenses appear on the public site. Private expenses are visible only to officers.",
  "events.publish":
    "An event is public only when its term is public too. Publishing locks ordinary edits.",
  "project-editor.public-page":
    "The card can still expand when this is off, but visitors can’t open the separate project page.",
  "project-editor.card-details":
    "To hide the amount, timeline and committee on the card, turn off both Public page and this switch.",
  "project-editor.public-sections":
    "Choose which sections visitors can read on the project's public page. The project status always shows.",
};

export function InlineHint({ id, children }: { id: string; children: string }) {
  return (
    <small className="adm-inline-hint" id={id}>
      {children}
    </small>
  );
}

export function HelpTip({ id }: { id: string }) {
  if (!conciseHelp[id]) return null;
  return <VisibleHelpTip id={id} />;
}

function VisibleHelpTip({ id }: { id: string }) {
  const entry = helpContent[id];
  const instanceId = useId();
  const [reset, setReset] = useState(0);
  useEffect(() => {
    const onOther = (event: Event) => {
      if ((event as CustomEvent<string>).detail !== instanceId) setReset((count) => count + 1);
    };
    window.addEventListener("adm-help-open", onOther);
    return () => window.removeEventListener("adm-help-open", onOther);
  }, [instanceId]);
  if (!entry) {
    if (process.env.NODE_ENV !== "production") {
      console.error("Unknown HelpTip id: " + id);
    }
    return null;
  }
  return (
    <Popover
      key={reset}
      label={entry.title}
      onOpenChange={(open) => {
        if (open) window.dispatchEvent(new CustomEvent("adm-help-open", { detail: instanceId }));
      }}
      trigger={
        <button type="button" className="adm-help-tip" aria-label={"About " + entry.title}>
          <span className="adm-help-tip__glyph" aria-hidden="true">
            ?
          </span>
        </button>
      }
    >
      <div className="adm-help-pop">
        <p className="adm-help-pop__title" aria-hidden="true">
          {entry.title}
        </p>
        <p className="adm-help-pop__body">{conciseHelp[id]}</p>
      </div>
    </Popover>
  );
}
