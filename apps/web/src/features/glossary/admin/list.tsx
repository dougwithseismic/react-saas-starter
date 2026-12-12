/*
 * Admin → Glossary (PRD 96), like Admin → Answers: every term A–Z with a
 * status filter, a letter filter and search, all in the URL, and an
 * inspector with the term's views, the clicks its links earned and the
 * pages that link to it. "Missing" lists what visitors searched the glossary
 * for and didn't find. Terms open in the full-window editor.
 */
import {
  type AdminGlossarySummary,
  adminGlossaryTermSchema,
  type GlossaryLetter,
  glossaryCreateSchema,
  glossaryPageSlugs,
  glossaryTermPath,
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import {
  BookOpen,
  Bot,
  Download,
  ExternalLink,
  FileUp,
  Paintbrush,
  Pencil,
  Plus,
  SearchX,
} from "lucide-react";
import { useMemo, useState } from "react";
import { QueryError } from "../../../components/query-state";
import { post, remove } from "../../../lib/api";
import { relativeTime } from "../../account/shared";
import { Fact, Inspector, ListToolbar, Tile } from "../../admin/list";
import { pagesOptions } from "../../admin/queries";
import { DraftedByAgent } from "../../agent-tools/agent-handoff";
import { AnswerStatus } from "../../answers/admin/fields";
import { formatDay } from "../../answers/format";
import {
  adminGlossaryOptions,
  glossaryAdminKey,
  glossaryExportUrl,
  glossaryMissingOptions,
  termPath,
  termResultsOptions,
} from "./queries";
import { DraftTermWithAgentDialog, RefreshTermWithAgent } from "./with-agent";

const filters = [
  { value: "all", label: "All" },
  { value: "draft", label: "Drafts" },
  { value: "published", label: "Published" },
  { value: "agent", label: "Agent drafts" },
  { value: "stale", label: "Stale" },
] as const;
type Filter = (typeof filters)[number]["value"];
const ANY_LETTER = "any";

function StaleBadge({ term }: { term: AdminGlossarySummary }) {
  if (term.staleDays === null) return null;
  return (
    <Badge variant="warning" title={`Not edited for ${term.staleDays} days`}>
      Stale · {term.staleDays}d
    </Badge>
  );
}

/** New term: a name and its address. `name` starts it on a searched word. */
function NewTermDialog({
  open,
  name: initial,
  onOpenChange,
}: {
  open: boolean;
  name: string;
  onOpenChange: (open: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [name, setName] = useState(initial);
  const [slug, setSlug] = useState(slugFrom(initial));
  const [slugEdited, setSlugEdited] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [seen, setSeen] = useState(initial);
  // Opened again on another word: start from it.
  if (seen !== initial) {
    setSeen(initial);
    setName(initial);
    setSlug(slugFrom(initial));
    setSlugEdited(false);
  }
  const create = useMutation({
    mutationFn: (input: { name: string; slug: string }) =>
      post("/api/admin/glossary", adminGlossaryTermSchema, input),
    onSuccess: (term) => {
      void queryClient.invalidateQueries({ queryKey: glossaryAdminKey });
      onOpenChange(false);
      void navigate({
        to: "/admin/glossary/$termId/edit",
        params: { termId: term.id },
      });
    },
  });
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
        if (!next) {
          setName(initial);
          setSlug(slugFrom(initial));
          setSlugEdited(false);
          setError(null);
          create.reset();
        }
      }}
    >
      <DialogContent>
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            const parsed = glossaryCreateSchema.safeParse({ name, slug });
            if (!parsed.success) {
              setError(parsed.error.issues[0]?.message ?? "Check the term");
              return;
            }
            setError(null);
            create.mutate(parsed.data);
          }}
        >
          <div className="grid gap-1">
            <DialogTitle>New term</DialogTitle>
            <DialogDescription>
              Name it the way your buyers say it. It starts as a draft, and
              mentions link to it once it's published.
            </DialogDescription>
          </div>
          <Field label="Term">
            <Input
              autoFocus
              placeholder="Monthly recurring revenue"
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                if (!slugEdited) setSlug(slugFrom(event.target.value));
              }}
            />
          </Field>
          <Field label="Address" hint={glossaryTermPath(slug || "your-term")}>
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
            <Button variant="secondary" onClick={() => onOpenChange(false)}>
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

