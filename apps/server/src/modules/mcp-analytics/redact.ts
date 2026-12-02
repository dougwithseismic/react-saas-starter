/*
 * What MCP analytics keeps of a call's input (PRD 113): its key names, and
 * with full capture on, the arguments and response as JSON with tokens,
 * passwords, emails and phone numbers taken out, cut to 2 KB. Error
 * messages get the same scrubbing and stop at 500 characters.
 */
import { cleanClientText, mcpAnalyticsLimits } from "@repo/contracts";

// Keys whose values are secret whatever they hold, compared without case,
// dashes or underscores.
const secretKey =
  /(password|passphrase|passwd|secret|token|apikey|authorization|cookie|credential|privatekey|accesskey|signature|cardnumber|iban)/;
const shortSecretKey = /^(otp|pin|cvv|cvc|code|auth)$/;

const tokenPatterns: [RegExp, string][] = [
  [/\bBearer\s+[\w.~+/-]+=*/gi, "Bearer [token]"],
  // sst_…, sk_live_…, whsec_…, ghp_…, xoxb-…
  [
    /\b(?:sst|sk|pk|rk|whsec|ghp|gho|ghs|github_pat|xox[abprs])[-_][\w-]{8,}/g,
    "[token]",
  ],
  // A JSON Web Token.
  [/\beyJ[\w-]+\.[\w-]+\.[\w-]+/g, "[token]"],
  [/[\w.%+-]+@[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}/gi, "[email]"],
  // Long hex: keys, hashes, session ids.
  [/\b[a-f0-9]{32,}\b/gi, "[token]"],
];
// Long opaque strings of letters and digits; a long slug has words between
// its dashes and is kept.
const opaque = /[\w-]{32,}/g;
const isOpaque = (text: string) =>
  /\d/.test(text) &&
  /[a-z]/i.test(text) &&
  (text.match(/-/g)?.length ?? 0) <= 4;
// Nine to fifteen digits with the usual separators, not a date.
const phoneCandidate = /\+?\(?\d[\d\s().-]{6,}\d/g;

function redactPhones(text: string) {
  return text.replace(phoneCandidate, (match) => {
    const digits = match.replace(/\D/g, "").length;
    if (digits < 9 || digits > 15 || /^\d{4}-\d{2}-\d{2}/.test(match))
      return match;
    return "[phone]";
  });
}

/** Text with tokens, emails and phone numbers replaced. */
export function redactText(text: string) {
  let result = text;
  for (const [pattern, replacement] of tokenPatterns)
    result = result.replace(pattern, replacement);
  result = result.replace(opaque, (match) =>
    isOpaque(match) ? "[token]" : match,
  );
  return redactPhones(result);
}

/** A failed call's message, scrubbed, at most 500 characters. */
export function redactMessage(message: string | null | undefined) {
  if (!message) return null;
  return redactText(message).slice(0, mcpAnalyticsLimits.errorMessageMax);
}

const normalise = (key: string) => key.toLowerCase().replace(/[-_\s]/g, "");

function scrub(value: unknown, depth: number): unknown {
  if (typeof value === "string") return redactText(value);
  if (value === null || typeof value !== "object") return value;
  if (depth > 8) return "[nested]";
  if (Array.isArray(value)) return value.map((item) => scrub(item, depth + 1));
  const result: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    const name = normalise(key);
    result[redactText(key)] =
      secretKey.test(name) || shortSecretKey.test(name)
        ? "[redacted]"
        : name.includes("email")
          ? "[email]"
          : name.includes("phone") || name.includes("mobile")
            ? "[phone]"
            : scrub(item, depth + 1);
  }
  return result;
}

/** A value as redacted JSON, cut to 2 KB; null when there's nothing. */
export function captureJson(value: unknown) {
  if (value === undefined) return null;
  let text: string;
  try {
    text = JSON.stringify(scrub(value, 0)) ?? "null";
  } catch {
    return null;
  }
  const max = mcpAnalyticsLimits.captureBytes;
  if (Buffer.byteLength(text) <= max) return text;
  // Cut by bytes, without splitting a character.
  let cut = Buffer.from(text)
    .subarray(0, max - 3)
    .toString("utf8");
  if (cut.endsWith("�")) cut = cut.slice(0, -1);
  return `${cut}…`;
}

/** The input's top-level key names, as agents sent them. */
export function argKeysOf(input: unknown) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return [];
  return Object.keys(input)
    .slice(0, mcpAnalyticsLimits.argKeysMax)
    .map((key) =>
      cleanClientText(redactText(key), mcpAnalyticsLimits.argKeyMax),
    )
    .filter((key): key is string => key !== null);
}
