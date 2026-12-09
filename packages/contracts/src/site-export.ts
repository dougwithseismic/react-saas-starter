/*
 * Export what you own (PRD 134, part A): the site's orders, customers,
 * course students and community members as CSV, for an admin to take
 * anywhere. Each is a download the server builds on the request from
 * what's stored; the demo's sample rows are left out. They carry people's
 * names and addresses, so they're in `csvExports.people` (admin.ts): the
 * read-only demo is refused them and its buttons are off.
 */

export const siteExportKinds = [
  "orders",
  "customers",
  "students",
  "members",
] as const;
export type SiteExportKind = (typeof siteExportKinds)[number];

/** Where each downloads. */
export const siteExportPaths = {
  orders: "/api/admin/exports/orders",
  customers: "/api/admin/exports/customers",
  students: "/api/admin/exports/students",
  members: "/api/admin/exports/members",
} as const satisfies Record<SiteExportKind, string>;

/** The file's name: `orders-2026-12-09.csv`, dated in UTC. */
export const siteExportFileName = (kind: SiteExportKind, at: Date) =>
  `${kind}-${at.toISOString().slice(0, 10)}.csv`;
