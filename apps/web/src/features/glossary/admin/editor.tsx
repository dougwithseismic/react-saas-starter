/*
 * The term editor (PRD 96), full window like the answer editor: the fields
 * and Markdown on the left, the term page as visitors will see it on the
 * right (desktop or phone), rendered by the public page's own view. Drafts
 * save themselves; a published term changes for visitors on Update or ⌘S.
 * A name or alias another term has is refused with that term's name.
 */
import {
  type AdminAnswerSummary,
  type AdminAuthor,
  type AdminGlossarySummary,
  type AdminGlossaryTerm,
  type AdminTopic,
  type AnswerCard,
  type AnswerPage,
  adminGlossaryTermSchema,
  answerCardSchema,
  answerOutline,
  byTermName,
  defaultNextStep,
  type GlossaryCard,
  type GlossaryTermPage,
  glossaryLimits,
  glossaryPublishIssues,
  glossaryTermPath,
} from "@repo/contracts";
import {
  Button,
  ConfirmAction,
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
  Switch,
  Textarea,
  Tooltip,
  TooltipProvider,
  TopBar,
} from "@repo/ui";
import {
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useNavigate, useParams } from "@tanstack/react-router";
import { ArrowLeft, ExternalLink, Monitor, Smartphone } from "lucide-react";
import {
  type MouseEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Loading, QueryError } from "../../../components/query-state";
import { post, remove } from "../../../lib/api";
import { DraftedByAgent } from "../../agent-tools/agent-handoff";
import { filledSources } from "../../answers/admin/draft";
import { Sources } from "../../answers/admin/editor";
import { AnswerStatus, TopicPicker } from "../../answers/admin/fields";
import {
  adminAnswersOptions,
  adminAuthorsOptions,
  adminTopicsOptions,
} from "../../answers/admin/queries";
import { answerOptions } from "../../answers/queries";
import { ChangedElsewhere, SaveStatus } from "../../editor/autosave";
import { MarkdownEditor, outlineHint } from "../../markdown/markdown-editor";
import { useReadOnly } from "../../store/admin/shared";
import { GlossaryTerms } from "../links";
import { glossaryKey, glossaryLinksOptions } from "../queries";
import { TermView } from "../term-view";
import { type TermDraft, useTermDraft } from "./draft";
import { EmbedTerm } from "./embed";
import {
  AliasesField,
  DefinitionCount,
  PickList,
  TermRevisionBar,
  TermSnippet,
} from "./fields";
import {
  adminGlossaryOptions,
  adminTermOptions,
  glossaryAdminKey,
  termPath,
} from "./queries";
import { TermLinkSettings } from "./term-links";
import { TermLanguages } from "./translations";
import { RefreshTermWithAgent } from "./with-agent";

const NO_AUTHOR = "none";

const cardOf = (
  term: AdminGlossarySummary,
  definitions: ReadonlyMap<string, string>,
): GlossaryCard => ({
  slug: term.slug,
  name: term.name,
  aliases: term.aliases,
  shortDefinition: definitions.get(term.id) ?? "",
  topics: term.topics,
  publishedAt: term.publishedAt ?? term.updatedAt,
  updatedAt: term.updatedAt,
});

/** A related answer's card: as published, else what the list knows. */
const answerCardOf = (
  answer: AdminAnswerSummary,
  cards: ReadonlyMap<string, AnswerCard>,
): AnswerCard =>
  cards.get(answer.slug) ?? {
    slug: answer.slug,
    question: answer.question,
    shortAnswer: "",
    topics: answer.topics,
    author: null,
    publishedAt: answer.publishedAt ?? answer.updatedAt,
    updatedAt: answer.updatedAt,
    readingMinutes: 1,
  };

// The related answers' published pages, for their cards' short answers.
const pagesOf = (results: { data?: AnswerPage }[]) =>
  results.flatMap((result) => (result.data ? [result.data] : []));

