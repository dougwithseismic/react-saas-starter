/*
 * The site's look inside the admin: forms preview in the template's fonts,
 * colours and buttons, exactly as a Form block shows them. Inter comes with
 * the UI package and Tanker with the kit's stylesheet.
 */
import { cn } from "@repo/ui";
import type { CSSProperties, ReactNode } from "react";
import "../../site/kit/site.css";

export function SiteFrame({
  tone = "light",
  className,
  style,
  children,
}: {
  tone?: "light" | "dark";
  className?: string;
  style?: CSSProperties;
  children: ReactNode;
}) {
  return (
    <div
      className={cn("site", className)}
      style={{ background: tone === "dark" ? "var(--deep)" : "#fff", ...style }}
    >
      {children}
    </div>
  );
}
