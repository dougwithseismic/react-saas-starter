/*
 * What a read-only account sees of people (PRD 114). The shared demo login
 * on the sign-in page is a viewer, and anyone can use it, so every admin
 * read, search and agent tool masks real people's details on the server
 * before the response leaves. The demo seed's people (ids starting
 * `sample_`, `isSampleData`) stay whole, so the demo still reads as alive,
 * and so does the viewer's own account. Admins and owners see everything.
 *
 * A route reads `privacyOf(c)` and passes each personal value through it
 * with the ids of the row it's on (its own id, its owner's): an email
 * becomes `j•••@e•••.com`, a name its initials, free text "Hidden in the
 * demo", and IP addresses and browsers are dropped. Counts, dates,
 * statuses and amounts stay, so the screens still read as real.
 */
import { isReadOnly, isSampleData, sampleDataPrefix } from "@repo/contracts";
import { type SQL, type SQLWrapper, sql } from "@repo/db";
import type { Context, MiddlewareHandler } from "hono";
import type { AppEnv } from "./context.js";
import { isCountField, isKnownCode, isKnownField } from "./demo-codes.js";

/** What a viewer reads in place of free text a real person wrote. */
export const hiddenInDemo = "Hidden in the demo";

type Id = string | null | undefined;
type Text = string | null | undefined;

const first = (value: string) => Array.from(value)[0] ?? "";

/** `jane.doe@example.com` → `j•••@e•••.com`. */
export function maskEmail(value: string): string {
  const at = value.lastIndexOf("@");
  if (at < 1) return value ? `${first(value)}•••` : value;
  const labels = value.slice(at + 1).split(".");
  const top = labels.length > 1 ? `.${labels.at(-1)}` : "";
  return `${first(value)}•••@${first(labels[0] ?? "")}•••${top}`;
}

/** `Jane Doe` → `J. D.`; at most three initials. */
export function initials(value: string): string {
  if (value.includes("@")) return maskEmail(value.trim());
  return value
    .trim()
    .split(/\s+/)
    .map((word) => /[\p{L}\p{N}]/u.exec(word)?.[0])
    .filter((letter): letter is string => Boolean(letter))
    .slice(0, 3)
    .map((letter) => `${letter.toLocaleUpperCase()}.`)
    .join(" ");
}

// The addresses in a text, found in one pass from each "@" (a pattern was
// tried again from every character of a long run before one). An address
// is letters, digits and `._%+'-` before the "@", and a domain after it:
// labels of letters, digits and `-`, with at least one dot between them.
const letterOrDigit = /^[\p{L}\p{N}]$/u;
const isWord = (char: string) => {
  const code = char.charCodeAt(0);
  if (code < 128)
    return (
      (code >= 48 && code <= 57) ||
      (code >= 65 && code <= 90) ||
      (code >= 97 && code <= 122)
    );
  return letterOrDigit.test(char);
};
const localMarks = new Set([".", "_", "%", "+", "'", "-"]);
// The character (one or two code units) that ends before `at`, or after it.
function before(value: string, at: number) {
  const low = value.charCodeAt(at - 1);
  return low >= 0xdc00 && low <= 0xdfff && at >= 2
    ? value.slice(at - 2, at)
    : value.charAt(at - 1);
}
const after = (value: string, at: number) =>
  String.fromCodePoint(value.codePointAt(at) ?? 0);

/** Where each address in `value` starts and ends. */
function addressesIn(value: string): [number, number][] {
  const found: [number, number][] = [];
  let done = 0;
  for (let at = value.indexOf("@"); at !== -1; ) {
    let start = at;
    while (start > done) {
      const char = before(value, start);
      if (!isWord(char) && !localMarks.has(char)) break;
      start -= char.length;
    }
    // Labels and the dots between them; it ends after a label past a dot.
    let end = -1;
    let dots = 0;
    let label = 0;
    for (let next = at + 1; next < value.length; ) {
      const char = after(value, next);
      if (isWord(char) || char === "-") {
        label += 1;
        next += char.length;
        if (dots) end = next;
      } else if (char === "." && label) {
        dots += 1;
        label = 0;
        next += 1;
      } else break;
    }
    if (start < at && end !== -1) {
      found.push([start, end]);
      done = end;
      at = value.indexOf("@", end);
    } else at = value.indexOf("@", at + 1);
  }
  return found;
}

/** Text with every email address in it masked. */
export function maskEmailsIn(value: string): string {
  if (!value.includes("@")) return value;
  let out = "";
  let done = 0;
  for (const [start, end] of addressesIn(value)) {
    out += value.slice(done, start) + maskEmail(value.slice(start, end));
    done = end;
  }
  return out + value.slice(done);
}

