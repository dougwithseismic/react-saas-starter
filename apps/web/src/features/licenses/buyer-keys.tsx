/*
 * The buyer's license keys (PRD 150, part A): on Account → Orders, each key
 * an order made, with Copy, its product, status, activations and expiry;
 * and on the page after checkout, the same in the site's own look. The
 * server answers with the signed-in buyer's own order only, or the order
 * the checkout session paid for.
 */
import type { BuyerLicense } from "@repo/contracts";
import { licenseStatusLabels } from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { accountLicensesOptions, sessionLicensesOptions } from "./queries";
import {
  activationsText,
  CopyKey,
  expiryText,
  KeyText,
  LicenseStatusBadge,
} from "./shared";
import "./licenses.css";

/** Account → Orders → an order: its keys, when it has any. */
export function AccountOrderLicenses({ orderId }: { orderId: string }) {
  const query = useQuery(accountLicensesOptions(orderId));
  const licenses = query.data?.licenses ?? [];
  if (!licenses.length) return null;
  return (
    <div className="grid gap-2">
      <span className="font-[550] text-foreground">
        {licenses.length === 1 ? "Your license key" : "Your license keys"}
      </span>
      {licenses.map((license) => (
        <div key={license.key} className="grid gap-1">
          <span className="flex flex-wrap items-center justify-between gap-2">
            <KeyText value={license.key} className="text-[13px]" />
            <CopyKey
              value={license.key}
              label={`Copy the key for ${license.product}`}
            />
          </span>
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-(--fr-text-muted)">
            {license.status !== "active" && (
              <LicenseStatusBadge status={license.status} />
            )}
            <span>{license.product}</span>
            <span>· {activationsText(license.activations)}</span>
            <span>· {expiryText(license.expiresAt)}</span>
          </span>
        </div>
      ))}
      <span className="text-(--fr-text-muted)">
        Paste a key into the app to activate it.
      </span>
    </div>
  );
}

/** Copies a key, in the site's buttons. */
function SiteCopy({ license }: { license: BuyerLicense }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<number>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return (
    <button
      type="button"
      className="site-btn lk-copy"
      aria-label={copied ? "Copied" : `Copy the key for ${license.product}`}
      onClick={() =>
        void navigator.clipboard
          ?.writeText(license.key)
          .then(() => {
            setCopied(true);
            window.clearTimeout(timer.current);
            timer.current = window.setTimeout(() => setCopied(false), 1500);
          })
          .catch(() => setCopied(false))
      }
    >
      {copied ? "Copied" : "Copy"}
    </button>
  );
}

/** The page after checkout: the keys the paid order made. */
export function CheckoutLicenses({ sessionId }: { sessionId: string }) {
  const query = useQuery({
    ...sessionLicensesOptions(sessionId),
    enabled: Boolean(sessionId),
  });
  const licenses = query.data?.licenses ?? [];
  if (!licenses.length) return null;
  return (
    <section className="lk-keys" aria-label="License keys">
      <p className="lk-title">
        {licenses.length === 1 ? "Your license key" : "Your license keys"}
      </p>
      <ul className="lk-list">
        {licenses.map((license) => (
          <li key={license.key} className="lk-key">
            <span className="lk-text">
              <code className="lk-code">{license.key}</code>
              <span className="ct-includes">
                {license.product}
                {license.status !== "active"
                  ? ` · ${licenseStatusLabels[license.status]}`
                  : ""}
                {license.activations.limit !== null
                  ? ` · on ${license.activations.limit} device${license.activations.limit === 1 ? "" : "s"}`
                  : ""}
                {license.expiresAt ? ` · ${expiryText(license.expiresAt)}` : ""}
              </span>
            </span>
            <SiteCopy license={license} />
          </li>
        ))}
      </ul>
      <p className="ct-fine">
        They're in your receipt too, and in your account under Orders if you
        have one.
      </p>
    </section>
  );
}
