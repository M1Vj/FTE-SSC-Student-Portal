"use client";

import { useSyncExternalStore } from "react";
import { siteUrl } from "@/lib/site-url";

const subscribe = () => () => undefined;
const browserOrigin = () => window.location.origin;

// A stable server snapshot avoids a hydration mismatch on preview aliases.
export function useDocumentOrigin() {
  return useSyncExternalStore(subscribe, browserOrigin, siteUrl);
}
