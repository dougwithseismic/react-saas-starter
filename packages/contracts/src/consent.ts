import { z } from "zod";

/*
 * Cookie consent (PRD 80, part D). Off; a notice visitors dismiss; or
 * opt-in, where analytics, A/B tests and the site's custom code wait until
 * the visitor accepts. Opt-in can ask only where privacy law expects it,
 * when the site knows the visitor's country (PRD 61).
 */
export const consentModes = ["off", "notice", "opt-in"] as const;
export type ConsentMode = (typeof consentModes)[number];

/**
 * A visitor's answer, kept in a cookie: "yes" or "no" to opt-in, or "seen"
 * for a notice they dismissed (which is never a yes).
 */
export const consentChoices = ["yes", "no", "seen"] as const;
export type ConsentChoice = (typeof consentChoices)[number];
export const consentCookie = "site_consent";
export const consentCookieDays = 180;

/**
 * Where opt-in law applies: the EU (with its outermost regions, which carry
 * their own country codes), the rest of the EEA, the UK with its Crown
 * dependencies and Gibraltar, and Switzerland.
 */
export const consentCountries: readonly string[] = [
  "AT",
  "BE",
  "BG",
  "HR",
  "CY",
  "CZ",
  "DK",
  "EE",
  "FI",
  "FR",
  "DE",
  "GR",
  "HU",
  "IE",
  "IT",
  "LV",
  "LT",
  "LU",
  "MT",
  "NL",
  "PL",
  "PT",
  "RO",
  "SK",
  "SI",
  "ES",
  "SE",
  "IS",
  "LI",
  "NO",
  "GB",
  "CH",
  // EU outermost regions and Åland.
  "RE",
  "GP",
  "MQ",
  "GF",
  "YT",
  "MF",
  "AX",
  // UK GDPR's neighbours.
  "GI",
  "JE",
  "GG",
  "IM",
];

export const consentLimits = { text: 300 };
export const defaultConsentText = {
  notice: "We use cookies to see how the site is used and to improve it.",
  "opt-in":
    "We'd like to use cookies to see how the site is used and to improve it. Is that OK?",
} as const;

/** A link to the privacy or cookie policy: a site path or an https:// address. */
const policyUrlSchema = z
  .string()
  .trim()
  .max(500)
  .refine(
    (value) =>
      value === "" ||
      /^\/(?!\/)\S*$/.test(value) ||
      /^https:\/\/\S+$/.test(value),
    "Use a path on this site such as /privacy, or an https:// address",
  );

export const siteConsentInputSchema = z.object({
  mode: z.enum(consentModes),
  /** Opt-in only where the law expects it, when the country is known. */
  regional: z.boolean(),
  /** The banner's words; empty uses the default for the mode. */
  text: z.string().trim().max(consentLimits.text),
  policyUrl: policyUrlSchema,
});
export type SiteConsentInput = z.infer<typeof siteConsentInputSchema>;
export const siteConsentSchema = siteConsentInputSchema.extend({
  updatedAt: z.string().nullable(),
  /** Whether a country header is set, so regional asking can work. */
  countryKnown: z.boolean(),
});
export type SiteConsent = z.infer<typeof siteConsentSchema>;

export const defaultSiteConsent: SiteConsentInput = {
  mode: "off",
  regional: false,
  text: "",
  policyUrl: "",
};

/**
 * The banner's mode, and whether it asks this visitor (decided by the server
 * from their country). The browser asks when a page came without the
 * `site-consent` meta tag, or when only some countries are asked.
 */
export const consentAskSchema = z.object({
  mode: z.enum(consentModes),
  regional: z.boolean(),
  required: z.boolean(),
});

/**
 * Whether this visitor may be tracked, from the settings, their answer and
 * whether the law asks where they are (null: not known yet).
 */
export function consentAllows(
  mode: ConsentMode,
  choice: string | null | undefined,
  required: boolean | null,
) {
  if (mode === "off") return true;
  // A no is kept even if the site later only shows a notice.
  if (choice === "no") return false;
  if (mode === "notice") return true;
  // Only a yes to the question counts: dismissing a notice never does.
  if (choice === "yes") return true;
  return required === false;
}

/**
 * Whether marketing tags (Meta's pixel and its server events) may run for
 * this visitor. Stricter than `consentAllows`: the banner has to be asking
 * (opt-in), and the visitor has to have said yes, or be somewhere the
 * regional banner doesn't ask. With the banner off, or only showing a
 * notice, nobody has said yes, so marketing stays off.
 */
export function marketingAllows(
  mode: ConsentMode,
  choice: string | null | undefined,
  required: boolean | null,
) {
  if (mode !== "opt-in") return false;
  if (choice === "yes") return true;
  if (choice === "no") return false;
  return required === false;
}
