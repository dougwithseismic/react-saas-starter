/*
 * A term's translation (PRD 96, part B), full window like the answers'
 * (PRD 60): the original's words beside the translation's, and the term page
 * as visitors in that language will see it. The draft saves itself; visitors
 * read it at /<language>/glossary/<slug> once it's published. A connected
 * agent can write the draft instead (get_glossary_term_text,
 * save_glossary_term_translation). A name or alias another term's
 * translation has in that language is refused on its field.
 */
import {
  type AdminAuthor,
  type AdminGlossaryTerm,
  type AdminTopic,
  defaultNextStep,
  type GlossaryTermPage,
  type GlossaryTextKey,
  type GlossaryTranslation,
  type GlossaryTranslationUpdate,
  type GlossaryWords,
  glossaryLimits,
  glossaryTermPath,
  glossaryTextKeys,
  glossaryTranslationIssues,
  glossaryTranslationSchema,
  glossaryTranslationUpdateSchema,
  markdownLinkCounts,
  type SiteLanguageCode,
  sameGlossaryWords,
  siteLanguage,
  termKey,
} from "@repo/contracts";
import {
  Badge,
  Button,
  ConfirmAction,
  Feedback,
  Field,
  Input,
  PanelSection,
  Segmented,
  SegmentedItem,
  Textarea,
  Tooltip,
  TooltipProvider,
  TopBar,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useParams } from "@tanstack/react-router";
import {
  ArrowLeft,
  ChevronRight,
  ExternalLink,
  Monitor,
  Smartphone,
} from "lucide-react";
import {
  type MouseEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Loading, QueryError } from "../../../components/query-state";
import { post } from "../../../lib/api";
import { ApiError } from "../../../lib/auth-client";
import { TranslationStatus } from "../../admin/page-translations";
import {
  AgentPrompt,
  AgentToolMode,
  ConnectClaudeCode,
  DraftedByAgent,
  useAgentTool,
} from "../../agent-tools/agent-handoff";
import { filledSources } from "../../answers/admin/draft";
import {
  adminAuthorsOptions,
  adminTopicsOptions,
} from "../../answers/admin/queries";
import { AnswerMarkdown } from "../../answers/markdown";
import {
  ChangedElsewhere,
  type SaveState,
  SaveStatus,
} from "../../editor/autosave";
import { MarkdownEditor } from "../../markdown/markdown-editor";
import { useReadOnly } from "../../store/admin/shared";
import { TermView } from "../term-view";
import { AliasesField, DefinitionCount } from "./fields";
import {
  adminTermOptions,
  termTranslationOptions,
  termTranslationPath,
  termTranslations,
} from "./queries";
import { refreshTranslations, TermOutdatedBadge } from "./translations";

const saveTool = "save_glossary_term_translation";

type Words = GlossaryWords;
const wordsOf = (words: Words): Words => ({
  name: words.name,
  aliases: words.aliases,
  shortDefinition: words.shortDefinition,
  body: words.body,
});
const fieldLabels: Record<GlossaryTextKey, string> = {
  name: "Name",
  aliases: "Also called",
  shortDefinition: "Short definition",
  body: "Explanation",
};
const differs = (a: Words, b: Words, key: GlossaryTextKey) =>
  key === "aliases"
    ? a.aliases.join("\n") !== b.aliases.join("\n")
    : a[key] !== b[key];
const cleanAliases = (aliases: string[]) =>
  aliases.map((alias) => alias.trim()).filter(Boolean);

/** A name or alias refused because another term's translation has it. */
type Taken = { field: "name" | "aliases" | null; message: string };

/** Which field the refusal names: its message quotes the words. */
function takenOf(cause: unknown, words: Words): Taken | null {
  if (!(cause instanceof ApiError) || cause.code !== "NAME_TAKEN") return null;
  const text = /^"([^"]+)"/.exec(cause.message)?.[1];
  const key = text ? termKey(text) : null;
  const field =
    key === null
      ? null
      : key === termKey(words.name)
        ? "name"
        : words.aliases.some((alias) => termKey(alias) === key)
          ? "aliases"
          : null;
  return { field, message: cause.message };
}

const plural = (count: number, one: string) =>
  `${count} ${one}${count === 1 ? "" : "s"}`;

