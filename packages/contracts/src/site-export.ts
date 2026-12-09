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

/**
 * Everything (PRD 134, part B): one zip of the whole business, the four
 * lists above beside the site's products, courses, pages, newsletter,
 * affiliates and community. Asking queues a `data_exports` row of kind
 * `site`, built off the request like PRD 71's exports and emailed to the
 * admin who asked; `GET` is the newest one and how many more may be asked
 * for today, for every admin, since it's the site's. It's in
 * `csvExports.people`, so the read-only demo is refused it.
 */
export const siteZipPath = "/api/admin/exports/site";

/** The zip's name: `site-export-2026-12-09.zip`, dated in UTC. */
export const siteZipFileName = (at: Date) =>
  `site-export-${at.toISOString().slice(0, 10)}.zip`;
