/*
 * License keys (PRD 150, part A): a download or a bundle can issue a key
 * with each unit sold, which the seller's own app checks with three public
 * calls (validate, activate, deactivate). The key is the secret: no sign-in,
 * open to any origin. Keys are issued by the store's order writer when
 * Stripe's webhook marks an order paid, revoked by a full refund, and
 * disabled or re-enabled by an admin in Admin → Store → Licenses.
 */
import { z } from "zod";

/**
 * The key's characters: digits and capitals without the look-alikes (0, 1,
 * I and O). Thirty-two of them, so each random byte maps to one evenly.
 */
export const licenseKeyAlphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
/** Five groups of five: `K7QF2-9XHMA-…`. */
export const licenseKeyGroups = 5;
export const licenseKeyGroupLength = 5;
export const licenseKeyLength = licenseKeyGroups * licenseKeyGroupLength;

const keyCharacters = new RegExp(`^[${licenseKeyAlphabet}]+$`);

/**
 * A key as written (`K7QF2-…`) from what someone typed or pasted: any case,
 * spaces and dashes anywhere. Null when it can't be one of ours.
 */
export function normaliseLicenseKey(input: string): string | null {
  const bare = input.toUpperCase().replace(/[\s-]+/g, "");
  if (bare.length !== licenseKeyLength || !keyCharacters.test(bare))
    return null;
  const groups: string[] = [];
  for (let at = 0; at < bare.length; at += licenseKeyGroupLength)
    groups.push(bare.slice(at, at + licenseKeyGroupLength));
  return groups.join("-");
}

/** `•••••-…-4FQ2K`: a key as the read-only demo account sees someone else's. */
export function maskedLicenseKey(key: string): string {
  const last = key.split("-").at(-1) ?? "";
  return `•••••-…-${last}`;
}

/** `…-4FQ2K`: how an admin's note or the audit log names a key. */
export const licenseKeyEnding = (key: string) =>
  `…-${key.split("-").at(-1) ?? ""}`;

export const licenseStatuses = [
  "active",
  "expired",
  "disabled",
  "refunded",
] as const;
export type LicenseStatus = (typeof licenseStatuses)[number];
export const licenseStatusLabels: Record<LicenseStatus, string> = {
  active: "Active",
  expired: "Expired",
  disabled: "Disabled",
  refunded: "Refunded",
};

/**
 * A key's status: refunded (a full refund revoked it) over disabled (an
 * admin turned it off, or its order closed: cancelled, a payment plan
 * stopped, or its line taken back) over expired (past its date) over active.
 */
export function licenseStatusOf(
  key: {
    revokedAt: Date | string | null;
    disabledAt: Date | string | null;
    expiresAt: Date | string | null;
    /** Its order or line is closed, the way a download closes. */
    closed?: boolean | null;
  },
  now: Date = new Date(),
): LicenseStatus {
  if (key.revokedAt) return "refunded";
  if (key.disabledAt || key.closed) return "disabled";
  if (key.expiresAt && new Date(key.expiresAt).getTime() <= now.getTime())
    return "expired";
  return "active";
}

export const licenseLimits = {
  /** The most activations a key can allow. Blank is unlimited. */
  activationLimit: 10_000,
  /** The longest a key can last, in days (100 years). */
  days: 36_500,
  /** What an app calls the device or install it activates. */
  instanceName: 200,
  instanceId: 100,
  /** What the public calls read as a key before checking it. */
  keyInput: 100,
  /** Keys made for one order line: its quantity, at most. */
  perLine: 100,
} as const;

/** The product kinds that can issue keys. */
export const licenseProductKinds = ["digital", "bundle"] as const;
export const issuesLicenseKeys = (kind: string) =>
  (licenseProductKinds as readonly string[]).includes(kind);

