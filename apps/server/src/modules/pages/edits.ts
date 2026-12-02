/*
 * Copy edits agents propose for site pages (PRD 58). propose_page_edit
 * stores the changed fields with the text the agent read; nothing on the
 * page changes. An admin reviews the edit as a diff in the editor and
 * accepts all of it, some fields or none. Accepting writes only the
 * accepted fields into the draft through `pages.update` with the draft's
 * updatedAt, the editor's own concurrency check, and is refused when the
 * page changed since the agent read it unless the admin says to go ahead;
 * a field whose text changed is never overwritten.
 */
import {
  type PageEdit,
  type PageEditAccept,
  type PageEditDecline,
  type PageEditStatus,
  pageContentInputSchema,
  type pageEditInputSchema,
  pageHasAddress,
  pagePath,
  pageSections,
  parseFieldKey,
  sameLinks,
  setTextAt,
  sitePartSlugs,
  type TextTree,
} from "@repo/contracts";
import {
  alias,
  and,
  count,
  type Database,
  desc,
  eq,
  ne,
  type SQL,
  schema,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import type { z } from "zod";
import { unsafeFieldLink } from "./links.js";
import type { Pages } from "./service.js";

type Row = typeof schema.pageEdits.$inferSelect;
type FieldRow = Row["fields"][number];

const conflict = (message: string) =>
  new HTTPException(409, { message, cause: { code: "CONFLICT" } });
const missing = () =>
  new HTTPException(404, { message: "That page edit doesn't exist" });

const listed = (items: string[]) =>
  items.length > 3
    ? `${items.slice(0, 3).join(", ")} and ${items.length - 3} more`
    : items.join(", ");

const statusWords: Record<PageEditStatus, string> = {
  pending: "waiting",
  accepted: "accepted",
  partial: "partly accepted",
  declined: "declined",
  replaced: "replaced by a newer edit",
};

/** The text at a field's key in a tree, or null when there's none. */
export function textAt(tree: unknown, key: string): string | null {
  const field = parseFieldKey(key);
  let cursor: unknown = field && (tree as TextTree)[field.nodeId]?.props;
  for (const part of field?.path ?? []) {
    if (!cursor || typeof cursor !== "object") return null;
    cursor = (cursor as Record<string, unknown>)[part];
  }
  return typeof cursor === "string" ? cursor : null;
}

/** Where an edit stands once every field is decided. */
function settled(fields: FieldRow[]): PageEditStatus {
  if (fields.some((field) => field.status === "pending")) return "pending";
  const accepted = fields.filter((field) => field.status === "accepted");
  if (accepted.length === fields.length) return "accepted";
  return accepted.length ? "partial" : "declined";
}

export type PageEditsOptions = {
  now?: () => Date;
  // Told about each new edit, to alert admins. Its failure never fails it.
  onPropose?: (edit: PageEdit) => Promise<void>;
};

export function createPageEdits(
  db: Database,
  pages: Pages,
  { now = () => new Date(), onPropose }: PageEditsOptions = {},
) {
  const { pageEdits } = schema;

  async function view(where: SQL | undefined, limit: number) {
    const agent = alias(schema.user, "agent");
    const decider = alias(schema.user, "decider");
    const rows = await db
      .select({
        edit: pageEdits,
        agent,
        decider,
        page: {
          slug: schema.pages.slug,
          title: schema.pages.title,
          content: schema.pages.content,
          updatedAt: schema.pages.updatedAt,
        },
      })
      .from(pageEdits)
      .innerJoin(schema.pages, eq(schema.pages.id, pageEdits.pageId))
      .leftJoin(agent, eq(agent.id, pageEdits.userId))
      .leftJoin(decider, eq(decider.id, pageEdits.decidedBy))
      .where(where)
      .orderBy(desc(pageEdits.createdAt), desc(pageEdits.id))
      .limit(limit);
    const person = (row: typeof schema.user.$inferSelect | null) =>
      row ? { id: row.id, name: row.name, email: row.email } : null;
    return rows.map(({ edit, agent, decider, page }): PageEdit => {
      const pending = edit.status === "pending";
      const addressed = pageHasAddress(page.slug);
      return {
        id: edit.id,
        pageId: edit.pageId,
        page: {
          title: page.title,
          slug: page.slug,
          path: addressed ? pagePath(page.slug) : null,
        },
        note: edit.note,
        status: edit.status as PageEditStatus,
        baseUpdatedAt: edit.baseUpdatedAt.toISOString(),
        stale:
          pending && page.updatedAt.getTime() !== edit.baseUpdatedAt.getTime(),
        fields: edit.fields.map((field) => ({
          ...field,
          current: pending ? textAt(page.content, field.key) : null,
        })),
        user: person(agent),
        decidedBy: person(decider),
        decidedAt: edit.decidedAt?.toISOString() ?? null,
        createdAt: edit.createdAt.toISOString(),
        updatedAt: edit.updatedAt.toISOString(),
      };
    });
  }

  async function get(id: string) {
    const [edit] = await view(eq(pageEdits.id, id), 1);
    if (!edit) throw missing();
    return edit;
  }

  async function find(pageId: string, id: string) {
    const [row] = await db
      .select()
      .from(pageEdits)
      .where(and(eq(pageEdits.id, id), eq(pageEdits.pageId, pageId)));
    if (!row) throw missing();
    if (row.status !== "pending")
      throw conflict(
        `This edit was already ${statusWords[row.status as PageEditStatus]}.`,
      );
    return row;
  }

  /** The pending fields a decision covers: the keys sent, or all of them. */
  function chosen(row: Row, keys: string[] | undefined) {
    const pending = row.fields.filter((field) => field.status === "pending");
    if (!keys) return pending;
    const wanted = new Set(keys);
    const unknown = [...wanted].filter(
      (key) => !pending.some((field) => field.key === key),
    );
    if (unknown.length)
      throw new HTTPException(400, {
        message: `These fields aren't waiting in this edit: ${listed(unknown)}.`,
      });
    return pending.filter((field) => wanted.has(field.key));
  }

  /**
   * Marks the fields decided, if nobody else decided the edit meanwhile.
   * Returns the row as it was, to put back when the page save fails.
   */
  async function claim(
    row: Row,
    adminId: string,
    decide: (field: FieldRow) => FieldRow["status"],
  ) {
    const fields = row.fields.map((field) => ({
      ...field,
      status: field.status === "pending" ? decide(field) : field.status,
    }));
    const status = settled(fields);
    const at = now();
    const [claimed] = await db
      .update(pageEdits)
      .set({
        fields,
        status,
        updatedAt: at,
        ...(status === "pending" ? {} : { decidedBy: adminId, decidedAt: at }),
      })
      .where(
        and(eq(pageEdits.id, row.id), eq(pageEdits.updatedAt, row.updatedAt)),
      )
      .returning();
    if (!claimed)
      throw conflict(
        "Someone else just decided part of this edit. Look at it again.",
      );
    return claimed;
  }

  return {
    get,

    /**
     * Stores an agent's edit for review, replacing the page's edit still
     * waiting, if any. Refused when the page changed since the agent read
     * it, for keys that aren't text in the section and for moved links.
     */
    async propose(
      actorId: string,
      input: z.output<typeof pageEditInputSchema>,
    ) {
      const page = await pages.get(input.pageId).catch(() => {
        throw new HTTPException(404, {
          message: "There's no page with that id",
        });
      });
      if (sitePartSlugs.includes(page.slug))
        throw new HTTPException(400, {
          message:
            "The header and footer have no sections to edit this way; pick a page.",
        });
      if (
        new Date(input.baseUpdatedAt).getTime() !==
        new Date(page.updatedAt).getTime()
      )
        throw conflict(
          "The page changed after you read it. Read it again with get_page_text and make the edit on the text as it is now.",
        );
      const sections = new Map(
        pageSections(page.content as TextTree).map((section) => [
          section.sectionId,
          section,
        ]),
      );
      const absent = input.edits
        .map((edit) => edit.sectionId)
        .filter((id) => !sections.has(id));
      if (absent.length)
        throw new HTTPException(404, {
          message: `The page has no section ${listed(absent)} with text. Read get_page_text again for its sections.`,
        });
      const fields: FieldRow[] = [];
      const unknown: string[] = [];
      const relinked: string[] = [];
      const seen = new Set<string>();
      for (const edit of input.edits) {
        const section = sections.get(edit.sectionId);
        if (!section) continue;
        const own = new Map(section.fields.map((field) => [field.key, field]));
        for (const { key, text } of edit.fields) {
          const before = own.get(key);
          if (!before) {
            unknown.push(key);
            continue;
          }
          if (seen.has(key))
            throw new HTTPException(400, {
              message: `${key} is sent twice; send each field once.`,
            });
          seen.add(key);
          if (!sameLinks(before.text, text, before.format))
            relinked.push(before.label);
          // A field sent unchanged isn't an edit.
          else if (text !== before.text)
            fields.push({
              key,
              sectionId: section.sectionId,
              sectionLabel: section.label,
              label: before.label,
              before: before.text,
              text,
              status: "pending",
            });
        }
      }
      if (unknown.length)
        throw new HTTPException(400, {
          message: `These keys aren't text in the sections you named: ${listed(unknown)}. Use the keys get_page_text returned for each section.`,
        });
      if (relinked.length)
        throw new HTTPException(400, {
          message: `Keep the link addresses as they are in: ${listed(relinked)}.`,
        });
      if (fields.length === 0)
        throw new HTTPException(400, {
          message: "None of these fields change the text.",
        });
      // Refused as a save of the page would be, before a person sees it.
      const unsafe = unsafeFieldLink(page.content as TextTree, fields);
      if (unsafe) throw new HTTPException(400, { message: unsafe });
      const id = crypto.randomUUID();
      const at = now();
      await db.transaction(async (tx) => {
        // One edit waits per page: a newer one replaces it.
        await tx
          .update(pageEdits)
          .set({ status: "replaced", updatedAt: at })
          .where(
            and(eq(pageEdits.pageId, page.id), eq(pageEdits.status, "pending")),
          );
        await tx.insert(pageEdits).values({
          id,
          pageId: page.id,
          status: "pending",
          note: input.note,
          fields,
          baseUpdatedAt: new Date(page.updatedAt),
          userId: actorId,
          createdAt: at,
          updatedAt: at,
        });
      });
      const edit = await get(id);
      await onPropose?.(edit).catch(() => undefined);
      return edit;
    },

    /** Edits newest first, for one page or all, and how many wait. */
    async list(query: {
      pageId?: string;
      status?: "pending" | "decided";
      limit: number;
    }) {
      const where = and(
        query.pageId ? eq(pageEdits.pageId, query.pageId) : undefined,
        query.status === "pending"
          ? eq(pageEdits.status, "pending")
          : query.status === "decided"
            ? ne(pageEdits.status, "pending")
            : undefined,
      );
      const [edits, [pending]] = await Promise.all([
        view(where, query.limit),
        db
          .select({ count: count() })
          .from(pageEdits)
          .where(eq(pageEdits.status, "pending")),
      ]);
      return { edits, pending: pending?.count ?? 0 };
    },

    /** Edits waiting for a decision, across every page. */
    async pendingCount() {
      const [row] = await db
        .select({ count: count() })
        .from(pageEdits)
        .where(eq(pageEdits.status, "pending"));
      return row?.count ?? 0;
    },

    /**
     * Writes the accepted fields into the page's draft; the rest stay
     * pending. Refused (409) when the page changed since the agent read it,
     * unless `force`, and always when one of the fields' text changed.
     */
    async accept(
      adminId: string,
      pageId: string,
      id: string,
      { keys, force }: PageEditAccept,
    ) {
      const row = await find(pageId, id);
      const accepting = chosen(row, keys);
      if (accepting.length === 0)
        throw conflict("Nothing in this edit is waiting to be accepted.");
      const page = await pages.get(row.pageId);
      if (
        !force &&
        new Date(page.updatedAt).getTime() !== row.baseUpdatedAt.getTime()
      )
        throw conflict(
          "This page changed since the agent read it, so nothing was applied. Check the edit against the page as it is now.",
        );
      const changed = accepting.filter(
        (field) => textAt(page.content, field.key) !== field.before,
      );
      if (changed.length)
        throw conflict(
          `${listed(changed.map((field) => field.label))} changed since the agent read the page, so nothing was applied. Decline ${changed.length === 1 ? "it" : "them"} or ask the agent to read the page again.`,
        );
      const tree = structuredClone(page.content) as TextTree;
      for (const field of accepting) setTextAt(tree, field.key, field.text);
      // Checked as a person's save is, Articles' links included.
      const content = pageContentInputSchema.safeParse(tree);
      if (!content.success)
        throw new HTTPException(400, {
          message:
            content.error.issues[0]?.message ?? "The edit doesn't fit the page",
        });
      const accepted = new Set(accepting.map((field) => field.key));
      const claimed = await claim(row, adminId, (field) =>
        accepted.has(field.key) ? "accepted" : "pending",
      );
      let saved: Awaited<ReturnType<Pages["update"]>>;
      try {
        // The editor's own check: refused if the draft moves meanwhile.
        saved = await pages.update(
          adminId,
          row.pageId,
          { content: content.data, baseUpdatedAt: page.updatedAt },
          { byPerson: true },
        );
      } catch (error) {
        await db
          .update(pageEdits)
          .set({
            fields: row.fields,
            status: row.status,
            decidedBy: row.decidedBy,
            decidedAt: row.decidedAt,
            updatedAt: row.updatedAt,
          })
          .where(
            and(
              eq(pageEdits.id, id),
              eq(pageEdits.updatedAt, claimed.updatedAt),
            ),
          );
        throw error;
      }
      // The fields still waiting were read against this draft now.
      await db
        .update(pageEdits)
        .set({ baseUpdatedAt: new Date(saved.updatedAt) })
        .where(eq(pageEdits.id, id));
      return { edit: await get(id), page: saved };
    },

    /** Declines some fields, or all that wait; the page doesn't change. */
    async decline(
      adminId: string,
      pageId: string,
      id: string,
      { keys }: PageEditDecline,
    ) {
      const row = await find(pageId, id);
      const declining = new Set(chosen(row, keys).map((field) => field.key));
      await claim(row, adminId, (field) =>
        declining.has(field.key) ? "declined" : "pending",
      );
      return { edit: await get(id), page: null };
    },
  };
}
export type PageEdits = ReturnType<typeof createPageEdits>;