/** What visitors searched the glossary for and didn't find. */
function MissingDialog({ onWrite }: { onWrite: (name: string) => void }) {
  const [open, setOpen] = useState(false);
  const missing = useQuery({ ...glossaryMissingOptions, enabled: open });
  const searches = missing.data?.searches ?? [];
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="ghost" className="shrink-0">
          <SearchX />
          <span className="max-md:sr-only">Missing</span>
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-[560px]">
        <div className="grid gap-4">
          <div className="grid gap-1">
            <DialogTitle>Searched for but missing</DialogTitle>
            <DialogDescription>
              What at least three visitors typed into the glossary's search in
              the last {missing.data?.days ?? 90} days and found nothing, most
              asked first. Each one may be a term worth writing.
            </DialogDescription>
          </div>
          {missing.isError ? (
            <QueryError error={missing.error} retry={() => missing.refetch()} />
          ) : !missing.data ? (
            <p className="text-muted-foreground">Loading…</p>
          ) : searches.length === 0 ? (
            <p className="rounded-(--fr-radius) bg-(--fr-input) p-3 text-muted-foreground leading-[1.6]">
              Nothing yet. Searches that find no term show here once visitors
              use the search on /glossary.
            </p>
          ) : (
            <ul className="grid max-h-[50dvh] gap-0.5 overflow-y-auto">
              {searches.map((search) => (
                <li
                  key={search.q}
                  className="flex items-center gap-2.5 rounded-(--fr-radius) px-2 py-1.5 hover:bg-(--fr-input)"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-foreground">
                      “{search.q}”
                    </span>
                    <span className="text-(--fr-text-muted)">
                      {search.visitors}{" "}
                      {search.visitors === 1 ? "visitor" : "visitors"} · last{" "}
                      {relativeTime(search.lastSearchedAt)}
                    </span>
                  </span>
                  <DraftTermWithAgentDialog
                    term={search.q}
                    searched
                    trigger={
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Draft "${search.q}" with an agent`}
                      >
                        <Bot />
                      </Button>
                    }
                  />
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setOpen(false);
                      onWrite(search.q);
                    }}
                  >
                    Write it
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

const kindLabel = {
  answer: "Answer",
  term: "Term",
  doc: "Doc",
  page: "Page",
} as const;

/** Views, link clicks and the pages that link to the term. */
function TermResults({ term }: { term: AdminGlossarySummary }) {
  const results = useQuery(termResultsOptions(term.id));
  if (results.isError)
    return (
      <div className="pl-2.5">
        <QueryError error={results.error} retry={() => results.refetch()} />
      </div>
    );
  const data = results.data;
  return (
    // One column that never grows past the panel, so long titles truncate.
    <div className="grid grid-cols-1 gap-2.5 pl-2.5" data-testid="term-results">
      <div className="grid grid-cols-2 gap-1.5">
        <Tile
          label="Views"
          value={data ? data.views.toLocaleString("en-GB") : "…"}
          hint={data ? `Last ${data.days} days` : undefined}
        />
        <Tile
          label="Link clicks"
          value={data ? data.clicks.toLocaleString("en-GB") : "…"}
          hint="Term links and cards"
        />
      </div>
      {data && (
        <div className="grid grid-cols-1 gap-1">
          <span className="text-label">
            Linked from {data.linkedFrom.length}{" "}
            {data.linkedFrom.length === 1 ? "page" : "pages"}
          </span>
          {data.linkedFrom.length === 0 ? (
            <p className="text-(--fr-text-muted) leading-[1.5]">
              {term.status === "published"
                ? term.autoLink
                  ? "Nothing mentions it yet. Mentions in answers, docs, other terms and pages link here."
                  : "Link automatically is off, so only links you add point here."
                : "Mentions link here once it's published."}
            </p>
          ) : (
            <ul className="grid grid-cols-1 gap-0.5">
              {data.linkedFrom.slice(0, 12).map((item) => (
                <li
                  key={item.path}
                  className="flex items-center justify-between gap-2"
                >
                  <a
                    href={item.path}
                    target="_blank"
                    rel="noreferrer"
                    className="min-w-0 truncate text-foreground hover:underline"
                  >
                    {item.title}
                  </a>
                  <span className="shrink-0 text-(--fr-text-muted)">
                    {kindLabel[item.kind]}
                  </span>
                </li>
              ))}
              {data.linkedFrom.length > 12 && (
                <li className="text-(--fr-text-muted)">
                  and {data.linkedFrom.length - 12} more
                </li>
              )}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

function TermInspector({
  term,
  onClose,
}: {
  term: AdminGlossarySummary;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const path = termPath(term.id);
  const done = () =>
    void queryClient.invalidateQueries({ queryKey: glossaryAdminKey });
  const publish = useMutation({
    mutationFn: (action: "publish" | "unpublish") =>
      post(
        `${path}/${action}`,
        adminGlossaryTermSchema,
        action === "publish" ? { baseUpdatedAt: term.updatedAt } : {},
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
    <Inspector title={term.name} onClose={onClose}>
      <PanelSection title="Term">
        <Fact label="Address">{glossaryTermPath(term.slug)}</Fact>
        <Fact label="Status">
          <AnswerStatus status={term.status} />
        </Fact>
        <Fact label="Also called">{term.aliases.join(", ") || "—"}</Fact>
        <Fact label="Links">
          {term.autoLink ? "Automatic" : "Only links you add"}
        </Fact>
        <Fact label="Topics">
          {term.topics.map((topic) => topic.name).join(", ") || "—"}
        </Fact>
        <Fact label="Author">{term.authorName ?? "—"}</Fact>
        <Fact label="Words">{term.words}</Fact>
        <Fact label="Edited">{formatDay(term.updatedAt)}</Fact>
        {term.draftedByAgent && (
          <Fact label="Written by">
            <span className="flex flex-wrap items-center justify-end gap-1.5">
              <DraftedByAgent short />
              {term.revisionWaiting && (
                <Badge variant="warning">Revision to review</Badge>
              )}
            </span>
          </Fact>
        )}
      </PanelSection>
      {term.status === "published" && (
        <PanelSection title="Results">
          <TermResults term={term} />
        </PanelSection>
      )}
      {term.staleDays !== null && !term.revisionWaiting && (
        <PanelSection title="Refresh with an agent">
          <div className="pl-2.5">
            <RefreshTermWithAgent term={term} />
          </div>
        </PanelSection>
      )}
      <PanelSection title="Actions">
        <div className="grid gap-2.5 pl-2.5">
          <Button asChild>
            <Link
              to="/admin/glossary/$termId/edit"
              params={{ termId: term.id }}
            >
              <Pencil />
              Edit term
            </Link>
          </Button>
          {term.status === "published" ? (
            <>
              <Button asChild variant="secondary">
                <a
                  href={glossaryTermPath(term.slug)}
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
            title={`Delete "${term.name}"?`}
            description="The term is removed for good. Its address becomes a not found page and mentions stop linking."
            confirmLabel="Delete term"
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

function GlossaryDesignButton() {
  const pages = useQuery(pagesOptions);
  const designPage = pages.data?.pages.find(
    (page) => page.slug === glossaryPageSlugs.term,
  );
  if (!designPage) return null;
  return (
    <Button asChild variant="secondary" className="shrink-0">
      <Link to="/admin/pages/$pageId/edit" params={{ pageId: designPage.id }}>
        <Paintbrush />
        <span className="max-md:sr-only">Design page</span>
      </Link>
    </Button>
  );
}

const termCol = createDataTableColumnHelper<AdminGlossarySummary>();

export default function AdminGlossaryPage() {
  const search = useSearch({ from: "/admin/glossary" });
  const navigate = useNavigate({ from: "/admin/glossary" });
  const [creating, setCreating] = useState<string | null>(null);
  const list = useQuery(
    adminGlossaryOptions({
      q: search.q,
      status: search.status,
      show: search.show,
      letter: search.letter,
    }),
  );
  const terms = list.data?.terms ?? [];
  const counts = list.data?.counts;
  const letters = list.data?.letters ?? [];
  const selected = terms.find((term) => term.id === search.selected);
  const filter: Filter = search.show ?? search.status ?? "all";
  const filtered = Boolean(search.q || search.letter || filter !== "all");
  const empty =
    filter === "agent" && !search.q
      ? "No agent drafts waiting. Draft with an agent to start one."
      : filter === "stale" && !search.q
        ? "Nothing is stale. Every published term was edited recently."
        : filtered
          ? "No terms match."
          : "No terms yet. Define the first word your buyers ask about.";

  const columns = useMemo(
    () => [
      termCol.accessor("name", {
        header: "Term",
        cell: ({ row }) => {
          const term = row.original;
          return (
            // biome-ignore lint/a11y/noStaticElementInteractions: double-click shortcut to open editor; row click/keyboard handled by DataTable
            <span
              className="block max-w-[320px] truncate font-[550] text-foreground"
              onDoubleClick={() =>
                void navigate({
                  to: "/admin/glossary/$termId/edit",
                  params: { termId: term.id },
                })
              }
            >
              {term.name}
            </span>
          );
        },
      }),
      termCol.accessor("status", {
        header: "Status",
        cell: ({ row }) => {
          const term = row.original;
          return (
            <span className="flex items-center gap-1.5">
              <AnswerStatus status={term.status} />
              {term.draftedByAgent && <DraftedByAgent short />}
              <StaleBadge term={term} />
            </span>
          );
        },
      }),
      termCol.accessor((term) => term.aliases.join(", "), {
        id: "aliases",
        header: "Also called",
        cell: (info) => (
          <span className="block max-w-[220px] truncate text-(--fr-text-muted)">
            {info.getValue() || "—"}
          </span>
        ),
      }),
      termCol.accessor(
        (term) => term.topics.map((topic) => topic.name).join(", "),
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
      termCol.accessor("updatedAt", {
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
    <div className="flex min-h-0 flex-1 flex-col">
      <ListToolbar
        title="Glossary"
        search={search.q}
        onSearch={(q) =>
          void navigate({ search: (prev) => ({ ...prev, q: q || undefined }) })
        }
        searchLabel="Search terms"
        titleOnPhones={false}
      >
        <GlossaryDesignButton />
        <MissingDialog onWrite={setCreating} />
        {/* Import from a CSV, Framer or Webflow, and every term as CSV
            (part B). */}
        <Button asChild variant="ghost" className="shrink-0">
          <Link to="/admin/glossary/import">
            <FileUp />
            <span className="max-md:sr-only">Import</span>
          </Link>
        </Button>
        <Button asChild variant="ghost" className="shrink-0">
          <a href={glossaryExportUrl} download>
            <Download />
            <span className="max-md:sr-only">Export CSV</span>
          </a>
        </Button>
        <DraftTermWithAgentDialog />
        <Button className="shrink-0" onClick={() => setCreating("")}>
          <Plus />
          <span className="max-sm:sr-only">New term</span>
        </Button>
      </ListToolbar>
      <NewTermDialog
        open={creating !== null}
        name={creating ?? ""}
        onOpenChange={(open) => !open && setCreating(null)}
      />
      <div className="flex min-h-0 flex-1">
        <div className="min-h-0 min-w-0 flex-1 overflow-auto p-5 max-sm:p-3">
          {list.isError ? (
            <QueryError error={list.error} retry={() => list.refetch()} />
          ) : (
            <DataTable
              data={terms}
              columns={columns}
              getRowId={(term) => term.id}
              ariaLabel="Glossary terms"
              pageSize={10}
              loading={list.isPending || list.isPlaceholderData}
              toolbar={
                <div className="flex flex-wrap items-center gap-2">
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
                  <div className="w-28 shrink-0">
                    <Select
                      value={search.letter ?? ANY_LETTER}
                      onValueChange={(value) =>
                        void navigate({
                          search: (prev) => ({
                            ...prev,
                            letter:
                              value === ANY_LETTER
                                ? undefined
                                : (value as GlossaryLetter),
                          }),
                        })
                      }
                    >
                      <SelectTrigger
                        aria-label="Letter"
                        className="h-8 text-[12px]"
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={ANY_LETTER}>A–Z</SelectItem>
                        {letters.map((letter) => (
                          <SelectItem key={letter} value={letter}>
                            {letter === "#" ? "0–9 and others" : letter}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              }
              onRowClick={(term) =>
                void navigate({
                  search: (prev) => ({ ...prev, selected: term.id }),
                })
              }
              isRowSelected={(term) => search.selected === term.id}
              emptyState={
                <EmptyState
                  icon={<BookOpen className="size-5" />}
                  title={empty}
                />
              }
            />
          )}
        </div>
        {selected && (
          <TermInspector
            key={selected.id}
            term={selected}
            onClose={() =>
              void navigate({
                search: (prev) => ({ ...prev, selected: undefined }),
              })
            }
          />
        )}
      </div>
    </div>
  );
}
