"use client";

import { useLayoutEffect, useRef, type ReactNode } from "react";
import { Tabs } from "@/components/admin/ui";
import { content, settingsHelpId } from "../help/content/settings";
import {
  availableSettingsTabs,
  isSiteSettingsTab,
  resolveSettingsTab,
  type SettingsCapabilities,
  type SettingsTab,
  type SiteSettingsTab,
} from "./settings-tab-state";

export function SettingsTabs({
  activeTab,
  onChange,
  capabilities,
  dirty,
  panelDirty,
  panels,
  action,
  disabled,
  renderSiteForm,
}: {
  activeTab: SettingsTab;
  onChange: (id: SettingsTab) => void;
  capabilities: SettingsCapabilities;
  dirty: Record<SiteSettingsTab, boolean>;
  panelDirty?: boolean;
  panels: Record<SettingsTab, ReactNode>;
  action: ReactNode;
  disabled: boolean;
  renderSiteForm: (panels: ReactNode) => ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const items = availableSettingsTabs(capabilities);
  const helpId = settingsHelpId(activeTab);
  const help = content[helpId];
  // The shared kit accepts text labels; augment its buttons without changing
  // the kit API or replacing its keyboard and mounted-panel behavior.
  useLayoutEffect(() => {
    ref.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]').forEach((button, index) => {
      const item = items[index];
      if (!item) return;
      const unsaved = isSiteSettingsTab(item.id)
        ? dirty[item.id]
        : item.id === activeTab && !!panelDirty;
      button.setAttribute("aria-label", `${item.label}${unsaved ? ", unsaved changes" : ""}`);
      button.dataset.unsaved = String(unsaved);
    });
  }, [items, dirty, panelDirty, activeTab]);

  useLayoutEffect(() => {
    const button = ref.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
    const row = button?.parentElement;
    if (!button || !row) return;
    const buttonBox = button.getBoundingClientRect();
    const rowBox = row.getBoundingClientRect();
    if (buttonBox.left < rowBox.left) row.scrollLeft -= rowBox.left - buttonBox.left;
    else if (buttonBox.right > rowBox.right) row.scrollLeft += buttonBox.right - rowBox.right;
  }, [activeTab]);

  return (
    <div ref={ref} className="admin-settings-tabs">
      <div className="admin-settings-page-action">{action}</div>
      <Tabs
        label="Settings sections"
        activeId={activeTab}
        onChange={(id) => onChange(resolveSettingsTab(id, capabilities))}
        disabled={disabled}
        renderPanels={(tabPanels) => {
          const site = tabPanels.filter(({ id }) => isSiteSettingsTab(id));
          const administration = tabPanels.filter(({ id }) => !isSiteSettingsTab(id));
          return (
            <>
              {renderSiteForm(site.map(({ content }) => content))}
              {administration.map(({ content }) => content)}
            </>
          );
        }}
        items={items.map((item) => ({
          ...item,
          label: item.short,
          ariaLabel: item.label,
          content: (
            <div className="admin-settings-content">
              {item.id === activeTab && help ? (
                <details data-tour="settings-help" data-help-id={helpId}>
                  <summary className="admin-settings-section-link">About {help.title}</summary>
                  <p className="admin-settings-hint">
                    {help.what} {help.publicSees}
                  </p>
                </details>
              ) : null}
              {panels[item.id]}
            </div>
          ),
        }))}
      />
    </div>
  );
}
