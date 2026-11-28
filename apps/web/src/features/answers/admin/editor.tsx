/*
 * The answer editor (PRD 34), full window like the page editor: the fields
 * and Markdown on the left, the page as visitors will see it on the right,
 * rendered by the same view as the public page. Drafts save themselves;
 * published answers change for visitors when you press Update.
 */
import {
  type AdminAnswer,
  type AdminAuthor,
  type AdminTopic,
  type AnswerPage,
  adminAnswerSchema,
  answerLimits,
  answerOutline,
  answerPath,
  defaultNextStep,
  publishIssues,
  readingMinutes,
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
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useParams } from "@tanstack/react-router";
import { ArrowLeft, ExternalLink, Monitor, Smartphone } from "lucide-react";
import { type MouseEvent, useMemo, useState } from "react";
import { Loading, QueryError } from "../../../components/query-state";
import { post, remove } from "../../../lib/api";
import { SaveStatus } from "../../editor/autosave";
import { AnswerView } from "../answer-view";
import { type AnswerDraft, useAnswerDraft } from "./draft";
import { AnswerStatus, SnippetPreview, TopicPicker, WordCount } from "./fields";
import {
  adminAnswerOptions,
  adminAuthorsOptions,
  adminTopicsOptions,
  answersAdminKey,
} from "./queries";

const NO_AUTHOR = "none";

/** The public page's data, built from the draft for the live preview. */
function previewPage(
  draft: AnswerDraft,
  answer: AdminAnswer,
  authors: AdminAuthor[],
  topics: AdminTopic[],
): AnswerPage {
  const author = authors.find((item) => item.id === draft.authorId);
  const now = new Date().toISOString();
  return {
    answer: {
      slug: draft.slug,
      question: draft.question,
      shortAnswer: draft.shortAnswer,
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
            links: author.links,
          }
        : null,
      publishedAt: answer.publishedAt ?? now,
      updatedAt: answer.publishedAt ? answer.updatedAt : now,
      readingMinutes: readingMinutes(draft.shortAnswer, draft.body),
      nextStep: draft.nextStep ?? defaultNextStep,
    },
    related: [],
  };
}

/** Links in the preview don't leave the editor; anchors still scroll. */
function stayInEditor(event: MouseEvent) {
  const link = (event.target as Element).closest("a");
  if (link && !link.getAttribute("href")?.startsWith("#"))
    event.preventDefault();
}

