import {
  controlKey,
  type ExperimentAction,
  isSampleData,
  variantSide,
} from "@repo/contracts";
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Feedback,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "@tanstack/react-router";
import {
  ArrowLeft,
  CalendarClock,
  Columns2,
  Copy,
  ExternalLink,
  GitCompareArrows,
  MoreHorizontal,
  Pause,
  Pencil,
  Play,
  Rocket,
  Trash2,
  Trophy,
} from "lucide-react";
import { useState } from "react";
import { Loading, QueryError } from "../../components/query-state";
import { SampleDataBadge } from "../../components/sample-data";
import {
  CompleteDialog,
  DeleteExperimentDialog,
  StartAnywayDialog,
  startNeedsCheck,
  useExperimentMutations,
} from "../experiments/actions";
import { DraftPanel, hasSplitTest } from "../experiments/draft-panel";
import { PromoteDialog, type Promoted } from "../experiments/promote";
import {
  experimentOptions,
  resultsOptions,
  scheduleCopy,
} from "../experiments/queries";
import { ResultsPanel } from "../experiments/results-panel";
import { SetupPanel } from "../experiments/setup-panel";
import { useTestPath } from "../experiments/test-path";
import { ExperimentStatusBadge } from "./experiments";
import { pageOptions } from "./queries";

