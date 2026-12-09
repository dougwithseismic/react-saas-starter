import {
  isSampleConversation,
  supportCustomerStatus,
  templateSupport,
} from "@repo/contracts";
import {
  type AnyPgColumn,
  and,
  type Database,
  eq,
  getTableColumns,
  getTableConfig,
  inArray,
  or,
  PgTable,
  type SQL,
  schema,
  sql,
} from "@repo/db";

/** One table's rows in an export, keyed by the database's column names. */
export type ExportTable = { name: string; rows: Record<string, unknown>[] };

type Row = Record<string, unknown>;
type Column = { key: string; name: string; column: AnyPgColumn };
export type TableInfo = {
  name: string;
  table: PgTable;
  columns: Column[];
  // Columns that point at a person (`user.id`). An actor column (who made,
  // changed or decided something) says the person did it; any other says
  // the row is theirs.
  people: (Column & { actor: boolean })[];
  // A column holding an email address, matched without case.
  email: Column | null;
  primary: Set<string>;
};

// Never exported: passwords, tokens, keys, secrets and the hashes of them,
// and provider settings, which hold secrets (single sign-on's client secret
// is in `oidc_config`).
const secretColumn =
  /password|secret|token|hash|backup_codes|credential|(^|_)key$|(^|_)config$/;
// Who made, changed or decided something, rather than whose it is. A
// support conversation's assignee (PRD 143) is the teammate who had it: it
// and its rating are the customer's, so the teammate's own export notes
// only that they had it, without the customer's words.
const actorColumn = /(_by|^actor_id|^by_id|^inviter_id|^assignee_id)$/;
// The exports themselves, and the audit log (read by its own rules below).
const skippedTables = new Set(["data_exports", "audit_log"]);

let infos: TableInfo[] | null = null;
function tables() {
  if (infos) return infos;
  infos = [];
  for (const table of Object.values(schema)) {
    if (!(table instanceof PgTable)) continue;
    const config = getTableConfig(table);
    const columns = Object.entries(getTableColumns(table)).map(
      ([key, column]) => ({ key, name: column.name, column }),
    );
    const byName = new Map(columns.map((column) => [column.name, column]));
    const people: TableInfo["people"] = [];
    for (const key of config.foreignKeys) {
      const reference = key.reference();
      const target = getTableConfig(reference.foreignTable).name;
      for (const local of reference.columns) {
        const column = byName.get(local.name);
        if (column && target === "user")
          people.push({ ...column, actor: actorColumn.test(column.name) });
      }
    }
    const primary = new Set(
      [
        ...columns.filter((column) => column.column.primary),
        ...config.primaryKeys.flatMap((key) =>
          key.columns.map((column) => byName.get(column.name)),
        ),
      ].flatMap((column) => (column ? [column.key] : [])),
    );
    infos.push({
      name: config.name,
      table,
      columns,
      people,
      email: byName.get("email") ?? null,
      primary,
    });
  }
  return infos;
}

/** A table of the schema, by its database name. */
export function info(name: string) {
  const found = tables().find((table) => table.name === name);
  if (!found) throw new Error(`No table is called ${name}`);
  return found;
}

/** Whether a column is never exported. */
export function isSecretColumn(name: string) {
  return secretColumn.test(name);
}

/**
 * A row as exported: database column names, dates as ISO text, secrets and
 * binary left out, and `hide`'s columns emptied.
 */
export function shape(
  table: TableInfo,
  row: Row,
  keep: (column: Column) => boolean = () => true,
  hide: (column: Column) => boolean = () => false,
) {
  const out: Row = {};
  for (const column of table.columns) {
    if (isSecretColumn(column.name) || !keep(column)) continue;
    let value = row[column.key];
    if (Buffer.isBuffer(value)) continue;
    if (value instanceof Date) value = value.toISOString();
    out[column.name] = hide(column) ? null : (value ?? null);
  }
  return out;
}

