"use client";
import { usePublicTheme } from "@/components/public/theme-provider";
export function PaymentThemeButton() {
  const { resolved, toggle } = usePublicTheme();
  return (
    <button className="pay-theme" type="button" onClick={(e) => toggle(e.currentTarget)}>
      Switch to {resolved === "dark" ? "light" : "dark"} theme
    </button>
  );
}
