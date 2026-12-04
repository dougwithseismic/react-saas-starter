/*
 * Profile fields the owner chooses (PRD 124, part A): a line of text, one
 * of a list, or a link, added in Admin → Community. Members fill them in
 * on their profile; the filled-in ones show on their page and in the
 * member directory, where a list's answers filter it. A private field
 * shows only to admins and to the member themself.
 */
import {
  type ProfileField,
  type ProfileFieldInput,
  type ProfileFieldValue,
  profileFieldInputSchema,
  profileFieldKindSchema,
  profileFieldLimits,
  profileFieldProblem,
} from "@repo/contracts";
import {
  and,
  asc,
  count,
  type Database,
  eq,
  inArray,
  notInArray,
  schema,
  sql,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { isForeignKeyViolation } from "../../lib/postgres-errors.js";

const { memberProfileFields: fields, memberProfileValues: values } = schema;
type FieldRow = typeof fields.$inferSelect;

const storedOptions = z.array(z.string()).catch([]);
const pick = ({ id, label, kind }: ProfileField) => ({ id, label, kind });
const fail = (status: 400 | 404 | 409, message: string) =>
  new HTTPException(status, { message });
const notAsked =
  "A field you filled in isn't asked any more. Reload and try again.";

/** A saved field as the contracts have it. */
export function fieldOf(row: FieldRow): ProfileField {
  return {
    id: row.id,
    label: row.label,
    kind: profileFieldKindSchema.catch("text").parse(row.kind),
    options: storedOptions.parse(row.options),
    private: row.private,
    position: row.position,
  };
}

export function createProfileFields(
  db: Database,
  { now = () => new Date() }: { now?: () => Date } = {},
) {
  async function list(): Promise<ProfileField[]> {
    const rows = await db
      .select()
      .from(fields)
      .orderBy(asc(fields.position), asc(fields.createdAt));
    return rows.map(fieldOf);
  }

  /**
   * Members' filled-in fields, by member, in the fields' order. Private
   * ones only when `withPrivate` (an admin, or the member themself).
   * `fields`: the fields, when the caller has them already.
   */
  async function valuesOf(
    userIds: readonly string[],
    {
      withPrivate = false,
      fields: known,
    }: { withPrivate?: boolean; fields?: readonly ProfileField[] } = {},
  ) {
    const found = new Map<
      string,
      (ProfileFieldValue & { private: boolean })[]
    >();
    const wanted = [...new Set(userIds)];
    if (!wanted.length) return found;
    const [all, rows] = await Promise.all([
      known ?? list(),
      db
        .select({
          userId: values.userId,
          fieldId: values.fieldId,
          value: values.value,
        })
        .from(values)
        .where(inArray(values.userId, wanted)),
    ]);
    const answers = new Map(
      rows.map((row) => [`${row.userId}:${row.fieldId}`, row.value]),
    );
    const shown = all.filter((field) => withPrivate || !field.private);
    for (const userId of wanted) {
      const filled = shown.flatMap((field) => {
        const value = answers.get(`${userId}:${field.id}`);
        return value === undefined
          ? []
          : [{ ...pick(field), value, private: field.private }];
      });
      if (filled.length) found.set(userId, filled);
    }
    return found;
  }

  /** One member's answers by field id, private ones too. */
  async function answersOf(userId: string) {
    const rows = await db
      .select({ fieldId: values.fieldId, value: values.value })
      .from(values)
      .where(eq(values.userId, userId));
    return Object.fromEntries(rows.map((row) => [row.fieldId, row.value]));
  }

  /**
   * Checks a member's answers against the fields asked now: the changes
   * to make, or a 400 saying what's wrong. An empty answer clears one.
   */
  async function check(answers: Record<string, string>) {
    const asked = new Map((await list()).map((field) => [field.id, field]));
    const set: { fieldId: string; value: string }[] = [];
    const cleared: string[] = [];
    for (const [fieldId, raw] of Object.entries(answers)) {
      const field = asked.get(fieldId);
      if (!field) throw fail(400, notAsked);
      const value = raw.trim();
      if (!value) {
        cleared.push(fieldId);
        continue;
      }
      const problem = profileFieldProblem(field, value);
      if (problem) throw fail(400, problem);
      set.push({ fieldId, value });
    }
    return { set, cleared };
  }

  /** Saves checked answers for a member. */
  async function write(
    userId: string,
    changes: Awaited<ReturnType<typeof check>>,
  ) {
    if (!changes.set.length && !changes.cleared.length) return;
    const at = now();
    await db
      .transaction(async (tx) => {
        if (changes.cleared.length)
          await tx
            .delete(values)
            .where(
              and(
                eq(values.userId, userId),
                inArray(values.fieldId, changes.cleared),
              ),
            );
        if (changes.set.length)
          await tx
            .insert(values)
            .values(
              changes.set.map((each) => ({ userId, ...each, updatedAt: at })),
            )
            .onConflictDoUpdate({
              target: [values.userId, values.fieldId],
              set: { value: sql`excluded.value`, updatedAt: at },
            });
      })
      .catch((error) => {
        // A field deleted since it was checked.
        if (isForeignKeyViolation(error)) throw fail(400, notAsked);
        throw error;
      });
  }

  /** The field, or a 404. */
  async function rowOf(id: string) {
    const [row] = await db.select().from(fields).where(eq(fields.id, id));
    if (!row) throw fail(404, "That field isn't here any more");
    return row;
  }

  return {
    list,
    valuesOf,
    answersOf,
    check,
    write,

    async create(raw: ProfileFieldInput) {
      const input = profileFieldInputSchema.parse(raw);
      const [[made], [last]] = await Promise.all([
        db.select({ count: count() }).from(fields),
        db
          .select({ position: fields.position })
          .from(fields)
          .orderBy(sql`${fields.position} desc`)
          .limit(1),
      ]);
      if (Number(made?.count ?? 0) >= profileFieldLimits.fields)
        throw fail(
          409,
          `Profiles can have up to ${profileFieldLimits.fields} fields`,
        );
      const at = now();
      const [row] = await db
        .insert(fields)
        .values({
          id: crypto.randomUUID(),
          ...input,
          position: (last?.position ?? -1) + 1,
          createdAt: at,
          updatedAt: at,
        })
        .returning();
      if (!row) throw new Error("The new field wasn't returned");
      return fieldOf(row);
    },

    /**
     * Changes a field. A new kind clears everyone's answers to it, and so
     * does showing a private one: what members gave as private never goes
     * public. An answer taken off a list is cleared for those who chose it.
     */
    async update(id: string, raw: ProfileFieldInput) {
      const input = profileFieldInputSchema.parse(raw);
      const before = fieldOf(await rowOf(id));
      const row = await db.transaction(async (tx) => {
        if (before.kind !== input.kind || (before.private && !input.private))
          await tx.delete(values).where(eq(values.fieldId, id));
        else if (input.kind === "choice")
          await tx
            .delete(values)
            .where(
              and(
                eq(values.fieldId, id),
                notInArray(values.value, input.options),
              ),
            );
        const [saved] = await tx
          .update(fields)
          .set({ ...input, updatedAt: now() })
          .where(eq(fields.id, id))
          .returning();
        return saved;
      });
      if (!row) throw fail(404, "That field isn't here any more");
      return fieldOf(row);
    },

    /** Deletes a field and everyone's answers to it. */
    async remove(id: string) {
      const [row] = await db
        .delete(fields)
        .where(eq(fields.id, id))
        .returning({ id: fields.id, label: fields.label });
      if (!row) throw fail(404, "That field isn't here any more");
      return row;
    },

    /** Puts the fields in this order: every one of them, once. */
    async reorder(ids: string[]) {
      const current = await list();
      const known = new Set(current.map((field) => field.id));
      if (
        ids.length !== known.size ||
        new Set(ids).size !== ids.length ||
        ids.some((id) => !known.has(id))
      )
        throw fail(400, "List every field once. Reload and try again.");
      await db.transaction(async (tx) => {
        for (const [position, id] of ids.entries())
          await tx.update(fields).set({ position }).where(eq(fields.id, id));
      });
      return list();
    },
  };
}
export type ProfileFields = ReturnType<typeof createProfileFields>;