function Fields({
  draft,
  update,
  authors,
  topics,
}: {
  draft: AnswerDraft;
  update: (patch: Partial<AnswerDraft>) => void;
  authors: AdminAuthor[];
  topics: AdminTopic[];
}) {
  const outline = answerOutline(draft.body);
  const step = draft.nextStep;
  return (
    <div className="grid gap-0 px-2.5 pb-10">
      <PanelSection title="Question">
        <div className="grid gap-4 pl-1.25">
          <Field
            label="Question"
            hint="The words a buyer would type, ending in a question mark."
          >
            <Textarea
              rows={2}
              value={draft.question}
              maxLength={answerLimits.question}
              onChange={(event) => update({ question: event.target.value })}
            />
          </Field>
          <Field
            label="Short answer"
            hint={
              <span className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  The direct answer, first. Search results and assistants quote
                  it.
                </span>
                <WordCount text={draft.shortAnswer} />
              </span>
            }
          >
            <Textarea
              rows={5}
              value={draft.shortAnswer}
              maxLength={answerLimits.shortAnswer}
              onChange={(event) => update({ shortAnswer: event.target.value })}
            />
          </Field>
          <div className="grid gap-2">
            <span className="text-foreground">In search results</span>
            <SnippetPreview
              question={draft.question}
              slug={draft.slug}
              shortAnswer={draft.shortAnswer}
            />
          </div>
        </div>
      </PanelSection>
      <PanelSection title="Body">
        <Field
          className="pl-1.25"
          label="The full answer"
          hint={
            outline.length > 0
              ? `${outline.length} sections: ${outline.map((item) => item.text).join(" · ")}`
              : "Markdown: ## for a section, - for a list, | for a table, [text](/pricing) for a link."
          }
        >
          <Textarea
            rows={18}
            value={draft.body}
            maxLength={answerLimits.body}
            spellCheck
            onChange={(event) => update({ body: event.target.value })}
            className="min-h-80 font-mono text-[12px] leading-[1.6]"
          />
        </Field>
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
          <Field label="Address" hint={answerPath(draft.slug || "address")}>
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
              Switch off Default to point this answer somewhere else.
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
  answer,
  authors,
  topics,
}: {
  answer: AdminAnswer;
  authors: AdminAuthor[];
  topics: AdminTopic[];
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { draft, update, dirty, live, state, error, save } =
    useAnswerDraft(answer);
  const [width, setWidth] = useState<"desktop" | "phone">("desktop");
  const path = `/api/admin/answers/${encodeURIComponent(answer.id)}`;
  const refresh = (result: AdminAnswer) => {
    queryClient.setQueryData(adminAnswerOptions(answer.id).queryKey, result);
    // The list's rows and the authors' answer counts; this answer is set above.
    for (const part of ["list", "authors"])
      void queryClient.invalidateQueries({
        queryKey: [...answersAdminKey, part],
      });
  };
  const publish = useMutation({
    mutationFn: async (action: "publish" | "unpublish") => {
      await save();
      return post(`${path}/${action}`, adminAnswerSchema);
    },
    onSuccess: refresh,
  });
  const update_ = useMutation({
    mutationFn: save,
    onSuccess: (result) => result && refresh(result),
  });
  const destroy = useMutation({
    mutationFn: () => remove(path),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: answersAdminKey });
      void navigate({ to: "/admin/answers" });
    },
  });
  const issues = publishIssues(draft);
  const page = useMemo(
    () => previewPage(draft, answer, authors, topics),
    [draft, answer, authors, topics],
  );
  const back = async () => {
    if (!live) await save().catch(() => undefined);
    await navigate({ to: "/admin/answers", search: { selected: answer.id } });
  };
  return (
    // A full-window route, outside the admin shell's providers.
    <TooltipProvider delayDuration={300}>
      <div className="flex h-dvh flex-col bg-background">
        <TopBar
          start={
            <>
              <Tooltip content="Back to answers">
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Back to answers"
                  onClick={() => void back()}
                >
                  <ArrowLeft />
                </Button>
              </Tooltip>
              <span className="truncate pl-1 font-[550] text-foreground">
                {draft.question || "Untitled question"}
              </span>
            </>
          }
          center={<AnswerStatus status={live ? "published" : "draft"} />}
          end={
            <>
              <SaveStatus
                state={live && dirty && state === "pending" ? "pending" : state}
                error={error}
              />
              {live && (
                <Button asChild variant="ghost" size="icon">
                  <a
                    href={answerPath(answer.slug)}
                    target="_blank"
                    rel="noreferrer"
                    aria-label="View live"
                  >
                    <ExternalLink />
                  </a>
                </Button>
              )}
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
                    issues[0] ?? "Visitors can read it once it's published"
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
        {(publish.error || destroy.error || update_.error) && (
          <div className="border-border border-b bg-panel px-2.5 py-1.25">
            <Feedback
              error={
                publish.error?.message ??
                update_.error?.message ??
                destroy.error?.message
              }
            />
          </div>
        )}
        <div className="flex min-h-0 flex-1 max-lg:flex-col max-lg:overflow-y-auto">
          <section
            aria-label="Answer"
            className="w-[480px] shrink-0 overflow-y-auto border-border border-r bg-panel max-lg:w-full max-lg:overflow-visible max-lg:border-r-0 max-lg:border-b"
          >
            <Fields
              draft={draft}
              update={update}
              authors={authors}
              topics={topics}
            />
            <div className="border-border border-t px-5 py-4">
              <ConfirmAction
                title={`Delete "${draft.question || "this answer"}"?`}
                description="The answer is removed for good. Its address becomes a not found page."
                confirmLabel="Delete answer"
                disabled={destroy.isPending}
                onConfirm={() => destroy.mutate()}
              >
                Delete answer
              </ConfirmAction>
            </div>
          </section>
          <section
            aria-label="Preview"
            className="flex min-w-0 flex-1 flex-col bg-(--fr-canvas,#f3f3f3) max-lg:min-h-[80dvh]"
          >
            <div className="flex h-10 shrink-0 items-center justify-between gap-2.5 border-border border-b bg-panel px-2.5">
              <span className="pl-1.25 text-muted-foreground">
                Preview{live && dirty ? " · not live until you update" : ""}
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
                data-testid="answer-preview"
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

export default function AnswerEditorPage() {
  const { answerId } = useParams({ from: "/admin/answers/$answerId/edit" });
  const answer = useQuery(adminAnswerOptions(answerId));
  const authors = useQuery(adminAuthorsOptions);
  const topics = useQuery(adminTopicsOptions);
  if (answer.isError)
    return (
      <div className="grid h-dvh place-items-center p-6">
        <QueryError error={answer.error} retry={() => answer.refetch()} />
      </div>
    );
  if (!answer.data || !authors.data || !topics.data) return <Loading page />;
  return (
    <Editor
      key={answer.data.id}
      answer={answer.data}
      authors={authors.data.authors}
      topics={topics.data.topics}
    />
  );
}
