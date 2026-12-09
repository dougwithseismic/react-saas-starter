/*
 * Importing past support conversations (PRD 143, part B2) from a CSV with
 * one row per message, for `POST /api/admin/support/import`. The shape and
 * the result are in packages/contracts/src/support-import.ts.
 *
 * - The check (`dryRun`) and the import share one plan, so the check says
 *   exactly what the import does. The check writes nothing; the import
 *   plans again and writes in one transaction under an advisory lock, so
 *   two at once can't both add the same conversation.
 * - Rows are grouped by their `conversation` value and put in time order.
 *   A group with a bad row is left out whole.
 * - Each conversation keeps `import_key`, a sha256 of its `conversation`
 *   value and its customer's email: one an earlier import added is
 *   skipped and counted as already imported.
 * - The contact is an account's (by `user.email`, once it's confirmed),
 *   else one an earlier import made (by its `email`), case-insensitive,
 *   else a new one. Never a visitor's: the address a visitor types in the
 *   bubble isn't checked, so matching it would show someone's past
 *   conversations to whoever typed their address. An import's contact is
 *   in nobody's cookie, so only the team sees it.
 * - One open at a time: an open or waiting conversation whose contact
 *   already has one open comes in resolved. Within the file, the latest
 *   stays open.
 * - `emailed_at` and `pushed_at` are the import's time and
 *   `awaiting_since` is null, so the reply email, the push and the waiting
 *   email leave imported conversations alone. Nobody is assigned: no
 *   round robin.
 *
 * Nothing here logs a row's words or emails.
 */
import { createHash, randomUUID } from "node:crypto";
import {
  cellOf,
  columns,
  headerKey,
  parseCsv,
  readEmail,
  type SupportImportBadRow,
  type SupportImportColumn,
  type SupportImportFrom,
  type SupportImportInput,
  type SupportImportReason,
  type SupportImportResult,
  type SupportImportStatus,
  supportImportColumns,
  supportImportFroms,
  supportImportLimits,
  supportImportRequiredColumns,
  supportImportStatuses,
  supportImportTooManyRows,
  supportLimits,
} from "@repo/contracts";
import {
  and,
  type Database,
  desc,
  eq,
  exists,
  inArray,
  isNotNull,
  isNull,
  ne,
  schema,
  sql,
  type Transaction,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import { clip } from "../seo/og.js";

const {
  supportContacts: contacts,
  supportConversations: conversations,
  supportMessages: messages,
  user,
} = schema;

/** One row, read. Bad cells are null. */
type Row = {
  line: number;
  /** Its place in the file, to keep rows at the same time in file order. */
  index: number;
  conversation: string;
  at: Date | null;
  from: SupportImportFrom | null;
  email: string | null;
  name: string;
  teammate: string;
  words: string;
  status: SupportImportStatus | null;
};

/** A conversation from the file, its rows in time order. */
type Group = {
  value: string;
  email: string;
  name: string | null;
  rows: (Row & { at: Date; from: SupportImportFrom })[];
  key: string;
};

/** A file read: its good conversations and its bad rows. */
export type SupportImportFile = {
  rows: number;
  groups: Group[];
  bad: SupportImportBadRow[];
  leftOut: number;
};

const isoTime =
  /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(\.\d+)?)?\s*(Z|[+-]\d{2}(?::?\d{2})?)$/i;

/** ISO 8601 with an offset, or null. Out-of-range dates are refused. */
export function readImportTime(value: string): Date | null {
  const found = isoTime.exec(value.trim());
  if (!found) return null;
  const [, year, month, day, hour, minute, second = "00", fraction, zone = ""] =
    found;
  const m = Number(month);
  const d = Number(day);
  const days = new Date(Date.UTC(Number(year), m, 0)).getUTCDate();
  if (m < 1 || m > 12 || d < 1 || d > days) return null;
  if (Number(hour) > 23 || Number(minute) > 59 || Number(second) > 59)
    return null;
  const offset =
    zone.toUpperCase() === "Z"
      ? "Z"
      : `${zone.slice(0, 3)}:${zone.slice(3).replace(":", "") || "00"}`;
  const ms = fraction ? fraction.slice(0, 4).padEnd(4, "0") : "";
  const at = Date.parse(
    `${year}-${month}-${day}T${hour}:${minute}:${second}${ms}${offset}`,
  );
  return Number.isFinite(at) ? new Date(at) : null;
}

/** The import's key for a conversation: never its words, only a hash. */
export const supportImportKey = (value: string, email: string) =>
  createHash("sha256")
    .update(JSON.stringify([value, email.toLowerCase()]))
    .digest("hex");