/** The public page's data, built from the draft for the live preview. */
function previewTerm(
  draft: TermDraft,
  term: AdminGlossaryTerm,
  authors: AdminAuthor[],
  topics: AdminTopic[],
  terms: AdminGlossarySummary[],
  answers: AdminAnswerSummary[],
  definitions: ReadonlyMap<string, string>,
  answerCards: ReadonlyMap<string, AnswerCard>,
): GlossaryTermPage {
  const author = authors.find((item) => item.id === draft.authorId);
  const now = new Date().toISOString();
  // Its neighbours A–Z among the live terms, with it in its place.
  const live = terms
    .filter((item) => item.status === "published" && item.id !== term.id)
    .map((item) => ({ slug: item.slug, name: item.name }));
  const order = [...live, { slug: draft.slug, name: draft.name }].sort(
    byTermName,
  );
  const at = order.findIndex((item) => item.slug === draft.slug);
  return {
    term: {
      id: term.id,
      slug: draft.slug,
      name: draft.name,
      aliases: draft.aliases,
      shortDefinition: draft.shortDefinition,
      body: draft.body,
      topics: draft.topicIds
        .map((id) => topics.find((topic) => topic.id === id))
        .filter((topic): topic is AdminTopic => Boolean(topic))
        .map(({ slug, name }) => ({ slug, name })),
      author: author
        ? {
            slug: author.slug,
            name: author.name,
            role: author.role,
            photoUrl: author.photoUrl,
            bio: author.bio,
            ...(author.bioFormat ? { bioFormat: author.bioFormat } : {}),
            links: author.links,
          }
        : null,
      publishedAt: term.publishedAt ?? now,
      updatedAt: term.publishedAt ? term.updatedAt : now,
      nextStep: draft.nextStep ?? defaultNextStep,
      sources: filledSources(draft.sources).filter((source) =>
        /^https?:\/\/\S+$/i.test(source.url.trim()),
      ),
      linkSkips: draft.linkSkips,
    },
    related: draft.relatedTermIds
      .map((id) => terms.find((item) => item.id === id))
      .filter((item): item is AdminGlossarySummary => Boolean(item))
      .map((item) => cardOf(item, definitions)),
    answers: draft.relatedAnswerIds
      .map((id) => answers.find((item) => item.id === id))
      .filter((item): item is AdminAnswerSummary => Boolean(item))
      .map((item) => answerCardOf(item, answerCards)),
    previous: at > 0 ? (order[at - 1] ?? null) : null,
    next: at >= 0 ? (order[at + 1] ?? null) : null,
  };
}

/** The draft as it would read with the agent's revision published. */
function withRevision(draft: TermDraft, term: AdminGlossaryTerm): TermDraft {
  const revision = term.revision;
  if (!revision) return draft;
  return {
    ...draft,
    name: revision.name,
    aliases: revision.aliases,
    shortDefinition: revision.shortDefinition,
    body: revision.body,
    topicIds: revision.topicIds,
    sources: revision.sources,
  };
}

/** Links in the preview don't leave the editor; anchors still scroll. */
function stayInEditor(event: MouseEvent) {
  const link = (event.target as Element).closest("a");
  if (link && !link.getAttribute("href")?.startsWith("#"))
    event.preventDefault();
}

