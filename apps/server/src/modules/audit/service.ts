import { randomUUID } from "node:crypto";
import type {
  AuditAction,
  AuditEntry,
  AuditListQuery,
  AuditTargetType,
} from "@repo/contracts";
import {
  and,
  count,
  type Database,
  desc,
  eq,
  ilike,
  or,
  type SQL,
  schema,
} from "@repo/db";
import type { Logger } from "../../lib/logger.js";

export type AuditRecord = {
  actorId: string;
  actorEmail: string;
  impersonatedUserId?: string | null;
  action: AuditAction;
  targetType?: AuditTargetType | null;
  targetId?: string | null;
  targetLabel?: string | null;
  details?: Record<string, unknown>;
  ipAddress?: string | null;
  userAgent?: string | null;
  requestId?: string | null;
};

// What a target looked like: a readable label and the fields a change to it
// is usually about, so the log can show "from" alongside "to".
export type Snapshot = { label: string | null; state: Record<string, unknown> };

const contains = (term: string) =>
  `%${term.replace(/[\\%_]/g, (match) => `\\${match}`)}%`;

export function createAudit(
  db: Database,
  {
    logger,
    now = () => new Date(),
  }: { logger?: Pick<Logger, "error">; now?: () => Date } = {},
) {
  const {
    auditLog,
    user,
    organization,
    pages,
    experiments,
    affiliates,
    affiliateGroups,
    affiliateInvites,
    answers,
    authors,
    topics,
  } = schema;

  async function snapshot(
    type: AuditTargetType,
    id: string,
  ): Promise<Snapshot | null> {
    switch (type) {
      case "user": {
        const [row] = await db
          .select({ email: user.email, role: user.role, banned: user.banned })
          .from(user)
          .where(eq(user.id, id));
        return row
          ? { label: row.email, state: { role: row.role, banned: row.banned } }
          : null;
      }
      case "organization": {
        const [row] = await db
          .select({ name: organization.name, slug: organization.slug })
          .from(organization)
          .where(eq(organization.id, id));
        return row ? { label: row.name, state: { slug: row.slug } } : null;
      }
      case "page": {
        const [row] = await db
          .select({ slug: pages.slug, title: pages.title })
          .from(pages)
          .where(eq(pages.id, id));
        return row
          ? { label: `/${row.slug}`, state: { title: row.title } }
          : null;
      }
      case "experiment": {
        const [row] = await db
          .select({ name: experiments.name, status: experiments.status })
          .from(experiments)
          .where(eq(experiments.id, id));
        return row ? { label: row.name, state: { status: row.status } } : null;
      }
      case "affiliate": {
        const [row] = await db
          .select({
            email: user.email,
            status: affiliates.status,
            groupId: affiliates.groupId,
          })
          .from(affiliates)
          .innerJoin(user, eq(affiliates.userId, user.id))
          .where(eq(affiliates.id, id));
        return row
          ? {
              label: row.email,
              state: { status: row.status, groupId: row.groupId },
            }
          : null;
      }
      case "affiliate_group": {
        const [row] = await db
          .select({ name: affiliateGroups.name })
          .from(affiliateGroups)
          .where(eq(affiliateGroups.id, id));
        return row ? { label: row.name, state: {} } : null;
      }
      case "affiliate_invite": {
        const [row] = await db
          .select({ email: affiliateInvites.email })
          .from(affiliateInvites)
          .where(eq(affiliateInvites.id, id));
        return row ? { label: row.email, state: {} } : null;
      }
      // Answers library (PRD 34).
      case "answer": {
        const [row] = await db
          .select({ slug: answers.slug, status: answers.status })
          .from(answers)
          .where(eq(answers.id, id));
        return row
          ? { label: `/answers/${row.slug}`, state: { status: row.status } }
          : null;
      }
      case "author": {
        const [row] = await db
          .select({ name: authors.name })
          .from(authors)
          .where(eq(authors.id, id));
        return row ? { label: row.name, state: {} } : null;
      }
      case "topic": {
        const [row] = await db
          .select({ name: topics.name })
          .from(topics)
          .where(eq(topics.id, id));
        return row ? { label: row.name, state: {} } : null;
      }
      case "agent_tool":
        return { label: id, state: {} };
      // Outbound webhooks (PRD 67): the description, or the address's host.
      case "webhook": {
        const [row] = await db
          .select({
            url: schema.webhookEndpoints.url,
            description: schema.webhookEndpoints.description,
            enabled: schema.webhookEndpoints.enabled,
          })
          .from(schema.webhookEndpoints)
          .where(eq(schema.webhookEndpoints.id, id));
        return row
          ? {
              label: row.description || (URL.parse(row.url)?.host ?? "Webhook"),
              state: { enabled: row.enabled },
            }
          : null;
      }
      default:
        return null;
    }
  }

  return {
    snapshot,

    /**
     * Appends one entry. Runs after the change has been made, so a failure
     * is logged rather than thrown: the change can't be undone from here.
     */
    async record(entry: AuditRecord): Promise<void> {
      try {
        await db.insert(auditLog).values({
          id: randomUUID(),
          createdAt: now(),
          actorId: entry.actorId,
          actorEmail: entry.actorEmail,
          impersonatedUserId: entry.impersonatedUserId ?? null,
          action: entry.action,
          targetType: entry.targetType ?? null,
          targetId: entry.targetId ?? null,
          targetLabel: entry.targetLabel ?? null,
          details: entry.details ?? {},
          ipAddress: entry.ipAddress ?? null,
          userAgent: entry.userAgent ?? null,
          requestId: entry.requestId ?? null,
        });
      } catch (error) {
        logger?.error(
          {
            action: entry.action,
            requestId: entry.requestId,
            errorName: error instanceof Error ? error.name : "Error",
          },
          "Recording an admin change in the audit log failed",
        );
      }
    },

    /** Newest first. `reveal` is false for read-only accounts. */
    async list(
      query: AuditListQuery,
      { reveal = true }: { reveal?: boolean } = {},
    ) {
      const filters: SQL[] = [];
      if (query.q) {
        const term = contains(query.q);
        const match = or(
          ilike(auditLog.actorEmail, term),
          ilike(auditLog.targetLabel, term),
          ilike(auditLog.targetId, term),
          ilike(auditLog.action, term),
        );
        if (match) filters.push(match);
      }
      if (query.action) filters.push(eq(auditLog.action, query.action));
      if (query.targetType)
        filters.push(eq(auditLog.targetType, query.targetType));
      if (query.targetId) filters.push(eq(auditLog.targetId, query.targetId));
      if (query.actorId) filters.push(eq(auditLog.actorId, query.actorId));
      const where = filters.length ? and(...filters) : undefined;
      const [rows, [total]] = await Promise.all([
        db
          .select()
          .from(auditLog)
          .where(where)
          .orderBy(desc(auditLog.createdAt), desc(auditLog.id))
          .limit(query.pageSize)
          .offset((query.page - 1) * query.pageSize),
        db.select({ n: count() }).from(auditLog).where(where),
      ]);
      return {
        entries: rows.map(
          (row): AuditEntry => ({
            ...row,
            createdAt: row.createdAt.toISOString(),
            ipAddress: reveal ? row.ipAddress : null,
            userAgent: reveal ? row.userAgent : null,
          }),
        ),
        total: total?.n ?? 0,
        page: query.page,
        pageSize: query.pageSize,
      };
    },
  };
}
export type Audit = ReturnType<typeof createAudit>;
