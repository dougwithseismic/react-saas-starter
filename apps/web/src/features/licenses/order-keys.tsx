/*
 * An order's license keys (PRD 150, part A), on its page in Admin → Store →
 * Orders: each key with its product, status and activations, a Copy button
 * and a link to the key's page. Nothing shows for an order without keys.
 */
import { SettingsCard } from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { orderLicensesOptions } from "./queries";
import {
  activationsText,
  CopyKey,
  expiryText,
  KeyText,
  LicenseStatusBadge,
} from "./shared";

export function OrderLicenses({ orderId }: { orderId: string }) {
  const query = useQuery(orderLicensesOptions(orderId));
  const licenses = query.data?.licenses ?? [];
  if (!licenses.length) return null;
  return (
    <SettingsCard
      title={licenses.length === 1 ? "License key" : "License keys"}
    >
      <ul className="grid gap-3">
        {licenses.map((license, index) => (
          <li
            key={license.id}
            className={
              index > 0
                ? "grid gap-1 border-(--fr-card-border) border-t pt-3"
                : "grid gap-1"
            }
          >
            <span className="flex flex-wrap items-center justify-between gap-2">
              <Link
                to="/admin/store/licenses/$licenseId"
                params={{ licenseId: license.id }}
                className="min-w-0 hover:underline"
              >
                <KeyText value={license.key} />
              </Link>
              {!license.key.startsWith("•") && (
                <CopyKey
                  value={license.key}
                  label={`Copy the key for ${license.product.title}`}
                />
              )}
            </span>
            <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-(--fr-text-muted)">
              <LicenseStatusBadge status={license.status} />
              <span>{license.product.title}</span>
              <span>· {activationsText(license.activations)}</span>
              <span>· {expiryText(license.expiresAt)}</span>
            </span>
          </li>
        ))}
      </ul>
    </SettingsCard>
  );
}
