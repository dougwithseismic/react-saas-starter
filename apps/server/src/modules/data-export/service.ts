import { randomUUID } from "node:crypto";
import {
  type DataExport,
  type DataExportState,
  type DataExportStatus,
  dataExportLimits,
  hasFeature,
  isOwnerRole,
} from "@repo/contracts";
import {
  and,
  asc,
  type Database,
  desc,
  eq,
  gt,
  inArray,
  isNull,
  lt,
  or,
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
import { collectAccount, collectOrganization } from "./collect.js";
import { zipExport } from "./zip.js";

/** Whose data: a person's own (no organisation), or an organisation's. */
type ExportSubject = { userId: string; organizationId: string | null };

const exportsTable = schema.dataExports;
const hourMs = 60 * 60 * 1000;
// Long enough for a big export; another server takes it over after this.
const leaseMs = 10 * 60 * 1000;
const view = {
  id: exportsTable.id,
  userId: exportsTable.userId,
  organizationId: exportsTable.organizationId,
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
};

/** The README at the top of the zip: whose it is and what's left out. */
function readmeFor(
  { appName, person, organization }: Names,
  at: Date,
  notes: string[],
) {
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
function readyEmail({ appName, appOrigin, organization }: Names) {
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
  },
) {
  const now = options.now ?? (() => new Date());
  const logger = options.logger;
  const audit = options.audit ?? createAudit(db);

  const whose = (subject: ExportSubject) =>
    subject.organizationId
      ? eq(exportsTable.organizationId, subject.organizationId)
      : and(
          eq(exportsTable.userId, subject.userId),
          isNull(exportsTable.organizationId),
        );
  const live = () => gt(exportsTable.expiresAt, now());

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

  async function build(row: Row, token: string) {
    const held = and(
      eq(exportsTable.id, row.id),
      eq(exportsTable.claimToken, token),
    );
    const release = { claimToken: null, leaseUntil: null };
    try {
      const organizationId = row.organizationId;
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
      const notes: string[] = [];
      if (organizationId && !auditRows)
        notes.push(
          "The audit log isn't included: it comes with plans that have the audit log.",
        );
      if (invoices === null)
        notes.push(
          "Invoices aren't included: they're kept by Stripe, which couldn't be read (billing may be off).",
        );
      const tables = organizationId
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
      const fileName = organization
        ? `${organization.slug}-export-${day}.zip`
        : `my-data-${day}.zip`;
      const about: Names = {
        appName: options.appName,
        appOrigin: options.appOrigin,
        person,
        organization,
      };
      const zipped = zipExport({
        tables,
        readme: readmeFor(about, at, notes),
        at,
        manifest: {
          kind: organization ? "organization" : "account",
          exportedAt: at.toISOString(),
          expiresAt: row.expiresAt.toISOString(),
          subject: organizationId ?? row.userId,
          notes,
        },
      });
      const file = Buffer.from(
        zipped.buffer,
        zipped.byteOffset,
        zipped.byteLength,
      );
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
        .set({
          ...release,
          status: "failed",
          error:
            "It couldn't be built. Ask for another; if it fails again, contact support.",
        })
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
      return {
        export: rows[0] ? shown(rows[0]) : null,
        remaining: Math.max(0, dataExportLimits.perDay - rows.length),
        emails: Boolean(options.sendEmail),
      };
    },

    /**
     * Queues an export and starts building it. 429 past the day's limit, 409
     * while another is being built.
     */
    async request(subject: ExportSubject) {
      if ((await this.state(subject)).remaining === 0)
        throw new HTTPException(429, {
          message: `That's ${dataExportLimits.perDay} exports today. Try again tomorrow.`,
        });
      const at = now();
      try {
        await db.insert(exportsTable).values({
          id: randomUUID(),
          userId: subject.userId,
          organizationId: subject.organizationId,
          status: "pending",
          createdAt: at,
          expiresAt: new Date(at.getTime() + dataExportLimits.hours * hourMs),
        });
      } catch (error) {
        if (!isUniqueViolation(error)) throw error;
        throw new HTTPException(409, {
          message: "An export is already being built. It'll be ready soon.",
        });
      }
      void kick();
      return this.state(subject);
    },

    /**
     * A ready, live export's zip, for the person who asked for their own
     * data, or any owner of the organisation exported. Null otherwise.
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
          fileName: exportsTable.fileName,
        })
        .from(exportsTable)
        .where(found);
      if (!row) return null;
      const allowed = row.organizationId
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
    sendEmail: emailConfigured(env, "notice") ? createEmailSender(env) : null,
    invoices: billing
      ? (organizationId, userId) => billing.invoices(organizationId, userId)
      : undefined,
  });
}
