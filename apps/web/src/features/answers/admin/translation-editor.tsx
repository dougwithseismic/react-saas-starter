/*
 * An answer's translation (PRD 60), full window like the answer editor: the
 * original's words beside the translation's, and the translated page as
 * visitors will see it. The translation's draft saves itself; visitors see
 * it at /<language>/answers/<slug> once it's published. A connected agent
 * can write the draft instead (get_answer_text, save_answer_translation).
 */
import {
  type AdminAnswer,
  type AnswerTextKey,
  type AnswerTranslation,
  type AnswerTranslationUpdate,
  answerLimits,
  answerPath,
  answerTextKeys,
  answerTranslationSchema,
  answerTranslationUpdateSchema,
  markdownLinkCounts,
  publishIssues,
  type SiteLanguageCode,
  siteLanguage,
} from "@repo/contracts";
import {
  Badge,
  Button,
  ConfirmAction,
  Feedback,
  Field,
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
import { post, remove } from "../../../lib/api";
import { ApiError } from "../../../lib/auth-client";
import { TranslationStatus } from "../../admin/page-translations";
import {
  AgentPrompt,
  AgentToolMode,
  ConnectClaudeCode,
  DraftedByAgent,
  useAgentTool,
} from "../../agent-tools/agent-handoff";
import {
  ChangedElsewhere,
  type SaveState,
  SaveStatus,
} from "../../editor/autosave";
import { MarkdownEditor } from "../../markdown/markdown-editor";
import { AnswerView } from "../answer-view";
import { AnswerMarkdown } from "../markdown";
import { draftOf } from "./draft";
import { previewPage } from "./editor";
import { WordCount } from "./fields";
import {
  adminAnswerOptions,
  adminAuthorsOptions,
  adminTopicsOptions,
  answersAdminKey,
  answerTranslationOptions,
  answerTranslationPath,
} from "./queries";
import { OutdatedBadge } from "./translations";

const saveTool = "save_answer_translation";

type Words = Pick<AnswerTranslation, AnswerTextKey>;
const wordsOf = (translation: AnswerTranslation): Words => ({
  question: translation.question,
  shortAnswer: translation.shortAnswer,
  body: translation.body,
});
const fieldLabels: Record<AnswerTextKey, string> = {
  question: "Question",
  shortAnswer: "Short answer",
  body: "The full answer",
};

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
function useTranslationDraft(translation: AnswerTranslation) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState(() => wordsOf(translation));
  const [saved, setSaved] = useState(() => wordsOf(translation));
  const [state, setState] = useState<SaveState>("saved");
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const latest = useRef(draft);
  latest.current = draft;
  const savedRef = useRef(saved);
  savedRef.current = saved;
  const base = useRef(translation.updatedAt);
  const inflight = useRef<Promise<AnswerTranslation | null> | null>(null);
  const dirty = answerTextKeys.some((key) => draft[key] !== saved[key]);
  const path = answerTranslationPath(
    translation.answerId,
    translation.language,
  );

  const adopt = useCallback(
    (result: AnswerTranslation) => {
      base.current = result.updatedAt;
      queryClient.setQueryData(
        answerTranslationOptions(result.answerId, result.language).queryKey,
        result,
      );
      void queryClient.invalidateQueries({
        queryKey: [...answersAdminKey, "translations", result.answerId],
        exact: true,
      });
    },
    [queryClient],
  );
  const version = useCallback(() => base.current, []);

  /** Saves the changed fields, plus anything extra (marking it up to date). */
  const save = useCallback(
    async (
      extra: Partial<AnswerTranslationUpdate> = {},
    ): Promise<AnswerTranslation | null> => {
      if (inflight.current) await inflight.current.catch(() => null);
      const snapshot = latest.current;
      const patch: Record<string, unknown> = { ...extra };
      for (const key of answerTextKeys)
        if (snapshot[key] !== savedRef.current[key]) patch[key] = snapshot[key];
      if (Object.keys(patch).length === 0) {
        setState("saved");
        return null;
      }
      const parsed = answerTranslationUpdateSchema.safeParse({
        ...patch,
        baseUpdatedAt: base.current,
      });
      if (!parsed.success) {
        const message =
          parsed.error.issues[0]?.message ?? "Check the translation";
        setError(message);
        setState("error");
        throw new Error(message);
      }
      setState("saving");
      const request = post(path, answerTranslationSchema, parsed.data, "PATCH")
        .then((result) => {
          adopt(result);
          setSaved(snapshot);
          savedRef.current = snapshot;
          setError(null);
          setState(
            answerTextKeys.every((key) => latest.current[key] === snapshot[key])
              ? "saved"
              : "pending",
          );
          return result;
        })
        .catch((cause: Error) => {
          if (cause instanceof ApiError && cause.status === 409)
            setConflict(true);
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
      if (state === "pending") setState("saved");
      return;
    }
    if (state !== "error" && state !== "saving") setState("pending");
    if (conflict) return;
    const timer = setTimeout(() => void save().catch(() => undefined), 800);
    return () => clearTimeout(timer);
  }, [draft, dirty, conflict, save]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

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
    conflict,
    save,
    adopt,
    version,
  };
}

/** "Translate with an agent": the prompt and the tool's mode. */
function TranslateWithAgent({
  answer,
  language,
}: {
  answer: AdminAnswer;
  language: SiteLanguageCode;
}) {
  const { mode, endpoint } = useAgentTool(saveTool);
  const name = siteLanguage(language)?.name ?? language;
  return (
    <div className="grid gap-2.5 pl-1.25" data-testid="translate-with-agent">
      <p className="text-(--fr-text-muted) leading-[1.6]">
        A connected agent, such as Claude Code, can translate this answer into{" "}
        {name}. It saves this draft for you to review and publish.
      </p>
      <AgentToolMode name={saveTool} mode={mode} does="save the draft" />
      <AgentPrompt
        prompt={`Use get_answer_text, then save_answer_translation, to translate the answer at ${answerPath(answer.slug)} (id ${answer.id}) into ${name}.`}
      />
      <ConnectClaudeCode endpoint={endpoint} />
    </div>
  );
}

/** Links in the preview don't leave the editor; anchors still scroll. */
function stayInEditor(event: MouseEvent) {
  const link = (event.target as Element).closest("a");
  if (link && !link.getAttribute("href")?.startsWith("#"))
    event.preventDefault();
}

function TranslationEditor({
  answer,
  translation,
  reload,
}: {
  answer: AdminAnswer;
  translation: AnswerTranslation;
  reload: () => Promise<void>;
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const authors = useQuery(adminAuthorsOptions).data?.authors ?? [];
  const topics = useQuery(adminTopicsOptions).data?.topics ?? [];
  const { draft, update, dirty, state, error, conflict, save, adopt, version } =
    useTranslationDraft(translation);
  const [width, setWidth] = useState<"desktop" | "phone">("desktop");
  const language = translation.language;
  const known = siteLanguage(language);
  const path = answerTranslationPath(answer.id, language);
  // Saving and publishing put the server's copy in the cache.
  const current =
    useQuery(answerTranslationOptions(answer.id, language)).data ?? translation;
  const outdated = current.outdated;
  const live = current.status === "published";
  const changes = dirty || current.hasUnpublishedChanges;
  const publish = useMutation({
    mutationFn: async (action: "publish" | "unpublish") => {
      await save();
      return post(
        `${path}/${action}`,
        answerTranslationSchema,
        action === "publish" ? { baseUpdatedAt: version() } : {},
      );
    },
    onSuccess: adopt,
  });
  const markUpToDate = useMutation({
    mutationFn: () => save({ upToDate: true }),
  });
  const destroy = useMutation({
    mutationFn: () => remove(path),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: [...answersAdminKey, "translations", answer.id],
      });
      void navigate({
        to: "/admin/answers/$answerId/edit",
        params: { answerId: answer.id },
      });
    },
  });
  // The agent handoff opens while the translation is still a copy of the
  // original; once it's started, it folds away above the fields.
  const [fresh] = useState(() =>
    answerTextKeys.every((key) => translation[key] === answer[key]),
  );
  const issues = publishIssues(draft);
  const untranslated = answerTextKeys.every(
    (key) => draft[key] === answer[key],
  );
  const blocked =
    answer.status !== "published"
      ? "Publish the answer first: a translation goes live with it"
      : untranslated
        ? `Translate it into ${known?.name ?? language} first: it still reads like the original`
        : issues[0];
  const page = useMemo(() => {
    const preview = previewPage(
      { ...draftOf(answer), ...draft },
      answer,
      authors,
      topics,
    );
    return { ...preview, language };
  }, [answer, draft, authors, topics, language]);
  const back = async () => {
    await save().catch(() => undefined);
    await navigate({
      to: "/admin/answers/$answerId/edit",
      params: { answerId: answer.id },
    });
  };
  return (
    <TooltipProvider delayDuration={300}>
      <div className="flex h-dvh flex-col bg-background">
        <TopBar
          start={
            <>
              <Tooltip content="Back to the answer">
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Back to the answer"
                  onClick={() => void back()}
                >
                  <ArrowLeft />
                </Button>
              </Tooltip>
              <span className="truncate pl-1 font-[550] text-foreground">
                {draft.question || answer.question}
              </span>
              <Badge variant="label" className="ml-1.5 shrink-0">
                {known?.native ?? language}
              </Badge>
            </>
          }
          center={
            <span className="flex items-center gap-1.5 max-sm:hidden">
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
              <SaveStatus state={state} error={error} />
              {live && answer.status === "published" && (
                <Button asChild variant="ghost" size="icon">
                  <a
                    href={translation.path}
                    target="_blank"
                    rel="noreferrer"
                    aria-label="View live"
                  >
                    <ExternalLink />
                  </a>
                </Button>
              )}
              {live && (
                <Button
                  variant="secondary"
                  disabled={publish.isPending}
                  onClick={() => publish.mutate("unpublish")}
                  className="max-sm:hidden"
                >
                  Unpublish
                </Button>
              )}
              <Tooltip
                content={
                  blocked ??
                  (live
                    ? "Visitors see the changes at once"
                    : `Visitors can read it at ${translation.path}`)
                }
              >
                <span>
                  <Button
                    disabled={
                      Boolean(blocked) ||
                      publish.isPending ||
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
          (publish.error || destroy.error || markUpToDate.error) && (
            <div className="border-border border-b bg-panel px-2.5 py-1.25">
              <Feedback
                error={
                  publish.error?.message ??
                  markUpToDate.error?.message ??
                  destroy.error?.message
                }
              />
            </div>
          )
        )}
        <div className="flex min-h-0 flex-1 max-lg:flex-col max-lg:overflow-y-auto">
          <section
            aria-label="Translation"
            className="w-[520px] shrink-0 overflow-y-auto border-border border-r bg-panel max-lg:w-full max-lg:overflow-visible max-lg:border-r-0 max-lg:border-b"
          >
            <div className="grid gap-0 px-2.5 pb-10">
              {outdated.length > 0 && (
                <div
                  role="note"
                  className="mx-1.25 mt-3 grid gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2.5 text-amber-950"
                >
                  <span className="flex items-center gap-2">
                    <OutdatedBadge translation={{ outdated }} />
                  </span>
                  <p className="leading-[1.6]">
                    The original's{" "}
                    {outdated
                      .map((key) => fieldLabels[key].toLowerCase())
                      .join(", ")}{" "}
                    changed since this was translated. Update the translation
                    below (or ask an agent to), then mark it up to date.
                  </p>
                  <Button
                    size="sm"
                    variant="secondary"
                    className="justify-self-start"
                    loading={markUpToDate.isPending}
                    onClick={() => markUpToDate.mutate()}
                  >
                    Mark as up to date
                  </Button>
                </div>
              )}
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
                <TranslateWithAgent answer={answer} language={language} />
              </details>
              {answerTextKeys.map((key) => (
                <PanelSection key={key} title={fieldLabels[key]}>
                  <div className="grid gap-2.5 pl-1.25">
                    <details
                      className="group rounded-md border border-border bg-background"
                      open={key !== "body"}
                    >
                      <summary className="cursor-pointer list-none px-2.5 py-1.5 text-(--fr-text-muted)">
                        Original
                        {outdated.includes(key) && (
                          <span className="text-amber-700"> · changed</span>
                        )}
                      </summary>
                      {key === "body" && answer.body ? (
                        <div className="rich-text-read site max-h-96 overflow-y-auto border-border border-t px-2.5 py-2">
                          <AnswerMarkdown body={answer.body} />
                        </div>
                      ) : (
                        <p className="max-h-60 overflow-y-auto whitespace-pre-wrap border-border border-t px-2.5 py-2 text-foreground leading-[1.6]">
                          {answer[key] || "—"}
                        </p>
                      )}
                    </details>
                    {key === "body" ? (
                      <Field
                        label={`${fieldLabels.body} in ${known?.name ?? language}`}
                        htmlFor="translation-body"
                      >
                        <MarkdownEditor
                          id="translation-body"
                          kind="answer-body"
                          self={answerPath(answer.slug)}
                          label={`${fieldLabels.body} in ${known?.name ?? language}`}
                          lang={known?.tag ?? language}
                          value={draft.body}
                          limit={answerLimits.body}
                          minHeight={320}
                          onChange={(body) => update({ body })}
                          hint="Keep every link and image as the original has it."
                          note={
                            <LinkCountNote
                              original={answer.body}
                              translation={draft.body}
                            />
                          }
                        />
                      </Field>
                    ) : (
                      <Field
                        label={`${fieldLabels[key]} in ${known?.name ?? language}`}
                        hint={
                          key === "shortAnswer" ? (
                            <WordCount text={draft.shortAnswer} />
                          ) : undefined
                        }
                      >
                        <Textarea
                          lang={known?.tag ?? language}
                          rows={key === "question" ? 2 : 5}
                          value={draft[key]}
                          maxLength={answerLimits[key]}
                          spellCheck
                          onChange={(event) =>
                            update({ [key]: event.target.value })
                          }
                        />
                      </Field>
                    )}
                  </div>
                </PanelSection>
              ))}
            </div>
            <div className="border-border border-t px-5 py-4">
              <ConfirmAction
                title={`Delete the ${known?.name ?? language} translation?`}
                description="The translation is removed for good. Its address becomes a not found page."
                confirmLabel="Delete translation"
                disabled={destroy.isPending}
                onConfirm={() => destroy.mutate()}
              >
                Delete translation
              </ConfirmAction>
            </div>
          </section>
          <section
            aria-label="Preview"
            className="flex min-w-0 flex-1 flex-col bg-(--fr-canvas,#f3f3f3) max-lg:min-h-[80dvh]"
          >
            <div className="flex h-10 shrink-0 items-center justify-between gap-2.5 border-border border-b bg-panel px-2.5">
              <span className="truncate pl-1.25 text-muted-foreground">
                Preview · {translation.path}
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
                <AnswerView page={page} preview />
              </div>
            </div>
          </section>
        </div>
      </div>
    </TooltipProvider>
  );
}

export default function AnswerTranslationPage() {
  const { answerId, language } = useParams({
    from: "/admin/answers/$answerId/translations/$language",
  });
  const answer = useQuery(adminAnswerOptions(answerId));
  const translation = useQuery(answerTranslationOptions(answerId, language));
  const [version, setVersion] = useState(0);
  const failed = answer.error ?? translation.error;
  if (failed)
    return (
      <div className="grid h-dvh place-items-center p-6">
        <QueryError
          error={failed}
          retry={() => {
            void answer.refetch();
            void translation.refetch();
          }}
        />
      </div>
    );
  if (!answer.data || !translation.data) return <Loading page />;
  return (
    <TranslationEditor
      key={`${answerId}:${language}:${version}`}
      answer={answer.data}
      translation={translation.data}
      reload={async () => {
        await Promise.all([answer.refetch(), translation.refetch()]);
        setVersion((value) => value + 1);
      }}
    />
  );
}
