/*
 * Where each source's designs are managed (PRD 155, part C; PRD 156, part
 * A2): Admin → Events → Designs, Admin → Store → Designs.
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
  ) : (
    <Link
      to="/admin/store/designs"
      search={source === "category" ? { kind: source } : {}}
    >
      {children}
    </Link>
  );
}