/** What a read-only account reads for the keys it doesn't show, by count. */
export const otherKeys = (count: number) => `Other keys (${count})`;

// Keys a JSON blob (a webhook's payload, an audit entry's details, a
// tool's input) holds people's details under.
const droppedKeys = new Set([
  "ip",
  "ipAddress",
  "ip_address",
  "client_ip_address",
  "userAgent",
  "user_agent",
  "client_user_agent",
]);
const hiddenKeys = new Set([
  "phone",
  "phoneNumber",
  "message",
  "note",
  "notes",
  "reason",
  "comment",
  "body",
  "pitch",
  "answers",
  "website",
  "line1",
  "line2",
  "postalCode",
  "postal_code",
  "city",
  "state",
  "payoutDetails",
  "payout_details",
]);
const nameKeys = new Set([
  "name",
  "fullName",
  "firstName",
  "lastName",
  "displayName",
  "userName",
  "authorName",
  "customerName",
  "organisationName",
  "organizationName",
]);
// A person's face: dropped with their name.
const imageKeys = new Set([
  "image",
  "avatar",
  "avatarUrl",
  "picture",
  "photoUrl",
]);
// A `name` under one of these is a person's (or their workspace's).
const personKeys = new Set([
  "user",
  "users",
  "author",
  "customer",
  "buyer",
  "member",
  "members",
  "actor",
  "by",
  "createdBy",
  "decidedBy",
  "changedBy",
  "invitedBy",
  "person",
  "people",
  "subscriber",
  "enquiry",
  "affiliate",
  "organization",
  "organisation",
  // A person's workspaces (get_my_account): often named for them.
  "organizations",
  "organisations",
  "shippingAddress",
  "billingAddress",
  "address",
  "admins",
  "owner",
  "owners",
  "moderators",
  "student",
  "students",
  "customers",
  "subscribers",
  "recipients",
  "addedBy",
  "editedBy",
  "uploadedBy",
  "publishedBy",
  "scheduledBy",
  "resolvedBy",
  "paidBy",
  "recordedBy",
  "reviewer",
  "assignee",
  "mentions",
  "participants",
  "actors",
]);

// A code the product names under that key (`reason: "hard_bounce"`, a
// status, a role) reads whole wherever it is, even under a key that
// otherwise holds free text; anything else under it doesn't.
const enumValue = isKnownCode;
// A key holding a record's id (`id`, `pageId`, `tokenIds`), and the ids
// that read whole under one: the app's own, a uuid (bare or prefixed like
// `aev_<uuid>`). Anything else, Better Auth's random ids and `sample_…`
// included, could be a name or a number someone sent as an id; an entry
// about the demo's own records reads whole anyway.
const idKey = /^ids?$|Ids?$|_ids?$/;
const idShaped = (value: string) =>
  /^(?:[a-z]{1,12}_)?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    value,
  );
// Free-form JSON its writer fills (Better Auth's `metadata`): hidden whole.
const freeFormKeys = new Set(["metadata"]);
// A number this long is more likely a phone number than a count.
const countLimit = 1_000_000;

/**
 * An allowlist walk, for JSON whose keys nobody controls (an audit entry's
 * details, summarised from a request body). A key reads only when the
 * product names it (`isKnownField`); the others are counted ("Other keys
 * (2)"), since a key can be a name or an address too, and free-form JSON
 * (`metadata`) is hidden whole. Booleans pass; a number passes only where
 * the product keeps a count or an amount, and not one as long as a phone
 * number; an id passes when it's shaped like the app's; an email is
 * masked, a name becomes initials, a code the product names under that key
 * passes, and every other string reads "Hidden in the demo".
 */
function allowed(value: unknown, key: string | null): unknown {
  if (Array.isArray(value)) return value.map((item) => allowed(item, key));
  if (
    key !== null &&
    freeFormKeys.has(key) &&
    value !== null &&
    value !== "" &&
    typeof value !== "boolean"
  )
    return hiddenInDemo;
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    let others = 0;
    for (const [field, item] of Object.entries(value)) {
      if (isKnownField(field) || freeFormKeys.has(field))
        out[field] = allowed(item, field);
      else others++;
    }
    if (others) out[otherKeys(others)] = hiddenInDemo;
    return out;
  }
  if (typeof value === "number")
    return key !== null &&
      isCountField(key) &&
      !hiddenKeys.has(key) &&
      Math.abs(value) < countLimit
      ? value
      : hiddenInDemo;
  if (typeof value !== "string" || value === "") return value;
  if (value.includes("@")) {
    const trimmed = value.trim();
    const [only, ...more] = addressesIn(trimmed);
    // An address on its own is masked; one inside other words hides them.
    if (only && !more.length && only[0] === 0 && only[1] === trimmed.length)
      return maskEmail(trimmed);
    if (only) return hiddenInDemo;
  }
  if (key !== null && idKey.test(key))
    return idShaped(value) ? value : hiddenInDemo;
  if (key !== null && nameKeys.has(key)) return initials(value);
  if (enumValue(key, value)) return value;
  return hiddenInDemo;
}

