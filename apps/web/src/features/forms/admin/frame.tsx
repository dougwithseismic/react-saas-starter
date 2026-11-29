/*
 * The site's look inside the admin: forms preview in the template's fonts,
 * colours and buttons, exactly as a Form block shows them.
 */
import { cn } from "@repo/ui";
import type { CSSProperties, ReactNode } from "react";
import "@fontsource-variable/dm-sans";
import "@fontsource-variable/rethink-sans";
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
