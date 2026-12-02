/*
 * What MCP analytics keeps of a call's input (PRD 113): its key names, and
 * with full capture on, the arguments and response as JSON with common
 * secret and personal formats taken out, cut to 2 KB. Error messages get the
 * same scrubbing and stop at 500 characters.
 *
 * Every string is cut before a pattern runs, so a megabyte from a caller
 * costs no more than a short one; every pattern is bounded, so none can
 * backtrack across what's left.
 */
import { mcpAnalyticsLimits, safeKeyName } from "@repo/contracts";

// A secret cut in two by a length cap still has to be caught, so text is cut
// this far past its limit, redacted, then cut to the limit.
const margin = 256;

// Keys whose values are secret whatever they hold, compared without case,
// dashes or underscores. Whole names are for words that are too short to
// look for inside others ("pin" is in "shipping").
const secretKey =
  /(password|passphrase|passwd|passcode|pwd|secret|token|apikey|authorization|cookie|credential|privatekey|accesskey|secretkey|signature|cardnumber|iban|totp)/;
const secretName =
  /^(pass|pw|pin|cvv|cvc|code|auth|key|otp|mfa|2fa|ssn)$|(otp|mfa|2fa|auth|verification|verify|security|reset|login|confirmation|onetime)(code|pin)$|^otp/;

const luhn = (digits: string) => {
  let sum = 0;
  for (let index = 0; index < digits.length; index++) {
    let digit = Number(digits[digits.length - 1 - index]);
    if (index % 2 === 1) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
  }
  return sum % 10 === 0;
};
const mixedCase = (text: string) =>
  /[a-z]/.test(text) && /[A-Z]/.test(text) && /\d/.test(text);
const ipv4Part = "(?:25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)";

