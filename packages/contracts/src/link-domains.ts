import { z } from "zod";

/*
 * Your own short domain (PRD 148, part C): one host, such as
 * go.example.com, that serves the same links at /<key>. The buyer adds it at
 * their host and in DNS; Admin → Links shows the records to add and checks
 * that the domain answers as this site. Once it does, short links and QR
 * codes use it.
 */

/** Where a short domain proves it reaches this site. */
export const shortDomainProbePath = "/.well-known/short-link-domain";

export const shortDomainStates = ["waiting", "live"] as const;
export type ShortDomainState = (typeof shortDomainStates)[number];

/**
 * A host name an admin types: lowercase, at least two labels, no scheme,
 * port or path. "https://Go.Example.com/" is read as "go.example.com".
 */
export const shortDomainHostSchema = z
  .string()
  .trim()
  .toLowerCase()
  .transform((value) =>
    value
      .replace(/^[a-z][a-z0-9+.-]*:\/\//, "")
      .replace(/[/?#].*$/, "")
      .replace(/\.$/, ""),
  )
  .pipe(
    z
      .string()
      .min(4, "Type a domain, like go.example.com")
      .max(253, "That domain is too long")
      .regex(
        /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/,
        "Type a domain, like go.example.com",
      ),
  );

export const dnsRecordTypes = ["CNAME", "A", "AAAA", "TXT", "ALIAS"] as const;

/** A record the buyer adds at their DNS provider, and what the host saw. */
export const dnsRecordSchema = z.object({
  type: z.enum(dnsRecordTypes),
  /** The name, as most DNS providers ask for it ("go", or "@"). */
  name: z.string(),
  /** The whole host the record is for ("go.example.com"). */
  host: z.string(),
  value: z.string(),
  /** ok: in place; waiting: not seen yet or wrong; unknown: not checked. */
  state: z.enum(["ok", "waiting", "unknown"]),
});
export type DnsRecord = z.infer<typeof dnsRecordSchema>;

export const shortDomainSchema = z.object({
  host: z.string(),
  state: z.enum(shortDomainStates),
  records: z.array(dnsRecordSchema),
  /** Why the last check didn't pass; null once live or before a check. */
  reason: z.string().nullable(),
  checkedAt: z.string().nullable(),
  liveAt: z.string().nullable(),
  createdAt: z.string(),
});
export type ShortDomain = z.infer<typeof shortDomainSchema>;

/** Admin → Links → Short domain: the domain, if any, and how it's added. */
export const shortDomainStatusSchema = z.object({
  domain: shortDomainSchema.nullable(),
  /**
   * railway: this site adds the domain to the web service itself through
   * Railway's API; manual: the buyer adds it at their host.
   */
  host: z.enum(["railway", "manual"]),
  /** The site's own host, for the steps' wording. */
  siteHost: z.string(),
});
export type ShortDomainStatus = z.infer<typeof shortDomainStatusSchema>;

export const setShortDomainSchema = z.object({ host: shortDomainHostSchema });

/**
 * The name a DNS provider asks for: "go" for go.example.com, "@" for the
 * apex. A country's second level (example.co.uk, example.com.au) counts as
 * part of the domain. The full host is shown beside it for any other case.
 */
export function recordName(host: string) {
  const labels = host.split(".");
  const second = labels.at(-2) ?? "";
  const country = (labels.at(-1) ?? "").length === 2;
  const domain =
    country && /^(co|com|org|net|ac|gov|edu|ltd|plc|me)$/.test(second) ? 3 : 2;
  return labels.length > domain ? labels.slice(0, -domain).join(".") : "@";
}

/** Whether a host is the short domain's (case and a trailing dot aside). */
export const sameHost = (a: string, b: string) =>
  a.toLowerCase().replace(/\.$/, "") === b.toLowerCase().replace(/\.$/, "");
