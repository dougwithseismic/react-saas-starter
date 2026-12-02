/*
 * Publishing with checks (PRD 88, part A), from the editor or the overlays
 * list. The draft is saved, then checked. An overlay: nothing can open it,
 * a page it names is gone, a banner is too tall for a phone (measured at a
 * phone's size, off screen, whatever the canvas shows), or its form isn't
 * taking answers. A page: a form on it is a draft or was deleted. With
 * nothing to say it publishes at once. Otherwise a dialog says what's up,
 * each setting a click from where it's fixed, and offers to publish the
 * draft forms with it, in one go on the server: all of them go live with
 * it, or nothing does. These are warnings: it can publish anyway.
 *
 * Scheduling a publish runs the same checks first. A scheduled publish
 * can't ask, and the server refuses one while a form on it is a draft, so
 * there the dialog offers to publish those forms now instead.
 */
import {
  formIdsIn,
  formPublishProblems,
  type OverlayChecks,
  type OverlayProblem,
  type OverlaySection,
  type OverlaySettings,
  overlayChecksSchema,
  overlayMeasuresOnPhone,
  overlayPublishProblems,
  type PageContent,
} from "@repo/contracts";
import {
  Button,
  CheckboxField,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  Feedback,
} from "@repo/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CircleAlert, TriangleAlert } from "lucide-react";
import { lazy, Suspense, useRef, useState } from "react";
import { api } from "../../lib/api";
import { formAction, formsOptions, formsQueryKey } from "../forms/api";

const PhoneMeasure = lazy(() => import("./phone-measure"));
/** Longest the checks wait for a banner's height. */
const measureWait = 6000;

/** What's checked: the draft as saved. */
export type PublishDraft = {
  /** An overlay, checked as one; otherwise a page. */
  overlay: boolean;
  /** An overlay's settings; null for a page, or settings that don't read. */
  settings: OverlaySettings | null;
  content: PageContent;
  /**
   * The mains of the components its instances show (PRD 78): a form in
   * one is on it too.
   */
  also?: PageContent[];
};

type Mode = "publish" | "schedule";
type Found = {
  problems: OverlayProblem[];
  /** Its draft forms, which can publish with it. */
  drafts: OverlayChecks["forms"];
};
type Review = Found & { mode: Mode };

/** One problem's key: a form's, else its message (a target's own). */
const problemKey = (problem: OverlayProblem) =>
  `${problem.code}:${problem.formId ?? problem.message}`;

