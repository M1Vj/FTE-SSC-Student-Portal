import { expect, type Page } from "@playwright/test";

export async function selectSettingsTab(page: Page, label: string) {
  const tab = page.getByRole("tab", { name: new RegExp(`^${label}(, unsaved changes)?$`) });
  if ((await tab.getAttribute("aria-selected")) !== "true") await tab.click();
  await expect(tab).toHaveAttribute("aria-selected", "true");
}

export async function revealSettingsField(page: Page, name: string) {
  await selectSettingsTab(
    page,
    name.startsWith("footer") || name === "boardTitle" || name === "tagline"
      ? "Footer"
      : "Homepage",
  );
}
