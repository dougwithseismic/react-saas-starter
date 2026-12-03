/*
 * The sending domain's records (PRD 100): what to add, and whether it's
 * there. SPF, DKIM and DMARC must pass before a send goes past the test
 * list; the return path is checked alongside SPF, and links are tracked on
 * the site's own address. Lookups go through c-ares with a timeout, and the
 * resolver is swappable so tests never touch DNS.
 */
import { Resolver } from "node:dns/promises";
import type {
  DnsCheck,
  DnsRecordCheck,
  NewsletterProvider,
} from "@repo/contracts";

export type DnsResolver = {
  txt(name: string): Promise<string[]>;
  mx(name: string): Promise<string[]>;
  cname(name: string): Promise<string[]>;
};

const missing = new Set(["ENOTFOUND", "ENODATA", "ESERVFAIL", "ETIMEOUT"]);

/** The system's resolver, answering [] for a name with no such record. */
export function systemResolver(timeoutMs = 4000): DnsResolver {
  const resolver = new Resolver({ timeout: timeoutMs, tries: 2 });
  const quiet = async <T>(lookup: Promise<T[]>) => {
    try {
      return await lookup;
    } catch (error) {
      if (missing.has((error as { code?: string }).code ?? "")) return [];
      throw error;
    }
  };
  return {
    txt: async (name) =>
      (await quiet(resolver.resolveTxt(name))).map((parts) => parts.join("")),
    mx: async (name) =>
      (await quiet(resolver.resolveMx(name))).map((record) =>
        record.exchange.toLowerCase(),
      ),
    cname: async (name) =>
      (await quiet(resolver.resolveCname(name))).map((value) =>
        value.toLowerCase().replace(/\.$/, ""),
      ),
  };
}

// Second-level suffixes where the organisational domain is three labels.
const twoLabelSuffixes = new Set([
  "co.uk",
  "org.uk",
  "ac.uk",
  "gov.uk",
  "com.au",
  "net.au",
  "org.au",
  "co.nz",
  "co.jp",
  "com.br",
  "co.za",
  "com.mx",
  "co.in",
  "com.sg",
]);

/** The organisational domain DMARC falls back to: example.com for news.example.com. */
export function organisationalDomain(domain: string) {
  const labels = domain.split(".");
  const lastTwo = labels.slice(-2).join(".");
  return labels.slice(twoLabelSuffixes.has(lastTwo) ? -3 : -2).join(".");
}

/** Where the provider's bounces come back: send.<domain>. */
export const returnPathHost = (domain: string) => `send.${domain}`;

