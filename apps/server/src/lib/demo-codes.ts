/*
 * The codes a read-only account may read whole under a key that can also
 * hold free text (PRD 114): `reason: "hard_bounce"` stays, while
 * `reason: "margot"` is a person's words. A value is a code only when the
 * product itself names it: every field in the contracts' schemas that is
 * an enum or a literal adds its values under its own key, so a new status
 * is known as soon as its schema is. Roles are added by hand, since a role
 * change keeps them under `from` and `to`, and an organisation's are a list.
 *
 * The same walk knows every field name the contracts give, and which of
 * them hold a number: an audit entry's details are summarised from what a
 * request sent, so a key nobody named (`"Margot Quillfeather": true`) is
 * the sender's words, and a number reads whole only where the product
 * keeps one (a count, an amount, a position).
 */
import * as contracts from "@repo/contracts";
import { organizationRoles, userRoles } from "@repo/contracts";

type Def = { type: string; [key: string]: unknown };

const defOf = (schema: unknown): Def | null =>
  (schema as { _zod?: { def?: Def } } | null)?._zod?.def ?? null;

/** The codes a schema takes as it is (through wrappers, unions and lists). */
function codesOf(schema: unknown, into: Set<string>, depth = 0) {
  const def = defOf(schema);
  if (!def || depth > 20) return;
  if (def.type === "enum")
    for (const value of Object.values(def.entries as Record<string, unknown>))
      if (typeof value === "string") into.add(value);
  if (def.type === "literal")
    for (const value of def.values as unknown[])
      if (typeof value === "string") into.add(value);
  if (def.type === "union")
    for (const option of def.options as unknown[])
      codesOf(option, into, depth + 1);
  for (const inner of [def.innerType, def.element, def.in, def.out])
    if (inner) codesOf(inner, into, depth + 1);
}

/** Whether a schema holds a number (through wrappers and unions). */
function holdsNumber(schema: unknown, depth = 0): boolean {
  const def = defOf(schema);
  if (!def || depth > 20) return false;
  if (def.type === "number") return true;
  if (def.type === "union")
    return (def.options as unknown[]).some((option) =>
      holdsNumber(option, depth + 1),
    );
  return [def.innerType, def.in, def.out].some(
    (inner) => inner && holdsNumber(inner, depth + 1),
  );
}

const codes = new Map<string, Set<string>>();
const fields = new Set<string>();
const numbers = new Set<string>();
const add = (key: string, values: Iterable<string>) => {
  const known = codes.get(key) ?? new Set<string>();
  for (const value of values) known.add(value);
  codes.set(key, known);
};
const seen = new Set<unknown>();
function walk(schema: unknown, depth = 0) {
  const def = defOf(schema);
  if (!def || seen.has(schema) || depth > 40) return;
  seen.add(schema);
  if (def.type === "object") {
    for (const [field, inner] of Object.entries(
      def.shape as Record<string, unknown>,
    )) {
      fields.add(field);
      if (holdsNumber(inner)) numbers.add(field);
      const found = new Set<string>();
      codesOf(inner, found);
      if (found.size) add(field, found);
      walk(inner, depth + 1);
    }
    return;
  }
  for (const inner of [
    def.innerType,
    def.element,
    def.in,
    def.out,
    def.left,
    def.right,
    def.keyType,
    def.valueType,
  ])
    if (inner) walk(inner, depth + 1);
  for (const list of [def.options, def.items])
    if (Array.isArray(list)) for (const inner of list) walk(inner, depth + 1);
}
for (const value of Object.values(contracts)) walk(value);
seen.clear();
const roles = [...userRoles, ...organizationRoles];
for (const key of ["role", "from", "to"]) add(key, roles);
// What Better Auth's organisation and admin routes take, and the keys the
// audit's own details use (`audit/middleware.ts`), beside the contracts'.
for (const field of [
  "memberId",
  "memberIdOrEmail",
  "invitationId",
  "teamId",
  "resend",
  "banExpiresIn",
  "keepCurrentActiveOrganization",
  "expiresIn",
  "tokenId",
  "passkeyId",
  "linkId",
  // A content editor's publish switch, before and after (PRD 83, part B).
  "canPublishFrom",
  "canPublishTo",
])
  fields.add(field);
numbers.add("banExpiresIn");
numbers.add("expiresIn");

/** Whether the product names this field anywhere (a schema, Better Auth). */
export const isKnownField = (key: string) => fields.has(key);

// Where a person is reached: never a count, whatever a schema calls it.
const contactField =
  /phone|mobile|whatsapp|contact|cell|fax|sms|^tel|telephone|email|card|iban|passport|postal|postcode|zip/i;
/**
 * Whether the product keeps a number under this key (a count, an amount, a
 * position), never one a person is reached by.
 */
export const isCountField = (key: string) =>
  numbers.has(key) && !contactField.test(key);

/**
 * Whether `value` is one of the codes the product keeps under `key`. A
 * role change to several roles ("admin,member") is each of them.
 */
export function isKnownCode(key: string | null, value: unknown): boolean {
  if (key === null || typeof value !== "string") return false;
  const known = codes.get(key);
  if (!known) return false;
  if (known.has(value)) return true;
  return (
    (key === "role" || key === "from" || key === "to") &&
    value.split(",").every((part) => known.has(part.trim()))
  );
}
