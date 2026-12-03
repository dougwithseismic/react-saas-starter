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
import { isKnownCode } from "./demo-codes.js";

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

const emailPattern =
  /[\p{L}\p{N}._%+'-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/gu;

/** Text with every email address in it masked. */
export function maskEmailsIn(value: string): string {
  // The pattern is slow on a long run without an "@": skip it then.
  if (!value.includes("@")) return value;
  return value.replace(emailPattern, (found) => maskEmail(found));
}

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
// A key holding a record's id (`id`, `pageId`, `tokenIds`), and what an id
// looks like: no spaces or dots, with letters and digits (or long and
// random), so a name, a handle or a phone number under one isn't an id.
const idKey = /^id$|Ids?$|_id$/;
const idShaped = (value: string) =>
  /^[A-Za-z0-9_-]{8,128}$/.test(value) &&
  ((/\d/.test(value) && /[A-Za-z]/.test(value)) ||
    value.length >= 24 ||
    isSampleData(value));
// A phone number kept as a number.
const phoneKey = /phone|mobile|^tel$|telephone/i;
const wholeEmail = new RegExp(`^${emailPattern.source}$`, "u");
const anyEmail = new RegExp(emailPattern.source, "u");

/**
 * An allowlist walk, for JSON whose keys nobody controls (an audit entry's
 * details, summarised from a request body): numbers (but a phone number),
 * booleans and id-shaped ids pass, an email is masked, a name becomes
 * initials, a code the product names under that key passes, and every
 * other string reads "Hidden in the demo". Unlike `scrubbed`, a key it
 * doesn't know is hidden, not shown.
 */
function allowed(value: unknown, key: string | null): unknown {
  if (Array.isArray(value)) return value.map((item) => allowed(item, key));
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value).map(([field, item]) => [
        field,
        allowed(item, field),
      ]),
    );
  if (
    typeof value === "number" &&
    key !== null &&
    (hiddenKeys.has(key) || phoneKey.test(key))
  )
    return hiddenInDemo;
  if (typeof value !== "string" || value === "") return value;
  if (value.includes("@")) {
    if (wholeEmail.test(value.trim())) return maskEmail(value.trim());
    if (anyEmail.test(value)) return hiddenInDemo;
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