type Walk = {
  /** Hides free text and addresses too; else only emails, names, IPs and browsers change. */
  text: boolean;
  /** A row with this id shows whole: the demo's own, or the caller's. */
  shows: (id: string) => boolean;
  /** Inside a sample record, where what has no id of its own is sample too. */
  sample?: boolean;
};

// Who did something, as a plain string beside the record ("Published by").
const whoKeys = new Set([
  "user",
  "author",
  "actor",
  "by",
  "owner",
  "people",
  "mentions",
  "createdBy",
  "decidedBy",
  "changedBy",
  "invitedBy",
  "addedBy",
  "editedBy",
  "updatedBy",
  "uploadedBy",
  "publishedBy",
  "scheduledBy",
  "resolvedBy",
  "startedBy",
  "paidBy",
  "recordedBy",
  "actorEmail",
  "userEmail",
]);

/** Masks only the people under `whoKeys`; every other value stays as it is. */
function whoMasked(value: unknown, key: string | null, walk: Walk): unknown {
  if (Array.isArray(value))
    return value.map((item) => whoMasked(item, key, walk));
  if (key !== null && whoKeys.has(key)) {
    if (typeof value === "string") return value ? initials(value) : value;
    if (value && typeof value === "object")
      return scrubbed(value, key, { ...walk, text: false });
    return value;
  }
  if (!value || typeof value !== "object") return value;
  const out: Record<string, unknown> = {};
  for (const [field, item] of Object.entries(value))
    out[field] = whoMasked(item, field, walk);
  return out;
}

function scrubbed(value: unknown, key: string | null, walk: Walk): unknown {
  if (typeof value === "string")
    return walk.sample ? value : maskEmailsIn(value);
  if (Array.isArray(value))
    return value.map((item) => scrubbed(item, key, walk));
  if (!value || typeof value !== "object") return value;
  const record = value as Record<string, unknown>;
  const id = typeof record.id === "string" ? record.id : null;
  // A sample record reads whole, and so does what's in it without an id of
  // its own (a submission's answers, an order's customer). A record in it
  // with its own real id (a real reply on a sample post) is still masked.
  if (id === null ? walk.sample : isSampleData(id)) {
    const inner = { ...walk, sample: true };
    return Object.fromEntries(
      Object.entries(record).map(([field, item]) => [
        field,
        item !== null && typeof item === "object"
          ? scrubbed(item, field, inner)
          : item,
      ]),
    );
  }
  if (walk.sample) walk = { ...walk, sample: false };
  // The caller's own record keeps its own fields, but not what's nested
  // in it.
  const own = id !== null && walk.shows(id);
  const person = (key !== null && personKeys.has(key)) || "email" in record;
  const out: Record<string, unknown> = {};
  for (const [field, item] of Object.entries(record)) {
    if (own && (item === null || typeof item !== "object")) out[field] = item;
    else if (droppedKeys.has(field)) out[field] = null;
    else if (person && imageKeys.has(field) && typeof item === "string")
      out[field] = null;
    // A workspace's slug is its name ("margots-team").
    else if (person && field === "slug" && typeof item === "string")
      out[field] = maskEmail(item);
    else if (
      walk.text &&
      hiddenKeys.has(field) &&
      item !== null &&
      item !== "" &&
      !enumValue(field, item)
    )
      out[field] = hiddenInDemo;
    else if (
      nameKeys.has(field) &&
      typeof item === "string" &&
      (person || field !== "name")
    )
      out[field] = initials(item);
    else out[field] = scrubbed(item, field, walk);
  }
  return out;
}

