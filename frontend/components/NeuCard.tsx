import type { HTMLAttributes } from "react";

interface Props extends HTMLAttributes<HTMLElement> {
  as?: "section" | "article" | "div";
  inset?: boolean;   // pressed-in look instead of raised
  hover?: boolean;   // lift on hover
  title?: string;
  subtitle?: string;
  actions?: React.ReactNode;
}

/** The basic neumorphic surface every panel of the app is built from. */
export default function NeuCard({ as: Tag = "section", inset = false, hover = false, title, subtitle,
  actions, className = "", children, ...rest }: Props) {
  const classes = [inset ? "neu-inset" : "neu", hover && "lift", className].filter(Boolean).join(" ");
  return (
    <Tag className={classes} {...rest}>
      {(title || actions) && (
        <header className="row-between" style={{ marginBottom: "1rem" }}>
          <div>
            {title && <h3 style={{ marginBottom: subtitle ? "0.2rem" : 0 }}>{title}</h3>}
            {subtitle && <p className="muted small" style={{ margin: 0 }}>{subtitle}</p>}
          </div>
          {actions}
        </header>
      )}
      {children}
    </Tag>
  );
}
