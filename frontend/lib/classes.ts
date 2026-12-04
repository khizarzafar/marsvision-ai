import type { ClassName } from "./types";

// The four terrain classes, in model output order, with the same colours as the masks.
export const CLASSES: { key: ClassName; label: string; color: string; meaning: string }[] = [
  { key: "soil", label: "Soil", color: "#f2a600", meaning: "Fine-grained ground, usually safe to drive" },
  { key: "bedrock", label: "Bedrock", color: "#257de0", meaning: "Solid exposed rock surface, drivable but rough" },
  { key: "sand", label: "Sand", color: "#00b894", meaning: "Loose sand that can trap wheels" },
  { key: "big_rock", label: "Big rock", color: "#ec4647", meaning: "Loose boulders: obstacles to avoid" },
];

export const CLASS_LABEL: Record<ClassName, string> = Object.fromEntries(
  CLASSES.map((c) => [c.key, c.label]),
) as Record<ClassName, string>;

export const SPLIT_LABEL: Record<string, string> = {
  test_min3: "Expert test (≥3 agree, primary)",
  test_min2: "Expert test (≥2 agree)",
  test_min1: "Expert test (≥1 labelled)",
  test_min3_uncleaned: "Expert test ≥3, before cleaning",
  train: "Training images",
};

export const pct = (v: number | null | undefined, digits = 1) =>
  v === null || v === undefined ? "–" : `${(v * 100).toFixed(digits)}%`;

export const num = (v: number | null | undefined, digits = 3) =>
  v === null || v === undefined ? "–" : v.toFixed(digits);

export const dateTime = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