export function usePublishChecks({
  pageId,
  title,
  prepare,
  publish,
  fix,
}: {
  pageId: string;
  title: string;
  /** Saves what's unsaved, then gives the draft to check. */
  prepare: () => Promise<PublishDraft>;
  /** Publishes it, with these draft forms in the same go. */
  publish: (forms: string[]) => Promise<unknown>;
  /** Opens the editor's Overlay tab at a part, to fix a setting there. */
  fix?: (section: OverlaySection) => void;
}) {
  const queryClient = useQueryClient();
  const [review, setReview] = useState<Review | null>(null);
  // The draft forms to publish with it; all of them unless unticked.
  const [unticked, setUnticked] = useState<ReadonlySet<string>>(new Set());
  // A banner being measured on a phone, and who waits for its height.
  const [measuring, setMeasuring] = useState<{
    content: PageContent;
    settings: OverlaySettings;
    done: (height: number | null) => void;
  } | null>(null);
  // What a schedule's checks open once they're through.
  const scheduled = useRef<(() => void) | null>(null);

  // Unmeasured after a while (its code didn't load): no height, no warning.
  const measure = (content: PageContent, settings: OverlaySettings) =>
    new Promise<number | null>((resolve) => {
      const done = (height: number | null) => {
        window.clearTimeout(timer);
        setMeasuring(null);
        resolve(height);
      };
      const timer = window.setTimeout(() => done(null), measureWait);
      setMeasuring({ content, settings, done });
    });

  // The forms with these ids, as the forms list has them.
  async function formStates(ids: string[]): Promise<OverlayChecks["forms"]> {
    if (!ids.length) return [];
    const { forms } = await queryClient.fetchQuery({
      ...formsOptions,
      staleTime: 0,
    });
    return ids.map((id) => {
      const form = forms.find((item) => item.id === id);
      return form
        ? { id, name: form.name, status: form.status }
        : { id, name: "", status: "missing" as const };
    });
  }

  async function look(draft: PublishDraft): Promise<Found> {
    if (draft.overlay) {
      // Settings that don't read are refused by the server, saying why.
      if (!draft.settings) return { problems: [], drafts: [] };
      const [checks, height] = await Promise.all([
        api(
          `/api/admin/overlays/${encodeURIComponent(pageId)}/checks`,
          overlayChecksSchema,
        ),
        overlayMeasuresOnPhone(draft.settings)
          ? measure(draft.content, draft.settings)
          : null,
      ]);
      // Forms inside its components, which its own checks don't see.
      const known = new Set(checks.forms.map((form) => form.id));
      const inside = await formStates(
        [...formIdsIn(draft.also ?? [])].filter((id) => !known.has(id)),
      );
      return {
        problems: [
          ...overlayPublishProblems(
            draft.settings,
            checks,
            height,
            draft.content,
          ),
          ...formPublishProblems(inside),
        ],
        drafts: [...checks.forms, ...inside].filter(
          (form) => form.status === "draft",
        ),
      };
    }
    const states = await formStates([
      ...formIdsIn([draft.content, ...(draft.also ?? [])]),
    ]);
    return {
      problems: formPublishProblems(states),
      drafts: states.filter((form) => form.status === "draft"),
    };
  }

  const finish = useMutation({
    mutationFn: async ({ mode, forms }: { mode: Mode; forms: string[] }) => {
      if (mode === "publish") return publish(forms);
      // A scheduled publish finds them live.
      for (const id of forms) await formAction(id, "publish");
    },
    onSuccess: (_, { mode, forms }) => {
      setReview(null);
      if (forms.length)
        void queryClient.invalidateQueries({ queryKey: formsQueryKey });
      if (mode === "schedule") scheduled.current?.();
    },
  });
  const check = useMutation({
    mutationFn: async (mode: Mode) => ({
      mode,
      ...(await look(await prepare())),
    }),
    onMutate: () => finish.reset(),
    onSuccess: (found) => {
      if (found.problems.length > 0) {
        // A form whose download isn't chosen can't go live with it.
        setUnticked(
          new Set(
            found.drafts
              .filter((form) => form.unchosenDownload)
              .map((form) => form.id),
          ),
        );
        setReview(found);
      } else if (found.mode === "publish")
        finish.mutate({ mode: "publish", forms: [] });
      else scheduled.current?.();
    },
  });
  const close = () => {
    if (finish.isPending) return;
    setReview(null);
    finish.reset();
  };

  const scheduling = review?.mode === "schedule";
  const forms = (review?.drafts ?? [])
    .filter((form) => !unticked.has(form.id))
    .map((form) => form.id);
  // What's left once the ticked forms publish too.
  const left = (review?.problems ?? []).filter(
    (problem) =>
      problem.code !== "form-draft" ||
      (problem.formId !== undefined && unticked.has(problem.formId)),
  );
  const action = scheduling
    ? left.length > 0
      ? "Schedule anyway"
      : forms.length === 1
        ? "Publish the form, then schedule"
        : forms.length > 1
          ? "Publish the forms, then schedule"
          : "Schedule"
    : left.length > 0
      ? "Publish anyway"
      : forms.length === 1
        ? "Publish both"
        : forms.length > 1
          ? "Publish them all"
          : "Publish";
  const dialog = (
    <>
      <Dialog open={review !== null} onOpenChange={(open) => !open && close()}>
        <DialogContent className="w-[min(460px,calc(100%-32px))]">
          <DialogTitle>
            {scheduling ? "Schedule" : "Publish"} “{title}”?
          </DialogTitle>
          <DialogDescription>
            {review?.problems.length === 1
              ? "One thing to check first."
              : "A few things to check first."}
          </DialogDescription>
          <ul className="grid gap-2" aria-label="To check">
            {review?.problems.map((problem) => {
              const draft =
                problem.code === "form-draft"
                  ? review.drafts.find((form) => form.id === problem.formId)
                  : undefined;
              const warn = problem.code === "unreachable" || !!draft;
              const Icon = warn ? TriangleAlert : CircleAlert;
              return (
                <li
                  key={problemKey(problem)}
                  className="grid gap-2 rounded-lg bg-(--fr-input) px-3 py-2.5"
                >
                  <div className="flex items-start gap-2">
                    <Icon
                      aria-hidden
                      className={`mt-0.5 size-3.5 shrink-0 ${warn ? "text-warning" : "text-(--fr-text-muted)"}`}
                    />
                    <p className="min-w-0 flex-1 text-foreground leading-[1.5]">
                      {problem.message}
                    </p>
                    {problem.section && fix && (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          close();
                          if (problem.section) fix(problem.section);
                        }}
                      >
                        Fix
                      </Button>
                    )}
                  </div>
                  {draft && (
                    <CheckboxField
                      className="pl-5.5"
                      disabled={draft.unchosenDownload}
                      label={
                        scheduling
                          ? `Publish the form “${draft.name}” now`
                          : `Publish the form “${draft.name}” too`
                      }
                      description={
                        draft.unchosenDownload
                          ? "Not until its download is chosen."
                          : scheduling
                            ? "A scheduled publish won't go ahead while its form is a draft."
                            : "It starts taking answers as this goes live."
                      }
                      checked={!unticked.has(draft.id)}
                      onCheckedChange={(on) =>
                        setUnticked((was) => {
                          const next = new Set(was);
                          if (on === true) next.delete(draft.id);
                          else next.add(draft.id);
                          return next;
                        })
                      }
                    />
                  )}
                </li>
              );
            })}
          </ul>
          <Feedback error={finish.error?.message} />
          <DialogFooter>
            <Button
              variant="secondary"
              disabled={finish.isPending}
              onClick={close}
            >
              Cancel
            </Button>
            <Button
              disabled={finish.isPending}
              onClick={() =>
                review && finish.mutate({ mode: review.mode, forms })
              }
            >
              {finish.isPending
                ? scheduling
                  ? "Publishing the form…"
                  : "Publishing…"
                : action}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {measuring && (
        <Suspense fallback={null}>
          <PhoneMeasure
            content={measuring.content}
            settings={measuring.settings}
            onMeasured={measuring.done}
          />
        </Suspense>
      )}
    </>
  );
  return {
    /** Checks, then publishes (or asks first). */
    start: () => check.mutate("publish"),
    /** Checks, then `open`s the schedule (or asks first). */
    schedule: (open: () => void) => {
      scheduled.current = open;
      check.mutate("schedule");
    },
    pending: check.isPending || finish.isPending,
    /** Why it didn't publish, when the dialog isn't there to say. */
    error: review ? null : (check.error ?? finish.error),
    dialog,
  };
}