/** Each column's header, as a key (`headerKey`). */
const columnNames = Object.fromEntries(
  supportImportColumns.map((column) => [column, [headerKey(column)]]),
) as unknown as Record<SupportImportColumn, readonly string[]>;

/**
 * Reads a file into conversations, checking each row against the admins'
 * emails (lowercased, to their ids). 400 when it can't be read as the
 * shape, 413 when it has too many rows.
 */
export function readSupportImport(
  text: string,
  admins: ReadonlyMap<string, string>,
  now = new Date(),
): SupportImportFile {
  // A few minutes' leeway for the other help desk's clock.
  const latest = now.getTime() + 5 * 60_000;
  const timeOf = (value: string) => {
    const at = readImportTime(value);
    return at && at.getTime() <= latest ? at : null;
  };
  const { header, rows } = parseCsv(text);
  const at = columns(header, columnNames);
  const missing = supportImportRequiredColumns.filter(
    (column) => at[column] < 0,
  );
  if (missing.length)
    throw new HTTPException(400, {
      message: `That file isn't in the import's shape: it needs ${missing.length === 1 ? "a column" : "columns"} named ${missing.join(", ")}`,
    });
  if (!rows.length)
    throw new HTTPException(400, {
      message: "That file has no rows under its header",
    });
  if (rows.length > supportImportLimits.rows)
    throw new HTTPException(413, { message: supportImportTooManyRows });

  const reasons = new Map<number, SupportImportReason>();
  const byValue = new Map<string, Row[]>();
  rows.forEach((csv, index) => {
    const cell = (column: SupportImportColumn) => cellOf(csv, at[column]);
    const from = cell("from").toLowerCase();
    const status = cell("status").toLowerCase();
    const row: Row = {
      line: csv.line,
      index,
      conversation: cell("conversation"),
      at: timeOf(cell("time")),
      from: (supportImportFroms as readonly string[]).includes(from)
        ? (from as SupportImportFrom)
        : null,
      email: readEmail(cell("customer_email")),
      name: cell("customer_name"),
      teammate: cell("teammate_email").toLowerCase(),
      words: cell("words"),
      // Anything else is no status, as a blank is.
      status: (supportImportStatuses as readonly string[]).includes(status)
        ? (status as SupportImportStatus)
        : null,
    };
    // The first that applies.
    const reason = (
      [
        ["conversation", !row.conversation],
        ["time", !row.at],
        ["from", !row.from],
        ["words", !row.words || row.words.length > supportLimits.body],
        [
          "teammate",
          row.from !== "customer" && row.teammate && !admins.has(row.teammate),
        ],
      ] as const
    ).find(([, bad]) => bad)?.[0];
    if (reason) reasons.set(index, reason);
    if (!row.conversation) return;
    const group = byValue.get(row.conversation);
    if (group) group.push(row);
    else byValue.set(row.conversation, [row]);
  });

  const groups: Group[] = [];
  let leftOut = 0;
  for (const [value, group] of byValue) {
    const email = group.find((row) => row.email)?.email ?? null;
    if (!email)
      for (const row of group)
        if (!reasons.has(row.index)) reasons.set(row.index, "customer_email");
    if (!email || group.some((row) => reasons.has(row.index))) {
      leftOut++;
      continue;
    }
    const sorted = [...group].sort(
      (a, b) =>
        (a.at as Date).getTime() - (b.at as Date).getTime() ||
        a.index - b.index,
    ) as Group["rows"];
    const name = group.find((row) => row.email === email && row.name)?.name;
    groups.push({
      value,
      email,
      name: name ? name.slice(0, supportLimits.name) : null,
      rows: sorted,
      key: supportImportKey(value, email),
    });
  }
  // In the file's order, which is the lines'.
  const bad = rows.flatMap((csv, index) => {
    const reason = reasons.get(index);
    return reason ? [{ line: csv.line, reason }] : [];
  });
  return { rows: rows.length, groups, bad, leftOut };
}

/** A conversation as it goes in. */
function conversationOf(group: Group) {
  const rows = group.rows;
  const lastOf = (from: SupportImportFrom) =>
    rows.filter((row) => row.from === from).at(-1)?.at ?? null;
  const first = rows[0] as Group["rows"][number];
  const last = rows.at(-1) as Group["rows"][number];
  const lastCustomerAt = lastOf("customer");
  const lastTeamAt = lastOf("team");
  // Notes aren't messages to the customer, as when the team writes one.
  // The rows are in time order, so the later of the two is the last.
  const lastMessageAt =
    rows.filter((row) => row.from !== "note").at(-1)?.at ?? first.at;
  const status: SupportImportStatus =
    rows.filter((row) => row.status).at(-1)?.status ?? "resolved";
  const opening =
    rows.find((row) => row.from === "customer") ??
    rows.find((row) => row.from === "team");
  return {
    status,
    createdAt: first.at,
    lastMessageAt,
    lastCustomerAt,
    lastTeamAt,
    lastAt: last.at,
    subject: opening
      ? clip(opening.words, supportLimits.subject)
      : "Imported conversation",
  };
}

