/*
 * License keys as a read-only account reads them (PRD 114, PRD 150): the
 * demo's own keys whole, everyone else's cut to their last group
 * (`•••••-…-4FQ2K`), with the buyer by their initials and their email
 * masked. What an app named an activation ("Sam's MacBook") can hold a
 * name, so it's hidden too. Statuses, products, counts and dates stay.
 */
import {
  type AdminLicense,
  type AdminLicenseRow,
  maskedLicenseKey,
} from "@repo/contracts";
import type { Privacy } from "../../lib/demo-privacy.js";

const idsOf = (row: AdminLicenseRow) => [
  row.id,
  row.order.id,
  row.buyer.userId,
];

export function licenseRowShown<T extends AdminLicenseRow>(
  row: T,
  privacy: Privacy,
): T {
  if (privacy.shows(...idsOf(row))) return row;
  return {
    ...row,
    key: maskedLicenseKey(row.key),
    buyer: {
      ...row.buyer,
      name: privacy.name(row.buyer.name),
      email: privacy.email(row.buyer.email),
    },
  };
}

export function licenseShown(
  license: AdminLicense,
  privacy: Privacy,
): AdminLicense {
  const ids = idsOf(license);
  const row = licenseRowShown(license, privacy);
  if (row === license) return license;
  return {
    ...row,
    instances: license.instances.map((instance) => ({
      ...instance,
      name: privacy.text(instance.name, ...ids),
      removedBy: instance.removedBy && {
        ...instance.removedBy,
        name: privacy.name(instance.removedBy.name, instance.removedBy.id),
      },
    })),
  };
}
