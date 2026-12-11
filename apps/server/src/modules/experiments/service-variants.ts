import {
  controlKey,
  type ExperimentResults,
  type PageContent,
} from "@repo/contracts";
import { and, eq, schema, sql } from "@repo/db";
import { HTTPException } from "hono/http-exception";
import { refuseUnsafeInstanceLinks } from "../components/links.js";
import { settleDeleted } from "../components/settle.js";
import { keepOverlayPause } from "../overlays/site.js";
import { refuseUnsafeLinks } from "../pages/links.js";
import {
  baseContent,
  conflict,
  type ExperimentsRuntime,
  experiments,
  notFound,
  variants,
} from "./service-shared.js";
import {
  applySplitWinner,
  MergeError,
  mergeTrees,
  SplitTestError,
} from "./tree.js";

export function createExperimentVariants(
  runtime: ExperimentsRuntime,
  deps: { results: (id: string) => Promise<ExperimentResults> },
) {
  const { db, now, findRow, get } = runtime;
  const { results } = deps;

  // A page variant after the control, in a test that is still a draft.
  async function draftPageVariant(id: string, variantId: string) {
    const { experiment, page } = await findRow(id);
    const [variant] = await db
      .select()
      .from(variants)
      .where(and(eq(variants.experimentId, id), eq(variants.id, variantId)));
    if (!variant)
      throw new HTTPException(404, {
        message: "That variant doesn't exist",
      });
    if (experiment.kind !== "page")
      throw new HTTPException(400, {
        message:
          "A block test's variants are edited in the Split test on the page",
      });
    if (variant.key === controlKey)
      throw new HTTPException(400, {
        message: "The control is the published page; edit the page instead",
      });
    if (experiment.status !== "draft")
      throw conflict("Variants are locked once the test has started");
    return { experiment, page, variant };
  }

  // Writes a variant only while its test is still a draft: a start in the
  // meantime locks the variants.
  async function writeVariant(
    id: string,
    variantId: string,
    change: { content: PageContent; base?: PageContent },
    // Who sent the tree (the variant editor's autosave), when it came
    // from outside rather than from the stored variant.
    savedBy?: string,
  ) {
    refuseUnsafeLinks(change.content);
    await refuseUnsafeInstanceLinks(db, change.content);
    const at = now();
    await db.transaction(async (tx) => {
      const [still] = await tx
        .update(experiments)
        .set({ updatedAt: at })
        .where(and(eq(experiments.id, id), eq(experiments.status, "draft")))
        .returning({ id: experiments.id });
      if (!still)
        throw conflict("Variants are locked once the test has started");
      // An instance of a deleted component is kept as plain layers (PRD 78).
      await tx
        .update(variants)
        .set({
          ...(await settleDeleted(tx, change, { savedBy })),
          updatedAt: at,
        })
        .where(eq(variants.id, variantId));
    });
  }

  // Writes content as a normal draft save does, so the page shows unpublished
  // changes. An overlay keeps the paused state it has now (PRD 88, part C):
  // only Pause and Resume change it, so a variant copied before a pause
  // can't undo it.
  async function saveDraft(
    actorId: string,
    pageId: string,
    content: PageContent,
  ) {
    refuseUnsafeLinks(content);
    await refuseUnsafeInstanceLinks(db, content);
    await db.transaction(async (tx) => {
      const [stored] = await tx
        .select({
          slug: schema.pages.slug,
          overlay: sql<unknown>`${schema.pages.content} #> '{ROOT,props,overlay}'`,
        })
        .from(schema.pages)
        .where(eq(schema.pages.id, pageId))
        .for("update");
      if (!stored) return;
      await tx
        .update(schema.pages)
        .set({
          content: keepOverlayPause(
            stored.slug,
            stored.overlay,
            await settleDeleted(tx, content),
          ),
          updatedBy: actorId,
          updatedAt: now(),
        })
        .where(eq(schema.pages.id, pageId));
    });
  }

  /**
   * Writes a variant into the page's draft: a page variant's tree, or its
   * arm in place of the SplitTest block. Without a variant it's the
   * winner, and a running test applies the suggested winner; it needs
   * one. Naming a variant promotes it, winner or not, once the test is
   * completed.
   */
  async function apply(actorId: string, id: string, variantId?: string) {
    const { experiment, page } = await findRow(id);
    if (experiment.status !== "completed" && experiment.status !== "running")
      throw conflict("Only a running or completed test has a winner to apply");
    if (variantId && experiment.status !== "completed")
      throw conflict("Complete the test before promoting a variant");
    let winnerId = variantId ?? experiment.winnerVariantId;
    if (!winnerId && experiment.status === "running")
      winnerId = (await results(id)).suggestedWinnerId;
    if (!winnerId) throw conflict("Choose a winner before applying it");
    const [winner] = await db
      .select()
      .from(variants)
      .where(and(eq(variants.experimentId, id), eq(variants.id, winnerId)));
    if (!winner)
      throw variantId
        ? notFound("No such variant in this test")
        : conflict("The winning variant no longer exists");
    if (experiment.kind === "page") {
      if (winner.key !== controlKey && winner.content)
        await saveDraft(actorId, page.id, winner.content as PageContent);
    } else {
      let content: PageContent;
      try {
        content = applySplitWinner(page.content as PageContent, id, winner.key);
      } catch (error) {
        if (error instanceof SplitTestError) throw conflict(error.message);
        throw error;
      }
      await saveDraft(actorId, page.id, content);
    }
    return { pageId: page.id, pageSlug: page.slug };
  }

  /**
   * Saves one page variant's tree while the test is a draft; the variant
   * editor's autosave uses it.
   */
  async function setVariantContent(
    id: string,
    variantId: string,
    content: PageContent,
    actorId?: string,
  ) {
    await draftPageVariant(id, variantId);
    await writeVariant(id, variantId, { content }, actorId);
    return get(id);
  }

  /**
   * Moves a draft page variant onto the page visitors see now: its own
   * edits replayed on top (keepChanges), or a fresh copy of the page.
   */
  async function rebase(id: string, variantId: string, keepChanges: boolean) {
    const { page, variant } = await draftPageVariant(id, variantId);
    const current = baseContent(page);
    const content = (variant.content as PageContent | null) ?? current;
    const base = (variant.base as PageContent | null) ?? current;
    let next = { content: current, conflicts: 0 };
    if (keepChanges)
      try {
        next = mergeTrees(base, content, current);
      } catch (error) {
        if (!(error instanceof MergeError)) throw error;
        throw conflict(
          "Your edits couldn't be replayed on the page as it is now. Start over from the page instead.",
        );
      }
    await writeVariant(id, variantId, {
      content: next.content,
      base: current,
    });
    return { experiment: await get(id), conflicts: next.conflicts };
  }

  return {
    apply,
    setVariantContent,
    rebase,
  };
}
