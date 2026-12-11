import { randomUUID } from "node:crypto";
import {
  applyExperimentTemplate,
  banditOnlyProblem,
  controlKey,
  type Experiment,
  type ExperimentAction,
  type ExperimentContext,
  type ExperimentReward,
  type ExperimentStatus,
  type ExperimentSummary,
  type ExperimentUpdate,
  evenWeights,
  experimentTemplates,
  type PageContent,
  type PageExperiment,
  sitePartSlugs,
  storePageSlugs,
  variantKeys,
} from "@repo/contracts";
import {
  and,
  asc,
  desc,
  eq,
  inArray,
  isNull,
  lte,
  notInArray,
  or,
  schema,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import { refuseUnsafeInstanceLinks } from "../components/links.js";
import { settleDeleted } from "../components/settle.js";
import { refuseUnsafeLinks } from "../pages/links.js";
import {
  baseContent,
  checkSchedule,
  conflict,
  copyName,
  type ExperimentCreateInput,
  type ExperimentRow,
  type ExperimentsRuntime,
  experiments,
  invalid,
  isLivePageTaken,
  linkGoal,
  live,
  pageTaken,
  summary,
  toDate,
  variants,
} from "./service-shared.js";
import { splitTestArmKeys } from "./tree.js";

export function createExperimentAdmin(runtime: ExperimentsRuntime) {
  const { db, options, now, findRow, variantsOf, totals, get, changed } =
    runtime;

  // Told when a test is completed (outbound webhooks, PRD 67); must not throw.
  const finished: Array<(experiment: Experiment) => unknown> = [];

  function onFinished(listener: (experiment: Experiment) => unknown) {
    finished.push(listener);
  }

  async function list(pageId?: string): Promise<ExperimentSummary[]> {
    const rows = await db
      .select({ experiment: experiments, page: schema.pages })
      .from(experiments)
      .innerJoin(schema.pages, eq(schema.pages.id, experiments.pageId))
      .where(pageId ? eq(experiments.pageId, pageId) : undefined)
      .orderBy(desc(experiments.updatedAt), asc(experiments.id));
    const ids = rows.map((row) => row.experiment.id);
    const [lists, sums] = await Promise.all([variantsOf(ids), totals(ids)]);
    return rows.map(({ experiment, page }) =>
      summary(
        experiment,
        page,
        lists.get(experiment.id)?.length ?? 0,
        sums.get(experiment.id),
      ),
    );
  }

  /**
   * The tests an admin can step through on a live page (PRD 84): running,
   * paused and draft ones, never completed ones, most recently changed
   * first. A page test runs only on its own page; a section test can sit
   * in the header or footer too.
   */
  async function onPage(slug: string): Promise<PageExperiment[]> {
    const rows = await db
      .select({ experiment: experiments })
      .from(experiments)
      .innerJoin(schema.pages, eq(schema.pages.id, experiments.pageId))
      .where(
        and(
          notInArray(experiments.status, ["completed"]),
          or(
            eq(schema.pages.slug, slug),
            and(
              eq(experiments.kind, "block"),
              inArray(schema.pages.slug, [...sitePartSlugs]),
            ),
          ),
        ),
      )
      .orderBy(desc(experiments.updatedAt), asc(experiments.id));
    const lists = await variantsOf(rows.map((row) => row.experiment.id));
    return rows.map(({ experiment }) => ({
      id: experiment.id,
      name: experiment.name,
      kind: experiment.kind as PageExperiment["kind"],
      status: experiment.status as ExperimentStatus,
      variants: (lists.get(experiment.id) ?? []).map((variant) => ({
        key: variant.key,
        name: variant.name,
        content:
          experiment.kind === "page" && variant.key !== controlKey
            ? ((variant.content as PageContent | null) ?? null)
            : null,
      })),
    }));
  }

  const create = changed(
    async (actorId: string, input: ExperimentCreateInput) => {
      const [page] = await db
        .select()
        .from(schema.pages)
        .where(eq(schema.pages.id, input.pageId));
      if (!page)
        throw new HTTPException(404, { message: "That page doesn't exist" });
      // A template is a page test with Variant B already changed, built
      // from what visitors see now: the published version.
      if (input.arms && (input.kind !== "block" || input.template))
        throw new HTTPException(400, {
          message: "Named arms are for one-section tests",
        });
      let kind = input.kind;
      let goal = input.goal;
      let variantContent: PageContent | null =
        kind === "page" ? baseContent(page) : null;
      // What Variant B was copied from, to tell its own edits apart.
      const copiedFrom = baseContent(page);
      if (input.template) {
        const applied = applyExperimentTemplate(
          baseContent(page),
          input.template,
        );
        if (!applied)
          throw new HTTPException(422, {
            message: `This page has no ${experimentTemplates[input.template.id].missing} to test. Pick another page or start from a blank test.`,
          });
        kind = "page";
        variantContent = applied.content;
        // A button test counts clicks on that button, wherever it goes.
        if (input.template.id === "cta" && applied.target.href) {
          const href = linkGoal(applied.target.href, options.appOrigin);
          if (href)
            goal = {
              type: "events",
              match: "any",
              events: [
                {
                  name: "link_clicked",
                  filter: { op: "equals", value: href },
                },
              ],
            };
        }
      }
      // A test of one product's page (PRD 93, part D2): a page test of the
      // store's product page, for a product there is.
      const productId = input.productId ?? null;
      if (productId) {
        if (page.slug !== storePageSlugs.product || kind !== "page")
          throw new HTTPException(400, {
            message:
              "Only a page test of the store's Product page can be for one product",
          });
        const [product] = await db
          .select({ id: schema.storeProducts.id })
          .from(schema.storeProducts)
          .where(eq(schema.storeProducts.id, productId));
        if (!product)
          throw new HTTPException(404, {
            message: "That product doesn't exist",
          });
      }
      // Variant B is written as a page: the template's words in it, and the
      // page's own links, are checked as any save of the page would be.
      refuseUnsafeLinks(variantContent);
      await refuseUnsafeInstanceLinks(db, variantContent);
      const at = now();
      const id = randomUUID();
      const schedule = {
        startsAt: toDate(input.startsAt ?? null),
        endsAt: toDate(input.endsAt ?? null),
      };
      checkSchedule(schedule, { start: true, end: true }, at);
      await db.transaction(async (tx) => {
        await tx.insert(experiments).values({
          id,
          name: input.name,
          hypothesis: input.hypothesis,
          kind,
          status: "draft",
          allocation: input.allocation,
          reward: input.reward,
          context: input.context,
          goal,
          pageId: page.id,
          productId,
          ...schedule,
          createdBy: actorId,
          createdAt: at,
          updatedAt: at,
        });
        const names = ["Control", ...(input.arms ?? ["Variant B"])];
        const weights = evenWeights(names.length);
        await tx.insert(variants).values(
          names.map((name, position) => ({
            id: randomUUID(),
            experimentId: id,
            key: variantKeys.charAt(position),
            name,
            weight: weights[position] ?? 0,
            content: position === 0 ? null : variantContent,
            base: position > 0 && variantContent ? copiedFrom : null,
            position,
            createdAt: at,
            updatedAt: at,
          })),
        );
      });
      return get(id);
    },
  );

  const update = changed(
    async (id: string, input: ExperimentUpdate, actorId?: string) => {
      const { experiment, page } = await findRow(id);
      const draft = experiment.status === "draft";
      if (input.variants && !draft)
        throw conflict("Variants are locked once the test has started");
      for (const variant of input.variants ?? [])
        refuseUnsafeLinks(variant.content);
      await refuseUnsafeInstanceLinks(
        db,
        input.variants?.map((variant) => variant.content),
      );
      const banditSettings =
        input.reward !== undefined || input.context !== undefined;
      if ((input.goal || input.allocation || banditSettings) && !draft)
        throw conflict(
          "The goal and allocation are locked once the test has started",
        );
      // Switching a draft to a fixed split drops its bandit settings; asking
      // a split test to reward revenue or learn per audience is refused.
      const allocation = input.allocation ?? experiment.allocation;
      const bandit =
        allocation === "bandit"
          ? {
              reward: input.reward ?? (experiment.reward as ExperimentReward),
              context:
                input.context === undefined
                  ? (experiment.context as ExperimentContext)
                  : input.context,
            }
          : { reward: "conversions" as const, context: null };
      const problem = banditOnlyProblem({
        allocation: allocation as "split" | "bandit",
        reward: input.reward,
        context: input.context,
      });
      if (problem) throw invalid(problem);
      if (input.startsAt !== undefined && !draft)
        throw conflict("The test has started, so its start is fixed");
      if (input.endsAt !== undefined && experiment.status === "completed")
        throw conflict("A completed test has nothing left to stop");
      const at = now();
      const schedule = {
        startsAt:
          input.startsAt === undefined
            ? experiment.startsAt
            : toDate(input.startsAt),
        endsAt:
          input.endsAt === undefined ? experiment.endsAt : toDate(input.endsAt),
      };
      checkSchedule(
        // Once started, only the stop counts.
        draft ? schedule : { startsAt: null, endsAt: schedule.endsAt },
        {
          start: input.startsAt !== undefined,
          end: input.endsAt !== undefined,
        },
        at,
      );
      await db.transaction(async (tx) => {
        await tx
          .update(experiments)
          .set({
            ...(input.name === undefined ? {} : { name: input.name }),
            ...(input.hypothesis === undefined
              ? {}
              : { hypothesis: input.hypothesis }),
            ...(input.goal ? { goal: input.goal } : {}),
            ...(input.allocation ? { allocation: input.allocation } : {}),
            ...(input.allocation || banditSettings ? bandit : {}),
            ...(input.startsAt === undefined
              ? {}
              : { startsAt: schedule.startsAt }),
            ...(input.endsAt === undefined ? {} : { endsAt: schedule.endsAt }),
            updatedAt: at,
          })
          .where(eq(experiments.id, id));
        const locked =
          input.variants || input.goal || input.allocation || banditSettings;
        if (locked) {
          // Still a draft: a start in the meantime locks these.
          const [row] = await tx
            .select({ status: experiments.status })
            .from(experiments)
            .where(eq(experiments.id, id))
            .for("update");
          if (row?.status !== "draft")
            throw conflict("The test has started, so that is locked");
        }
        if (!input.variants) return;
        const existing = await tx
          .select()
          .from(variants)
          .where(eq(variants.experimentId, id));
        const byId = new Map(existing.map((row) => [row.id, row]));
        const chosen = input.variants.map((variant, position) => {
          const previous = variant.id ? byId.get(variant.id) : undefined;
          const pageVariant =
            experiment.kind === "page" && variant.key !== controlKey;
          const content = pageVariant
            ? (variant.content ??
              (previous?.content as PageContent | null | undefined) ??
              baseContent(page))
            : null;
          // A variant keeps the page it was first copied from.
          const base = pageVariant
            ? ((previous?.content
                ? (previous.base as PageContent | null)
                : null) ?? baseContent(page))
            : null;
          return {
            id: previous?.id ?? randomUUID(),
            experimentId: id,
            key: variant.key,
            name: variant.name,
            weight: variant.weight,
            content,
            base,
            position,
            createdAt: previous?.createdAt ?? at,
            updatedAt: at,
          };
        });
        // An instance of a deleted component is kept as plain layers (PRD
        // 78). Its components are locked here, before any variant row: the
        // order a component's delete and an overlay's rename take them in.
        const trees = await settleDeleted(
          tx,
          chosen.map((row) => ({ content: row.content, base: row.base })),
          { savedBy: actorId },
        );
        // Replaced as a set, so keys can move between variants. A draft has
        // no assignments to lose.
        await tx.delete(variants).where(eq(variants.experimentId, id));
        await tx
          .insert(variants)
          .values(chosen.map((row, index) => ({ ...row, ...trees[index] })));
      });
      return get(id);
    },
  );

  /**
   * A new draft with the same page, goal, allocation and variants (names,
   * weights and page trees). Nothing is counted yet. A block test's copy
   * needs its own Split test block on the page.
   */
  async function duplicate(actorId: string, id: string) {
    const { experiment } = await findRow(id);
    const list = (await variantsOf([id])).get(id) ?? [];
    const at = now();
    const copyId = randomUUID();
    await db.transaction(async (tx) => {
      await tx.insert(experiments).values({
        id: copyId,
        name: copyName(experiment.name),
        hypothesis: experiment.hypothesis,
        kind: experiment.kind,
        status: "draft",
        allocation: experiment.allocation,
        reward: experiment.reward,
        context: experiment.context,
        goal: experiment.goal,
        pageId: experiment.pageId,
        createdBy: actorId,
        createdAt: at,
        updatedAt: at,
      });
      if (list.length)
        await tx.insert(variants).values(
          list.map((variant) => ({
            id: randomUUID(),
            experimentId: copyId,
            key: variant.key,
            name: variant.name,
            weight: variant.weight,
            content: variant.content,
            base: variant.base,
            position: variant.position,
            createdAt: at,
            updatedAt: at,
          })),
        );
    });
    return get(copyId);
  }

  const remove = changed(async (id: string) => {
    const { experiment } = await findRow(id);
    if (experiment.status === "running" || experiment.status === "paused")
      throw conflict("Complete the test before deleting it");
    await db.delete(experiments).where(eq(experiments.id, id));
  });

  const act = changed(async (id: string, action: ExperimentAction) => {
    const { experiment, page } = await findRow(id);
    const at = now();
    const from = experiment.status;
    let change: Partial<ExperimentRow>;
    switch (action.action) {
      case "start":
        if (from !== "draft") throw conflict("Only a draft can start");
        if (!page.published || !page.publishedAt)
          throw conflict("Publish the page before starting the test");
        if (experiment.kind === "page") {
          // One per page, or per product on the store's product page
          // (PRD 93, part D2).
          const [other] = await db
            .select({ id: experiments.id })
            .from(experiments)
            .where(
              and(
                eq(experiments.pageId, page.id),
                eq(experiments.kind, "page"),
                inArray(experiments.status, live),
                experiment.productId
                  ? eq(experiments.productId, experiment.productId)
                  : isNull(experiments.productId),
              ),
            )
            .limit(1);
          if (other) throw pageTaken();
        } else {
          const arms = splitTestArmKeys(page.published.content, id);
          const keys = (
            await db
              .select({ key: variants.key })
              .from(variants)
              .where(eq(variants.experimentId, id))
          ).map((row) => row.key);
          if (!arms || keys.some((key) => !arms.has(key)))
            throw conflict(
              "Add every variant's arm to the Split test on the page and publish it",
            );
        }
        change = { status: "running", startedAt: at };
        break;
      case "pause":
        if (from !== "running") throw conflict("Only a running test can pause");
        change = { status: "paused" };
        break;
      case "resume":
        if (from !== "paused") throw conflict("Only a paused test can resume");
        // Resuming past the scheduled stop runs on with no stop.
        change =
          experiment.endsAt && experiment.endsAt <= at
            ? { status: "running", endsAt: null }
            : { status: "running" };
        break;
      case "complete": {
        if (from !== "running" && from !== "paused")
          throw conflict("Only a running or paused test can complete");
        if (action.winnerVariantId) {
          const [winner] = await db
            .select({ id: variants.id })
            .from(variants)
            .where(
              and(
                eq(variants.experimentId, id),
                eq(variants.id, action.winnerVariantId),
              ),
            );
          if (!winner)
            throw new HTTPException(400, {
              message: "The winner must be one of the test's variants",
            });
        }
        change = {
          status: "completed",
          endedAt: at,
          winnerVariantId: action.winnerVariantId,
        };
        break;
      }
    }
    // The status in the WHERE makes two admins acting at once safe.
    let updated: { id: string } | undefined;
    try {
      [updated] = await db
        .update(experiments)
        .set({ ...change, updatedAt: at })
        .where(and(eq(experiments.id, id), eq(experiments.status, from)))
        .returning({ id: experiments.id });
    } catch (error) {
      if (isLivePageTaken(error)) throw pageTaken();
      throw error;
    }
    if (!updated) throw conflict("The test changed; reload and try again");
    const result = await get(id);
    if (change.status === "completed")
      for (const listener of finished) void listener(result);
    return result;
  });

  /**
   * Applies the schedule (PRD 43): drafts past their start begin, running
   * tests past their stop pause. Each goes through `act`, so a start that
   * can't happen yet (an unpublished page, another test on it) waits and
   * shows as late on the dashboard; replicas racing each other are safe.
   */
  async function runSchedule() {
    const at = now();
    const due = await db
      .select({
        id: experiments.id,
        name: experiments.name,
        status: experiments.status,
      })
      .from(experiments)
      .where(
        or(
          and(eq(experiments.status, "draft"), lte(experiments.startsAt, at)),
          and(eq(experiments.status, "running"), lte(experiments.endsAt, at)),
        ),
      );
    const done = {
      started: 0,
      stopped: 0,
      waiting: 0,
      // The tests paused at their end, for admin alerts (PRD 48).
      stoppedTests: [] as { id: string; name: string }[],
    };
    for (const row of due) {
      const starting = row.status === "draft";
      try {
        await act(row.id, { action: starting ? "start" : "pause" });
        done[starting ? "started" : "stopped"] += 1;
        if (!starting) done.stoppedTests.push({ id: row.id, name: row.name });
      } catch (error) {
        if (!(error instanceof HTTPException)) throw error;
        done.waiting += 1;
      }
    }
    return done;
  }

  return {
    onFinished,
    list,
    onPage,
    create,
    update,
    duplicate,
    remove,
    act,
    runSchedule,
  };
}