/** Whether the translation kept the original's links and images. */
function LinkCountNote({
  original,
  translation,
}: {
  original: string;
  translation: string;
}) {
  const before = useMemo(() => markdownLinkCounts(original), [original]);
  const after = useMemo(() => markdownLinkCounts(translation), [translation]);
  if (!translation.trim()) return null;
  const parts: string[] = [];
  if (before.links !== after.links)
    parts.push(
      `The original has ${plural(before.links, "link")}, this has ${after.links}.`,
    );
  if (before.images !== after.images)
    parts.push(
      `The original has ${plural(before.images, "image")}, this has ${after.images}.`,
    );
  if (!parts.length) return null;
  return <span data-testid="translation-link-note">{parts.join(" ")}</span>;
}

/** Saves the translation's draft a moment after each change. */
function useTranslationDraft(
  translation: GlossaryTranslation,
  readOnly: boolean,
) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState(() => wordsOf(translation));
  const [saved, setSaved] = useState(() => wordsOf(translation));
  const [state, setState] = useState<SaveState>("saved");
  const [error, setError] = useState<string | null>(null);
  const [taken, setTaken] = useState<Taken | null>(null);
  const [conflict, setConflict] = useState(false);
  const latest = useRef(draft);
  latest.current = draft;
  const savedRef = useRef(saved);
  savedRef.current = saved;
  const base = useRef(translation.updatedAt);
  const inflight = useRef<Promise<GlossaryTranslation | null> | null>(null);
  const dirty = glossaryTextKeys.some((key) => differs(draft, saved, key));
  const path = termTranslationPath(translation.termId, translation.language);

  const adopt = useCallback(
    (result: GlossaryTranslation) => {
      base.current = result.updatedAt;
      queryClient.setQueryData(
        termTranslationOptions(result.termId, result.language).queryKey,
        result,
      );
      refreshTranslations(queryClient, result.termId);
    },
    [queryClient],
  );
  const version = useCallback(() => base.current, []);

  /** Saves the changed fields, plus anything extra (marking it up to date). */
  const save = useCallback(
    async (
      extra: Partial<GlossaryTranslationUpdate> = {},
    ): Promise<GlossaryTranslation | null> => {
      if (inflight.current) await inflight.current.catch(() => null);
      const snapshot = latest.current;
      const patch: Record<string, unknown> = { ...extra };
      for (const key of glossaryTextKeys)
        if (differs(snapshot, savedRef.current, key))
          patch[key] =
            key === "aliases" ? cleanAliases(snapshot.aliases) : snapshot[key];
      if (Object.keys(patch).length === 0) {
        setState("saved");
        return null;
      }
      const parsed = glossaryTranslationUpdateSchema.safeParse({
        ...patch,
        baseUpdatedAt: base.current,
      });
      if (!parsed.success) {
        const message =
          parsed.error.issues[0]?.message ?? "Check the translation";
        setError(message);
        setTaken(null);
        setState("error");
        throw new Error(message);
      }
      setState("saving");
      const request = post(
        path,
        glossaryTranslationSchema,
        parsed.data,
        "PATCH",
      )
        .then((result) => {
          adopt(result);
          setSaved(snapshot);
          savedRef.current = snapshot;
          setError(null);
          setTaken(null);
          setState(
            glossaryTextKeys.every(
              (key) => !differs(latest.current, snapshot, key),
            )
              ? "saved"
              : "pending",
          );
          return result;
        })
        .catch((cause: Error) => {
          const refused = takenOf(cause, snapshot);
          if (cause instanceof ApiError && cause.status === 409 && !refused)
            setConflict(true);
          setTaken(refused);
          setError(cause.message);
          setState("error");
          throw cause;
        })
        .finally(() => {
          inflight.current = null;
        });
      inflight.current = request;
      return request;
    },
    [path, adopt],
  );

  // biome-ignore lint/correctness/useExhaustiveDependencies: a save changing `state` must not restart the timer
  useEffect(() => {
    if (!dirty) {
      // Back where it was saved: a refusal of the edits undone is moot.
      if (state === "pending" || (state === "error" && !conflict)) {
        setState("saved");
        setError(null);
        setTaken(null);
      }
      return;
    }
    if (state !== "error" && state !== "saving") setState("pending");
    if (conflict || readOnly) return;
    const timer = setTimeout(() => void save().catch(() => undefined), 800);
    return () => clearTimeout(timer);
  }, [draft, dirty, conflict, readOnly, save]);

  useEffect(() => {
    if (!dirty || readOnly) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, readOnly]);

  const update = useCallback(
    (patch: Partial<Words>) => setDraft((prev) => ({ ...prev, ...patch })),
    [],
  );
  return {
    draft,
    update,
    dirty,
    state,
    error,
    taken: state === "error" ? taken : null,
    conflict,
    save,
    adopt,
    version,
  };
}

