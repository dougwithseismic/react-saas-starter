/*
 * What MCP analytics keeps of a call's input (PRD 113): its key names, and
 * with full capture on, the arguments and response as JSON with common
 * secret and personal formats taken out, cut to 2 KB. Error messages get the
 * same scrubbing and stop at 500 characters.
 *
 * Every string is cut before a pattern runs, so a megabyte from a caller
 * costs no more than a short one; every pattern is bounded, so none can
 * backtrack across what's left; and a key, token, email, IPv6 address or
 * spaced phone or card number a cut splits goes whole, since what's left of
 * it is too short to recognise. What's kept is well-formed text.
 */
import { mcpAnalyticsLimits, safeKeyName, wellFormed } from "@repo/contracts";

// A secret cut in two by a length cap still has to be caught, so text is cut
// this far past its limit, redacted, then cut to the limit. Text that's
// cleaned before it's redacted keeps at least this much past its limit.
export const margin = 256;

// Keys whose values are secret whatever they hold, matched by word: a key is
// split into words on camelCase, snake_case, kebab-case and digits, so
// licenseKey, x-auth-token and sms_code count but keyword, pinned, passed
// and sortBy don't. The run-together ones (apikey, creditcard) also count
// as two words (apiKey, creditCard).
const secretWords = new Set([
  "key",
  "secret",
  "token",
  "password",
  "passwd",
  "passphrase",
  "pass",
  "pin",
  "otp",
  "cvv",
  "cvc",
  "ssn",
  "iban",
  "account",
  "auth",
  "credential",
  "credentials",
  "cookie",
  "session",
  "signature",
  "authorization",
  "passcode",
  "pwd",
  "pw",
  "totp",
  "mfa",
  "2fa",
  "apikey",
  "accesstoken",
  "refreshtoken",
  "clientsecret",
  "privatekey",
  "creditcard",
  "cardnumber",
  "ccnumber",
  "routingnumber",
]);
// "code" is secret (smsCode, recoveryCode, sortCode) unless it's one of
// these kinds of code.
const plainCodes = new Set([
  "zip",
  "postal",
  "post",
  "country",
  "language",
  "lang",
  "locale",
  "currency",
  "status",
  "error",
  "http",
  "region",
  "area",
  "product",
]);
const keyWords = (key: string) =>
  key
    .split(
      /[^A-Za-z0-9]+|(?<=[a-z0-9])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])|(?<=[A-Za-z])(?=[0-9])|(?<=[0-9])(?=[A-Za-z])/,
    )
    .filter(Boolean)
    .map((word) => word.toLowerCase());

/** Whether a value under this key is secret, from the key's words. */
export function isSecretKey(key: string) {
  const words = keyWords(key.slice(0, 64));
  return words.some(
    (word, index) =>
      secretWords.has(word) ||
      secretWords.has(word + (words[index + 1] ?? "")) ||
      (word === "code" && !plainCodes.has(words[index - 1] ?? "")),
  );
}

