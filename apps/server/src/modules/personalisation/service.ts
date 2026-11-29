/*
 * Personalisation (PRD 49): a page shows a tested variant to one audience
 * (a device, or where visitors first came from) without running the test.
 * Rules are made from a finished page test; the variant's content is copied
 * so the audience keeps seeing what won.
 */
import { randomUUID } from "node:crypto";
import {
  controlKey,
  type DeviceClass,
  type PageContent,
  type PagePersonalise,
  type PageRule,
  type PageRuleCreate,
  type PageRuleSegment,
  referrerSource,
} from "@repo/contracts";
import { and, type Database, desc, eq, schema } from "@repo/db";
import { HTTPException } from "hono/http-exception";

const { pageRules, pages, experiments, experimentVariants, firstTouches } =
  schema;

/** A host from a stored or sent referrer, which may be a whole address. */
function hostOf(referrer: string | null | undefined) {
  if (!referrer) return null;
  try {
    return referrer.includes("://") ? new URL(referrer).hostname : referrer;
  } catch {
    return null;
  }
}

export function createPageRules(db: Database) {
  async function list(where: { pageId?: string; experimentId?: string }) {
    const rows = await db
      .select({
        id: pageRules.id,
        pageId: pageRules.pageId,
        segment: pageRules.segment,
        value: pageRules.value,
        label: pageRules.label,
        experimentId: pageRules.experimentId,
        experimentName: experiments.name,
        createdAt: pageRules.createdAt,
      })
      .from(pageRules)
      .leftJoin(experiments, eq(experiments.id, pageRules.experimentId))
      .where(
        where.pageId
          ? eq(pageRules.pageId, where.pageId)
          : where.experimentId
            ? eq(pageRules.experimentId, where.experimentId)
            : undefined,
      )
      .orderBy(desc(pageRules.createdAt));
    return {
      rules: rows.map(
        (row): PageRule => ({
          ...row,
          segment: row.segment as PageRuleSegment,
          experimentName: row.experimentName ?? null,
          createdAt: row.createdAt.toISOString(),
        }),
      ),
    };
  }

  return {
    list,

    /**
     * Shows a finished page test's variant to one audience. A newer rule
     * for the same page and audience replaces the older one.
     */
    async create(input: PageRuleCreate, userId: string) {
      const { experimentId } = input;
      const [experiment] = await db
        .select({
          kind: experiments.kind,
          status: experiments.status,
          pageId: experiments.pageId,
        })
        .from(experiments)
        .where(eq(experiments.id, experimentId))
        .limit(1);
      if (!experiment)
        throw new HTTPException(404, { message: "Experiment not found" });
      if (experiment.kind !== "page")
        throw new HTTPException(400, {
          message: "Only a test of a whole page can be shown to an audience",
        });
      if (experiment.status !== "completed")
        throw new HTTPException(409, {
          message: "Finish the test before showing a variant to an audience",
        });
      const [variant] = await db
        .select({
          key: experimentVariants.key,
          name: experimentVariants.name,
          content: experimentVariants.content,
        })
        .from(experimentVariants)
        .where(
          and(
            eq(experimentVariants.id, input.variantId),
            eq(experimentVariants.experimentId, experimentId),
          ),
        )
        .limit(1);
      if (!variant)
        throw new HTTPException(404, { message: "Variant not found" });
      if (variant.key === controlKey || !variant.content)
        throw new HTTPException(400, {
          message:
            "The control is the page itself; pick a variant with its own content",
        });
      const change = {
        content: variant.content,
        label: variant.name,
        experimentId,
        createdAt: new Date(),
        createdBy: userId,
      };
      await db
        .insert(pageRules)
        .values({
          id: randomUUID(),
          pageId: experiment.pageId,
          segment: input.segment,
          value: input.value,
          ...change,
        })
        .onConflictDoUpdate({
          target: [pageRules.pageId, pageRules.segment, pageRules.value],
          set: change,
        });
      return list({ experimentId });
    },

    /** Removes a rule; the audience gets the published page again. */
    async remove(id: string) {
      const [row] = await db
        .delete(pageRules)
        .where(eq(pageRules.id, id))
        .returning({ id: pageRules.id });
      if (!row) throw new HTTPException(404, { message: "Rule not found" });
    },

    /**
     * The content of the newest rule this visitor matches on a published
     * page, or null. Bots and admins always get the page as published.
     */
    async match(input: {
      slug: string;
      visitorId: string | null;
      bot: boolean;
      admin: boolean;
      device: DeviceClass;
      referrer?: string | null;
    }): Promise<PagePersonalise> {
      const none = { ruleId: null, content: null };
      if (input.bot || input.admin) return none;
      const rules = await db
        .select({
          id: pageRules.id,
          segment: pageRules.segment,
          value: pageRules.value,
          content: pageRules.content,
          published: pages.published,
        })
        .from(pageRules)
        .innerJoin(pages, eq(pages.id, pageRules.pageId))
        .where(eq(pages.slug, input.slug))
        .orderBy(desc(pageRules.createdAt));
      if (!rules.length || !rules[0]?.published) return none;
      let source: string | null = null;
      const sourceOf = async () => {
        if (source) return source;
        const [touch] = input.visitorId
          ? await db
              .select({ referrer: firstTouches.referrer })
              .from(firstTouches)
              .where(eq(firstTouches.visitorId, input.visitorId))
              .limit(1)
          : [];
        // A first visit has no first touch yet; the browser's referrer
        // says where it came from.
        source = referrerSource(
          hostOf(touch ? touch.referrer : (input.referrer ?? null)),
        );
        return source;
      };
      for (const rule of rules) {
        const value =
          rule.segment === "device" ? input.device : await sourceOf();
        if (value === rule.value)
          return { ruleId: rule.id, content: rule.content as PageContent };
      }
      return none;
    },
  };
}
export type PageRules = ReturnType<typeof createPageRules>;