/** Lists in pieces, each well under Postgres's parameter limit. */
function* chunks<T>(items: readonly T[], size = 1000) {
  for (let at = 0; at < items.length; at += size)
    yield items.slice(at, at + size);
}

/** Whom an email is found as; nobody found is someone new. */
type Who =
  /** An account: its contact, or none yet. */
  | {
      kind: "account";
      userId: string;
      email: string;
      name: string;
      contactId: string | null;
    }
  /** A contact an earlier import made. */
  | { kind: "contact"; contactId: string };

export function createSupportImport(db: Database) {
  /** Admins' emails, lowercased, to their ids. */
  async function adminsOf(on: Database | Transaction) {
    const rows = await on
      .select({ id: user.id, email: user.email })
      .from(user)
      .where(eq(user.role, "admin"));
    return new Map(rows.map((row) => [row.email.toLowerCase(), row.id]));
  }

  /**
   * What importing `file` does now: which conversations go in (those an
   * earlier import added left out), whose they are, and which come in
   * resolved under the one-open rule.
   */
  async function plan(on: Database | Transaction, file: SupportImportFile) {
    const done = new Set<string>();
    for (const keys of chunks(file.groups.map((group) => group.key))) {
      const found = await on
        .select({ key: conversations.importKey })
        .from(conversations)
        .where(inArray(conversations.importKey, keys));
      for (const row of found) if (row.key) done.add(row.key);
    }
    const groups = file.groups.filter((group) => !done.has(group.key));

    const emails = [...new Set(groups.map((group) => group.email))];
    const who = new Map<string, Who>();
    const accounts = new Map<
      string,
      { id: string; email: string; name: string }
    >();
    for (const some of chunks(emails)) {
      const found = await on
        .select({ id: user.id, email: user.email, name: user.name })
        .from(user)
        .where(
          and(
            inArray(sql`lower(${user.email})`, some),
            eq(user.emailVerified, true),
          ),
        );
      for (const row of found) accounts.set(row.email.toLowerCase(), row);
    }
    const userIds = [...accounts.values()].map((account) => account.id);
    const accountContacts = new Map<string, string>();
    for (const some of chunks(userIds)) {
      const found = await on
        .select({ id: contacts.id, userId: contacts.userId })
        .from(contacts)
        .where(inArray(contacts.userId, some));
      for (const row of found)
        if (row.userId) accountContacts.set(row.userId, row.id);
    }
    for (const [email, account] of accounts)
      who.set(email, {
        kind: "account",
        userId: account.id,
        email: account.email,
        name: account.name,
        contactId: accountContacts.get(account.id) ?? null,
      });
    const rest = emails.filter((email) => !who.has(email));
    for (const some of chunks(rest)) {
      // One an earlier import made: never a visitor's (see above). The
      // most recently seen wins.
      const found = await on
        .select({ id: contacts.id, email: contacts.email })
        .from(contacts)
        .where(
          and(
            inArray(sql`lower(${contacts.email})`, some),
            isNull(contacts.userId),
            isNull(contacts.mergedIntoId),
            isNull(contacts.deletedAt),
            exists(
              on
                .select({ id: conversations.id })
                .from(conversations)
                .where(
                  and(
                    eq(conversations.contactId, contacts.id),
                    isNotNull(conversations.importKey),
                  ),
                ),
            ),
          ),
        )
        .orderBy(desc(contacts.lastSeenAt));
      for (const row of found) {
        const email = row.email?.toLowerCase();
        if (email && !who.has(email))
          who.set(email, { kind: "contact", contactId: row.id });
      }
    }

    // Contacts with a conversation that isn't resolved already.
    const known = [...who.values()].flatMap((each) =>
      each.contactId ? [each.contactId] : [],
    );
    const open = new Set<string>();
    for (const some of chunks(known)) {
      const found = await on
        .selectDistinct({ contactId: conversations.contactId })
        .from(conversations)
        .where(
          and(
            inArray(conversations.contactId, some),
            ne(conversations.status, "resolved"),
          ),
        );
      for (const row of found) open.add(row.contactId);
    }
    /** One person, however they're found. */
    const personOf = (email: string) =>
      who.get(email)?.contactId ?? `email:${email}`;
    // The latest stays open; the rest of the person's come in resolved.
    const planned = groups.map((group) => ({
      group,
      ...conversationOf(group),
    }));
    let resolvedOneOpen = 0;
    for (const each of [...planned].sort(
      (a, b) => b.lastAt.getTime() - a.lastAt.getTime(),
    )) {
      if (each.status === "resolved") continue;
      const person = personOf(each.group.email);
      if (open.has(person)) {
        each.status = "resolved";
        resolvedOneOpen++;
      } else open.add(person);
    }
    const matched = emails.filter((email) => who.has(email));
    return {
      planned,
      who,
      result: (dryRun: boolean): SupportImportResult => ({
        dryRun,
        rows: file.rows,
        conversations: planned.length,
        messages: planned.reduce(
          (sum, each) => sum + each.group.rows.length,
          0,
        ),
        contacts: {
          created: emails.length - matched.length,
          matched: matched.length,
        },
        alreadyImported: file.groups.length - groups.length,
        resolvedOneOpen,
        leftOut: file.leftOut,
        badRows: file.bad.length,
        bad: file.bad.slice(0, supportImportLimits.bad),
      }),
    };
  }

  /** Checks the file, or imports it. */
  async function run(
    input: SupportImportInput,
    /** Who's importing: a team or note row without a teammate is theirs. */
    adminId: string,
    now = new Date(),
  ): Promise<SupportImportResult> {
    if (input.dryRun) {
      const file = readSupportImport(input.csv, await adminsOf(db), now);
      return (await plan(db, file)).result(true);
    }
    return db.transaction(async (tx) => {
      // One import at a time, so two can't add the same conversation.
      await tx.execute(sql`select pg_advisory_xact_lock(143, 3)`);
      const admins = await adminsOf(tx);
      const file = readSupportImport(input.csv, admins, now);
      const { planned, who, result } = await plan(tx, file);

      // Each person's contact: theirs, or one made now (an account's
      // with its name and address, as the bubble makes one).
      const contactIds = new Map<string, string>();
      const made: (typeof contacts.$inferInsert)[] = [];
      for (const each of planned) {
        const email = each.group.email;
        if (contactIds.has(email)) continue;
        const found = who.get(email);
        if (found?.contactId) {
          contactIds.set(email, found.contactId);
          continue;
        }
        const id = randomUUID();
        contactIds.set(email, id);
        const account = found?.kind === "account" ? found : null;
        made.push({
          id,
          userId: account ? account.userId : null,
          email: account ? account.email : email,
          name: account ? account.name : each.group.name,
          createdAt: now,
          lastSeenAt: now,
        });
      }
      const added = new Set<string>();
      for (const some of chunks(made, 500))
        for (const row of await tx
          .insert(contacts)
          .values(some)
          // The bubble may make an account's contact meanwhile: use theirs.
          .onConflictDoNothing({ target: contacts.userId })
          .returning({ id: contacts.id }))
          added.add(row.id);
      const raced = made.filter((row) => row.userId && !added.has(row.id));
      if (raced.length) {
        const found = await tx
          .select({ id: contacts.id, userId: contacts.userId })
          .from(contacts)
          .where(
            inArray(
              contacts.userId,
              raced.map((row) => row.userId as string),
            ),
          );
        const theirs = new Map(found.map((row) => [row.userId, row.id]));
        // An account's contact has the account's address, the file's key.
        for (const row of raced)
          contactIds.set(
            (row.email as string).toLowerCase(),
            theirs.get(row.userId as string) as string,
          );
      }

      const rows: (typeof conversations.$inferInsert)[] = [];
      const said: (typeof messages.$inferInsert)[] = [];
      for (const each of planned) {
        const id = randomUUID();
        const resolved = each.status === "resolved";
        rows.push({
          id,
          contactId: contactIds.get(each.group.email) as string,
          status: each.status,
          assigneeId: null,
          // There's no "imported" surface: the site's, like the sample's.
          surface: "site",
          subject: each.subject,
          createdAt: each.createdAt,
          lastMessageAt: each.lastMessageAt,
          lastCustomerAt: each.lastCustomerAt,
          lastTeamAt: each.lastTeamAt,
          // Read on both sides: nothing imported shows as unread.
          customerReadAt: now,
          teamReadAt: now,
          resolvedAt: resolved ? each.lastAt : null,
          emailedAt: now,
          pushedAt: now,
          awaitingSince: null,
          importKey: each.group.key,
        });
        for (const row of each.group.rows)
          said.push({
            id: randomUUID(),
            conversationId: id,
            kind: row.from,
            authorId:
              row.from === "customer"
                ? null
                : (admins.get(row.teammate) ?? adminId),
            body: row.words,
            createdAt: row.at,
          });
      }
      for (const some of chunks(rows, 500))
        await tx.insert(conversations).values(some);
      for (const some of chunks(said, 1000))
        await tx.insert(messages).values(some);
      return result(false);
    });
  }

  return { run };
}

export type SupportImport = ReturnType<typeof createSupportImport>;
