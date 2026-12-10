/*
 * License keys' shared pieces in the workshop (PRD 150): a key's status
 * badge, and a key as it's written, whole or cut to its last group as the
 * read-only demo reads someone else's.
 */
import { workshop } from "@repo/ui/workshop";
import type { ReactNode } from "react";
import { KeyText, LicenseStatusBadge } from "./shared";

const narrow = (children: ReactNode) => (
  <div className="grid max-w-64">{children}</div>
);

export default {
  LicenseStatusBadge: workshop(LicenseStatusBadge, {
    states: {
      default: { status: "active" },
      expired: { status: "expired" },
      disabled: { status: "disabled" },
      refunded: { status: "refunded" },
    },
  }),
  KeyText: workshop(KeyText, {
    frame: narrow,
    states: {
      default: { value: "K7QF2-9XHMA-4D2RT-W8NPE-4FQ2K" },
      masked: { value: "•••••-…-4FQ2K" },
    },
  }),
};