// Keys whose values are phone numbers, by word: phoneNumber, mobile, tel,
// msisdn. A number is only ever a phone number under one of these.
const phoneWords = new Set([
  "phone",
  "phones",
  "telephone",
  "cellphone",
  "phonenumber",
  "mobile",
  "mobilenumber",
  "tel",
  "msisdn",
]);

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
const email: Rule = [
  /(?<![\w.%+-])[\w.%+-]{1,64}@[\w-]{1,63}(?:\.[\w-]{1,63}){0,8}\.[a-z]{2,24}/gi,
  fixed("[email]"),
];
const phonePattern = /\+?\(?\d[\d\s().-]{6,}\d/g;
// Nine to fifteen digits with the usual separators. Not a date, and not a
// version or build number (131.0.6778.85: three or more parts split by dots
// alone) unless it's laid out as a phone number is (555.123.4567).
const asPhone = (match: string) => {
  const digits = match.replace(/\D/g, "").length;
  if (digits < 9 || digits > 15 || /^\d{4}-\d{2}-\d{2}/.test(match))
    return match;
  if (/^\d+(?:\.\d+){2,}$/.test(match) && !/^\d{3}\.\d{3}\.\d{4}$/.test(match))
    return match;
  return "[phone]";
};
const phone: Rule = [phonePattern, asPhone];
// In a version, a number is a phone number only if it's spaced, bracketed or
// starts with "+": 243.21565.193 and 0.1.0-dev.1764700000 are builds.
const versionPhone: Rule = [
  phonePattern,
  (match) => (/[\s()]|^\+/.test(match) ? asPhone(match) : match),
];
const isCard = (digits: string) =>
  digits.length >= 13 && digits.length <= 19 && luhn(digits);
const bearer: Rule = [
  /\bBearer\s+[\w.~+/-]{1,4096}=*/gi,
  fixed("Bearer [token]"),
];
// sst_…, sk_live_…, whsec_…, ghp_…, xoxb-…
const prefixed: Rule = [
  /\b(?:sst|sk|pk|rk|whsec|ghp|gho|ghs|github_pat|xox[abprs])[-_][\w-]{8,}/g,
  fixed("[token]"),
];
const aws: Rule = [
  /\b(?:AKIA|ASIA|AGPA|AIDA|AROA|ANPA|ANVA|AIPA)[0-9A-Z]{16}\b/g,
  fixed("[token]"),
];
// A JSON Web Token.
const jwt: Rule = [/\beyJ[\w-]+\.[\w-]+\.[\w-]+/g, fixed("[token]")];
const rules: Rule[] = [
  bearer,
  // Basic auth is a username and password in base64. Plain words after
  // "Basic" ("Basic information") are kept.
  [
    /\bBasic\s+([A-Za-z0-9+/]{8,4096}={0,2})/g,
    (match, value = "") =>
      /[\d+/=]/.test(value) || /[A-Z]/.test(value.slice(1))
        ? "Basic [token]"
        : match,
  ],
  prefixed,
  aws,
  jwt,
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
  email,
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
      return isCard(match.replace(/\D/g, "")) ? "[card]" : match;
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
  phone,
];

// What keys and tokens are made of, with emails and IPv6 addresses whole. A
// cut inside a run of these may leave part of a secret too short for the
// rules to know, so that part goes.
const tokenChar = /[\w+/=.~%@:-]/;
// A phone or card number written with spaces or brackets, as one run.
const numberChar = /[\d\s().+-]/;
const numberRunMax = 64;

/**
 * At most `at` characters. A run of token characters the cut splits, or a
 * spaced number with digits on both sides of it, is replaced by "…".
 */
function cut(text: string, at: number) {
  if (text.length <= at) return text;
  let start = at;
  if (tokenChar.test(text.charAt(at)))
    while (start > 0 && tokenChar.test(text.charAt(start - 1))) start--;
  if (/^[\s().+-]{0,8}\d/.test(text.slice(at, at + 9))) {
    let from = at;
    while (
      from > 0 &&
      at - from < numberRunMax &&
      numberChar.test(text.charAt(from - 1))
    )
      from--;
    if (/\d/.test(text.slice(from, at))) start = Math.min(start, from);
  }
  return start === at ? text.slice(0, at) : `${text.slice(0, start)}…`;
}

function redactWith(list: Rule[], text: string, max: number) {
  let result = cut(text, max + margin);
  for (const [pattern, replace] of list)
    result = result.replace(pattern, replace);
  return wellFormed(cut(result, max));
}

/**
 * Text with tokens, keys, emails, IP addresses, card and phone numbers
 * replaced, at most `max` characters, well-formed.
 */
export function redactText(text: string, max: number) {
  return redactWith(rules, text, max);
}

/**
 * A client's version with keys, tokens, emails and phone numbers replaced,
 * but not what the other rules would misread: 131.0.0.0 isn't an address,
 * and 131.0.6778.85 isn't a phone number.
 */
export function redactVersion(text: string, max: number) {
  return redactWith(
    [bearer, prefixed, aws, jwt, email, versionPhone],
    text,
    max,
  );
}

/** A failed call's message, scrubbed, at most 500 characters. */
export function redactMessage(message: string | null | undefined) {
  if (!message) return null;
  return redactText(message, mcpAnalyticsLimits.errorMessageMax);
}

/** What a text or number under this key is, whatever it says, if the key says. */
function contactOf(key: string) {
  const short = key.slice(0, 64);
  if (
    short
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "")
      .includes("email")
  )
    return "[email]";
  return keyWords(short).some((word) => phoneWords.has(word))
    ? "[phone]"
    : null;
}

// Millisecond times from 2000 to 2100: 13 digits, and not card numbers.
const timesFrom = Date.UTC(2000, 0, 1);
const timesTo = Date.UTC(2100, 0, 1);

/**
 * A number as it's kept: one that reads as a card (13 to 19 digits that
 * pass the Luhn check) is "[card]", and one too big for a double to hold
 * exactly, which can't be checked, is "[number]".
 */
function numberValue(value: number) {
  if (!Number.isInteger(value)) return value;
  if (!Number.isSafeInteger(value)) return "[number]";
  if (value >= timesFrom && value < timesTo) return value;
  return isCard(Math.abs(value).toString()) ? "[card]" : value;
}

// Past this many entries an array or object is cut: the JSON is cut to
// 2 KB anyway.
const entriesMax = 50;
// What each value, key and container costs of the 2 KB at least, so a body
// of empty strings or arrays stops as soon as one of text would.
const nodeCost = 8;

// `contact` is what texts and numbers under the key they're in are
// ("[email]", "[phone]"), from the key's name; lists and objects under that
// key pass it on, so { phone: { value: 7700900123 } } keeps no number.
function scrub(
  value: unknown,
  depth: number,
  budget: { left: number },
  contact: string | null = null,
): unknown {
  if (budget.left <= 0) return "…";
  budget.left -= nodeCost;
  if (typeof value === "string") {
    const text = contact ?? redactText(value, mcpAnalyticsLimits.captureBytes);
    budget.left -= text.length;
    return text;
  }
  if (typeof value === "number") return contact ?? numberValue(value);
  if (value === null || typeof value !== "object") return value;
  if (depth > 8) return "[nested]";
  if (Array.isArray(value)) {
    const result: unknown[] = [];
    for (const item of value.slice(0, entriesMax)) {
      if (budget.left <= 0) {
        result.push("…");
        break;
      }
      result.push(scrub(item, depth + 1, budget, contact));
    }
    return result;
  }
  const result: [string, unknown][] = [];
  const record = value as Record<string, unknown>;
  for (const key in record) {
    if (!Object.hasOwn(record, key)) continue;
    if (result.length === entriesMax || budget.left <= 0) break;
    const name = redactText(key, mcpAnalyticsLimits.toolNameMax);
    budget.left -= nodeCost + name.length;
    result.push([
      name,
      isSecretKey(key)
        ? "[redacted]"
        : scrub(record[key], depth + 1, budget, contactOf(key) ?? contact),
    ]);
  }
  return Object.fromEntries(result);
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