/** A row read by its TypeScript names, keyed as the database names them. */
function snakeCase(row: Row) {
  const out: Row = {};
  for (const [key, value] of Object.entries(row))
    out[key.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`)] =
      value instanceof Date ? value.toISOString() : value;
  return out;
}

async function inChunks(
  db: Database,
  table: PgTable,
  column: AnyPgColumn,
  ids: unknown[],
) {
  const rows: Row[] = [];
  for (let start = 0; start < ids.length; start += 1000)
    rows.push(
      ...(await db
        .select()
        .from(table)
        .where(inArray(column, ids.slice(start, start + 1000)))),
    );
  return rows;
}

// Rows that belong to a person through one of their own rows: an
// affiliate's commissions and links, an order's lines. A child is a parent
// in turn for the links after it, by the ids reached this way only, so a
// support conversation an admin is assigned doesn't bring its customer's
// messages into the admin's export. `where` keeps some of a child's rows,
// and `as` shows a row as the person sees it.
type Link = {
  parent: string;
  child: string;
  where?: (row: Row) => boolean;
  as?: (row: Row) => Row;
};
const throughParents: Link[] = [
  { parent: "affiliates", child: "affiliate_commissions" },
  { parent: "affiliates", child: "affiliate_coupons" },
  { parent: "affiliates", child: "affiliate_group_memberships" },
  { parent: "affiliates", child: "affiliate_links" },
  { parent: "affiliates", child: "affiliate_payouts" },
  { parent: "affiliates", child: "affiliate_rate_changes" },
  { parent: "affiliates", child: "affiliate_referrals" },
  { parent: "affiliates", child: "affiliate_visits" },
  { parent: "community_posts", child: "community_post_versions" },
  { parent: "course_enrolments", child: "course_certificates" },
  { parent: "course_enrolments", child: "course_emails" },
  { parent: "store_carts", child: "store_cart_items" },
  { parent: "store_orders", child: "store_order_events" },
  { parent: "store_orders", child: "store_order_items" },
  // Support (PRD 143): their conversations, as they see them (a snooze is
  // open to them); the messages they could see, their own and the team's
  // replies, never notes or events; their ratings; and those messages'
  // files, listed without their bytes or where they're kept.
  {
    parent: "support_contacts",
    child: "support_conversations",
    as: (row) => ({
      ...row,
      status: supportCustomerStatus(String(row.status)),
    }),
  },
  {
    parent: "support_conversations",
    child: "support_messages",
    where: (row) => row.kind === "customer" || row.kind === "team",
  },
  { parent: "support_conversations", child: "support_ratings" },
  { parent: "support_messages", child: "support_attachments" },
];

// Columns in a person's rows that are about someone else, emptied: the
// people behind a grouped notification, and the customer (workspace,
// invoice, order) an affiliate's commission or referral came from.
const hiddenColumns: Record<string, string[]> = {
  community_notifications: ["actors"],
  affiliate_commissions: [
    "organization_id",
    "invoice_id",
    "store_order_id",
    "stripe_event_id",
  ],
  affiliate_referrals: ["organization_id", "coupon_id"],
  // The team's side of a conversation, and who on it blocked them.
  support_contacts: ["blocked_by"],
  support_conversations: [
    "assignee_id",
    "snoozed_until",
    "awaiting_since",
    "alerted_at",
    "handed_over_at",
  ],
  support_attachments: ["owner"],
};

/**
 * Everything held about one person (PRD 71): every table that points at
 * them, by id or by email address, and the rows that belong to theirs.
 * Another person's id in their rows is emptied, and a row they only acted
 * on (a page they edited, an application they decided) keeps just its id,
 * their part and its times, since the rest is about someone or something
 * else.
 */
export async function collectAccount(
  db: Database,
  {
    userId,
    email: address,
  }: {
    userId: string;
    // The address whose records are theirs (a verified one), or null.
    email: string | null;
  },
) {
  const email = address?.toLowerCase() ?? null;
  // Each table's rows by primary key, so a row reached twice (a referral
  // that names the person and belongs to their affiliate) is exported once.
  const exported = new Map<string, Map<string, Row>>();
  // The ids of the person's own rows, by table, for `throughParents`.
  const owned = new Map<string, unknown[]>();
  const keyOf = (table: TableInfo, row: Row, index: number) =>
    table.primary.size
      ? JSON.stringify(
          table.columns
            .filter((column) => table.primary.has(column.key))
            .map((column) => row[column.key]),
        )
      : `#${index}`;
  const someoneElse = (table: TableInfo, row: Row) => (column: Column) =>
    hiddenColumns[table.name]?.includes(column.name) ||
    (table.people.some((person) => person.key === column.key) &&
      row[column.key] !== userId);

  for (const table of tables()) {
    if (skippedTables.has(table.name)) continue;
    const id = table.columns.find((column) => column.name === "id");
    const conditions: SQL[] = [];
    if (table.name === "user" && id) conditions.push(eq(id.column, userId));
    else {
      for (const column of table.people)
        conditions.push(eq(column.column, userId));
      if (table.email && email)
        conditions.push(sql`lower(${table.email.column}) = ${email}`);
    }
    if (!conditions.length) continue;
    const rows = await db
      .select()
      .from(table.table)
      .where(or(...conditions));
    const ids: unknown[] = [];
    const shaped = new Map<string, Row>();
    rows.forEach((row, index) => {
      const emailed =
        email !== null &&
        table.email !== null &&
        String(row[table.email.key] ?? "").toLowerCase() === email;
      const theirs =
        table.name === "user" ||
        emailed ||
        table.people.some(
          (column) => !column.actor && row[column.key] === userId,
        );
      if (theirs && id) ids.push(row[id.key]);
      shaped.set(
        keyOf(table, row, index),
        theirs
          ? shape(table, row, undefined, someoneElse(table, row))
          : shape(
              table,
              row,
              (column) =>
                table.primary.has(column.key) ||
                column.column.dataType === "date" ||
                row[column.key] === userId,
            ),
      );
    });
    owned.set(table.name, ids);
    exported.set(table.name, shaped);
  }

  // The ids reached through a link, for the links after it.
  const reached = new Map<string, unknown[]>();
  for (const link of throughParents) {
    const ids = reached.get(link.parent) ?? owned.get(link.parent) ?? [];
    const child = info(link.child);
    const parent = info(link.parent);
    const key = getTableConfig(child.table).foreignKeys.find(
      (foreign) =>
        getTableConfig(foreign.reference().foreignTable).name === parent.name,
    );
    const column = key
      ? child.columns.find(
          (candidate) => candidate.name === key.reference().columns[0]?.name,
        )
      : undefined;
    if (!column)
      throw new Error(`${link.child} doesn't point at ${link.parent}`);
    const read = ids.length
      ? await inChunks(db, child.table, column.column, ids)
      : [];
    const rows = link.where ? read.filter(link.where) : read;
    const childId = child.columns.find((each) => each.name === "id");
    if (childId)
      reached.set(link.child, [
        ...(reached.get(link.child) ?? []),
        ...rows.map((row) => row[childId.key]),
      ]);
    // Some children also point at people themselves (a referral's referred
    // person, a coupon's maker): each row once, as theirs.
    const shaped = exported.get(link.child) ?? new Map<string, Row>();
    const offset = shaped.size;
    rows.forEach((row, index) => {
      const shown = link.as ? link.as(row) : row;
      shaped.set(
        keyOf(child, row, offset + index),
        shape(child, shown, undefined, someoneElse(child, row)),
      );
    });
    exported.set(link.child, shaped);
  }
  const out: ExportTable[] = [...exported].map(([name, rows]) => ({
    name,
    rows: [...rows.values()],
  }));

  // The audit log has no foreign keys: what the person did (with where
  // from), and when an admin acted on or as them (without who).
  const log = schema.auditLog;
  const entries = await db
    .select()
    .from(log)
    .where(
      or(
        eq(log.actorId, userId),
        eq(log.impersonatedUserId, userId),
        and(eq(log.targetType, "user"), eq(log.targetId, userId)),
      ),
    );
  out.push({
    name: "audit_log",
    rows: entries.map((entry) => ({
      id: entry.id,
      created_at: entry.createdAt.toISOString(),
      action: entry.action,
      ...(entry.actorId === userId && !entry.impersonatedUserId
        ? {
            target_type: entry.targetType,
            organization_id: entry.organizationId,
            ip_address: entry.ipAddress,
            user_agent: entry.userAgent,
          }
        : {}),
    })),
  });
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * An organisation's records (PRD 71), for its owners: the organisation,
 * members, invitations, subscription and billing, and the audit log as its
 * Audit log tab shows it, on plans that have one.
 * Everything is read by the organisation's id, so no other workspace's
 * rows can be in it. Secrets are left out as in every export. Invoices are
 * Stripe's, read through `invoices` when billing is on.
 */
export async function collectOrganization(
  db: Database,
  organizationId: string,
  {
    invoices,
    auditLog,
  }: {
    // Stripe's, when billing could read them.
    invoices?: Row[];
    // The entries the Audit log tab shows, on plans that have it.
    auditLog?: Row[];
  },
) {
  const byOrganization = async (name: string) => {
    const table = info(name);
    const column = table.columns.find(
      (candidate) =>
        candidate.name === (name === "organization" ? "id" : "organization_id"),
    );
    if (!column) throw new Error(`${name} has no organisation column`);
    const rows = await db
      .select()
      .from(table.table)
      .where(eq(column.column, organizationId));
    return { name, rows: rows.map((row) => shape(table, row)) };
  };
  const out: ExportTable[] = await Promise.all(
    [
      "organization",
      "invitation",
      "subscriptions",
      "billing_customers",
      "seat_changes",
      "plan_grants",
    ].map(byOrganization),
  );
  const members = await db
    .select({
      id: schema.member.id,
      userId: schema.member.userId,
      name: schema.user.name,
      email: schema.user.email,
      role: schema.member.role,
      createdAt: schema.member.createdAt,
    })
    .from(schema.member)
    .innerJoin(schema.user, eq(schema.user.id, schema.member.userId))
    .where(eq(schema.member.organizationId, organizationId));
  out.push({
    name: "members",
    rows: members.map((member) => ({
      id: member.id,
      user_id: member.userId,
      name: member.name,
      email: member.email,
      role: member.role,
      created_at: member.createdAt.toISOString(),
    })),
  });
  if (auditLog) out.push({ name: "audit_log", rows: auditLog.map(snakeCase) });
  if (invoices) out.push({ name: "invoices", rows: invoices });
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

// A file in the support export: what it was, never where it's kept.
const supportFileColumns = new Set([
  "id",
  "message_id",
  "kind",
  "name",
  "mime",
  "size",
  "created_at",
]);

/**
 * Every support conversation (PRD 143), for an admin's support export and
 * the site's zip of everything (PRD 134): contacts, conversations, every message
 * (notes and events too) and ratings, with each sent file listed by name,
 * kind and size and no bytes. Support is the site's, not an organisation's,
 * so only an admin asks for it. The site template's sample conversation is
 * left out, as it is from Reports.
 */
export async function collectSupport(db: Database) {
  const all = async (name: string) => {
    const table = info(name);
    return { table, rows: await db.select().from(table.table) };
  };
  const [contacts, conversations, messages, ratings, files] = await Promise.all(
    [
      all("support_contacts"),
      all("support_conversations"),
      all("support_messages"),
      all("support_ratings"),
      all("support_attachments"),
    ],
  );
  const kept = new Set(
    conversations.rows
      .map((row) => String(row.id))
      .filter((id) => !isSampleConversation(id)),
  );
  const keptMessages = messages.rows.filter((row) =>
    kept.has(String(row.conversationId)),
  );
  const messageIds = new Set(keptMessages.map((row) => String(row.id)));
  /** A table's rows that `keep` keeps, each shaped for the zip. */
  const tableOf = (
    { table, rows }: { table: TableInfo; rows: Row[] },
    keep: (row: Row) => boolean,
    columns?: (column: Column) => boolean,
  ): ExportTable => ({
    name: table.name,
    rows: rows.filter(keep).map((row) => shape(table, row, columns)),
  });
  const ofKept = (row: Row) => kept.has(String(row.conversationId));
  return [
    tableOf(contacts, (row) => row.id !== templateSupport.contact.id),
    tableOf(conversations, (row) => kept.has(String(row.id))),
    tableOf(messages, ofKept),
    tableOf(ratings, ofKept),
    tableOf(
      files,
      (row) => messageIds.has(String(row.messageId)),
      (column) => supportFileColumns.has(column.name),
    ),
  ];
}
