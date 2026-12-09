/*
 * Email templates (PRD 145, part B): what a newsletter post or an
 * automation email can start from. Six starting templates are in code,
 * drawn from what the site has (a digest's latest posts, an offer's
 * product); the rest are emails an admin saved as a template, one list for
 * the newsletter and automations both.
 */
import {
  type EmailRendered,
  type EmailSavedTemplate,
  type EmailSavedTemplateInput,
  type EmailStarterContent,
  type EmailTemplateLibrary,
  type EmailTree,
  emailStarterKeys,
  emailStarters,
  emailTemplateLimits,
  emailTreeMarkdown,
} from "@repo/contracts";
import { type Database, desc, eq, schema, sql } from "@repo/db";
import { HTTPException } from "hono/http-exception";
import type { Newsletter } from "../newsletter/index.js";
import type { SendContent } from "../newsletter/service.js";
import { listedProduct } from "../store/page-sales.js";

const { emailSavedTemplates, storeProducts: products, user } = schema;

export type EmailLibraryDeps = {
  db: Database;
  siteName: string;
  newsletter: { posts: Pick<Newsletter["posts"], "latest"> } & {
    sending: Pick<Newsletter["sending"], "previewHtml">;
  };
};

/**
 * A template built with blocks has the blocks' words as its Markdown, so a
 * newsletter post started from it (written, not built) reads what the
 * design says, never older words saved beside it.
 */
const wordsOf = (design: EmailTree | null | undefined, body: string) =>
  design ? emailTreeMarkdown(design, emailTemplateLimits.body) : body;

const notFound = () =>
  new HTTPException(404, { message: "That template isn't there any more" });

/**
 * A template's words, or its design (PRD 146), as a post to draw: no page
 * on the web, no byline.
 */
const asPost = (content: EmailStarterContent): SendContent => ({
  ...(content.design ? { design: content.design } : {}),
  slug: "template",
  subject: content.subject,
  preheader: content.preheader,
  title: content.subject,
  subtitle: "",
  cover: null,
  body: content.body,
  paidBody: "",
  access: null,
  authors: [],
  webPath: null,
});

export function createEmailLibrary({
  db,
  siteName,
  newsletter,
}: EmailLibraryDeps) {
  async function starters() {
    const [posts, shop] = await Promise.all([
      newsletter.posts.latest(4),
      db
        .select({ slug: products.slug, title: products.title })
        .from(products)
        .where(listedProduct)
        .orderBy(desc(products.updatedAt))
        .limit(1),
    ]);
    return emailStarters({ siteName, posts, products: shop });
  }

  /** Saved templates, newest first, with who saved each; one by id when given. */
  async function saved(id?: string): Promise<EmailSavedTemplate[]> {
    const query = db
      .select({
        id: emailSavedTemplates.id,
        name: emailSavedTemplates.name,
        subject: emailSavedTemplates.subject,
        preheader: emailSavedTemplates.preheader,
        body: emailSavedTemplates.body,
        design: emailSavedTemplates.design,
        updatedAt: emailSavedTemplates.updatedAt,
        updatedBy: user.name,
      })
      .from(emailSavedTemplates)
      .leftJoin(user, eq(user.id, emailSavedTemplates.updatedBy));
    const rows = await (id
      ? query.where(eq(emailSavedTemplates.id, id))
      : query.orderBy(desc(emailSavedTemplates.updatedAt)));
    return rows.map((row) => ({
      ...row,
      body: wordsOf(row.design as EmailTree | null, row.body),
      design: (row.design as EmailTree | null) ?? null,
      updatedBy: row.updatedBy ?? null,
      updatedAt: row.updatedAt.toISOString(),
    }));
  }

  async function one(id: string) {
    const [found] = await saved(id);
    if (!found) throw notFound();
    return found;
  }

  return {
    /** One saved template, or not found. */
    one,

    async list(): Promise<EmailTemplateLibrary> {
      const [starting, kept] = await Promise.all([starters(), saved()]);
      return { starters: starting, saved: kept };
    },

    async create(
      actorId: string,
      input: EmailSavedTemplateInput,
    ): Promise<EmailSavedTemplate> {
      const id = crypto.randomUUID();
      // Counted and inserted under one lock, so two saves at once can't
      // both take the last place.
      const added = await db.transaction(async (tx) => {
        await tx.execute(
          sql`select pg_advisory_xact_lock(hashtext('email_saved_templates'))`,
        );
        const [kept] = await tx
          .select({ n: sql<number>`count(*)::int` })
          .from(emailSavedTemplates);
        if ((kept?.n ?? 0) >= emailTemplateLimits.saved) return false;
        await tx.insert(emailSavedTemplates).values({
          id,
          ...input,
          body: wordsOf(input.design, input.body),
          createdBy: actorId,
          updatedBy: actorId,
        });
        return true;
      });
      if (!added)
        throw new HTTPException(409, {
          message: `You have ${emailTemplateLimits.saved} saved templates, the most there can be. Delete one you don't use, then save this.`,
        });
      return one(id);
    },

    async update(
      actorId: string,
      id: string,
      input: EmailSavedTemplateInput,
    ): Promise<EmailSavedTemplate> {
      const [changed] = await db
        .update(emailSavedTemplates)
        .set({
          ...input,
          // Sent with blocks, the words are theirs; sent without, a design
          // already kept still gives them when read.
          ...(input.design !== undefined && {
            body: wordsOf(input.design, input.body),
          }),
          updatedBy: actorId,
          updatedAt: new Date(),
        })
        .where(eq(emailSavedTemplates.id, id))
        .returning({ id: emailSavedTemplates.id });
      if (!changed) throw notFound();
      return one(id);
    },

    async remove(id: string) {
      const [gone] = await db
        .delete(emailSavedTemplates)
        .where(eq(emailSavedTemplates.id, id))
        .returning({ id: emailSavedTemplates.id });
      if (!gone) throw notFound();
    },

    /**
     * A template drawn as a post in the brand, by a starter's key or a
     * saved template's id: what Admin → Emails → Templates shows.
     */
    /** Any template's words or design drawn as a post in the brand. */
    async draw(content: {
      subject: string;
      preheader: string;
      body: string;
      design: EmailTree | null;
    }): Promise<EmailRendered> {
      const { subject, html } = await newsletter.sending.previewHtml(
        asPost(content as EmailStarterContent),
        "full",
      );
      return { subject, html, bytes: Buffer.byteLength(html) };
    },

    async preview(id: string): Promise<EmailRendered> {
      const content = (emailStarterKeys as readonly string[]).includes(id)
        ? (await starters()).find((starter) => starter.key === id)
        : await one(id);
      if (!content) throw notFound();
      const { subject, html } = await newsletter.sending.previewHtml(
        asPost(content),
        "full",
      );
      return { subject, html, bytes: Buffer.byteLength(html) };
    },
  };
}
export type EmailLibrary = ReturnType<typeof createEmailLibrary>;
