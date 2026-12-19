"use client";

import { createContext, useContext, type ReactNode } from "react";
import { DEFAULT_SITE_SETTINGS, type SiteSettings } from "@/domain/site-settings";

const PublicCopyContext = createContext<SiteSettings>(DEFAULT_SITE_SETTINGS);

export function PublicCopyProvider({
  settings,
  children,
}: Readonly<{ settings: SiteSettings; children?: ReactNode }>) {
  return <PublicCopyContext.Provider value={settings}>{children}</PublicCopyContext.Provider>;
}

export function usePublicCopy(): SiteSettings {
  return useContext(PublicCopyContext);
}
