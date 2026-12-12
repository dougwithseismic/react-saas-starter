import { randomUUID } from "node:crypto";
import {
  type DataExport,
  type DataExportKind,
  type DataExportState,
  type DataExportStatus,
  dataExportBuilding,
  dataExportLimits,
  formatBytes,
  hasFeature,
  isOwnerRole,
  siteZipFileName,
  templateSupport,
} from "@repo/contracts";
import {
  and,
  asc,
  count,
  type Database,
  desc,
  eq,
  gt,
  inArray,
  lt,
  ne,
  or,
  type SQL,
  schema,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import type { Environment } from "../../config/env.js";
import type { Logger } from "../../lib/logger.js";
import { isUniqueViolation } from "../../lib/postgres-errors.js";
import { type Audit, createAudit } from "../audit/service.js";
import {
  createEmailSender,
  emailConfigured,
  type SendEmail,
} from "../auth/email.js";
import { organizationEntitlements } from "../billing/queries.js";
import type { Billing } from "../billing/service.js";
import {
  collectAccount,
  collectOrganization,
  collectSupport,
} from "./collect.js";
import { collectSite } from "./collect-site.js";
import { ZipTooBig, zipExport, zipWriter } from "./zip.js";

/**
 * Whose data: a person's own (no organisation), an organisation's,
 * (`kind: "support"`, PRD 143) every support conversation, for the admin
 * who asked, or (`kind: "site"`, PRD 134) everything the site owns, for
 * its admins.
 */
type ExportSubject = {
  userId: string;
  organizationId: string | null;
  kind?: "support" | "site";
};
const kindOf = (subject: ExportSubject): DataExportKind =>
  subject.kind ?? (subject.organizationId ? "organization" : "account");

const exportsTable = schema.dataExports;
const hourMs = 60 * 60 * 1000;
// Long enough for a big export; another server takes it over after this.
const leaseMs = 10 * 60 * 1000;
// The site's zip (PRD 134, part B): how long its build may run, and how big
// it may be. It's kept in the row and read whole to download, so past this
// it isn't kept at all.
const siteBuildMs = 15 * 60 * 1000;
export const siteZipLimit = 200 * 1024 * 1024;

/** The site's build ran past `siteBuildMs`. */
class BuildTimedOut extends Error {
  name = "BuildTimedOut";
}
/** Another run took the export over, or it was failed or deleted: stop. */
class LeaseLost extends Error {
  name = "LeaseLost";
}

/** Why an export failed, as its card says it. */
function failureOf(error: unknown) {
  if (error instanceof ZipTooBig)
    return `Everything comes to more than ${formatBytes(error.limit)}, more than an export here can hold. Download the four lists one at a time instead, or ask whoever runs your server for a copy of the database.`;
  if (error instanceof BuildTimedOut)
    return `It took longer than ${siteBuildMs / 60_000} minutes, so it was stopped. Ask again later; if it stops again, contact support.`;
  return "It couldn't be built. Ask for another; if it fails again, contact support.";
}
// A site build found mid-way with its lease run out stopped (the server
// restarted, or ran out of memory): it's failed, not built again, so one
// that can't finish doesn't take the server down again and again.
const siteStopped = "The last build stopped part-way. Ask again.";
const view = {
  id: exportsTable.id,
  userId: exportsTable.userId,
  organizationId: exportsTable.organizationId,
  kind: exportsTable.kind,
  status: exportsTable.status,
  createdAt: exportsTable.createdAt,
  readyAt: exportsTable.readyAt,
  expiresAt: exportsTable.expiresAt,
  bytes: exportsTable.bytes,
  fileName: exportsTable.fileName,
  error: exportsTable.error,
};
type Row = Pick<typeof exportsTable.$inferSelect, keyof typeof view>;
type Names = {
  appName: string;
  appOrigin: string;
  person: { email: string; verified: boolean };
  organization?: { id: string; name: string; slug: string };
  support?: boolean;
  site?: boolean;
};

/** The README at the top of the zip: whose it is and what's left out. */
function readmeFor(
  { appName, person, organization, support, site }: Names,
  at: Date,
  notes: string[],
) {
  if (site)
    return [
      `Everything ${appName} holds for your site, exported ${at.toUTCString()} by ${person.email}.`,
      "",
      "orders.csv, customers.csv, students.csv and members.csv are the lists the Export buttons on Store → Orders, Courses and Community give: a row per order line, buyer, enrolment and community member. Their amounts are decimals in the currency each was paid in, never converted.",
      "",
      "courses.json has each course with its modules and lessons in order. courses/ has each lesson's words as its draft reads, a file per lesson, named by its module and place.",
      "",
      "The rest are tables, each in json/ and csv/, named as they are in the database: store_products, store_variants and store_bundle_items; pages (lessons too, with their blocks as the editor saves them); newsletter_posts and subscribers; affiliates (with each one's name and email) and affiliate_commissions; community_posts (with the space and the author); and every support conversation (support_contacts, support_conversations, support_messages with the team's notes, support_ratings, and support_attachments listing files by name). Their amounts are in the currency's smallest unit (cents), as stored. Dates are ISO 8601 in UTC.",
      "",
      "manifest.json lists every file and table with how many rows it has; one with none has no file.",
      "",
      "Left out: passwords, tokens, keys and other secrets (a page's visitors' password, subscribers' confirm and unsubscribe links), where each affiliate is paid (payout_method and payout_details), a product's private download address (download), Stripe's event ids on commissions (stripe_event_id), files' contents, and the demo's sample data (rows whose id starts sample_, and what belongs to them).",
      "",
      "It's personal data about your customers, members and affiliates: keep it somewhere only your team can read, and delete it when you're done.",
    ].join("\n");
  if (support)
    return [
      `Every support conversation on ${appName}, exported ${at.toUTCString()} by ${person.email}.`,
      "",
      "Each table is in json/ and csv/, named as it is in the database. manifest.json lists every table that was read, with how many rows it had; tables with none have no file.",
      "",
      "It holds the customers' contacts, every conversation, every message (the team's notes and the events too) and the ratings. Files are listed by name, kind and size, without their contents. The sample conversation is left out.",
      "",
      "It's personal data about your customers: keep it somewhere only your team can read, and delete it when you're done.",
      ...notes.flatMap((note) => ["", note]),
    ].join("\n");
  return [
    organization
      ? `${organization.name}'s records from ${appName}, exported ${at.toUTCString()} by ${person.email}.`
      : `Everything ${appName} holds about ${person.email}, exported ${at.toUTCString()}.`,
    "",
    "Each table is in json/ and csv/, named as it is in the database. manifest.json lists every table that was read, with how many rows it had; tables with none have no file.",
    "",
    "Passwords, tokens, keys and secrets are left out.",
    organization
      ? "Everything is the organisation's own: no other workspace's records are included."
      : "Other people's ids in your rows are left empty, and a row you only acted on (something you edited or decided) keeps just its id, your part and its times.",
    ...(organization || person.verified
      ? []
      : [
          "",
          "Records kept under your email address (newsletter, forms, orders placed without signing in) aren't included until you verify it.",
        ]),
    ...notes.flatMap((note) => ["", note]),
  ].join("\n");
}

/** The "ready" email's subject, words and link. */
function readyEmail({
  appName,
  appOrigin,
  organization,
  support,
  site,
}: Names) {
  if (site)
    return {
      subject: "Your export of everything is ready",
      body: `The zip of everything on ${appName} you asked for is ready: orders, customers, students, members, products, courses, pages, the newsletter, affiliates, the community and support.\nDownload it from Admin → Site settings → Export while you're signed in, within ${dataExportLimits.hours} hours; after that it's deleted.`,
      url: `${appOrigin}/admin/site/export`,
    };
  if (support)
    return {
      subject: "Your support export is ready",
      body: `The zip of every support conversation you asked for is ready.\nDownload it from Admin → Support → Reports while you're signed in, within ${dataExportLimits.hours} hours; after that it's deleted.`,
      url: `${appOrigin}/admin/support/reports`,
    };
  return {
    subject: organization
      ? `${organization.name}'s export is ready`
      : "Your data is ready to download",
    body: `${
      organization
        ? `The zip of ${organization.name}'s records you asked for is ready.`
        : `The zip of everything ${appName} holds about you is ready.`
    }\nDownload it while you're signed in, within ${dataExportLimits.hours} hours; after that it's deleted.`,
    url: organization
      ? `${appOrigin}/organisation?organisationId=${organization.id}`
      : `${appOrigin}/account?tab=privacy`,
  };
}

/**
 * Export your data (PRD 71). `request` queues an export and starts the
 * worker without waiting; the worker builds the zip, keeps it in the
 * database and emails the person who asked. `prune` deletes exports past
 * their 24 hours. One is built at a time per person or organisation (a
 * unique index), and each may ask for `dataExportLimits.perDay` a day.
 */
export function createDataExports(
  db: Database,
  options: {
    appOrigin: string;
    appName: string;
    logger?: Pick<Logger, "warn">;
    // The "ready" email, or null without email set up.
    sendEmail?: SendEmail | null;
    // An organisation's invoices, which are Stripe's, read as the owner
    // who asked.
    invoices?: (
      organizationId: string,
      userId: string,
    ) => Promise<Record<string, unknown>[]>;
    // The organisation's Audit log tab, on plans that have it.
    audit?: Pick<Audit, "workspaceRows">;
    now?: () => Date;
    // How long the site's build may run (tests make it short).
    siteBuildMs?: number;
  },
) {
  const now = options.now ?? (() => new Date());
  const logger = options.logger;
  const audit = options.audit ?? createAudit(db);

  // The site's export is its admins', not the one who asked: every admin
  // sees the newest, and the day's three are the site's.
  const whose = (subject: ExportSubject) =>
    kindOf(subject) === "site"
      ? eq(exportsTable.kind, "site")
      : and(
          eq(exportsTable.kind, kindOf(subject)),
          subject.organizationId
            ? eq(exportsTable.organizationId, subject.organizationId)
            : eq(exportsTable.userId, subject.userId),
        );
  const live = () => gt(exportsTable.expiresAt, now());
  /**
   * Whether the person is an admin now (a support export is theirs, and a
   * site export any admin's).
   */
  async function isAdmin(userId: string) {
    const [person] = await db
      .select({ role: schema.user.role })
      .from(schema.user)
      .where(eq(schema.user.id, userId));
    return person?.role === "admin";
  }

  function shown(row: Row): DataExport {
    return {
      id: row.id,
      status: row.status as DataExportStatus,
      createdAt: row.createdAt.toISOString(),
      expiresAt: row.expiresAt.toISOString(),
      readyAt: row.readyAt?.toISOString() ?? null,
      bytes: row.bytes,
      fileName: row.fileName,
      error: row.error,
      downloadUrl:
        row.status === "ready" ? `/api/data-exports/${row.id}/download` : null,
    };
  }

  async function claim() {
    // A site build whose lease ran out is failed, not built again.
    await db
      .update(exportsTable)
      .set({
        status: "failed",
        error: siteStopped,
        claimToken: null,
        leaseUntil: null,
      })
      .where(
        and(
          live(),
          eq(exportsTable.kind, "site"),
          eq(exportsTable.status, "building"),
          lt(exportsTable.leaseUntil, now()),
        ),
      );
    const token = randomUUID();
    const due = db
      .select({ id: exportsTable.id })
      .from(exportsTable)
      .where(
        and(
          live(),
          or(
            eq(exportsTable.status, "pending"),
            and(
              eq(exportsTable.status, "building"),
              lt(exportsTable.leaseUntil, now()),
              ne(exportsTable.kind, "site"),
            ),
          ),
        ),
      )
      .orderBy(asc(exportsTable.createdAt))
      .limit(1)
      .for("update", { skipLocked: true });
    const [row] = await db
      .update(exportsTable)
      .set({
        status: "building",
        claimToken: token,
        leaseUntil: new Date(now().getTime() + leaseMs),
      })
      .where(inArray(exportsTable.id, due))
      .returning(view);
    return row ? { row, token } : null;
  }

  async function names(row: Row) {
    const [person] = await db
      .select({
        email: schema.user.email,
        name: schema.user.name,
        verified: schema.user.emailVerified,
      })
      .from(schema.user)
      .where(eq(schema.user.id, row.userId));
    const [organization] = row.organizationId
      ? await db
          .select({
            id: schema.organization.id,
            name: schema.organization.name,
            slug: schema.organization.slug,
          })
          .from(schema.organization)
          .where(eq(schema.organization.id, row.organizationId))
      : [];
    return { person, organization };
  }

  /**
   * Everything the site owns (PRD 134, part B), written a file at a time
   * (collect-site.ts): the README first, the manifest of what's in it last.
   */
  async function zipSite(row: Row, about: Names, renew: () => Promise<void>) {
    const at = now();
    const zip = zipWriter(at, { limit: siteZipLimit });
    zip.add("README.txt", readmeFor(about, at, []));
    const files = await collectSite(db, zip, renew);
    zip.add(
      "manifest.json",
      `${JSON.stringify(
        {
          kind: row.kind,
          exportedAt: at.toISOString(),
          expiresAt: row.expiresAt.toISOString(),
          subject: "site",
          files,
        },
        null,
        2,
      )}\n`,
    );
    return { file: zip.finish(), fileName: siteZipFileName(at), at };
  }

  /** A person's, an organisation's or support's tables, read whole. */
  async function zipTables(
    row: Row,
    about: Names,
    {
      auditRows,
      invoices,
    }: {
      // Null when the plan has no audit log, or Stripe couldn't be read.
      auditRows: Record<string, unknown>[] | null;
      invoices: Record<string, unknown>[] | null | undefined;
    },
  ) {
    const { organizationId } = row;
    const { organization, support, person } = about;
    const notes: string[] = [];
    if (organizationId && !auditRows)
      notes.push(
        "The audit log isn't included: it comes with plans that have the audit log.",
      );
    if (invoices === null)
      notes.push(
        "Invoices aren't included: they're kept by your payment provider, which couldn't be read (billing may be off).",
      );
    const tables = support
      ? await collectSupport(db)
      : organizationId
        ? await collectOrganization(db, organizationId, {
            auditLog: auditRows ?? undefined,
            invoices: invoices ?? undefined,
          })
        : await collectAccount(db, {
            userId: row.userId,
            // Records kept under an address (newsletter, forms, guest
            // orders) are only theirs once they've proved it's theirs.
            email: person.verified ? person.email : null,
          });
    const at = now();
    const day = at.toISOString().slice(0, 10);
    const fileName = support
      ? `support-export-${day}.zip`
      : organization
        ? `${organization.slug}-export-${day}.zip`
        : `my-data-${day}.zip`;
    const zipped = zipExport({
      tables,
      readme: readmeFor(about, at, notes),
      at,
      manifest: {
        kind: row.kind,
        exportedAt: at.toISOString(),
        expiresAt: row.expiresAt.toISOString(),
        subject: support ? "support" : (organizationId ?? row.userId),
        notes,
      },
    });
    const file = Buffer.from(
      zipped.buffer,
      zipped.byteOffset,
      zipped.byteLength,
    );
    return { file, fileName, at };
  }

  /**
   * The site's zip, within `siteBuildMs`. Each page of rows renews the
   * lease, and stops the build if the lease is gone (the timeout below, or
   * a stale build failed by another run) or the time is up. A build
   * stopped by the timeout ends at its next renew.
   */
  async function buildSite(row: Row, about: Names, held: SQL | undefined) {
    const limitMs = options.siteBuildMs ?? siteBuildMs;
    const deadline = Date.now() + limitMs;
    const renew = async () => {
      if (Date.now() > deadline) throw new BuildTimedOut();
      const renewed = await db
        .update(exportsTable)
        .set({ leaseUntil: new Date(now().getTime() + leaseMs) })
        .where(held)
        .returning({ id: exportsTable.id });
      if (!renewed.length) throw new LeaseLost();
    };
    const work = zipSite(row, about, renew);
    // Its own failure is the race's; once the race is over, it's nobody's.
    work.catch(() => {});
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new BuildTimedOut()), limitMs);
      timer.unref();
    });
    try {
      return await Promise.race([work, timeout]);
    } finally {
      clearTimeout(timer);
    }
  }

  async function build(row: Row, token: string) {
    const held = and(
      eq(exportsTable.id, row.id),
      eq(exportsTable.claimToken, token),
    );
    const release = { claimToken: null, leaseUntil: null };
    try {
      const organizationId = row.organizationId;
      const support = row.kind === "support";
      const site = row.kind === "site";
      const readInvoices = options.invoices;
      // Null when the plan has no audit log, or Stripe couldn't be read.
      const [{ person, organization }, auditRows, invoices] = await Promise.all(
        [
          names(row),
          organizationId
            ? organizationEntitlements(db, organizationId).then(
                (entitlements) =>
                  hasFeature(entitlements, "auditLog")
                    ? audit.workspaceRows(organizationId)
                    : null,
              )
            : null,
          organizationId && readInvoices
            ? readInvoices(organizationId, row.userId).catch(() => null)
            : undefined,
        ],
      );
      if (!person || (organizationId && !organization)) throw new Error("Gone");
      const about: Names = {
        appName: options.appName,
        appOrigin: options.appOrigin,
        person,
        organization,
        support,
        site,
      };
      const { file, fileName, at } = site
        ? await buildSite(row, about, held)
        : await zipTables(row, about, { auditRows, invoices });
      const [kept] = await db
        .update(exportsTable)
        .set({
          ...release,
          status: "ready",
          file,
          fileName,
          bytes: file.length,
          readyAt: at,
          error: null,
        })
        .where(held)
        .returning({ id: exportsTable.id });
      if (kept && options.sendEmail)
        await options
          .sendEmail({
            kind: "notice",
            email: person.email,
            name: person.name,
            ...readyEmail(about),
          })
          .catch((error: unknown) =>
            logger?.warn(
              { errorName: error instanceof Error ? error.name : "Error" },
              "The data export's ready email failed",
            ),
          );
    } catch (error) {
      logger?.warn(
        {
          exportId: row.id,
          errorName: error instanceof Error ? error.name : "Error",
        },
        "Building a data export failed",
      );
      await db
        .update(exportsTable)
        .set({ ...release, status: "failed", error: failureOf(error) })
        .where(held);
    }
  }

  // One worker run at a time per process; a nudge during a run runs again.
  let running: Promise<void> | null = null;
  let again = false;
  function kick() {
    if (running) {
      again = true;
      return running;
    }
    running = (async () => {
      do {
        again = false;
        try {
          for (;;) {
            const claimed = await claim();
            if (!claimed) break;
            await build(claimed.row, claimed.token);
          }
        } catch (error) {
          logger?.warn(
            { errorName: error instanceof Error ? error.name : "Error" },
            "Building data exports failed; the next run retries",
          );
        }
      } while (again);
    })().finally(() => {
      running = null;
    });
    return running;
  }

  return {
    kick,

    /** The newest live export, and how many more may be asked for today. */
    async state(subject: ExportSubject): Promise<DataExportState> {
      const rows = await db
        .select(view)
        .from(exportsTable)
        .where(and(whose(subject), live()))
        .orderBy(desc(exportsTable.createdAt));
      const latest = rows[0] ? shown(rows[0]) : null;
      // The site's zip is every admin's: say who asked, since only they get
      // the email.
      if (latest && rows[0] && subject.kind === "site") {
        const [person] = await db
          .select({ name: schema.user.name })
          .from(schema.user)
          .where(eq(schema.user.id, rows[0].userId));
        latest.requestedBy = person?.name || null;
      }
      return {
        export: latest,
        remaining: Math.max(0, dataExportLimits.perDay - rows.length),
        emails: Boolean(options.sendEmail),
      };
    },

    /**
     * Queues an export and starts building it. 429 past the day's limit, 409
     * while another is being built.
     */
    async request(subject: ExportSubject) {
      const before = await this.state(subject);
      if (before.remaining === 0)
        throw new HTTPException(429, {
          message: `That's ${dataExportLimits.perDay} exports today. Try again tomorrow.`,
        });
      const at = now();
      try {
        await db.insert(exportsTable).values({
          id: randomUUID(),
          userId: subject.userId,
          organizationId: subject.organizationId,
          kind: kindOf(subject),
          status: "pending",
          createdAt: at,
          expiresAt: new Date(at.getTime() + dataExportLimits.hours * hourMs),
        });
      } catch (error) {
        if (!isUniqueViolation(error)) throw error;
        // The support export builds one at a time for the whole site, and
        // each admin sees only their own: the one building may be another's.
        throw new HTTPException(409, {
          message:
            kindOf(subject) === "site"
              ? "An export of everything is already being built. It'll be ready soon; ask again once it's done."
              : kindOf(subject) === "support" &&
                  !dataExportBuilding(before.export)
                ? "Another admin's export of every conversation is being built. Ask again once it's done."
                : "An export is already being built. It'll be ready soon.",
        });
      }
      void kick();
      return this.state(subject);
    },

    /**
     * A ready, live export's zip, for the person who asked for their own
     * data, any owner of the organisation exported, the admin who asked
     * for a support export while they're still an admin, or any admin for
     * the site's export of everything. Null otherwise.
     */
    async download(id: string, userId: string) {
      const found = and(
        eq(exportsTable.id, id),
        eq(exportsTable.status, "ready"),
        live(),
      );
      // Who may have it first, so nobody else's request reads the file.
      const [row] = await db
        .select({
          userId: exportsTable.userId,
          organizationId: exportsTable.organizationId,
          kind: exportsTable.kind,
          fileName: exportsTable.fileName,
        })
        .from(exportsTable)
        .where(found);
      if (!row) return null;
      const allowed =
        row.kind === "site"
          ? await isAdmin(userId)
          : row.kind === "support"
            ? row.userId === userId && (await isAdmin(userId))
            : row.organizationId
              ? await this.owns(row.organizationId, userId)
              : row.userId === userId;
      if (!allowed) return null;
      const [kept] = await db
        .select({ file: exportsTable.file })
        .from(exportsTable)
        .where(found);
      return kept?.file
        ? { file: kept.file, fileName: row.fileName ?? "export.zip" }
        : null;
    },

    /** Whether the person is an owner of the organisation. */
    async owns(organizationId: string, userId: string) {
      const [membership] = await db
        .select({ role: schema.member.role })
        .from(schema.member)
        .where(
          and(
            eq(schema.member.organizationId, organizationId),
            eq(schema.member.userId, userId),
          ),
        );
      return isOwnerRole(membership?.role);
    },

    /** How many conversations a support export holds, for its audit row. */
    async supportConversations() {
      const [row] = await db
        .select({ n: count() })
        .from(schema.supportConversations)
        .where(
          ne(schema.supportConversations.id, templateSupport.conversation.id),
        );
      return row?.n ?? 0;
    },

    /** Deletes every export past its 24 hours; returns how many. */
    async prune() {
      const gone = await db
        .delete(exportsTable)
        .where(lt(exportsTable.expiresAt, now()))
        .returning({ id: exportsTable.id });
      return gone.length;
    },
  };
}

export type DataExports = ReturnType<typeof createDataExports>;

/** The exports as the server and the API make them, from the environment. */
export function dataExportsFromEnv(
  db: Database,
  env: Environment,
  {
    billing,
    audit,
    logger,
  }: {
    billing?: Pick<Billing, "invoices">;
    audit?: Pick<Audit, "workspaceRows">;
    logger?: Pick<Logger, "warn">;
  },
) {
  return createDataExports(db, {
    appOrigin: env.APP_ORIGIN,
    appName: env.APP_NAME,
    logger,
    audit,
    sendEmail: emailConfigured(env) ? createEmailSender(env) : null,
    invoices: billing
      ? (organizationId, userId) => billing.invoices(organizationId, userId)
      : undefined,
  });
}
