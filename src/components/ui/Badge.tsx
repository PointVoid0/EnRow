import type { ReactNode } from "react";

type Tone = "neutral" | "blue" | "green" | "amber" | "red";

const TONE_CLASSES: Record<Tone, string> = {
  neutral: "bg-subtle/90 text-ink border-border",
  blue: "bg-ice text-accent border-slate-blue/70",
  green: "bg-emerald-50 text-emerald-800 border-emerald-300",
  amber: "bg-amber-50 text-amber-800 border-amber-300",
  red: "bg-red-50 text-red-800 border-red-300",
};

export function Badge({
  tone = "neutral",
  children,
  className = "",
}: {
  tone?: Tone;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-0.5 text-xs font-semibold tracking-tight ${TONE_CLASSES[tone]} ${className}`}
    >
      {children}
    </span>
  );
}
