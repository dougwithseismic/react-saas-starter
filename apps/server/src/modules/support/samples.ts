/*
 * The site template's sample support conversation (PRD 140, part B2), from
 * `templateSupport` in the contracts: a visitor's question from the
 * pricing page, the team's reply and a note, and the visitor's next
 * question, still Open. The site patch, site:reset and Install site
 * template add it, so Admin → Support isn't empty before a customer writes.
 *
 * It's added once, with a `support.sample_added` audit entry, and never
 * comes back on its own: what the owner did with it stays. The reply and
 * the note are by the site's first admin, or the team with no name on a
 * site with none yet. Nobody is emailed or pushed (the visitor read the
 * reply and has no account).
 */
import { randomUUID } from "node:crypto";
import { supportLimits, templateSupport } from "@repo/contracts";
import {
  and,
  asc,
  type Database,
  eq,
  schema,
  sql,
  type Transaction,
} from "@repo/db";
import { sitePatchActor } from "../pages/template-patch.js";
import { clip } from "../seo/og.js";

const {
  auditLog,
  supportContacts: contacts,
  supportConversations: conversations,
  supportMessages: messages,
  user: users,
} = schema;

/** What adding the sample did, or would do, or why it didn't. */
export type SupportSample =
  | { added: string; reason: null }
  | { added: null; reason: string };

const minute = 60_000;

/**
 * Adds the sample conversation, once, in one transaction (a savepoint
 * inside the caller's), audited as the site patch unless `actor` says who.
 * With `apply` false, only says whether it would.
 */
export async function installSupportSample(
  db: Database | Transaction,
  {
    apply = true,
    at = new Date(),
    actor = sitePatchActor,
  }: {
    apply?: boolean;
    at?: Date;
    actor?: { actorId: string; actorEmail: string };
  } = {},
): Promise<SupportSample> {
  const { contact, conversation } = templateSupport;
  const thread = templateSupport.messages;
  return (db as Database).transaction(async (tx) => {
    // One add at a time, so two can't both find it missing.
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext('support-sample'))`,
    );
    const [before] = await tx
      .select({ id: auditLog.id })
      .from(auditLog)
      .where(eq(auditLog.action, "support.sample_added"))
      .limit(1);
    if (before) return { added: null, reason: "it was added before" };
    const [there] = await tx
      .select({ id: conversations.id })
      .from(conversations)
      .where(eq(conversations.id, conversation.id));
    if (there) return { added: null, reason: "it's there already" };
    const first = thread[0];
    if (!first) return { added: null, reason: "the template has none" };
    const subject = clip(first.body, supportLimits.subject);
    if (!apply) return { added: subject, reason: null };

    const [admin] = await tx
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.role, "admin"), eq(users.banned, false)))
      .orderBy(asc(users.createdAt), asc(users.id))
      .limit(1);
    const when = (minutesAgo: number) =>
      new Date(at.getTime() - minutesAgo * minute);
    const last = (kind: "customer" | "team") =>
      thread.filter((message) => message.kind === kind).at(-1);
    const lastCustomer = last("customer");
    const lastTeam = last("team");
    const latest = thread.at(-1) ?? first;
    // Read by the visitor after the reply, and by the team before the
    // visitor's latest question: Open, and unread for the team.
    const read = lastTeam ? when(lastTeam.minutesAgo - 1) : null;
    await tx
      .insert(contacts)
      .values({
        id: contact.id,
        name: contact.name,
        email: contact.email,
        createdAt: when(first.minutesAgo),
        lastSeenAt: when(latest.minutesAgo),
      })
      .onConflictDoNothing();
    await tx.insert(conversations).values({
      id: conversation.id,
      contactId: contact.id,
      status: "open",
      surface: conversation.surface,
      startedPath: conversation.startedPath,
      subject,
      createdAt: when(first.minutesAgo),
      lastMessageAt: when(latest.minutesAgo),
      lastCustomerAt: lastCustomer ? when(lastCustomer.minutesAgo) : null,
      lastTeamAt: lastTeam ? when(lastTeam.minutesAgo) : null,
      customerReadAt: read,
      teamReadAt: read,
    });
    await tx.insert(messages).values(
      thread.map((message) => ({
        id: message.id,
        conversationId: conversation.id,
        kind: message.kind,
        authorId: message.kind === "customer" ? null : (admin?.id ?? null),
        body: message.body,
        createdAt: when(message.minutesAgo),
      })),
    );
    await tx.insert(auditLog).values({
      id: randomUUID(),
      createdAt: at,
      actorId: actor.actorId,
      actorEmail: actor.actorEmail,
      action: "support.sample_added",
      targetType: "support_conversation",
      targetId: conversation.id,
      targetLabel: subject,
      details: { sample: true, messages: thread.length },
    });
    return { added: subject, reason: null };
  });
}

/** The site patch's and site:reset's line about it. */
export function describeSupportSample(
  sample: SupportSample,
  apply: boolean,
): string {
  if (!sample.added)
    return `Support: no sample conversation added, because ${sample.reason}.`;
  return `Support: ${apply ? "added" : "adds"} a sample conversation to the inbox, "${sample.added}", labelled Sample data and still open.`;
}
