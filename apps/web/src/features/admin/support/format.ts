/*
 * Words and times Admin → Support shows (PRD 140): who a customer is, a
 * row's preview and a course's progress. Times are in ../../support/format.ts.
 */
import type {
  SupportCustomer,
  SupportListItem,
  SupportSurface,
} from "@repo/contracts";

/** The customer's name, else their email, else "Visitor". */
export function customerName(customer: SupportCustomer) {
  return customer.name?.trim() || customer.email?.trim() || "Visitor";
}

/**
 * Signed in (their account) or a visitor (the bubble's cookie), or gone:
 * their account was deleted (PRD 143).
 */
export const customerKind = (customer: SupportCustomer) =>
  customer.deleted ? "Deleted" : customer.userId ? "Signed in" : "Visitor";

export const surfaceLabels: Record<SupportSurface, string> = {
  site: "Site",
  app: "App",
};

/** A row's last line: "Team:" for the team's reply, "Note:" for a note. */
export function previewText(
  item: Pick<SupportListItem, "preview" | "previewKind">,
) {
  const text = item.preview.replace(/\s+/g, " ").trim();
  if (item.previewKind === "team") return `Team: ${text}`;
  if (item.previewKind === "note") return `Note: ${text}`;
  return text;
}

/** A course's progress (a share, 0–1) as a whole percent. */
export function percent(progress: number) {
  return Math.max(0, Math.min(100, Math.round(progress * 100)));
}
