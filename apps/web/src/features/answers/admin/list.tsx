/*
 * Admin → Answers (PRD 34): every answer with a status filter and search,
 * plus the authors and topics answers are filed under, each with an
 * inspector. Answers open in the full-window editor.
 */
import {
  type AdminAnswerSummary,
  adminAnswerSchema,
  answerCreateSchema,
  answerPath,
  slugFrom,
} from "@repo/contracts";
import {
  Badge,
  Button,
  ConfirmAction,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  DialogTrigger,
  Feedback,
  Field,
  Input,
  PanelSection,
  Segmented,
  SegmentedItem,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  tabTriggerClass,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { ExternalLink, Pencil, Plus } from "lucide-react";
import { useState } from "react";
import { QueryError } from "../../../components/query-state";
import { post, remove } from "../../../lib/api";
import {
  EmptyRow,
  Fact,
  Inspector,
  ListToolbar,
  SelectableRow,
} from "../../admin/list";
import { formatDay } from "../format";
import { AuthorsTab, TopicsTab } from "./people";
import { adminAnswersOptions, answersAdminKey } from "./queries";
import { type AnswersAdminTab, answersAdminTabs } from "./search";

const tabNames: Record<AnswersAdminTab, string> = {
  answers: "Answers",
  authors: "Authors",
  topics: "Topics",
};

export function AnswerStatus({ status }: { status: "draft" | "published" }) {
  return status === "published" ? (
    <Badge variant="tint">Published</Badge>
  ) : (
    <Badge variant="neutral">Draft</Badge>
  );
}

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
        <Button>
          <Plus />
          New answer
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
      post(`${path}/${action}`, adminAnswerSchema),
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
      </PanelSection>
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

function AnswersTab() {
  const search = useSearch({ from: "/admin/answers" });
  const navigate = useNavigate({ from: "/admin/answers" });
  const list = useQuery(
    adminAnswersOptions({ q: search.q, status: search.status }),
  );
  const answers = list.data?.answers ?? [];
  const counts = list.data?.counts;
  const selected = answers.find((answer) => answer.id === search.selected);
  const filtered = Boolean(search.q || search.status);
  return (
    <div className="flex min-h-0 flex-1">
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex h-12 shrink-0 items-center gap-2.5 border-border border-b px-2.5">
          <Segmented
            type="single"
            aria-label="Status"
            value={search.status ?? "all"}
            className="w-auto"
            onValueChange={(value) =>
              value &&
              void navigate({
                search: (prev) => ({
                  ...prev,
                  status:
                    value === "all"
                      ? undefined
                      : (value as "draft" | "published"),
                }),
              })
            }
          >
            {(["all", "draft", "published"] as const).map((value) => (
              <SegmentedItem key={value} value={value} className="px-2.5">
                {value === "all"
                  ? "All"
                  : value === "draft"
                    ? "Drafts"
                    : "Published"}
                <span className="text-(--fr-text-muted) tabular-nums">
                  {counts?.[value] ?? ""}
                </span>
              </SegmentedItem>
            ))}
          </Segmented>
        </div>
        <div
          className="min-h-0 flex-1 overflow-auto transition-opacity"
          style={{ opacity: list.isPlaceholderData ? 0.6 : 1 }}
        >
          {list.isError ? (
            <div className="p-5">
              <QueryError error={list.error} retry={() => list.refetch()} />
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Question</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="max-lg:hidden">Topics</TableHead>
                  <TableHead className="max-lg:hidden">Author</TableHead>
                  <TableHead className="max-md:hidden">Edited</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {list.data && answers.length === 0 && (
                  <EmptyRow columns={5}>
                    {filtered
                      ? "No answers match."
                      : "No answers yet. Write the first question buyers ask you."}
                  </EmptyRow>
                )}
                {answers.map((answer) => (
                  <SelectableRow
                    key={answer.id}
                    selected={search.selected === answer.id}
                    onSelect={() =>
                      void navigate({
                        search: (prev) => ({ ...prev, selected: answer.id }),
                      })
                    }
                    onDoubleClick={() =>
                      void navigate({
                        to: "/admin/answers/$answerId/edit",
                        params: { answerId: answer.id },
                      })
                    }
                  >
                    <TableCell className="max-w-[420px] truncate text-foreground">
                      {answer.question}
                    </TableCell>
                    <TableCell>
                      <AnswerStatus status={answer.status} />
                    </TableCell>
                    <TableCell className="max-lg:hidden">
                      {answer.topics.map((topic) => topic.name).join(", ") ||
                        "—"}
                    </TableCell>
                    <TableCell className="max-lg:hidden">
                      {answer.authorName ?? "—"}
                    </TableCell>
                    <TableCell className="max-md:hidden">
                      {formatDay(answer.updatedAt)}
                    </TableCell>
                  </SelectableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </div>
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
        {tab === "answers" && <NewAnswerDialog />}
      </ListToolbar>
      {tab === "answers" && <AnswersTab />}
      {tab === "authors" && <AuthorsTab />}
      {tab === "topics" && <TopicsTab />}
    </div>
  );
}
