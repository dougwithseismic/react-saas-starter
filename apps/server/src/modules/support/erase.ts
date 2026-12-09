/*
 * A deleted account, forgotten by support (PRD 143, part B2), so Reports
 * keep their figures and nothing about the person stays:
 * - their contact, and any contact merged into it, loses its name, email
 *   and account, and is marked deleted. A visitor cookie still naming one
 *   starts a fresh contact (`visitorContact` in service.ts skips it);
 * - every message in their conversations keeps its kind, time and event,
 *   and loses its words: theirs, the team's and notes become "Deleted with
 *   the account", and an event its wording without a name. Their own lose
 *   their author; the team's keep theirs;
 * - their conversations keep times, status and assignee, and lose the
 *   subject (their first words); ratings keep the score and lose the
 *   comment; the agent's waiting drafts and the reply email links go;
 * - their files go, the bytes and then the rows. If removing the bytes
 *   fails, the rows are left unsent for the hourly sweep (files.ts).
 */
import { supportErasedText, supportEvents } from "@repo/contracts";
import {
  and,
  type Database,
  eq,
  inArray,
  isNull,
  ne,
  or,
  schema,
} from "@repo/db";
import type { Logger } from "../../lib/logger.js";
import type { MediaStorage } from "../media/storage.js";
import { fileOwner } from "./files.js";
import { eventText } from "./shared.js";

const {
  supportContacts: contacts,
  supportConversations: conversations,
  supportMessages: messages,
  supportAttachments: files,
  supportEmailLinks: emailLinks,
  supportRatings: ratings,
  supportDrafts: drafts,
} = schema;

/** Run before the user row goes (Better Auth's delete hook). */
export async function eraseSupportPerson(
  db: Database,
  userId: string,
  {
    storage,
    logger,
  }: { storage?: MediaStorage; logger?: Pick<Logger, "warn"> } = {},
) {
  const gone = await db.transaction(async (tx) => {
    // Their contact, and those merged into it (and into those).
    const ids = new Set(
      (
        await tx
          .select({ id: contacts.id })
          .from(contacts)
          .where(eq(contacts.userId, userId))
      ).map((row) => row.id),
    );
    for (let next = [...ids]; next.length; ) {
      const merged = await tx
        .select({ id: contacts.id })
        .from(contacts)
        .where(inArray(contacts.mergedIntoId, next));
      next = merged.map((row) => row.id).filter((id) => !ids.has(id));
      for (const id of next) ids.add(id);
    }
    const contactIds = [...ids];
    const owners = [
      fileOwner.customer({ userId, visitorId: null }),
      ...contactIds.map((visitorId) =>
        fileOwner.customer({ userId: null, visitorId }),
      ),
    ];
    // Uploads they picked and never sent.
    const unsent = await tx
      .select({ id: files.id, key: files.key, thumbKey: files.thumbKey })
      .from(files)
      .where(and(isNull(files.messageId), inArray(files.owner, owners)));
    if (!contactIds.length) return unsent;

    const conversationIds = (
      await tx
        .select({ id: conversations.id })
        .from(conversations)
        .where(inArray(conversations.contactId, contactIds))
    ).map((row) => row.id);
    const messageIds = conversationIds.length
      ? (
          await tx
            .select({ id: messages.id })
            .from(messages)
            .where(inArray(messages.conversationId, conversationIds))
        ).map((row) => row.id)
      : [];
    const sent = messageIds.length
      ? await tx
          .select({ id: files.id, key: files.key, thumbKey: files.thumbKey })
          .from(files)
          .where(inArray(files.messageId, messageIds))
      : [];
    // Unsent now: the sweep finds them if the bytes can't be removed.
    if (sent.length)
      await tx
        .update(files)
        .set({ messageId: null })
        .where(
          inArray(
            files.id,
            sent.map((row) => row.id),
          ),
        );
    if (conversationIds.length) {
      const theirs = inArray(messages.conversationId, conversationIds);
      await tx
        .update(messages)
        .set({ body: supportErasedText })
        .where(and(theirs, ne(messages.kind, "event")));
      for (const event of supportEvents)
        await tx
          .update(messages)
          .set({ body: eventText(event, null) })
          .where(and(theirs, eq(messages.event, event)));
      await tx
        .update(messages)
        .set({ authorId: null })
        .where(and(theirs, eq(messages.kind, "customer")));
      await tx
        .update(conversations)
        // The page it started on can name them too (an order's address).
        .set({ subject: supportErasedText, startedPath: null })
        .where(inArray(conversations.id, conversationIds));
      await tx
        .update(ratings)
        .set({ comment: null })
        .where(inArray(ratings.conversationId, conversationIds));
      await tx
        .delete(drafts)
        .where(inArray(drafts.conversationId, conversationIds));
    }
    await tx.delete(emailLinks).where(
      or(
        inArray(emailLinks.contactId, contactIds),
        // An empty list is false, so this holds with no conversations.
        inArray(emailLinks.conversationId, conversationIds),
      ),
    );
    await tx
      .update(contacts)
      .set({ name: null, email: null, userId: null, deletedAt: new Date() })
      .where(inArray(contacts.id, contactIds));
    return [...unsent, ...sent];
  });
  if (!gone.length || !storage) return;
  try {
    await storage.remove(
      gone.flatMap((row) =>
        row.thumbKey ? [row.key, row.thumbKey] : [row.key],
      ),
    );
    await db.delete(files).where(
      inArray(
        files.id,
        gone.map((row) => row.id),
      ),
    );
  } catch (error) {
    logger?.warn(
      { err: error },
      "Removing a deleted account's support files failed; the sweep will",
    );
  }
}
