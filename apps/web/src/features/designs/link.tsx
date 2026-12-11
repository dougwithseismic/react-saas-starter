/*
 * Where each source's designs are managed (PRD 155, part C; PRD 156, parts
 * A2 and C2): Admin → Events → Designs, Admin → Store → Designs, Admin →
 * Courses → Designs.
 */
import type { DesignSourceId } from "@repo/contracts";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

/** A link to a source's Designs around what's given, for `Button asChild`. */
export function designsLink(source: DesignSourceId, children: ReactNode) {
  return source === "event" ? (
    <Link to="/admin/events" search={{ tab: "designs" }}>
      {children}
    </Link>
  ) : source === "course" ? (
    <Link to="/admin/courses" search={{ tab: "designs" }}>
      {children}
    </Link>
  ) : (
    <Link
      to="/admin/store/designs"
      search={source === "category" ? { kind: source } : {}}
    >
      {children}
    </Link>
  );
}
