import type { ButtonHTMLAttributes } from "react";

type Variant = "default" | "primary" | "ghost" | "danger";

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: "md" | "sm";
  loading?: boolean;
}

/** Neumorphic button. While `loading`, it is disabled and announces the busy state. */
export default function Button({ variant = "default", size = "md", loading = false, className = "",
  children, disabled, type = "button", ...rest }: Props) {
  const classes = ["btn", variant !== "default" && `btn-${variant}`, size === "sm" && "btn-sm", className]
    .filter(Boolean)
    .join(" ");
  return (
    <button type={type} className={classes} disabled={disabled || loading} aria-busy={loading} {...rest}>
      {loading && <span className="spinner" style={{ width: 18, height: 18, borderWidth: 3 }} aria-hidden />}
      {children}
    </button>
  );
}
