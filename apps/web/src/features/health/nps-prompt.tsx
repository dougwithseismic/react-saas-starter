import { isReadOnly } from "@repo/contracts";
import { Button, cn, Input, toast } from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useRouterState } from "@tanstack/react-router";
import { ArrowRight, Sparkles, X } from "lucide-react";
import { type FormEvent, useState } from "react";
import { problemOf } from "../../lib/api";
import {
  dismissNps,
  npsPromptKey,
  npsPromptOptions,
  respondNps,
} from "./queries";

const scores = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const;

export function NpsPrompt({
  userId,
  role,
  organizationId,
}: {
  userId?: string | null;
  role?: string | null;
  organizationId?: string | null;
}) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const queryClient = useQueryClient();

  const [selectedScore, setSelectedScore] = useState<number | null>(null);
  const [comment, setComment] = useState("");
  const [closed, setClosed] = useState(false);
  const [submittedPromoter, setSubmittedPromoter] = useState(false);

  const eligibleSurface =
    Boolean(userId) && !isReadOnly(role) && !pathname.startsWith("/admin");

  const prompt = useQuery({
    ...npsPromptOptions,
    enabled: eligibleSurface,
  });

  const submitMutation = useMutation({
    mutationFn: (payload: { score: number; comment?: string }) =>
      respondNps({
        score: payload.score,
        comment: payload.comment,
        organizationId: organizationId ?? null,
      }),
    onSuccess: (result) => {
      queryClient.setQueryData(npsPromptKey, {
        show: false,
        cooldownDays: prompt.data?.cooldownDays ?? 90,
      });
      if (result.category === "promoter") {
        setSubmittedPromoter(true);
      } else {
        toast.success("Thanks for your feedback");
        setClosed(true);
      }
    },
    onError: (error) => toast.error(problemOf(error)),
  });

  const dismissMutation = useMutation({
    mutationFn: () => dismissNps({ organizationId: organizationId ?? null }),
    onSuccess: () => {
      queryClient.setQueryData(npsPromptKey, {
        show: false,
        cooldownDays: prompt.data?.cooldownDays ?? 90,
      });
      setClosed(true);
    },
    onError: (error) => toast.error(problemOf(error)),
  });

  if (!eligibleSurface || closed) return null;
  if (!submittedPromoter && !prompt.data?.show) return null;

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (selectedScore === null) return;
    submitMutation.mutate({
      score: selectedScore,
      comment: comment.trim() || undefined,
    });
  }

  return (
    <aside
      aria-label="Workspace pulse survey"
      className="fixed right-4 bottom-4 z-30 w-[min(368px,calc(100vw-2rem))] rounded-xl border border-(--fr-card-border) bg-card p-4 shadow-popover"
    >
      {submittedPromoter ? (
        <div className="grid gap-2.5">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-1.5 font-[600] text-[13px] text-foreground">
              <Sparkles className="size-3.5 text-tint" aria-hidden />
              Thank you for the support!
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="Close thank you message"
              onClick={() => setClosed(true)}
            >
              <X />
            </Button>
          </div>
          <p className="text-[12px] text-muted-foreground leading-[1.5]">
            We're glad you're enjoying the product. Want to shape what we build
            next?
          </p>
          <div className="flex items-center justify-end gap-2">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => setClosed(true)}
            >
              Done
            </Button>
            <Button asChild size="sm" onClick={() => setClosed(true)}>
              <Link to="/roadmap">
                Explore roadmap
                <ArrowRight className="size-3" />
              </Link>
            </Button>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="grid gap-3">
          <div className="flex items-start justify-between gap-2">
            <div className="grid gap-0.5">
              <p className="font-[600] text-[13px] text-foreground">
                Quick pulse check
              </p>
              <p className="text-[12px] text-muted-foreground leading-[1.45]">
                How likely are you to recommend us to a friend or colleague?
              </p>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="Dismiss survey"
              disabled={dismissMutation.isPending}
              onClick={() => dismissMutation.mutate()}
            >
              <X />
            </Button>
          </div>

          <div className="grid gap-1">
            <fieldset className="grid grid-cols-11 gap-1 border-0 p-0">
              <legend className="sr-only">
                Net Promoter Score from 0 to 10
              </legend>
              {scores.map((value) => {
                const active = selectedScore === value;
                return (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setSelectedScore(value)}
                    className={cn(
                      "flex h-7 items-center justify-center rounded-md border font-[550] text-[11px] tabular-nums outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                      active
                        ? "border-tint bg-tint text-white"
                        : "border-border bg-background text-foreground hover:bg-muted",
                    )}
                  >
                    {value}
                  </button>
                );
              })}
            </fieldset>
            <div className="flex items-center justify-between text-[10px] text-muted-foreground">
              <span>Not likely</span>
              <span>Very likely</span>
            </div>
          </div>

          {selectedScore !== null && (
            <Input
              value={comment}
              onChange={(event) => setComment(event.target.value)}
              placeholder="What's the main reason for your score? (optional)"
              aria-label="Optional comment"
              maxLength={1000}
              className="h-8 text-[12px]"
            />
          )}

          <div className="flex items-center justify-end gap-2">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={dismissMutation.isPending || submitMutation.isPending}
              onClick={() => dismissMutation.mutate()}
            >
              Dismiss
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={selectedScore === null || submitMutation.isPending}
            >
              {submitMutation.isPending ? "Sending…" : "Submit"}
            </Button>
          </div>
        </form>
      )}
    </aside>
  );
}
