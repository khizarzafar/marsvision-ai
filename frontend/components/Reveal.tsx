"use client";

import { createElement } from "react";
import { useReveal } from "@/hooks/useMotion";

/** Fades and slides its children in when they scroll into view. */
export default function Reveal({ children, delay = 0, as = "div", className = "" }: {
  children: React.ReactNode;
  delay?: number;
  as?: "div" | "section" | "li" | "article";
  className?: string;
}) {
  const { ref, visible } = useReveal<HTMLElement>();
  // createElement lets the same component render a <div>, <section>, <li> or <article>.
  return createElement(as, {
    ref,
    className: `reveal ${visible ? "is-visible" : ""} ${className}`,
    style: { transitionDelay: `${delay}ms` },
  }, children);
}