export async function checkDomain({
  domain,
  provider,
  dkimTokens,
  sesRegion,
  siteHost,
  resolver,
  now = new Date(),
}: {
  domain: string;
  provider: NewsletterProvider | null;
  /**
   * SES's DKIM tokens for the domain; null when they aren't pasted in
   * anywhere (account mail's domain), so SES's console is the check.
   */
  dkimTokens: string[] | null;
  sesRegion?: string;
  siteHost: string;
  resolver: DnsResolver;
  now?: Date;
}): Promise<DnsCheck> {
  const region = provider === "ses" ? (sesRegion ?? "us-east-1") : "us-east-1";
  const bounceHost = returnPathHost(domain);
  const feedback = `feedback-smtp.${region}.amazonses.com`;
  const org = organisationalDomain(domain);
  const [mx, spfTxt, dmarcOwn, dmarcOrg, dkim] = await Promise.all([
    resolver.mx(bounceHost),
    resolver.txt(bounceHost),
    resolver.txt(`_dmarc.${domain}`),
    org === domain ? Promise.resolve([]) : resolver.txt(`_dmarc.${org}`),
    dkimRecords(domain, provider, dkimTokens, resolver),
  ]);

  const returnPath: DnsRecordCheck = {
    id: "returnPath",
    label: "Return path",
    type: "MX",
    name: bounceHost,
    value: `10 ${feedback}`,
    found: mx,
    status: mx.some((host) => host.endsWith("amazonses.com")) ? "pass" : "warn",
    required: false,
    note: "Where bounces come back. Without it, SPF can't line up with your domain.",
  };

  const spfRecords = spfTxt.filter((value) => /^v=spf1\b/i.test(value));
  const spfOk =
    spfRecords.length === 1 &&
    /\binclude:amazonses\.com\b/i.test(spfRecords[0] ?? "");
  const spf: DnsRecordCheck = {
    id: "spf",
    label: "SPF",
    type: "TXT",
    name: bounceHost,
    value: "v=spf1 include:amazonses.com ~all",
    found: spfTxt,
    status: spfOk ? "pass" : "fail",
    required: true,
    note: spfOk
      ? ""
      : spfRecords.length > 1
        ? "There's more than one SPF record here: keep one, with include:amazonses.com."
        : spfRecords.length === 1
          ? "The SPF record here doesn't include amazonses.com."
          : "No SPF record found.",
  };

  const dmarcFound = [...dmarcOwn, ...dmarcOrg].filter((value) =>
    /^v=DMARC1\b/i.test(value),
  );
  const policy = /\bp=(none|quarantine|reject)\b/i.exec(
    dmarcFound[0] ?? "",
  )?.[1];
  const dmarc: DnsRecordCheck = {
    id: "dmarc",
    label: "DMARC",
    type: "TXT",
    name:
      dmarcOwn.length || org === domain ? `_dmarc.${domain}` : `_dmarc.${org}`,
    value: `v=DMARC1; p=none; rua=mailto:dmarc@${org}`,
    found: dmarcFound,
    status: policy ? "pass" : "fail",
    required: true,
    note: !policy
      ? dmarcFound.length
        ? "The DMARC record has no policy (p=)."
        : `No DMARC record at _dmarc.${domain} or _dmarc.${org}. Gmail and Yahoo require one for bulk senders.`
      : policy.toLowerCase() === "none"
        ? "p=none only watches. Move to p=quarantine once reports look clean."
        : "",
  };

  const tracking: DnsRecordCheck = {
    id: "tracking",
    label: "Click tracking",
    type: "CNAME",
    name: siteHost,
    value: siteHost,
    found: [siteHost],
    status: "pass",
    required: false,
    note: "Links go through /l/ on your own site, so nothing to add.",
  };

  const records = [returnPath, spf, dkim, dmarc, tracking];
  return {
    domain,
    checkedAt: now.toISOString(),
    records,
    passes: records
      .filter((record) => record.required)
      .every((record) => record.status === "pass"),
  };
}

async function dkimRecords(
  domain: string,
  provider: NewsletterProvider | null,
  tokens: string[] | null,
  resolver: DnsResolver,
): Promise<DnsRecordCheck> {
  if (provider === "ses") {
    if (!tokens)
      return {
        id: "dkim",
        label: "DKIM",
        type: "CNAME",
        name: `<token>._domainkey.${domain}`,
        value: "<token>.dkim.amazonses.com",
        found: [],
        status: "warn",
        required: false,
        note: "SES shows this domain's three DKIM records when you verify it: add them, and SES says when they pass.",
      };
    if (tokens.length < 3)
      return {
        id: "dkim",
        label: "DKIM",
        type: "CNAME",
        name: `<token>._domainkey.${domain}`,
        value: "<token>.dkim.amazonses.com",
        found: [],
        status: "fail",
        required: true,
        note: "Paste the three DKIM tokens SES shows for this domain in Sending settings.",
      };
    const found = await Promise.all(
      tokens.map((token) => resolver.cname(`${token}._domainkey.${domain}`)),
    );
    const failing = tokens.filter(
      (token, index) =>
        !(found[index] ?? []).includes(`${token}.dkim.amazonses.com`),
    );
    return {
      id: "dkim",
      label: "DKIM",
      type: "CNAME",
      name: tokens.map((token) => `${token}._domainkey.${domain}`).join(", "),
      value: tokens.map((token) => `${token}.dkim.amazonses.com`).join(", "),
      found: found.flat(),
      status: failing.length ? "fail" : "pass",
      required: true,
      note: failing.length
        ? `${failing.length} of 3 DKIM records ${failing.length === 1 ? "is" : "are"} missing.`
        : "",
    };
  }
  const name = `resend._domainkey.${domain}`;
  const found = await resolver.txt(name);
  const ok = found.some((value) =>
    /(^|;)\s*p=[A-Za-z0-9+/=]{100,}/.test(value),
  );
  return {
    id: "dkim",
    label: "DKIM",
    type: "TXT",
    name,
    value: "p=… (the key Resend shows for this domain)",
    found,
    status: ok ? "pass" : "fail",
    required: true,
    note: ok
      ? ""
      : found.length
        ? "The record here has no public key (p=…)."
        : "No DKIM key found: add the TXT record Resend shows for this domain.",
  };
}
