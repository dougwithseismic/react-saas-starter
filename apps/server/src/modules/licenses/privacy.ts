/*
 * License keys as a read-only account reads them (PRD 114, PRD 150): the
 * demo's own keys whole, everyone else's cut to their last group
 * (`•••••-…-4FQ2K`), with the buyer by their initials and their email
 * masked, and a plan's workspace by its initials. What an app named an
 * activation ("Sam's MacBook") can hold a name, so it's hidden too.
 * Statuses, products, plans, counts and dates stay.
 */
import {
  type AdminLicense,
  type AdminLicenseRow,
  maskedLicenseKey,
  type WorkspaceLicenseAnswer,
} from "@repo/contracts";
import type { Privacy } from "../../lib/demo-privacy.js";

const idsOf = (row: AdminLicenseRow) => [
  row.id,
  row.order?.id,
  row.organization?.id,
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
    organization: row.organization && {
      ...row.organization,
      name: privacy.name(row.organization.name),
    },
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

/**
 * A workspace's plan key in Account → Billing (part B): whole for the
 * demo's own workspace, cut to its last group with its instances' names
 * hidden in any other a read-only account belongs to.
 */
export function workspaceLicenseShown(
  answer: WorkspaceLicenseAnswer,
  privacy: Privacy,
  organizationId: string,
): WorkspaceLicenseAnswer {
  const license = answer.license;
  if (!license || privacy.shows(license.id, organizationId)) return answer;
  return {
    ...answer,
    license: {
      ...license,
      key: maskedLicenseKey(license.key),
      instances: license.instances.map((instance) => ({
        ...instance,
        name: privacy.text(instance.name),
      })),
    },
  };
}
