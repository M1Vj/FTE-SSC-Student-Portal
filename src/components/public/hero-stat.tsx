"use client";

import { useEffect, useState } from "react";

const pesoCompact = new Intl.NumberFormat("en-PH", {
  style: "currency",
  currency: "PHP",
  notation: "compact",
  maximumFractionDigits: 1,
});

const pesoFull = new Intl.NumberFormat("en-PH", {
  style: "currency",
  currency: "PHP",
  minimumFractionDigits: 2,
});

export function formatHeroStat(value: number, format: "peso" | "count") {
  return format === "peso" ? pesoCompact.format(value / 100) : String(Math.round(value));
}

export function HeroStat({
  label,
  value,
  format,
  index,
}: Readonly<{
  label: string;
  value: number | null;
  format: "peso" | "count";
  index: number;
}>) {
  const [shown, setShown] = useState(value ?? 0);

  useEffect(() => {
    if (value === null) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let frame = 0;
    const duration = 1200;
    const delay = 520 + index * 120;
    const start = performance.now() + delay;
    const tick = (now: number) => {
      const progress = Math.min(1, Math.max(0, (now - start) / duration));
      const eased = 1 - Math.pow(1 - progress, 4);
      setShown(value * eased);
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value, index]);

  return (
    <div className="home-hero-stat" style={{ "--stat-index": index } as React.CSSProperties}>
      <dt>{label}</dt>
      <dd title={value !== null && format === "peso" ? pesoFull.format(value / 100) : undefined}>
        {value === null ? "—" : formatHeroStat(shown, format)}
      </dd>
    </div>
  );
}