/** "Translate with an agent": the prompt and the tool's mode. */
function TranslateWithAgent({
  translation,
  language,
}: {
  translation: GlossaryTranslation;
  language: SiteLanguageCode;
}) {
  const { mode, endpoint } = useAgentTool(saveTool);
  const name = siteLanguage(language)?.name ?? language;
  return (
    <div className="grid gap-2.5 pl-1.25" data-testid="translate-with-agent">
      <p className="text-(--fr-text-muted) leading-[1.6]">
        A connected agent, such as Claude Code, can translate this term into{" "}
        {name}. It saves this draft for you to review and publish.
      </p>
      <AgentToolMode name={saveTool} mode={mode} does="save the draft" />
      <AgentPrompt
        prompt={`Use get_glossary_term_text, then save_glossary_term_translation, to translate the glossary term at ${glossaryTermPath(translation.original.slug)} (id ${translation.termId}) into ${name} (language "${language}").`}
      />
      <ConnectClaudeCode endpoint={endpoint} />
    </div>
  );
}

/** The term page in the translation's words; the rest stays the original's. */
function previewOf(
  words: Words,
  translation: GlossaryTranslation,
  term: AdminGlossaryTerm | undefined,
  authors: AdminAuthor[],
  topics: AdminTopic[],
): GlossaryTermPage {
  const author = authors.find((item) => item.id === term?.authorId);
  const now = new Date().toISOString();
  return {
    term: {
      id: translation.termId,
      slug: translation.original.slug,
      name: words.name,
      aliases: cleanAliases(words.aliases),
      shortDefinition: words.shortDefinition,
      body: words.body,
      topics: (term?.topicIds ?? [])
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
      publishedAt: translation.publishedAt ?? now,
      updatedAt: translation.publishedAt ? translation.updatedAt : now,
      nextStep: term?.nextStep ?? defaultNextStep,
      sources: filledSources(term?.sources ?? []).filter((source) =>
        /^https?:\/\/\S+$/i.test(source.url.trim()),
      ),
      linkSkips: term?.linkSkips ?? [],
    },
    related: [],
    answers: [],
    previous: null,
    next: null,
    language: translation.language,
  };
}

/** Links in the preview don't leave the editor; anchors still scroll. */
function stayInEditor(event: MouseEvent) {
  const link = (event.target as Element).closest("a");
  if (link && !link.getAttribute("href")?.startsWith("#"))
    event.preventDefault();
}

/** The original's words for one field, folded above the translation's. */
function Original({
  field,
  words,
  changed,
}: {
  field: GlossaryTextKey;
  words: Words;
  changed: boolean;
}) {
  return (
    <details
      className="group rounded-md border border-border bg-background"
      open={field !== "body"}
    >
      <summary className="cursor-pointer list-none px-2.5 py-1.5 text-(--fr-text-muted)">
        Original
        {changed && <span className="text-amber-700"> · changed</span>}
      </summary>
      {field === "body" && words.body ? (
        <div className="rich-text-read site max-h-96 overflow-y-auto border-border border-t px-2.5 py-2">
          <AnswerMarkdown body={words.body} />
        </div>
      ) : field === "aliases" ? (
        <p className="border-border border-t px-2.5 py-2 text-foreground leading-[1.6]">
          {words.aliases.length ? words.aliases.join(", ") : "—"}
        </p>
      ) : (
        <p className="max-h-60 overflow-y-auto whitespace-pre-wrap border-border border-t px-2.5 py-2 text-foreground leading-[1.6]">
          {words[field] || "—"}
        </p>
      )}
    </details>
  );
}

