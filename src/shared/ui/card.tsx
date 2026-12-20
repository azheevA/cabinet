import type { HTMLAttributes } from "react";

export function Card({ children, className = "", ...props }: HTMLAttributes<HTMLElement>) {
  return <section className={`surface-card ${className}`} {...props}>{children}</section>;
}
