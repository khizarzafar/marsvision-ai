"use client";

import { useCountUp, useReveal } from "@/hooks/useMotion";

/** A number that counts up from zero when it scrolls into view. */
export default function AnimatedCounter({ value, decimals = 0, prefix = "", suffix = "", label }: {
  value: number;
  decimals?: number;
  prefix?: string;
  suffix?: string;
  label: string;
}) {
  const { ref, visible } = useReveal<HTMLDivElement>(0.4);
  const shown = useCountUp(value, visible);
  return (
    <div ref={ref} className="neu lift center" style={{ padding: "1.4rem 1rem" }}>
      {/* screen readers get the final value straight away, not every animation frame */}
      <div className="mono" aria-hidden style={{ fontSize: "2.2rem", fontWeight: 700, color: "var(--accent)" }}>
        {prefix}{shown.toFixed(decimals)}{suffix}
      </div>
      <span className="sr-only">{prefix}{value.toFixed(decimals)}{suffix}</span>
      <div className="muted small">{label}</div>
    </div>
  );
}
