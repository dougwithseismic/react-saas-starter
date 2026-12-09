/*
 * Every email's history (PRD 146, part C), on the page machinery: a copy
 * of the email at each save, publish, send or restore, and what changed
 * from the copy before, counted block by block as a page's versions are.
 * One person's saves a few minutes apart are one version, kept up to date
 * until it's sealed: by a publish, a send or a restore, by someone else's
 * save, or by time. Unchanged saves add nothing. Each email keeps its
 * newest versions up to the limit.
 */
import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import {
  type EmailTree,
  type EmailVersion,
  type EmailVersionEvent,
  type EmailVersionList,
  type EmailVersionSnapshot,
  emailKey,
  emailVersionChanges,
  emailVersionLimits,
  emailVersionSummary,
  type FlowStep,
  flowAllSteps,
  type PageVersionChanges,
} from "@repo/contracts";
import { and, type Database, desc, eq, lte, schema } from "@repo/db";
import { HTTPException } from "hono/http-exception";
import { isUniqueViolation } from "../../lib/postgres-errors.js";

const { emailVersions, user } = schema;

type Row = typeof emailVersions.$inferSelect;

/** A version's copy as saved. */
export function snapshotOf(
  value: Record<string, unknown>,
): EmailVersionSnapshot {
  return {
    design: (value.design as EmailTree | null) ?? null,
    subject: typeof value.subject === "string" ? value.subject : "",
    preheader: typeof value.preheader === "string" ? value.preheader : "",
  };
}

/**
 * Whether two copies say the same. A copy read back from the database has
 * its keys in jsonb's order, not the order they were saved in, so they're
 * compared as values, as JSON keeps them (no undefined keys).
 */
const same = (a: EmailVersionSnapshot, b: EmailVersionSnapshot) =>
  isDeepStrictEqual(
    JSON.parse(JSON.stringify(a)),
    JSON.parse(JSON.stringify(b)),
  );

export function createEmailVersions(
  db: Database,
  now: () => Date = () => new Date(),
  warn: (message: string) => void = (message) => console.warn(message),
) {
  const window = emailVersionLimits.coalesceMinutes * 60_000;

  async function newest(email: string, count = 1) {
    return db
      .select()
      .from(emailVersions)
      .where(eq(emailVersions.email, email))
      .orderBy(desc(emailVersions.number))
      .limit(count);
  }

  /**
   * Notes a copy of an email. A save folds into the open version of the same
   * person's, when there is one; anything else starts a version, sealed
   * unless it's a save. Never throws: history is a record, not a gate.
   */
  async function record(
    email: string,
    snapshot: EmailVersionSnapshot,
    authorId: string | null,
    event: EmailVersionEvent,
  ): Promise<void> {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const [latest, previous] = await newest(email, 2);
        const at = now();
        const open =
          event === "saved" &&
          latest &&
          !latest.sealed &&
          latest.event === "saved" &&
          latest.authorId === authorId &&
          at.getTime() - latest.updatedAt.getTime() < window;
        if (open && latest) {
          if (same(snapshotOf(latest.snapshot), snapshot)) return;
          const before = previous ? snapshotOf(previous.snapshot) : null;
          await db
            .update(emailVersions)
            .set({
              snapshot,
              changes: emailVersionChanges(before, snapshot),
              updatedAt: at,
            })
            .where(eq(emailVersions.id, latest.id));
          return;
        }
        const before = latest ? snapshotOf(latest.snapshot) : null;
        if (event === "saved" && before && same(before, snapshot)) return;
        const number = (latest?.number ?? 0) + 1;
        await db.transaction(async (tx) => {
          if (latest && !latest.sealed)
            await tx
              .update(emailVersions)
              .set({ sealed: true })
              .where(eq(emailVersions.id, latest.id));
          await tx.insert(emailVersions).values({
            id: randomUUID(),
            email,
            number,
            event,
            snapshot,
            changes: emailVersionChanges(before, snapshot),
            sealed: event !== "saved",
            authorId,
            createdAt: at,
            updatedAt: at,
          });
          await tx
            .delete(emailVersions)
            .where(
              and(
                eq(emailVersions.email, email),
                lte(emailVersions.number, number - emailVersionLimits.keep),
              ),
            );
        });
        return;
      } catch (error) {
        // Two saves at once took the same number: the second tries again.
        if (attempt === 0 && isUniqueViolation(error)) continue;
        // History is a record, not a gate: say so, without the email's words.
        warn(
          `An email's history wasn't kept (${email}, ${event}): ${error instanceof Error ? error.message : String(error)}`,
        );
        return;
      }
    }
  }

  const summary = (row: Row, author: string | null) => {
    const changes = row.changes as PageVersionChanges;
    return {
      id: row.id,
      number: row.number,
      event: row.event,
      changes,
      summary: emailVersionSummary(changes, row.event),
      author:
        row.authorId && author !== null
          ? { id: row.authorId, name: author }
          : null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  };

  /** An email's versions, newest first. */
  async function list(email: string): Promise<EmailVersionList> {
    const rows = await db
      .select({ row: emailVersions, author: user.name })
      .from(emailVersions)
      .leftJoin(user, eq(user.id, emailVersions.authorId))
      .where(eq(emailVersions.email, email))
      .orderBy(desc(emailVersions.number))
      .limit(emailVersionLimits.keep);
    return {
      versions: rows.map(({ row, author }) => summary(row, author)),
      keep: emailVersionLimits.keep,
    };
  }

  /** One version with its copy; 404 when it isn't this email's. */
  async function get(
    email: string,
    id: string,
  ): Promise<
    Omit<EmailVersion, "html" | "snapshot"> & { snapshot: EmailVersionSnapshot }
  > {
    const [found] = await db
      .select({ row: emailVersions, author: user.name })
      .from(emailVersions)
      .leftJoin(user, eq(user.id, emailVersions.authorId))
      .where(and(eq(emailVersions.email, email), eq(emailVersions.id, id)));
    if (!found)
      throw new HTTPException(404, {
        message: "There's no such version of this email",
      });
    return {
      ...summary(found.row, found.author),
      snapshot: snapshotOf(found.row.snapshot),
    };
  }

  return { record, list, get };
}

export type EmailVersions = ReturnType<typeof createEmailVersions>;

/**
 * What the editors' own saves note in the history: a campaign's or a
 * designed post's email, a saved template, each email of an automation.
 * A post written in Markdown keeps no email history.
 */
export function emailHistory(versions: EmailVersions) {
  return {
    post(
      post: {
        id: string;
        kind: string;
        design?: unknown;
        subject: string;
        preheader: string;
      },
      actorId: string,
    ) {
      if (post.kind !== "campaign" && !post.design) return Promise.resolve();
      return versions.record(
        emailKey("post", post.id),
        snapshotOf(post),
        actorId,
        "saved",
      );
    },
    template(
      template: {
        id: string;
        design: unknown;
        subject: string;
        preheader: string;
      },
      actorId: string,
    ) {
      return versions.record(
        emailKey("template", template.id),
        snapshotOf(template),
        actorId,
        "saved",
      );
    },
    async flow(
      flow: { id: string; steps: readonly FlowStep[] },
      actorId: string,
    ) {
      await Promise.all(
        flowAllSteps(flow.steps)
          .filter((step) => step.type === "email")
          .map((step) =>
            versions.record(
              emailKey("automation", flow.id, step.id),
              snapshotOf(step),
              actorId,
              "saved",
            ),
          ),
      );
    },
  };
}

export type EmailHistory = ReturnType<typeof emailHistory>;