function Fields({
  term,
  draft,
  update,
  authors,
  topics,
  terms,
  answers,
}: {
  term: AdminGlossaryTerm;
  draft: TermDraft;
  update: (patch: Partial<TermDraft>) => void;
  authors: AdminAuthor[];
  topics: AdminTopic[];
  terms: AdminGlossarySummary[];
  answers: AdminAnswerSummary[];
}) {
  const outline = answerOutline(draft.body);
  const step = draft.nextStep;
  const definition = useRef<HTMLTextAreaElement>(null);
  // A term just created opens at its definition: its name is written.
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, as it opens
  useEffect(() => {
    if (term.status === "draft" && !term.shortDefinition && !term.body)
      definition.current?.focus();
  }, []);
  return (
    <div className="grid gap-0 px-2.5 pb-10">
      <PanelSection title="Term">
        <div className="grid gap-4 pl-1.25">
          <Field label="Name" hint="As people say it, in sentence case.">
            <Input
              value={draft.name}
              maxLength={glossaryLimits.name}
              onChange={(event) => update({ name: event.target.value })}
            />
          </Field>
          <div className="grid gap-2">
            <span className="text-foreground">Also called</span>
            <AliasesField
              name={draft.name}
              value={draft.aliases}
              onChange={(aliases) => update({ aliases })}
            />
            <span className="text-[11px] text-muted-foreground">
              Abbreviations and other names. Mentions of these link here too;
              each one can belong to only one term.
            </span>
          </div>
          <Field
            label="Short definition"
            hint={
              <span className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  What it means, on its own. The hover card and search results
                  show it.
                </span>
                <DefinitionCount text={draft.shortDefinition} />
              </span>
            }
          >
            <Textarea
              ref={definition}
              rows={4}
              value={draft.shortDefinition}
              maxLength={glossaryLimits.shortDefinition}
              onChange={(event) =>
                update({ shortDefinition: event.target.value })
              }
            />
          </Field>
          <div className="grid gap-2">
            <span className="text-foreground">In search results</span>
            <TermSnippet
              name={draft.name}
              slug={draft.slug}
              shortDefinition={draft.shortDefinition}
            />
          </div>
        </div>
      </PanelSection>
      <PanelSection title="Explanation">
        <Field
          className="pl-1.25"
          label="The full explanation"
          htmlFor="term-body"
        >
          <MarkdownEditor
            id="term-body"
            kind="glossary-explanation"
            self={glossaryTermPath(term.slug)}
            label="The full explanation"
            value={draft.body}
            limit={glossaryLimits.body}
            minHeight={280}
            onChange={(body) => update({ body })}
            hint={outlineHint(
              outline,
              "Start a section with a heading. A formula or a worked example helps.",
            )}
          />
        </Field>
      </PanelSection>
      <PanelSection title="Related">
        <div className="grid gap-4 pl-1.25">
          <div className="grid gap-2">
            <span className="text-foreground">Related terms</span>
            <PickList
              label="Related terms"
              placeholder="Add a related term"
              empty="No other terms yet."
              max={glossaryLimits.relatedTerms}
              value={draft.relatedTermIds}
              onChange={(relatedTermIds) => update({ relatedTermIds })}
              items={terms
                .filter((item) => item.id !== term.id)
                .map((item) => ({
                  id: item.id,
                  label: item.name,
                  note: item.status === "draft" ? "Draft" : undefined,
                }))}
            />
            <span className="text-[11px] text-muted-foreground">
              Shown first. Terms the explanation mentions follow, then terms
              that share a topic.
            </span>
          </div>
          <div className="grid gap-2">
            <span className="text-foreground">Related answers</span>
            <PickList
              label="Related answers"
              placeholder="Add an answer"
              empty="No published answers yet."
              max={glossaryLimits.relatedAnswers}
              value={draft.relatedAnswerIds}
              onChange={(relatedAnswerIds) => update({ relatedAnswerIds })}
              items={answers.map((item) => ({
                id: item.id,
                label: item.question,
              }))}
            />
          </div>
        </div>
      </PanelSection>
      <PanelSection
        title="Links to this term"
        action={
          <span className="flex items-center gap-2 pr-1.25 text-muted-foreground">
            Link automatically
            <Switch
              aria-label="Link mentions of this term automatically"
              checked={draft.autoLink}
              onCheckedChange={(autoLink) => update({ autoLink })}
            />
          </span>
        }
      >
        <p className="pl-1.25 text-muted-foreground leading-[1.5]">
          {draft.autoLink
            ? "Once it's published, the first mention of it or an alias on a page links here: in answers, docs, other terms and the site's text."
            : "Off: mentions don't link here. Links someone writes to it still show its card."}
        </p>
      </PanelSection>
      <TermLinkSettings
        what="term"
        on={null}
        skips={draft.linkSkips}
        update={(_on, linkSkips) => update({ linkSkips })}
      />
      <PanelSection title="Sources">
        <Sources
          sources={draft.sources}
          update={(sources) => update({ sources })}
        />
      </PanelSection>
      <PanelSection title="Filing">
        <div className="grid gap-4 pl-1.25">
          <Field label="Author">
            <Select
              value={draft.authorId ?? NO_AUTHOR}
              onValueChange={(value) =>
                update({ authorId: value === NO_AUTHOR ? null : value })
              }
            >
              <SelectTrigger aria-label="Author">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NO_AUTHOR}>No byline</SelectItem>
                {authors.map((author) => (
                  <SelectItem key={author.id} value={author.id}>
                    {author.name}
                    {author.role ? ` · ${author.role}` : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <div className="grid gap-2">
            <span className="text-foreground">Topics</span>
            <TopicPicker
              topics={topics}
              value={draft.topicIds}
              onChange={(topicIds) => update({ topicIds })}
            />
          </div>
          <Field
            label="Address"
            hint={
              term.status === "published" && draft.slug !== term.slug
                ? `${glossaryTermPath(draft.slug || "address")} · the old address will redirect here`
                : glossaryTermPath(draft.slug || "address")
            }
          >
            <Input
              value={draft.slug}
              onChange={(event) => update({ slug: event.target.value })}
            />
          </Field>
        </div>
      </PanelSection>
      <PanelSection
        title="Next step"
        action={
          <span className="flex items-center gap-2 pr-1.25 text-muted-foreground">
            Default
            <Switch
              aria-label="Use the default next step"
              checked={step === null}
              onCheckedChange={(checked) =>
                update({ nextStep: checked ? null : { ...defaultNextStep } })
              }
            />
          </span>
        }
      >
        <div className="grid gap-4 pl-1.25">
          {step === null ? (
            <p className="text-muted-foreground">
              Ends with “{defaultNextStep.label}” ({defaultNextStep.href}).
              Switch off Default to point this term somewhere else.
            </p>
          ) : (
            <>
              <Field label="Text">
                <Textarea
                  rows={2}
                  value={step.text}
                  onChange={(event) =>
                    update({ nextStep: { ...step, text: event.target.value } })
                  }
                />
              </Field>
              <div className="grid grid-cols-2 gap-2.5">
                <Field label="Button">
                  <Input
                    value={step.label}
                    onChange={(event) =>
                      update({
                        nextStep: { ...step, label: event.target.value },
                      })
                    }
                  />
                </Field>
                <Field label="Link to">
                  <Input
                    value={step.href}
                    placeholder="/pricing"
                    onChange={(event) =>
                      update({
                        nextStep: { ...step, href: event.target.value },
                      })
                    }
                  />
                </Field>
              </div>
            </>
          )}
        </div>
      </PanelSection>
    </div>
  );
}

function Editor({
  term,
  authors,
  topics,
  terms,
  answers,
  reload,
}: {
  term: AdminGlossaryTerm;
  authors: AdminAuthor[];
  topics: AdminTopic[];
  terms: AdminGlossarySummary[];
  answers: AdminAnswerSummary[];
  reload: () => Promise<void>;
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const {
    draft,
    update,
    dirty,
    live,
    state,
    error,
    taken,
    conflict,
    save,
    adopt,
    version,
  } = useTermDraft(term);
  const [width, setWidth] = useState<"desktop" | "phone">("desktop");
  const [previewing, setPreviewing] = useState(false);
  const readOnly = useReadOnly();
  const path = termPath(term.id);
  const refresh = (result: AdminGlossaryTerm) => {
    adopt(result);
    queryClient.setQueryData(adminTermOptions(term.id).queryKey, result);
    void queryClient.invalidateQueries({
      queryKey: [...glossaryAdminKey, "list"],
    });
    // Published or not, the linker's list and public pages change.
    void queryClient.invalidateQueries({ queryKey: glossaryKey });
  };
  const publish = useMutation({
    mutationFn: async (action: "publish" | "unpublish") => {
      await save();
      return post(
        `${path}/${action}`,
        adminGlossaryTermSchema,
        action === "publish" ? { baseUpdatedAt: version() } : {},
      );
    },
    onSuccess: refresh,
  });
  const update_ = useMutation({
    mutationFn: save,
    onSuccess: (result) => {
      if (result) refresh(result);
    },
  });
  const destroy = useMutation({
    mutationFn: () => remove(path),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: glossaryAdminKey });
      void queryClient.invalidateQueries({ queryKey: glossaryKey });
      void navigate({ to: "/admin/glossary" });
    },
  });
  const issues = glossaryPublishIssues(draft);
  // Live terms' short definitions, for the related terms' cards.
  const links = useQuery(glossaryLinksOptions).data;
  const definitions = useMemo(
    () =>
      new Map(
        (links?.terms ?? []).map((item) => [item.id, item.shortDefinition]),
      ),
    [links],
  );
  // The related answers as they're published, short answer and all.
  const relatedPages = useQueries({
    queries: draft.relatedAnswerIds.flatMap((id) => {
      const answer = answers.find((item) => item.id === id);
      return answer ? [answerOptions(answer.slug)] : [];
    }),
    combine: pagesOf,
  });
  const answerCards = useMemo(
    () =>
      new Map(
        relatedPages.map((related) => [
          related.answer.slug,
          answerCardSchema.parse(related.answer),
        ]),
      ),
    [relatedPages],
  );
  const showRevision = previewing && term.revision !== null;
  const page = useMemo(
    () =>
      previewTerm(
        showRevision ? withRevision(draft, term) : draft,
        term,
        authors,
        topics,
        terms,
        answers,
        definitions,
        answerCards,
      ),
    [
      draft,
      term,
      authors,
      topics,
      terms,
      answers,
      definitions,
      answerCards,
      showRevision,
    ],
  );
  const skipTerm = useCallback(
    (termId: string) =>
      update({
        linkSkips: draft.linkSkips.includes(termId)
          ? draft.linkSkips
          : [...draft.linkSkips, termId],
      }),
    [update, draft.linkSkips],
  );
  const revisionDone = (result: AdminGlossaryTerm) => {
    refresh(result);
    void reload();
  };
  const back = async () => {
    if (!live) await save().catch(() => undefined);
    await navigate({ to: "/admin/glossary", search: { selected: term.id } });
  };
  // A clash or a taken address: shown above the fields, not just in the bar.
  const refused = taken ? error : null;
  return (
    <TooltipProvider delayDuration={300}>
      <div className="flex h-dvh flex-col bg-background">
        <TopBar
          start={
            <>
              <Tooltip content="Back to the glossary">
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Back to the glossary"
                  onClick={() => void back()}
                >
                  <ArrowLeft />
                </Button>
              </Tooltip>
              <span className="truncate pl-1 font-[550] text-foreground">
                {draft.name || "Untitled term"}
              </span>
            </>
          }
          center={
            <span className="flex items-center gap-1.5">
              <AnswerStatus status={live ? "published" : "draft"} />
              {term.agentDraftedAt && (
                <DraftedByAgent className="max-sm:hidden" />
              )}
            </span>
          }
          end={
            <>
              <SaveStatus
                state={live && dirty && state === "pending" ? "pending" : state}
                // The banner below says why in full.
                error={refused ? "Not saved" : error}
              />
              {live && (
                <Button asChild variant="ghost" size="icon">
                  <a
                    href={glossaryTermPath(term.slug)}
                    target="_blank"
                    rel="noreferrer"
                    aria-label="View live"
                  >
                    <ExternalLink />
                  </a>
                </Button>
              )}
              <EmbedTerm term={term} published={live} />
              {live ? (
                <>
                  <Button
                    variant="secondary"
                    disabled={publish.isPending}
                    onClick={() => publish.mutate("unpublish")}
                  >
                    Unpublish
                  </Button>
                  <Tooltip content="Visitors see the change at once (⌘S)">
                    <Button
                      disabled={!dirty || update_.isPending}
                      onClick={() => update_.mutate()}
                    >
                      {update_.isPending
                        ? "Updating…"
                        : dirty
                          ? "Update"
                          : "Up to date"}
                    </Button>
                  </Tooltip>
                </>
              ) : (
                <Tooltip
                  content={
                    issues[0] ??
                    "Visitors can read it, and mentions link to it, once it's published"
                  }
                >
                  <span>
                    <Button
                      disabled={issues.length > 0 || publish.isPending}
                      onClick={() => publish.mutate("publish")}
                    >
                      {publish.isPending ? "Publishing…" : "Publish"}
                    </Button>
                  </span>
                </Tooltip>
              )}
            </>
          }
        />
        {conflict ? (
          <div className="border-border border-b bg-panel px-2.5 py-2">
            <ChangedElsewhere
              wrap
              reload={reload}
              message="This term changed elsewhere since you opened it (an agent may have redrafted it). Reload to see it; edits you haven't saved are lost."
            />
          </div>
        ) : (
          (refused || publish.error || destroy.error || update_.error) && (
            <div
              className="border-border border-b bg-panel px-2.5 py-1.25"
              data-testid="term-refused"
            >
              <Feedback
                error={
                  refused ??
                  publish.error?.message ??
                  update_.error?.message ??
                  destroy.error?.message
                }
              />
            </div>
          )
        )}
        <TermRevisionBar
          term={term}
          dirty={dirty}
          previewing={showRevision}
          setPreviewing={setPreviewing}
          done={revisionDone}
        />
        <div className="flex min-h-0 flex-1 max-lg:flex-col max-lg:overflow-y-auto">
          <section
            aria-label="Term"
            // Relative, so the fields' visually hidden labels (absolute)
            // scroll with it instead of stretching the page.
            className="relative w-[480px] shrink-0 overflow-y-auto border-border border-r bg-panel max-lg:w-full max-lg:overflow-visible max-lg:border-r-0 max-lg:border-b"
          >
            {live && term.staleDays !== null && !term.revision && (
              <div className="px-2.5">
                <PanelSection title="Refresh with an agent">
                  <div className="pl-1.25">
                    <RefreshTermWithAgent term={term} />
                  </div>
                </PanelSection>
              </div>
            )}
            <Fields
              term={term}
              draft={draft}
              update={update}
              authors={authors}
              topics={topics}
              terms={terms}
              answers={answers}
            />
            {/* Its translations (part B), each in its own editor. */}
            <div className="px-2.5">
              <TermLanguages term={term} readOnly={readOnly} />
            </div>
            <div className="border-border border-t px-5 py-4">
              <ConfirmAction
                title={`Delete "${draft.name || "this term"}"?`}
                description="The term is removed for good. Its address becomes a not found page and mentions stop linking."
                confirmLabel="Delete term"
                disabled={destroy.isPending}
                onConfirm={() => destroy.mutate()}
              >
                Delete term
              </ConfirmAction>
            </div>
          </section>
          <section
            aria-label="Preview"
            className="flex min-w-0 flex-1 flex-col bg-(--fr-canvas,#f3f3f3) max-lg:min-h-[80dvh]"
          >
            <div className="flex h-10 shrink-0 items-center justify-between gap-2.5 border-border border-b bg-panel px-2.5">
              <span className="truncate pl-1.25 text-muted-foreground">
                {showRevision
                  ? "Preview · the agent's revision"
                  : `Preview${live && dirty ? " · not live until you update" : ""}`}
              </span>
              <Segmented
                type="single"
                aria-label="Preview width"
                value={width}
                className="w-auto"
                onValueChange={(value) =>
                  value && setWidth(value as "desktop" | "phone")
                }
              >
                <SegmentedItem
                  value="desktop"
                  className="px-2"
                  aria-label="Desktop"
                >
                  <Monitor />
                </SegmentedItem>
                <SegmentedItem
                  value="phone"
                  className="px-2"
                  aria-label="Phone"
                >
                  <Smartphone />
                </SegmentedItem>
              </Segmented>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-5 max-sm:p-0">
              <div
                data-testid="term-preview"
                onClickCapture={stayInEditor}
                className="site @container/page mx-auto bg-white shadow-sm"
                style={{ maxWidth: width === "phone" ? 390 : 1280 }}
              >
                <GlossaryTerms terms="all">
                  <TermView
                    page={page}
                    preview
                    draft={!live}
                    onSkipTerm={skipTerm}
                  />
                </GlossaryTerms>
              </div>
            </div>
          </section>
        </div>
      </div>
    </TooltipProvider>
  );
}

export default function GlossaryEditorPage() {
  const { termId } = useParams({ from: "/admin/glossary/$termId/edit" });
  const term = useQuery(adminTermOptions(termId));
  const authors = useQuery(adminAuthorsOptions);
  const topics = useQuery(adminTopicsOptions);
  const terms = useQuery(adminGlossaryOptions({}));
  const answers = useQuery(adminAnswersOptions({ status: "published" }));
  const [version, setVersion] = useState(0);
  // Any of them failing leaves the editor without something it shows.
  const queries = [term, authors, topics, terms, answers];
  const failed = queries.find((query) => query.isError);
  if (failed)
    return (
      <div className="grid h-dvh place-items-center p-6">
        <QueryError
          error={failed.error}
          retry={() => {
            for (const query of queries)
              if (query.isError) void query.refetch();
          }}
        />
      </div>
    );
  if (
    !term.data ||
    !authors.data ||
    !topics.data ||
    !terms.data ||
    !answers.data
  )
    return <Loading page />;
  return (
    <Editor
      key={`${term.data.id}:${version}`}
      term={term.data}
      authors={authors.data.authors}
      topics={topics.data.topics}
      terms={terms.data.terms}
      answers={answers.data.answers}
      reload={async () => {
        await Promise.all([term.refetch(), topics.refetch()]);
        setVersion((value) => value + 1);
      }}
    />
  );
}