/** A product's setting, as Admin → Store → a product saves it. */
export const licenseSettingInputSchema = z
  .object({
    enabled: z.boolean(),
    /** Null: unlimited. */
    activationLimit: z
      .number()
      .int()
      .min(1, "Allow at least one activation, or leave it blank")
      .max(
        licenseLimits.activationLimit,
        `At most ${licenseLimits.activationLimit.toLocaleString("en-GB")} activations`,
      )
      .nullable(),
    /** Null: forever. Otherwise days from the order. */
    days: z
      .number()
      .int()
      .min(1, "A key lasts at least a day")
      .max(licenseLimits.days, "A key lasts at most 100 years")
      .nullable(),
  })
  .strict();
export type LicenseSettingInput = z.infer<typeof licenseSettingInputSchema>;

export const licenseSettingSchema = licenseSettingInputSchema.extend({
  productId: z.string(),
  /** Keys this product has issued so far. */
  issued: z.number().int(),
});
export type LicenseSetting = z.infer<typeof licenseSettingSchema>;

// --- The public calls ------------------------------------------------------

const keyInput = z
  .string({ error: "Send the license key as `key`" })
  .max(licenseLimits.keyInput, "That isn't a license key");
const instanceInput = z
  .string({ error: "Send the instance id as `instance`" })
  .trim()
  .min(1, "Send the instance id as `instance`")
  .max(licenseLimits.instanceId, "That isn't an instance id");

export const licenseValidateInputSchema = z.object({
  key: keyInput,
  /** An instance `activate` returned: whether it's still active. */
  instance: instanceInput.optional(),
});
export type LicenseValidateInput = z.infer<typeof licenseValidateInputSchema>;

export const licenseActivateInputSchema = z.object({
  key: keyInput,
  /** The device or install, as the app names it ("Sam's MacBook"). */
  name: z
    .string({ error: "Send a name for this activation as `name`" })
    .trim()
    .min(1, "Send a name for this activation as `name`")
    .max(
      licenseLimits.instanceName,
      `Keep the name under ${licenseLimits.instanceName} characters`,
    ),
});
export type LicenseActivateInput = z.infer<typeof licenseActivateInputSchema>;

export const licenseDeactivateInputSchema = z.object({
  key: keyInput,
  instance: instanceInput,
});
export type LicenseDeactivateInput = z.infer<
  typeof licenseDeactivateInputSchema
>;

export const licenseInstanceSchema = z.object({
  id: z.string(),
  name: z.string(),
  active: z.boolean(),
  activatedAt: z.string(),
});
export type LicenseInstance = z.infer<typeof licenseInstanceSchema>;

/** What a key is, as the public calls answer: never who bought it. */
export const publicLicenseSchema = z.object({
  status: z.enum(licenseStatuses),
  product: z.object({ id: z.string().nullable(), name: z.string() }),
  /** Null: it never expires. */
  expiresAt: z.string().nullable(),
  activations: z.object({
    used: z.number().int(),
    /** Null: unlimited. */
    limit: z.number().int().nullable(),
  }),
});
export type PublicLicense = z.infer<typeof publicLicenseSchema>;

export const licenseAnswerSchema = z.object({
  /** Active, and (when an instance was sent) that instance active on it. */
  valid: z.boolean(),
  license: publicLicenseSchema,
  /** The instance sent or made; null when none was, or it isn't this key's. */
  instance: licenseInstanceSchema.nullable(),
});
export type LicenseAnswer = z.infer<typeof licenseAnswerSchema>;

/** The codes in a failed call's `error.code`, besides the usual ones. */
export const licenseErrorCodes = {
  notFound: "LICENSE_NOT_FOUND",
  instanceNotFound: "INSTANCE_NOT_FOUND",
  limitReached: "ACTIVATION_LIMIT_REACHED",
  expired: "LICENSE_EXPIRED",
  disabled: "LICENSE_DISABLED",
  refunded: "LICENSE_REFUNDED",
  rateLimited: "RATE_LIMITED",
} as const;

/** "This key is active on 3 of 3 devices, its limit: …" */
export const activationLimitMessage = (limit: number) =>
  `This key can be active on ${limit} ${limit === 1 ? "device" : "devices"} at once, and it already is. Deactivate one to use it here.`;

// --- Admin → Store → Licenses -------------------------------------------

