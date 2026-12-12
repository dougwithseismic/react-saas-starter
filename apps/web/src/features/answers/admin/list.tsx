/*
 * Admin → Answers (PRD 34): every answer with a status filter and search,
 * plus the authors and topics answers are filed under, each with an
 * inspector. Answers open in the full-window editor.
 */
import {
  type AdminAnswerSummary,
  adminAnswerSchema,
  answerCreateSchema,
  answerPageSlugs,
  answerPath,
  slugFrom,
} from "@repo/contracts";
import {
  Badge,
  Button,
  ConfirmAction,
  createDataTableColumnHelper,
  DataTable,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  DialogTrigger,
  EmptyState,
  Feedback,
  Field,
  Input,
  PanelSection,
  Segmented,
  SegmentedItem,
  tabTriggerClass,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import {
  ExternalLink,
  HelpCircle,
  Paintbrush,
  Pencil,
  Plus,
} from "lucide-react";
import { useMemo, useState } from "react";
import { QueryError } from "../../../components/query-state";
import { post, remove } from "../../../lib/api";
import { Fact, Inspector, ListToolbar } from "../../admin/list";
import { pagesOptions } from "../../admin/queries";
import { DraftedByAgent } from "../../agent-tools/agent-handoff";
import { formatDay } from "../format";
import { AnswerStatus } from "./fields";
import { AuthorsTab, TopicsTab } from "./people";
import { adminAnswersOptions, answersAdminKey } from "./queries";
import { type AnswersAdminTab, answersAdminTabs } from "./search";
import { DraftWithAgentDialog, RefreshWithAgent } from "./with-agent";

const needsRefresh = (answer: AdminAnswerSummary) =>
  answer.staleDays !== null || answer.falling;

// The list's filters: a status, agents' drafts, or answers due a refresh.
const filters = [
  { value: "all", label: "All" },
  { value: "draft", label: "Drafts" },
  { value: "published", label: "Published" },
  { value: "agent", label: "Agent drafts" },
  { value: "stale", label: "Stale" },
] as const;
type Filter = (typeof filters)[number]["value"];

/** Stale (with its age) or falling, for a row. */
function RefreshBadge({ answer }: { answer: AdminAnswerSummary }) {
  if (answer.staleDays !== null)
    return (
      <Badge
        variant="warning"
        title={`Not edited for ${answer.staleDays} days`}
      >
        Stale · {answer.staleDays}d
      </Badge>
    );
  if (answer.falling)
    return (
      <Badge variant="warning" title="New visitors halved">
        Falling
      </Badge>
    );
  return null;
}

const tabNames: Record<AnswersAdminTab, string> = {
  answers: "Answers",
  authors: "Authors",
  topics: "Topics",
};

function NewAnswerDialog() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [question, setQuestion] = useState("");
  const [slug, setSlug] = useState("");
  const [slugEdited, setSlugEdited] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const create = useMutation({
    mutationFn: (input: { question: string; slug: string }) =>
      post("/api/admin/answers", adminAnswerSchema, input),
    onSuccess: (answer) => {
      void queryClient.invalidateQueries({ queryKey: answersAdminKey });
      setOpen(false);
      void navigate({
        to: "/admin/answers/$answerId/edit",
        params: { answerId: answer.id },
      });
    },
  });
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          setQuestion("");
          setSlug("");
          setSlugEdited(false);
          setError(null);
          create.reset();
        }
      }}
    >
      <DialogTrigger asChild>
        <Button className="shrink-0">
          <Plus />
          {/* Phones fit both buttons beside the tabs as icons. */}
          <span className="max-sm:sr-only">New answer</span>
        </Button>
      </DialogTrigger>
      <DialogContent>
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            const parsed = answerCreateSchema.safeParse({ question, slug });
            if (!parsed.success) {
              setError(parsed.error.issues[0]?.message ?? "Check the answer");
              return;
            }
            setError(null);
            create.mutate(parsed.data);
          }}
        >
          <div className="grid gap-1">
            <DialogTitle>New answer</DialogTitle>
            <DialogDescription>
              Write the question the way a buyer would ask it. It starts as a
              draft.
            </DialogDescription>
          </div>
          <Field label="Question">
            <Input
              autoFocus
              placeholder="How long should an A/B test run?"
              value={question}
              onChange={(event) => {
                setQuestion(event.target.value);
                if (!slugEdited) setSlug(slugFrom(event.target.value));
              }}
            />
          </Field>
          <Field label="Address" hint={answerPath(slug || "your-question")}>
            <Input
              value={slug}
              onChange={(event) => {
                setSlugEdited(true);
                setSlug(event.target.value);
              }}
            />
          </Field>
          <Feedback error={error ?? create.error?.message} />
          <DialogFooter>
            <Button variant="secondary" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={create.isPending}>
              Create and write
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function AnswerInspector({
  answer,
  onClose,
}: {
  answer: AdminAnswerSummary;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const path = `/api/admin/answers/${encodeURIComponent(answer.id)}`;
  const done = () =>
    void queryClient.invalidateQueries({ queryKey: answersAdminKey });
  const publish = useMutation({
    mutationFn: (action: "publish" | "unpublish") =>
      post(
        `${path}/${action}`,
        adminAnswerSchema,
        action === "publish" ? { baseUpdatedAt: answer.updatedAt } : {},
      ),
    onSuccess: done,
  });
  const destroy = useMutation({
    mutationFn: () => remove(path),
    onSuccess: () => {
      done();
      onClose();
    },
  });
  return (
    <Inspector title={answer.question} onClose={onClose}>
      <PanelSection title="Answer">
        <Fact label="Address">{answerPath(answer.slug)}</Fact>
        <Fact label="Status">
          <AnswerStatus status={answer.status} />
        </Fact>
        <Fact label="Author">{answer.authorName ?? "—"}</Fact>
        <Fact label="Topics">
          {answer.topics.map((topic) => topic.name).join(", ") || "—"}
        </Fact>
        <Fact label="Words">{answer.words}</Fact>
        <Fact label="Edited">{formatDay(answer.updatedAt)}</Fact>
        <Fact label="Published">
          {answer.publishedAt ? formatDay(answer.publishedAt) : "—"}
        </Fact>
        {answer.draftedByAgent && (
          <Fact label="Written by">
            <span className="flex flex-wrap items-center justify-end gap-1.5">
              <DraftedByAgent short />
              {answer.revisionWaiting && (
                <Badge variant="warning">Revision to review</Badge>
              )}
            </span>
          </Fact>
        )}
      </PanelSection>
      {/* Once a revision waits, the next step is reviewing it, not another. */}
      {needsRefresh(answer) && !answer.revisionWaiting && (
        <PanelSection title="Refresh with an agent">
          <div className="pl-2.5">
            <RefreshWithAgent answer={answer} />
          </div>
        </PanelSection>
      )}
      <PanelSection title="Actions">
        <div className="grid gap-2.5 pl-2.5">
          <Button asChild>
            <Link
              to="/admin/answers/$answerId/edit"
              params={{ answerId: answer.id }}
            >
              <Pencil />
              Edit answer
            </Link>
          </Button>
          {answer.status === "published" ? (
            <>
              <Button asChild variant="secondary">
                <a
                  href={answerPath(answer.slug)}
                  target="_blank"
                  rel="noreferrer"
                >
                  <ExternalLink />
                  View live
                </a>
              </Button>
              <Button
                variant="secondary"
                disabled={publish.isPending}
                onClick={() => publish.mutate("unpublish")}
              >
                Unpublish
              </Button>
            </>
          ) : (
            <Button
              variant="secondary"
              disabled={publish.isPending}
              onClick={() => publish.mutate("publish")}
            >
              Publish
            </Button>
          )}
          <ConfirmAction
            title={`Delete "${answer.question}"?`}
            description="The answer is removed for good. Its address becomes a not found page."
            confirmLabel="Delete answer"
            disabled={destroy.isPending}
            onConfirm={() => destroy.mutate()}
          >
            Delete
          </ConfirmAction>
          <Feedback error={publish.error?.message ?? destroy.error?.message} />
        </div>
      </PanelSection>
    </Inspector>
  );
}

const answerCol = createDataTableColumnHelper<AdminAnswerSummary>();

function AnswersTab() {
  const search = useSearch({ from: "/admin/answers" });
  const navigate = useNavigate({ from: "/admin/answers" });
  const list = useQuery(
    adminAnswersOptions({
      q: search.q,
      status: search.status,
      show: search.show,
    }),
  );
  const answers = list.data?.answers ?? [];
  const counts = list.data?.counts;
  const selected = answers.find((answer) => answer.id === search.selected);
  const filter: Filter = search.show ?? search.status ?? "all";
  const filtered = Boolean(search.q || filter !== "all");
  const empty =
    filter === "agent" && !search.q
      ? "No agent drafts waiting. Draft with an agent to start one."
      : filter === "stale" && !search.q
        ? "Nothing is stale. Every published answer was edited recently."
        : filtered
          ? "No answers match."
          : "No answers yet. Write the first question buyers ask you.";

  const columns = useMemo(
    () => [
      answerCol.accessor("question", {
        header: "Question",
        cell: ({ row }) => {
          const answer = row.original;
          return (
            // biome-ignore lint/a11y/noStaticElementInteractions: double-click shortcut to open editor; row click/keyboard handled by DataTable
            <span
              className="block max-w-[420px] truncate font-[550] text-foreground"
              onDoubleClick={() =>
                void navigate({
                  to: "/admin/answers/$answerId/edit",
                  params: { answerId: answer.id },
                })
              }
            >
              {answer.question}
            </span>
          );
        },
      }),
      answerCol.accessor("status", {
        header: "Status",
        cell: ({ row }) => {
          const answer = row.original;
          return (
            <span className="flex items-center gap-1.5">
              <AnswerStatus status={answer.status} />
              {answer.draftedByAgent && <DraftedByAgent short />}
              <RefreshBadge answer={answer} />
            </span>
          );
        },
      }),
      answerCol.accessor(
        (answer) => answer.topics.map((topic) => topic.name).join(", "),
        {
          id: "topics",
          header: "Topics",
          cell: (info) => (
            <span className="text-(--fr-text-muted)">
              {info.getValue() || "—"}
            </span>
          ),
        },
      ),
      answerCol.accessor("authorName", {
        header: "Author",
        cell: (info) => (
          <span className="text-(--fr-text-muted)">
            {info.getValue() ?? "—"}
          </span>
        ),
      }),
      answerCol.accessor("updatedAt", {
        header: "Edited",
        cell: (info) => (
          <span className="whitespace-nowrap text-(--fr-text-muted) tabular-nums">
            {formatDay(info.getValue())}
          </span>
        ),
      }),
    ],
    [navigate],
  );

  return (
    <div className="flex min-h-0 flex-1">
      <div className="min-h-0 min-w-0 flex-1 overflow-auto p-5 max-sm:p-3">
        {list.isError ? (
          <QueryError error={list.error} retry={() => list.refetch()} />
        ) : (
          <DataTable
            data={answers}
            columns={columns}
            getRowId={(answer) => answer.id}
            ariaLabel="Answers"
            pageSize={10}
            loading={list.isPending || list.isPlaceholderData}
            toolbar={
              <Segmented
                type="single"
                aria-label="Filter"
                value={filter}
                className="w-auto shrink-0"
                onValueChange={(value) =>
                  value &&
                  void navigate({
                    search: (prev) => ({
                      ...prev,
                      status:
                        value === "draft" || value === "published"
                          ? value
                          : undefined,
                      show:
                        value === "agent" || value === "stale"
                          ? value
                          : undefined,
                    }),
                  })
                }
              >
                {filters.map(({ value, label }) => (
                  <SegmentedItem
                    key={value}
                    value={value}
                    className="flex-none whitespace-nowrap px-2.5"
                  >
                    {label}
                    <span className="text-(--fr-text-muted) tabular-nums">
                      {counts?.[value] ?? ""}
                    </span>
                  </SegmentedItem>
                ))}
              </Segmented>
            }
            onRowClick={(answer) =>
              void navigate({
                search: (prev) => ({ ...prev, selected: answer.id }),
              })
            }
            isRowSelected={(answer) => search.selected === answer.id}
            emptyState={
              <EmptyState
                icon={<HelpCircle className="size-5" />}
                title={empty}
              />
            }
          />
        )}
      </div>
      {selected && (
        <AnswerInspector
          key={selected.id}
          answer={selected}
          onClose={() =>
            void navigate({
              search: (prev) => ({ ...prev, selected: undefined }),
            })
          }
        />
      )}
    </div>
  );
}

export default function AdminAnswersPage() {
  const search = useSearch({ from: "/admin/answers" });
  const navigate = useNavigate({ from: "/admin/answers" });
  const tab = search.tab ?? "answers";
  const pages = useQuery(pagesOptions);
  const designPage = pages.data?.pages.find(
    (page) => page.slug === answerPageSlugs.answer,
  );
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <ListToolbar
        title="Answers"
        search={tab === "answers" ? search.q : undefined}
        onSearch={
          tab === "answers"
            ? (q) =>
                void navigate({
                  search: (prev) => ({ ...prev, q: q || undefined }),
                })
            : undefined
        }
        searchLabel="Search answers"
        titleOnPhones={false}
      >
        <nav aria-label="Answers library" className="flex items-center gap-0.5">
          {answersAdminTabs.map((item) => (
            <Link
              key={item}
              to="/admin/answers"
              search={item === "answers" ? {} : { tab: item }}
              aria-current={item === tab ? "page" : undefined}
              className={tabTriggerClass}
            >
              {tabNames[item]}
            </Link>
          ))}
        </nav>
        {tab === "answers" && (
          <>
            {designPage && (
              <Button asChild variant="secondary" className="shrink-0">
                <Link
                  to="/admin/pages/$pageId/edit"
                  params={{ pageId: designPage.id }}
                >
                  <Paintbrush />
                  <span className="max-md:sr-only">Design page</span>
                </Link>
              </Button>
            )}
            <DraftWithAgentDialog />
            <NewAnswerDialog />
          </>
        )}
      </ListToolbar>
      {tab === "answers" && <AnswersTab />}
      {tab === "authors" && <AuthorsTab />}
      {tab === "topics" && <TopicsTab />}
    </div>
  );
}
