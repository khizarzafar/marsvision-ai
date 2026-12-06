"use client";

import { useSyncExternalStore } from "react";
import Icon from "./Icon";

// The theme lives on <html data-theme="...">. A tiny script in layout.tsx sets it before the
// page paints (no light flash for dark-mode users); this button flips it and remembers it.

function subscribe(cb: () => void) {
  const obs = new MutationObserver(cb);
  obs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  return () => obs.disconnect();
}

export default function ThemeToggle() {
  const theme = useSyncExternalStore(
    subscribe,
    () => document.documentElement.dataset.theme ?? "light",
    () => "light",
  );
  const next = theme === "dark" ? "light" : "dark";
  return (
    <button type="button" className="btn btn-sm icon-btn" aria-label={`Switch to ${next} theme`}
      title={`Switch to ${next} theme`}
      onClick={() => {
        document.documentElement.dataset.theme = next;
        try {
          localStorage.setItem("mv-theme", next);
        } catch {
          /* private mode: just don't remember */
        }
      }}>
      <Icon name={theme === "dark" ? "sun" : "moon"} />
    </button>
  );
}