export default function ExperimentPage() {
  const { experimentId } = useParams({
    from: "/admin/experiments/$experimentId",
  });
  const navigate = useNavigate();
  const query = useQuery(experimentOptions(experimentId));
  const experiment = query.data;
  const page = useQuery({
    ...pageOptions(experiment?.pageId ?? ""),
    enabled: !!experiment,
  });
  const results = useQuery({
    ...resultsOptions(experimentId, experiment?.status ?? "draft"),
    enabled: !!experiment,
  });
  const [completing, setCompleting] = useState(false);
  const [promoting, setPromoting] = useState(false);
  const [promoted, setPromoted] = useState<Promoted | null>(null);
  const [confirmingStart, setConfirmingStart] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const { act, duplicate, destroy, error } = useExperimentMutations({
    onDuplicated: (copy) =>
      void navigate({
        to: "/admin/experiments/$experimentId",
        params: { experimentId: copy.id },
      }),
    onDeleted: () => void navigate({ to: "/admin/experiments" }),
  });
  const shown = useTestPath([experiment?.pageSlug, promoted?.pageSlug]);
  const run = (action: ExperimentAction) =>
    act.mutate(
      { id: experimentId, action },
      { onSuccess: () => setCompleting(false) },
    );
  if (query.isPending) return <Loading />;
  if (query.isError || !experiment)
    return (
      <div className="p-5">
        <QueryError error={query.error} retry={() => query.refetch()} />
      </div>
    );
  const pageReady = page.data?.status === "published";
  const blockMissing =
    experiment.kind === "block" &&
    page.data &&
    !hasSplitTest(page.data.content, experiment.id);
  const startBlocked = !pageReady
    ? "Publish the page before starting the test."
    : blockMissing
      ? "Add a Split test block for this experiment to the page and publish it."
      : null;
  const start = () =>
    startNeedsCheck(experiment)
      ? setConfirmingStart(true)
      : run({ action: "start" });
  return (
    <div className="flex min-h-0 min-w-0 flex-1 max-[1099px]:flex-col max-[1099px]:overflow-y-auto">
      <div className="flex min-w-0 flex-1 flex-col min-[1100px]:min-h-0">
        <div className="flex min-h-12.75 shrink-0 flex-wrap items-center gap-2 border-border border-b px-2.5 max-sm:py-2 sm:h-12.75 sm:flex-nowrap">
          <Button
            asChild
            variant="ghost"
            size="icon"
            aria-label="All experiments"
          >
            <Link to="/admin/experiments">
              <ArrowLeft />
            </Link>
          </Button>
          <h1 className="min-w-24 truncate font-[550] text-[12px] text-foreground">
            {experiment.name}
          </h1>
          <ExperimentStatusBadge status={experiment.status} />
          {isSampleData(experiment.id) && <SampleDataBadge />}
          {scheduleCopy(experiment) && (
            <span className="flex items-center gap-1 truncate text-(--fr-text-muted) max-sm:hidden">
              <CalendarClock aria-hidden className="size-3.5 shrink-0" />
              {scheduleCopy(experiment)}
            </span>
          )}
          <span className="flex-1" />
          {pageReady ? (
            <Button
              asChild
              variant="secondary"
              className="shrink-0"
              title="Compare variants"
            >
              <Link
                to="/admin/experiments/$experimentId/compare"
                params={{ experimentId }}
              >
                <Columns2 />
                <span className="max-sm:sr-only">Compare variants</span>
              </Link>
            </Button>
          ) : (
            <Button
              variant="secondary"
              disabled
              className="shrink-0"
              title="Publish the page to compare variants"
            >
              <Columns2 />
              <span className="max-sm:sr-only">Compare variants</span>
            </Button>
          )}
          {experiment.status === "draft" && (
            <Button
              disabled={act.isPending || !!startBlocked}
              title={startBlocked ?? undefined}
              onClick={start}
            >
              <Play />
              Start test
            </Button>
          )}
          {experiment.status === "running" && (
            <Button
              variant="secondary"
              disabled={act.isPending}
              onClick={() => run({ action: "pause" })}
            >
              <Pause />
              Pause
            </Button>
          )}
          {experiment.status === "paused" && (
            <Button
              variant="secondary"
              disabled={act.isPending}
              onClick={() => run({ action: "resume" })}
            >
              <Play />
              Resume
            </Button>
          )}
          {(experiment.status === "running" ||
            experiment.status === "paused") && (
            <Button
              disabled={act.isPending}
              onClick={() => setCompleting(true)}
            >
              <Trophy />
              Complete
            </Button>
          )}
          {experiment.status === "completed" && (
            <Button onClick={() => setPromoting(true)}>
              <Rocket />
              Promote…
            </Button>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" aria-label="More actions">
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem
                disabled={duplicate.isPending}
                onSelect={() => duplicate.mutate(experimentId)}
              >
                <Copy />
                Duplicate
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <a
                  href={shown.path(experiment.pageSlug)}
                  target="_blank"
                  rel="noreferrer"
                >
                  <ExternalLink />
                  View page
                </a>
              </DropdownMenuItem>
              {/* A variant over its control, slider or overlay (PRD 110). */}
              <DropdownMenuItem asChild disabled={!pageReady}>
                <Link
                  to="/admin/design/compare"
                  search={{
                    page: experiment.pageId,
                    before: variantSide(experimentId, controlKey),
                    after: variantSide(
                      experimentId,
                      experiment.variants.find(
                        (variant) => variant.key !== controlKey,
                      )?.key ?? "b",
                    ),
                  }}
                >
                  <GitCompareArrows />
                  Compare with control
                </Link>
              </DropdownMenuItem>
              {(experiment.status === "draft" ||
                experiment.status === "completed") && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    variant="destructive"
                    disabled={destroy.isPending}
                    onSelect={() => setDeleting(true)}
                  >
                    <Trash2 />
                    Delete…
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        <div className="min-h-0 flex-1 p-5 min-[1100px]:overflow-y-auto">
          <div className="mx-auto grid max-w-[960px] gap-5">
            {promoted && (
              <div
                role="status"
                className="flex flex-wrap items-center gap-2.5 rounded-(--fr-radius) bg-tint-dimmed p-3"
              >
                {promoted.published
                  ? `${promoted.variantName} is live: every visitor to ${page.data?.title ?? "the page"} sees it now.`
                  : `${promoted.variantName} is now the page's draft. Review it and publish when you're ready.`}
                <Button asChild className="ml-auto">
                  {promoted.published ? (
                    <a
                      href={shown.path(promoted.pageSlug)}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <ExternalLink />
                      View the page
                    </a>
                  ) : (
                    <Link
                      to="/admin/pages/$pageId/edit"
                      params={{ pageId: promoted.pageId }}
                    >
                      <Pencil />
                      Open the draft
                    </Link>
                  )}
                </Button>
              </div>
            )}
            <Feedback error={error} />
            {experiment.status === "draft" ? (
              <DraftPanel experiment={experiment} page={page.data} />
            ) : (
              <ResultsPanel experiment={experiment} />
            )}
          </div>
        </div>
      </div>
      <SetupPanel experiment={experiment} />
      <CompleteDialog
        experiment={experiment}
        suggested={results.data?.suggestedWinnerId ?? null}
        open={completing}
        onOpenChange={setCompleting}
        pending={act.isPending}
        onComplete={(winnerVariantId) =>
          run({ action: "complete", winnerVariantId })
        }
      />
      <PromoteDialog
        experiment={experiment}
        results={results.data}
        page={page.data}
        open={promoting}
        onOpenChange={setPromoting}
        onPromoted={setPromoted}
      />
      <StartAnywayDialog
        experiment={experiment}
        open={confirmingStart}
        onOpenChange={setConfirmingStart}
        onStart={() => run({ action: "start" })}
      />
      <DeleteExperimentDialog
        name={experiment.name}
        open={deleting}
        onOpenChange={setDeleting}
        onDelete={() => destroy.mutate(experimentId)}
      />
    </div>
  );
}
