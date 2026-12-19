"use client";

import { createContext, useContext, type ReactNode } from "react";
import {
  DEFAULT_SITE_SETTINGS,
  optionLabel,
  type OptionListKey,
  type SiteSettings,
} from "@/domain/site-settings";

const ListsContext = createContext<SiteSettings>(DEFAULT_SITE_SETTINGS);
export function ListsProvider({
  settings,
  children,
}: {
  settings: SiteSettings;
  children: ReactNode;
}) {
  return <ListsContext.Provider value={settings}>{children}</ListsContext.Provider>;
}
export function useOptionSettings() {
  return useContext(ListsContext);
}
export function OptionLabel({ list, value }: { list: OptionListKey; value: string }) {
  return optionLabel(useOptionSettings(), list, value);
}
