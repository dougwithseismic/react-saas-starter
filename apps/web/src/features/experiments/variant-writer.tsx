/*
 * "Write variants" in the editor's Style panel (PRD 52): rewrite the
 * selected section's text with AI, pick the rewrites worth testing, and turn
 * the section into a one-section split test in one step. The writer runs on
 * the server (the write_variants tool), so the key never reaches the browser.
 */
import { useEditor } from "@craftjs/core";
import {
  experimentSchema,
  isReadOnly,
  type Page,
  toEventGoal,
  variantWriterLimits,
  type WrittenVariant,
  writtenVariantsSchema,
} from "@repo/contracts";
import {
  Button,
  Checkbox,
  PanelSection,
  Segmented,
  SegmentedItem,
  SeriesSwatch,
  Spinner,
  Textarea,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { FlaskConical, Sparkles } from "lucide-react";
import { useId, useMemo, useState } from "react";
import { post } from "../../lib/api";
import { setupOptions } from "../admin/queries";
import { callAgentTool } from "../agent-tools/queries";
import { sessionOptions } from "../auth/queries";
import { experimentsKey } from "./queries";
import {
  type SerializedTree,
  sectionText,
  wrapInSplitTest,
} from "./variant-text";

// A new account, as the editor's blank tests count it.
const signupGoal = toEventGoal({ type: "signup" });

export function VariantWriterPanel({
  page,
  sectionId,
  sectionName,
}: {
  page: Page;
  sectionId: string;
  sectionName: string;
}) {
  const queryClient = useQueryClient();
  const instructionId = useId();
  // A fingerprint of the section's props alone: hovering and selecting
  // change the editor's nodes but not this string, so the panel doesn't
  // re-read the page on every pointer move.
  const { actions, query, signature } = useEditor((state, helpers) => ({
    signature: state.nodes[sectionId]
      ? JSON.stringify(
          [sectionId, ...helpers.node(sectionId).descendants(true)].map(
            (id) => state.nodes[id]?.data.props,
          ),
        )
      : "",
  }));
  const fields = useMemo(
    () =>
      signature
        ? sectionText(
            JSON.parse(query.serialize()) as SerializedTree,
            sectionId,
          )
        : [],
    [signature, query, sectionId],
  );
  const setup = useQuery(setupOptions);
  const session = useQuery(sessionOptions);
  const readOnly = isReadOnly(session.data?.user.role);
  const writerOn =
    setup.data?.items.find((item) => item.id === "variant-writer")?.status ===
    "done";
  const [instruction, setInstruction] = useState("");
  const [count, setCount] = useState(3);
  const [picked, setPicked] = useState<Set<number>>(new Set());

  const write = useMutation({
    mutationFn: async () => {
      const outcome = await callAgentTool("write_variants", {
        fields,
        instruction,
        count,
        page: page.title,
      });
      if (!outcome.ok) throw new Error(outcome.error.message);
      return writtenVariantsSchema.parse(outcome.result);
    },
    onSuccess: (written) =>
      setPicked(new Set(written.variants.map((_, index) => index))),
  });
  const variants = write.data?.variants ?? [];
  const chosen = variants.filter((_, index) => picked.has(index));

  const start = useMutation({
    mutationFn: (arms: WrittenVariant[]) =>
      post("/api/admin/experiments", experimentSchema, {
        name: `${sectionName} on ${page.title}`.slice(0, 120),
        hypothesis: `Rewriting the ${sectionName.toLowerCase()}'s text gets more sign-ups.`,
        kind: "block",
        pageId: page.id,
        goal: signupGoal,
        arms: arms.map((arm) => arm.name),
      }),
    onSuccess: (experiment, arms) => {
      void queryClient.invalidateQueries({ queryKey: experimentsKey });
      // One undo step takes the section back to how it was.
      const { tree, splitId } = wrapInSplitTest(
        JSON.parse(query.serialize()) as SerializedTree,
        sectionId,
        {
          id: experiment.id,
          arms: experiment.variants.map(({ key, name }) => ({ key, name })),
        },
        arms,
      );
      actions.deserialize(JSON.stringify(tree));
      actions.selectNode(splitId);
    },
  });

  if (!fields.length) return null;
  const original = new Map(fields.map((field) => [field.key, field]));

  return (
    <PanelSection title="Test with AI">
      {!writerOn ? (
        <p className="px-2.5 text-(--fr-text-muted) leading-[1.6]">
          {setup.isPending
            ? "Checking the writer…"
            : "Writing variants needs an Anthropic API key. Set ANTHROPIC_API_KEY on the server, then reload."}
          {!setup.isPending && (
            <>
              {" "}
              <Link to="/admin/setup" className="text-tint hover:underline">
                Open Setup
              </Link>
            </>
          )}
        </p>
      ) : (
        <div className="grid gap-2 px-2.5">
          <p className="text-(--fr-text-muted) leading-[1.6]">
            Rewrites the {fields.length} bit{fields.length === 1 ? "" : "s"} of
            text in this section. Links, images and layout stay as they are.
          </p>
          <label htmlFor={instructionId} className="sr-only">
            What to try
          </label>
          <Textarea
            id={instructionId}
            value={instruction}
            maxLength={variantWriterLimits.instruction}
            onChange={(event) => setInstruction(event.target.value)}
            placeholder='What to try, e.g. "shorter" or "lead with the price"'
            className="min-h-15 text-[11px]"
          />
          <div className="flex items-center gap-2">
            <span className="shrink-0 text-(--fr-text-muted)">Variants</span>
            <Segmented
              type="single"
              aria-label="How many variants"
              value={String(count)}
              onValueChange={(next) => next && setCount(Number(next))}
            >
              {[1, 2, 3, 4].map((value) => (
                <SegmentedItem key={value} value={String(value)}>
                  {value}
                </SegmentedItem>
              ))}
            </Segmented>
          </div>
          <Button
            variant={variants.length ? "secondary" : "primary"}
            disabled={readOnly || write.isPending || start.isPending}
            onClick={() => write.mutate()}
          >
            {write.isPending ? <Spinner /> : <Sparkles />}
            {write.isPending
              ? "Writing…"
              : variants.length
                ? "Write again"
                : "Write variants"}
          </Button>
          {readOnly && (
            <p className="text-(--fr-text-muted)">
              Viewers can't write variants.
            </p>
          )}
          {write.error && (
            <p role="alert" className="text-destructive leading-[1.5]">
              {write.error.message}
            </p>
          )}
          {variants.length > 0 && (
            <>
              <ul aria-label="Written variants" className="grid gap-1.5 pt-1">
                {variants.map((variant, index) => {
                  const changed = variant.fields.filter(
                    (field) => field.text !== original.get(field.key)?.text,
                  );
                  const on = picked.has(index);
                  return (
                    <li
                      key={variant.name}
                      className="rounded-md bg-(--fr-card) p-2 shadow-(--fr-card-shadow) data-[off=true]:opacity-60"
                      data-off={!on}
                    >
                      <div className="flex items-start gap-2">
                        <Checkbox
                          id={`${instructionId}-${index}`}
                          checked={on}
                          className="mt-0.5"
                          onCheckedChange={(next) =>
                            setPicked((current) => {
                              const copy = new Set(current);
                              if (next) copy.add(index);
                              else copy.delete(index);
                              return copy;
                            })
                          }
                        />
                        <label
                          htmlFor={`${instructionId}-${index}`}
                          className="grid min-w-0 cursor-pointer gap-0.5"
                        >
                          <span className="flex items-center gap-1.5 font-[550] text-foreground">
                            <SeriesSwatch index={index + 1} />
                            {variant.name}
                          </span>
                          {variant.rationale && (
                            <span className="text-(--fr-text-muted) leading-[1.5]">
                              {variant.rationale}
                            </span>
                          )}
                        </label>
                      </div>
                      <dl className="grid gap-1 pt-1.5 pl-5.5">
                        {changed.map((field) => (
                          <div key={field.key} className="grid gap-0.25">
                            <dt className="text-(--fr-text-muted) text-[10px] first-letter:uppercase">
                              {original.get(field.key)?.label}
                            </dt>
                            <dd className="text-foreground leading-[1.5]">
                              {field.text}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    </li>
                  );
                })}
              </ul>
              <Button
                disabled={!chosen.length || readOnly || start.isPending}
                onClick={() => start.mutate(chosen)}
              >
                {start.isPending ? <Spinner /> : <FlaskConical />}
                {start.isPending
                  ? "Creating the test…"
                  : chosen.length
                    ? `Test ${chosen.length} variant${chosen.length === 1 ? "" : "s"}`
                    : "Pick a variant to test"}
              </Button>
              {start.error && (
                <p role="alert" className="text-destructive leading-[1.5]">
                  {start.error.message}
                </p>
              )}
              <p className="text-(--fr-text-muted) leading-[1.5]">
                The section becomes a draft split test with the original as the
                control. Publish the page, then start the test.
              </p>
            </>
          )}
        </div>
      )}
    </PanelSection>
  );
}