type Rule = [RegExp, (match: string, ...groups: string[]) => string];
const fixed = (text: string) => () => text;
const rules: Rule[] = [
  [/\bBearer\s+[\w.~+/-]{1,4096}=*/gi, fixed("Bearer [token]")],
  // Basic auth is a username and password in base64. Plain words after
  // "Basic" ("Basic information") are kept.
  [
    /\bBasic\s+([A-Za-z0-9+/]{8,4096}={0,2})/g,
    (match, value = "") =>
      /[\d+/=]/.test(value) || /[A-Z]/.test(value.slice(1))
        ? "Basic [token]"
        : match,
  ],
  // sst_…, sk_live_…, whsec_…, ghp_…, xoxb-…
  [
    /\b(?:sst|sk|pk|rk|whsec|ghp|gho|ghs|github_pat|xox[abprs])[-_][\w-]{8,}/g,
    fixed("[token]"),
  ],
  [
    /\b(?:AKIA|ASIA|AGPA|AIDA|AROA|ANPA|ANVA|AIPA)[0-9A-Z]{16}\b/g,
    fixed("[token]"),
  ],
  // A JSON Web Token.
  [/\beyJ[\w-]+\.[\w-]+\.[\w-]+/g, fixed("[token]")],
  // Webhook URLs whose path is the secret.
  [
    /(hooks\.slack\.com\/(?:services|workflows|triggers)\/|discord(?:app)?\.com\/api\/webhooks\/)[\w/-]+/gi,
    (_, host) => `${host}[token]`,
  ],
  // Secrets in a URL's query or fragment, however short.
  [
    /([?&#;][\w.-]{0,32}?(?:token|key|sig|signature|code|secret|password|pwd|auth|session|otp)=)[^&#\s"'<>]+/gi,
    (_, name) => `${name}[redacted]`,
  ],
  [
    /(?<![\w.%+-])[\w.%+-]{1,64}@[\w-]{1,63}(?:\.[\w-]{1,63}){0,8}\.[a-z]{2,24}/gi,
    fixed("[email]"),
  ],
  // Base64 secrets such as AWS secret keys: mixed case and digits, a slash
  // or two at most (a path has more).
  [
    /(?<![A-Za-z0-9/+=])[A-Za-z0-9/+]{40,}={0,2}(?![A-Za-z0-9/+=])/g,
    (match) =>
      mixedCase(match) && (match.match(/\//g)?.length ?? 0) <= 3
        ? "[token]"
        : match,
  ],
  // IPv6 needs a "::" or all eight groups, so times (12:30:45) and MAC
  // addresses stay.
  [
    new RegExp(
      `(?<![\\w:.])(?:[0-9a-f]{0,4}:){2,7}(?:[0-9a-f]{1,4}|(?:${ipv4Part}\\.){3}${ipv4Part})?(?![\\w:])`,
      "gi",
    ),
    (match) =>
      /[0-9a-f]/i.test(match) &&
      (match.includes("::") || (match.match(/:/g)?.length ?? 0) === 7)
        ? "[ip]"
        : match,
  ],
  [
    new RegExp(`(?<![\\d.])(?:${ipv4Part}\\.){3}${ipv4Part}(?!\\.?\\d)`, "g"),
    fixed("[ip]"),
  ],
  // Card numbers: 13 to 19 digits, spaced or not, that pass the Luhn check.
  [
    /(?<!\d)(?:\d[ -]?){12,18}\d(?!\d)/g,
    (match) => {
      const digits = match.replace(/\D/g, "");
      return digits.length >= 13 && luhn(digits) ? "[card]" : match;
    },
  ],
  // Long hex: keys, hashes, session ids.
  [/\b[a-f0-9]{32,}\b/gi, fixed("[token]")],
  // Long opaque strings of letters and digits; a long slug has words between
  // its dashes and is kept.
  [
    /[\w-]{32,}/g,
    (match) =>
      /\d/.test(match) &&
      /[a-z]/i.test(match) &&
      (match.match(/-/g)?.length ?? 0) <= 4
        ? "[token]"
        : match,
  ],
  // Nine to fifteen digits with the usual separators, not a date.
  [
    /\+?\(?\d[\d\s().-]{6,}\d/g,
    (match) => {
      const digits = match.replace(/\D/g, "").length;
      return digits < 9 || digits > 15 || /^\d{4}-\d{2}-\d{2}/.test(match)
        ? match
        : "[phone]";
    },
  ],
];

/**
 * Text with tokens, keys, emails, IP addresses, card and phone numbers
 * replaced, at most `max` characters.
 */
export function redactText(text: string, max: number) {
  let result = text.slice(0, max + margin);
  for (const [pattern, replace] of rules)
    result = result.replace(pattern, replace);
  return result.slice(0, max);
}

/** A failed call's message, scrubbed, at most 500 characters. */
export function redactMessage(message: string | null | undefined) {
  if (!message) return null;
  return redactText(message, mcpAnalyticsLimits.errorMessageMax);
}

/** What a value under this key holds whatever it says, if the key says. */
function keyRedaction(key: string) {
  const name = key
    .slice(0, 64)
    .toLowerCase()
    .replace(/[-_\s]/g, "");
  if (secretKey.test(name) || secretName.test(name)) return "[redacted]";
  if (name.includes("email")) return "[email]";
  if (name.includes("phone") || name.includes("mobile")) return "[phone]";
  return null;
}

// Past this many entries an array or object is cut: the JSON is cut to
// 2 KB anyway.
const entriesMax = 50;

function scrub(
  value: unknown,
  depth: number,
  budget: { left: number },
): unknown {
  if (budget.left <= 0) return "…";
  if (typeof value === "string") {
    const text = redactText(value, mcpAnalyticsLimits.captureBytes);
    budget.left -= text.length;
    return text;
  }
  if (value === null || typeof value !== "object") {
    budget.left -= 8;
    return value;
  }
  if (depth > 8) return "[nested]";
  if (Array.isArray(value))
    return value
      .slice(0, entriesMax)
      .map((item) => scrub(item, depth + 1, budget));
  const result: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value).slice(0, entriesMax)) {
    if (budget.left <= 0) break;
    const name = redactText(key, mcpAnalyticsLimits.toolNameMax);
    budget.left -= name.length;
    result[name] = keyRedaction(key) ?? scrub(item, depth + 1, budget);
  }
  return result;
}

/** A value as redacted JSON, cut to 2 KB; null when there's nothing. */
export function captureJson(value: unknown) {
  if (value === undefined) return null;
  const max = mcpAnalyticsLimits.captureBytes;
  let text: string;
  try {
    text = JSON.stringify(scrub(value, 0, { left: max })) ?? "null";
  } catch {
    return null;
  }
  if (Buffer.byteLength(text) <= max) return text;
  // Cut by bytes, without splitting a character.
  let cut = Buffer.from(text)
    .subarray(0, max - 3)
    .toString("utf8");
  if (cut.endsWith("�")) cut = cut.slice(0, -1);
  return `${cut}…`;
}

/**
 * The input's top-level key names as agents sent them: a name that doesn't
 * look like one is "(invalid name)", and one that looks like a secret is
 * taken out.
 */
export function argKeysOf(input: unknown) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return [];
  const keys: string[] = [];
  for (const key in input) {
    if (!Object.hasOwn(input, key)) continue;
    if (keys.length === mcpAnalyticsLimits.argKeysMax) break;
    keys.push(redactText(safeKeyName(key), mcpAnalyticsLimits.toolNameMax));
  }
  return keys;
}