function TranslationEditor({
  translation,
  term,
  readOnly,
  reload,
}: {
  translation: GlossaryTranslation;
  term: AdminGlossaryTerm | undefined;
  readOnly: boolean;
  reload: () => Promise<void>;
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const authors = useQuery(adminAuthorsOptions).data?.authors ?? [];
  const topics = useQuery(adminTopicsOptions).data?.topics ?? [];
  const {
    draft,
    update,
    dirty,
    state,
    error,
    taken,
    conflict,
    save,
    adopt,
    version,
  } = useTranslationDraft(translation, readOnly);
  const [width, setWidth] = useState<"desktop" | "phone">("desktop");
  const termId = translation.termId;
  const language = translation.language;
  const known = siteLanguage(language);
  const languageName = known?.name ?? language;
  // Saving and publishing put the server's copy in the cache.
  const current =
    useQuery(termTranslationOptions(termId, language)).data ?? translation;
  const original = current.original;
  const outdated = current.outdated;
  const live = current.status === "published";
  const changes = dirty || current.hasUnpublishedChanges;
  const publish = useMutation({
    mutationFn: async (action: "publish" | "unpublish") => {
      await save();
      return action === "publish"
        ? termTranslations.publish(termId, language, version())
        : termTranslations.unpublish(termId, language);
    },
    onSuccess: adopt,
  });
  const markUpToDate = useMutation({
    mutationFn: () => save({ upToDate: true }),
  });
  const destroy = useMutation({
    mutationFn: () => termTranslations.remove(termId, language),
    onSuccess: () => {
      refreshTranslations(queryClient, termId);
      void navigate({
        to: "/admin/glossary/$termId/edit",
        params: { termId },
      });
    },
  });
  // The agent handoff opens while the translation is still a copy of the
  // original; once it's started, it folds away above the fields.
  const [fresh] = useState(() =>
    sameGlossaryWords(wordsOf(translation), wordsOf(translation.original)),
  );
  const cleaned = { ...draft, aliases: cleanAliases(draft.aliases) };
  const untranslated = sameGlossaryWords(cleaned, wordsOf(original));
  const blocked =
    original.status !== "published"
      ? "Publish the term first: a translation goes live beside it"
      : untranslated
        ? `Translate it into ${languageName} first: it still reads like the original`
        : glossaryTranslationIssues(cleaned)[0];
  // A refusal on publishing names a field too.
  const refused = taken ?? takenOf(publish.error, cleaned);
  const page = useMemo(
    () => previewOf(draft, translation, term, authors, topics),
    [draft, translation, term, authors, topics],
  );
  const back = async () => {
    if (!readOnly) await save().catch(() => undefined);
    await navigate({
      to: "/admin/glossary/$termId/edit",
      params: { termId },
    });
  };
  const banner =
    (refused && !refused.field ? refused.message : null) ??
    (refused ? null : publish.error?.message) ??
    markUpToDate.error?.message ??
    destroy.error?.message;
  return (
    <TooltipProvider delayDuration={300}>
      <div className="flex h-dvh flex-col bg-background">
        <TopBar
          stack
          start={
            <>
              <Tooltip content="Back to the term">
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Back to the term"
                  onClick={() => void back()}
                >
                  <ArrowLeft />
                </Button>
              </Tooltip>
              <span className="truncate pl-1 font-[550] text-foreground">
                {draft.name || original.name}
              </span>
              <Badge variant="label" className="ml-1.5 shrink-0">
                {known?.native ?? language}
              </Badge>
            </>
          }
          center={
            <span className="flex items-center gap-1.5">
              <TranslationStatus
                translation={{
                  status: current.status,
                  hasUnpublishedChanges: changes,
                }}
              />
              {current.draftedByAgent && <DraftedByAgent />}
            </span>
          }
          end={
            <>
              {!readOnly && (
                <SaveStatus
                  state={state}
                  // The field says why in full.
                  error={refused?.field ? "Not saved" : error}
                />
              )}
              {live && original.status === "published" && (
                <Button asChild variant="ghost" size="icon">
                  <a
                    href={current.path}
                    target="_blank"
                    rel="noreferrer"
                    aria-label="View live"
                  >
                    <ExternalLink />
                  </a>
                </Button>
              )}
              {!readOnly && live && (
                <Button
                  variant="secondary"
                  disabled={publish.isPending}
                  onClick={() => publish.mutate("unpublish")}
                >
                  Unpublish
                </Button>
              )}
              {!readOnly && (
                <Tooltip
                  content={
                    blocked ??
                    (live
                      ? "Visitors see the changes at once"
                      : `Visitors can read it at ${current.path}`)
                  }
                >
                  <span>
                    <Button
                      disabled={
                        Boolean(blocked) ||
                        publish.isPending ||
                        conflict ||
                        (live && !changes)
                      }
                      onClick={() => publish.mutate("publish")}
                    >
                      {publish.isPending
                        ? "Publishing…"
                        : live
                          ? changes
                            ? "Publish changes"
                            : "Published"
                          : "Publish"}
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
              message="This translation changed elsewhere since you opened it (an agent may have saved a new draft). Reload to see it; edits you haven't saved are lost."
            />
          </div>
        ) : (
          banner && (
            <div
              className="border-border border-b bg-panel px-2.5 py-1.25"
              data-testid="translation-refused"
            >
              <Feedback error={banner} />
            </div>
          )
        )}
        <div className="flex min-h-0 flex-1 max-lg:flex-col max-lg:overflow-y-auto">
          <section
            aria-label="Translation"
            // Relative, so the fields' visually hidden labels (absolute)
            // scroll with it instead of stretching the page.
            className="relative w-[520px] shrink-0 overflow-y-auto border-border border-r bg-panel max-lg:w-full max-lg:overflow-visible max-lg:border-r-0 max-lg:border-b"
          >
            <div className="grid gap-0 px-2.5 pb-10">
              {readOnly && (
                <p
                  role="status"
                  className="mx-1.25 mt-3 rounded-md border border-border bg-background px-3 py-2.5 text-(--fr-text-muted) leading-[1.6]"
                >
                  This is a read-only account: read the translation here, but
                  only the site's admins can change or publish it.
                </p>
              )}
              {outdated.length > 0 && (
                <div
                  role="note"
                  className="mx-1.25 mt-3 grid gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2.5 text-amber-950"
                >
                  <span className="flex items-center gap-2">
                    <TermOutdatedBadge translation={{ outdated }} />
                  </span>
                  <p className="leading-[1.6]">
                    The original's{" "}
                    {outdated
                      .map((key) => fieldLabels[key].toLowerCase())
                      .join(", ")}{" "}
                    changed since this was translated.{" "}
                    {readOnly
                      ? "The translation may need updating."
                      : "Update the translation below (or ask an agent to), then mark it up to date."}
                  </p>
                  {!readOnly && (
                    <Button
                      size="sm"
                      variant="secondary"
                      className="justify-self-start"
                      loading={markUpToDate.isPending}
                      disabled={conflict}
                      onClick={() => markUpToDate.mutate()}
                    >
                      Mark as up to date
                    </Button>
                  )}
                </div>
              )}
              {!readOnly && (
                <details
                  className="group mt-2.5 border-border border-t pb-2.5"
                  open={fresh}
                >
                  <summary className="flex h-12 cursor-pointer list-none items-center gap-1.5 pl-1.25 font-[550] text-foreground">
                    <ChevronRight
                      aria-hidden
                      className="size-3.5 text-(--fr-text-muted) transition-transform group-open:rotate-90"
                    />
                    Translate with an agent
                  </summary>
                  <TranslateWithAgent
                    translation={translation}
                    language={language}
                  />
                </details>
              )}
              <PanelSection title={fieldLabels.name}>
                <div className="grid gap-2.5 pl-1.25">
                  <Original
                    field="name"
                    words={original}
                    changed={outdated.includes("name")}
                  />
                  <Field
                    label={`Name in ${languageName}`}
                    hint="As people who speak it say it, in sentence case."
                    error={refused?.field === "name" ? refused.message : null}
                  >
                    <Input
                      lang={known?.tag ?? language}
                      value={draft.name}
                      maxLength={glossaryLimits.name}
                      readOnly={readOnly}
                      spellCheck
                      aria-invalid={refused?.field === "name" || undefined}
                      onChange={(event) => update({ name: event.target.value })}
                    />
                  </Field>
                </div>
              </PanelSection>
              <PanelSection title={fieldLabels.aliases}>
                <div className="grid gap-2.5 pl-1.25">
                  <Original
                    field="aliases"
                    words={original}
                    changed={outdated.includes("aliases")}
                  />
                  <div className="grid gap-2" data-testid="translation-aliases">
                    <span className="text-foreground">
                      Also called in {languageName}
                    </span>
                    {readOnly ? (
                      <p className="text-foreground">
                        {draft.aliases.length ? draft.aliases.join(", ") : "—"}
                      </p>
                    ) : (
                      <AliasesField
                        name={draft.name}
                        value={draft.aliases}
                        onChange={(aliases) => update({ aliases })}
                      />
                    )}
                    {refused?.field === "aliases" ? (
                      <span
                        className="text-[11px] text-destructive"
                        role="alert"
                      >
                        {refused.message}
                      </span>
                    ) : (
                      <span className="text-[11px] text-muted-foreground">
                        Keep an abbreviation when it's used in {languageName}{" "}
                        too. Each one links to a single term in that language.
                      </span>
                    )}
                  </div>
                </div>
              </PanelSection>
              <PanelSection title={fieldLabels.shortDefinition}>
                <div className="grid gap-2.5 pl-1.25">
                  <Original
                    field="shortDefinition"
                    words={original}
                    changed={outdated.includes("shortDefinition")}
                  />
                  <Field
                    label={`Short definition in ${languageName}`}
                    hint={<DefinitionCount text={draft.shortDefinition} />}
                  >
                    <Textarea
                      lang={known?.tag ?? language}
                      rows={4}
                      value={draft.shortDefinition}
                      maxLength={glossaryLimits.shortDefinition}
                      readOnly={readOnly}
                      spellCheck
                      onChange={(event) =>
                        update({ shortDefinition: event.target.value })
                      }
                    />
                  </Field>
                </div>
              </PanelSection>
              <PanelSection title={fieldLabels.body}>
                <div className="grid gap-2.5 pl-1.25">
                  <Original
                    field="body"
                    words={original}
                    changed={outdated.includes("body")}
                  />
                  <Field
                    label={`Explanation in ${languageName}`}
                    htmlFor="translation-body"
                  >
                    <MarkdownEditor
                      id="translation-body"
                      kind="glossary-explanation"
                      self={glossaryTermPath(original.slug, language)}
                      label={`Explanation in ${languageName}`}
                      lang={known?.tag ?? language}
                      value={draft.body}
                      limit={glossaryLimits.body}
                      minHeight={280}
                      readOnly={readOnly}
                      onChange={(body) => update({ body })}
                      hint="Keep every link and image as the original has it."
                      note={
                        <LinkCountNote
                          original={original.body}
                          translation={draft.body}
                        />
                      }
                    />
                  </Field>
                </div>
              </PanelSection>
            </div>
            {!readOnly && (
              <div className="border-border border-t px-5 py-4">
                <ConfirmAction
                  title={`Delete the ${languageName} translation?`}
                  description={`The translation is removed for good. Its address becomes a not found page, and mentions on ${languageName} pages stop linking to it.`}
                  confirmLabel="Delete translation"
                  disabled={destroy.isPending}
                  onConfirm={() => destroy.mutate()}
                >
                  Delete translation
                </ConfirmAction>
              </div>
            )}
          </section>
          <section
            aria-label="Preview"
            className="flex min-w-0 flex-1 flex-col bg-(--fr-canvas,#f3f3f3) max-lg:min-h-[80dvh]"
          >
            <div className="flex h-10 shrink-0 items-center justify-between gap-2.5 border-border border-b bg-panel px-2.5">
              <span className="truncate pl-1.25 text-muted-foreground">
                Preview · {current.path}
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
                data-testid="translation-preview"
                lang={known?.tag ?? language}
                onClickCapture={stayInEditor}
                className="site @container/page mx-auto bg-white shadow-sm"
                style={{ maxWidth: width === "phone" ? 390 : 1280 }}
              >
                <TermView page={page} preview draft={!live} />
              </div>
            </div>
          </section>
        </div>
      </div>
    </TooltipProvider>
  );
}

export default function GlossaryTranslationPage() {
  const { termId, language } = useParams({
    from: "/admin/glossary/$termId/translations/$language",
  });
  const readOnly = useReadOnly();
  const translation = useQuery(termTranslationOptions(termId, language));
  // The original's topics, author and next step, for the preview.
  const term = useQuery(adminTermOptions(termId));
  const [version, setVersion] = useState(0);
  if (translation.error)
    return (
      <div className="grid h-dvh place-items-center p-6">
        <QueryError
          error={translation.error}
          retry={() => void translation.refetch()}
        />
      </div>
    );
  if (!translation.data || term.isPending) return <Loading page />;
  return (
    <TranslationEditor
      key={`${termId}:${language}:${version}`}
      translation={translation.data}
      term={term.data}
      readOnly={readOnly}
      reload={async () => {
        await Promise.all([translation.refetch(), term.refetch()]);
        setVersion((value) => value + 1);
      }}
    />
  );
}