export const licenseFilters = licenseStatuses;
export const adminLicenseListQuerySchema = z.object({
  q: z.string().trim().max(200).optional(),
  status: z.enum(licenseStatuses).optional(),
  /** One product's keys. */
  product: z.string().trim().max(200).optional(),
  page: z.coerce.number().int().min(1).max(1000).default(1),
});
export type AdminLicenseListQuery = z.input<typeof adminLicenseListQuerySchema>;

export const adminLicenseRowSchema = z.object({
  id: z.string(),
  /** Whole for an admin; cut to its last group for the read-only demo. */
  key: z.string(),
  status: z.enum(licenseStatuses),
  product: z.object({ id: z.string().nullable(), title: z.string() }),
  order: z.object({ id: z.string(), number: z.number().int() }),
  buyer: z.object({
    userId: z.string().nullable(),
    name: z.string().nullable(),
    email: z.string().nullable(),
  }),
  activations: z.object({
    used: z.number().int(),
    limit: z.number().int().nullable(),
  }),
  expiresAt: z.string().nullable(),
  disabledAt: z.string().nullable(),
  revokedAt: z.string().nullable(),
  /** The last time an app checked it. */
  checkedAt: z.string().nullable(),
  createdAt: z.string(),
});
export type AdminLicenseRow = z.infer<typeof adminLicenseRowSchema>;

export const adminLicenseListSchema = z.object({
  items: z.array(adminLicenseRowSchema),
  total: z.number().int(),
  pageSize: z.number().int(),
  counts: z.object({
    all: z.number().int(),
    active: z.number().int(),
    expired: z.number().int(),
    disabled: z.number().int(),
    refunded: z.number().int(),
  }),
});
export type AdminLicenseList = z.infer<typeof adminLicenseListSchema>;

export const adminActivationSchema = z.object({
  id: z.string(),
  /** The app's name for it: a device, an install. */
  name: z.string(),
  activatedAt: z.string(),
  /** When it was deactivated: by the app, or an admin removing it. */
  deactivatedAt: z.string().nullable(),
  removedBy: z.object({ id: z.string(), name: z.string() }).nullable(),
});
export type AdminActivation = z.infer<typeof adminActivationSchema>;

export const adminLicenseSchema = adminLicenseRowSchema.extend({
  /** Newest first: the active ones and the last 50 that ended. */
  instances: z.array(adminActivationSchema),
});
export type AdminLicense = z.infer<typeof adminLicenseSchema>;

export const adminLicenseChangeSchema = z.object({
  license: adminLicenseSchema,
  message: z.string(),
});
export type AdminLicenseChange = z.infer<typeof adminLicenseChangeSchema>;

/** An order's keys, on its page in Admin → Store → Orders. */
export const adminOrderLicensesSchema = z.object({
  licenses: z.array(adminLicenseRowSchema),
});
export type AdminOrderLicenses = z.infer<typeof adminOrderLicensesSchema>;

// --- The buyer -------------------------------------------------------------

/** A key as its buyer sees it: the order page and Account → Orders. */
export const buyerLicenseSchema = z.object({
  key: z.string(),
  product: z.string(),
  status: z.enum(licenseStatuses),
  expiresAt: z.string().nullable(),
  activations: z.object({
    used: z.number().int(),
    limit: z.number().int().nullable(),
  }),
});
export type BuyerLicense = z.infer<typeof buyerLicenseSchema>;

export const buyerLicenseListSchema = z.object({
  licenses: z.array(buyerLicenseSchema),
});
export type BuyerLicenseList = z.infer<typeof buyerLicenseListSchema>;

/** The public calls' paths, for the docs and the examples. */
export const licenseApiPaths = {
  validate: "/api/licenses/validate",
  activate: "/api/licenses/activate",
  deactivate: "/api/licenses/deactivate",
} as const;

/** Whether a request's path is one of the public calls, open to any origin. */
export const isLicenseApiPath = (path: string) =>
  /^\/api\/licenses\/(validate|activate|deactivate)$/.test(path);
