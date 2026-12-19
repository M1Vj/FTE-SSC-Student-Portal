"use client";
import { useState, useSyncExternalStore } from "react";
import { MEETING_VIEW_KEY, parseMeetingView, type MeetingView } from "./calendar-helpers";
function readPreference() {
  try {
    return parseMeetingView(localStorage.getItem(MEETING_VIEW_KEY));
  } catch {
    return null;
  }
}
function subscribe(notify: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key === MEETING_VIEW_KEY || event.key === null) notify();
  };
  window.addEventListener("storage", onStorage);
  return () => window.removeEventListener("storage", onStorage);
}
const serverPreference = () => undefined;
export function useMeetingView(compact: boolean) {
  const remembered = useSyncExternalStore(subscribe, readPreference, serverPreference);
  const [choice, setChoice] = useState<MeetingView | null>(null);
  return {
    view: choice ?? remembered ?? (compact ? "list" : "calendar"),
    ready: remembered !== undefined,
    chooseView(view: MeetingView) {
      setChoice(view);
      try {
        localStorage.setItem(MEETING_VIEW_KEY, view);
      } catch {
        return;
      }
    },
  };
}
