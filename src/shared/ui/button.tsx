import type { ButtonHTMLAttributes } from "react";
import { LoaderCircle } from "lucide-react";

export function Button({
  children,
  variant = "primary",
  loading = false,
  className = "",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "ghost";
  loading?: boolean;
}) {
  return (
    <button className={`button button--${variant} ${className}`} {...props}>
      {loading ? <LoaderCircle aria-hidden="true" className="button__spinner" size={16} /> : null}
      {children}
    </button>
  );
}