/** How one caller sees people. */
export type Privacy = {
  /** True for a read-only account, which sees real people masked. */
  readonly masks: boolean;
  /** Whether a row with these ids (its own, its owner's) shows whole. */
  shows(...ids: Id[]): boolean;
  /** Whether a search or filter on a personal field matches sample rows only. */
  limitsSearch(query: string | null | undefined): boolean;
  email<T extends Text>(value: T, ...ids: Id[]): T;
  name<T extends Text>(value: T, ...ids: Id[]): T;
  /** Free text, a phone number or an address line. */
  text<T extends Text>(value: T, ...ids: Id[]): T;
  /** Text that may hold an email address, like "Emailed jo@x.com". */
  emailsIn<T extends Text>(value: T, ...ids: Id[]): T;
  /** An IP address or a browser: dropped. */
  drop<T>(value: T, ...ids: Id[]): T | null;
  /** `{ id, name, email }`: its own id counts as one of its ids. */
  person<P extends { id?: Id; name?: Text; email?: Text } | null | undefined>(
    person: P,
    ...ids: Id[]
  ): P;
  /** Any JSON: emails masked, and people's names, text and addresses. */
  scrub<T>(value: T, ...ids: Id[]): T;
  /** Any JSON: emails and people's names masked; other text left alone. */
  people<T>(value: T, ...ids: Id[]): T;
  /**
   * JSON whose keys nobody controls, like an audit entry's details: only
   * numbers, booleans, ids and codes read whole; an email is masked, a
   * name becomes initials and every other string is hidden.
   */
  details<T>(value: T, ...ids: Id[]): T;
  /**
   * Any JSON holding content: only who did what (`author`, `publishedBy`,
   * `updatedBy` and the like) is masked; the content itself stays whole.
   */
  who<T>(value: T, ...ids: Id[]): T;
};

/** Admins, members and signed-out callers: nothing is masked. */
export const fullView: Privacy = {
  masks: false,
  shows: () => true,
  limitsSearch: () => false,
  email: (value) => value,
  name: (value) => value,
  text: (value) => value,
  emailsIn: (value) => value,
  drop: (value) => value,
  person: (person) => person,
  scrub: (value) => value,
  people: (value) => value,
  details: (value) => value,
  who: (value) => value,
};

/** How this user sees people: masked when they're read-only. */
export function privacyFor(
  user: { id: string; role?: string | null } | null | undefined,
): Privacy {
  if (!user || !isReadOnly(user.role)) return fullView;
  const shows = (...ids: Id[]) =>
    ids.some((id) => isSampleData(id) || (Boolean(id) && id === user.id));
  const each =
    (mask: (value: string) => string) =>
    <T extends Text>(value: T, ...ids: Id[]): T =>
      !value || shows(...ids) ? value : (mask(value) as T);
  return {
    masks: true,
    shows,
    limitsSearch: (query) => Boolean(query?.trim()),
    email: each(maskEmail),
    name: each(initials),
    text: each(() => hiddenInDemo),
    emailsIn: each(maskEmailsIn),
    drop: (value, ...ids) => (shows(...ids) ? value : null),
    person: (person, ...ids) => {
      if (!person || shows(person.id, ...ids)) return person;
      return {
        ...person,
        ...(person.name ? { name: initials(person.name) } : {}),
        ...(person.email ? { email: maskEmail(person.email) } : {}),
      };
    },
    scrub: (value, ...ids) =>
      shows(...ids)
        ? value
        : (scrubbed(value, null, { text: true, shows }) as typeof value),
    people: (value, ...ids) =>
      shows(...ids)
        ? value
        : (scrubbed(value, null, { text: false, shows }) as typeof value),
    details: (value, ...ids) =>
      shows(...ids) ? value : (allowed(value, null) as typeof value),
    who: (value, ...ids) =>
      shows(...ids)
        ? value
        : (whoMasked(value, null, { text: false, shows }) as typeof value),
  };
}

/** How the request's caller sees people (the admin routes' session). */
export function privacyOf(c: Context<AppEnv>): Privacy {
  const session = c.get("session") ?? c.get("requestSession");
  return privacyFor(session?.user);
}

/** Rows the demo seed wrote: a viewer's search matches only these. */
export function sampleRow(column: SQLWrapper): SQL {
  return sql`starts_with(${column}, ${sampleDataPrefix})`;
}

/**
 * For a module whose GET answers hold people deep inside (comments,
 * presence, who published what): rewrites each JSON answer a read-only
 * account gets, after the route has built it.
 */
export function maskedJson(
  transform: (body: never, privacy: Privacy) => unknown,
): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    await next();
    if (c.req.method !== "GET" || c.res.status !== 200) return;
    if (!c.res.headers.get("content-type")?.includes("application/json"))
      return;
    const privacy = privacyOf(c);
    if (!privacy.masks) return;
    const body = await c.res.json();
    const headers = new Headers(c.res.headers);
    headers.delete("content-length");
    c.res = new Response(JSON.stringify(transform(body as never, privacy)), {
      status: 200,
      headers,
    });
  };
}
