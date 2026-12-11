/*
 * A newsletter post in the editor (PRD 100, part A). Left: the words, with
 * an optional paywall break and its lock. Right: where it goes and who
 * gets it, the email and page as they'll look, and once it's sent, what it
 * did. Saves carry the copy they were edited from, so one person's save
 * never quietly replaces another's. An agent's request to schedule waits
 * here for a person to confirm.
 *
 * A campaign (PRD 145, part C) is a post too, but it's built in the email
 * editor (PRD 146): one opened here goes to its own address.
 *
 * A post can be designed on the canvas instead of written (PRD 146, part
 * C): its design is then its email and its page, and the words take the
 * canvas's place here until it's written in Markdown again. The canvas has
 * no paywall break yet, so a post with one stays written.
 */
import {
  type AdminPost,
  adminPostSchema,
  blankPoll,
  defaultPostAccess,
  newsletterLimits,
  okSchema,
  type PostDelivery,
  type PostInput,
  paywallBreakLine,
  pollSettingsOf,
  postDeliveries,
  postDeliveryLabels,
  postInputSchema,
  postIssues,
  postPath,
  scheduleLeadMs,
  sendsEmail,
  showsOnWeb,
} from "@repo/contracts";
import {
  Alert,
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Field,
  Input,
  PrefixedInput,
  Segmented,
  SegmentedItem,
  Switch,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
  toast,
} from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  Link,
  Navigate,
  useBlocker,
  useNavigate,
  useParams,
  useSearch,
} from "@tanstack/react-router";
import {
  ArrowLeft,
  BarChart3,
  CalendarClock,
  ExternalLink,
  LayoutTemplate,
  LockKeyhole,
  MoreHorizontal,
  Send,
} from "lucide-react";
import {
  type MouseEvent,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { Loading, QueryError } from "../../../components/query-state";
import { post, remove } from "../../../lib/api";
import { ApiError } from "../../../lib/auth-client";
import { queryClient } from "../../../lib/query-client";
import { DraftedByAgent } from "../../agent-tools/agent-handoff";
import { TopicPicker } from "../../answers/admin/fields";
import {
  adminAuthorsOptions,
  adminTopicsOptions,
} from "../../answers/admin/queries";
import { SaveTemplateDialog } from "../../email/templates";
import { ShareButton } from "../../links/share";
import { MarkdownEditor } from "../../markdown/markdown-editor";
import { pollProblem } from "../../polls/draft";
import {
  adminPostOptions,
  postApi,
  refreshNewsletter,
  sendingOptions,
} from "../queries";
import type { NewsletterPostSearch, PostPanel } from "../search";
import { EpisodeField } from "./episode";
import {
  AuthorsPicker,
  CoverField,
  LockPicker,
  SegmentFields,
  SubjectTestFields,
} from "./fields";
import { PollFields } from "./poll-fields";
import { EmailPreview, WebPreview } from "./preview";
import { PostResults } from "./results";
import {
  AudienceLine,
  emailsOnPublish,
  PublishDialog,
  ScheduleDialog,
  SendDialog,
  scheduledLine,
} from "./send-dialog";
import {
  counter,
  finalSlug,
  GroupField,
  PostStatusBadge,
  people,
  typedSlug,
  useReadOnly,
  when,
} from "./shared";
import { PostTranslations } from "./translations";

const staleMessage =
  "Someone else saved this post. Reload to see their changes.";

function fromPost(saved: AdminPost): PostInput {
  return {
    title: saved.title,
    slug: saved.slug,
    subtitle: saved.subtitle,
    cover: saved.cover,
    body: saved.body,
    paidBody: saved.paidBody,
    access: saved.access,
    authorIds: saved.authorIds,
    topicIds: saved.topicIds,
    delivery: saved.delivery,
    subject: saved.subject,
    subjectB: saved.subjectB,
    subjectTest: saved.subjectTest,
    preheader: saved.preheader,
    seoTitle: saved.seoTitle,
    seoDescription: saved.seoDescription,
    segment: saved.segment,
    comments: saved.comments,
    episode: saved.episode,
    poll: saved.poll && pollSettingsOf(saved.poll),
    design: saved.design,
  };
}

/** What a save sends: the address finished, no cover without an image. */
function toInput(draft: PostInput): PostInput {
  return {
    ...draft,
    slug: finalSlug(draft.slug),
    cover: draft.cover?.src.trim()
      ? { src: draft.cover.src.trim(), alt: draft.cover.alt }
      : null,
    paidBody: draft.access ? draft.paidBody : "",
  };
}

type Dialog =
  | "send"
  | "publish"
  | "schedule"
  | "delete"
  | "unbreak"
  | "markdown"
  | "template"
  | null;

function PostEditor({ initial }: { initial: AdminPost }) {
  const navigate = useNavigate();
  const search: NewsletterPostSearch = useSearch({ strict: false });
  const listPath = "/admin/newsletter";
  const readOnly = useReadOnly();
  const ids = {
    title: useId(),
    subtitle: useId(),
    body: useId(),
    paid: useId(),
    slug: useId(),
    subject: useId(),
    preheader: useId(),
    seoTitle: useId(),
    seoDescription: useId(),
    comments: useId(),
  };
  const [saved, setSaved] = useState(initial);
  const [draft, setDraft] = useState(() => fromPost(initial));
  const [attempted, setAttempted] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [slugTaken, setSlugTaken] = useState<string | null>(null);
  // Someone else saved it since it was loaded: the save was refused.
  const [stale, setStale] = useState(false);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [scheduleAt, setScheduleAt] = useState<string | null>(null);

  const authors = useQuery(adminAuthorsOptions);
  const topics = useQuery(adminTopicsOptions);
  const sending = useQuery(sendingOptions);
  // The name the server sends under, so the preview matches the inbox.
  const siteName = sending.data?.siteName ?? "Your newsletter";

  const input = useMemo(() => toInput(draft), [draft]);
  const savedInput = useMemo(() => toInput(fromPost(saved)), [saved]);
  const dirty = JSON.stringify(input) !== JSON.stringify(savedInput);
  const parsed = postInputSchema.safeParse(input);
  const issues = parsed.success ? [] : parsed.error.issues;
  const issue = (key: keyof PostInput) =>
    attempted
      ? (issues.find((each) => each.path[0] === key)?.message ?? null)
      : null;

  const set = <K extends keyof PostInput>(key: K, value: PostInput[K]) => {
    setDraft((current) => ({ ...current, [key]: value }));
    setServerError(null);
    if (key === "slug") setSlugTaken(null);
  };

  // The latest of each, for code that runs after a request comes back.
  const latest = useRef({ input, savedInput });
  latest.current = { input, savedInput };

  /** Forgets the last save's errors. */
  const clearErrors = () => {
    setAttempted(false);
    setServerError(null);
    setSlugTaken(null);
  };

  /** A copy from the server: the editor follows it unless it's been edited. */
  const adopt = (next: AdminPost) => {
    const untouched =
      JSON.stringify(latest.current.input) ===
      JSON.stringify(latest.current.savedInput);
    queryClient.setQueryData(adminPostOptions(next.id).queryKey, next);
    setSaved(next);
    if (untouched) setDraft(fromPost(next));
  };

  const save = useMutation({
    mutationFn: (body: PostInput) =>
      post(
        postApi(saved.id),
        adminPostSchema,
        { ...body, baseUpdatedAt: saved.updatedAt },
        "PUT",
      ),
    onSuccess: (next, sent) => {
      // Edits made while it saved stay, still unsaved.
      const unchanged =
        JSON.stringify(latest.current.input) === JSON.stringify(sent);
      queryClient.setQueryData(adminPostOptions(next.id).queryKey, next);
      refreshNewsletter();
      setSaved(next);
      if (unchanged) setDraft(fromPost(next));
      clearErrors();
    },
    onError: (error) => {
      if (error instanceof ApiError && error.status === 409) {
        // The same code for both: an address in use, or an older copy.
        if (/address/i.test(error.message)) setSlugTaken(error.message);
        else setStale(true);
        toast.error(error.message);
        return;
      }
      setServerError(error.message);
      toast.error(error.message);
    },
  });

  // Their copy replaces this one, edits and all.
  const reload = useMutation({
    mutationFn: () =>
      queryClient.fetchQuery({ ...adminPostOptions(saved.id), staleTime: 0 }),
    onSuccess: (next) => {
      setSaved(next);
      setDraft(fromPost(next));
      setStale(false);
      clearErrors();
    },
    onError: (error) => toast.error(error.message),
  });

  const focusInvalid = () =>
    requestAnimationFrame(() =>
      document
        .querySelector<HTMLElement>("[data-post-editor] [aria-invalid=true]")
        ?.focus(),
    );

  /** Saves the draft if it has changes; the saved post, or null if not. */
  const ensureSaved = async (): Promise<AdminPost | null> => {
    if (!dirty) {
      // Nothing to save, so no version check runs: make sure what goes out
      // is what's on screen, not a copy someone or an agent saved since.
      let fresh: AdminPost;
      try {
        fresh = await queryClient.fetchQuery({
          ...adminPostOptions(saved.id),
          staleTime: 0,
        });
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "The post didn't load.",
        );
        return null;
      }
      if (fresh.updatedAt === saved.updatedAt) return saved;
      adopt(fresh);
      toast.error(
        "This post was changed since you opened it. Look over the changes, then go on.",
      );
      return null;
    }
    setAttempted(true);
    if (!parsed.success) {
      toast.error("Check the marked fields before saving.");
      focusInvalid();
      return null;
    }
    try {
      return await save.mutateAsync(input);
    } catch {
      return null;
    }
  };

  const submit = () => {
    if (readOnly || save.isPending || !dirty) return;
    void ensureSaved().then((next) => {
      if (next)
        toast.success(
          next.status === "published" && showsOnWeb(next.delivery)
            ? "Saved. The page shows it now."
            : "Saved",
        );
    });
  };
  const submitRef = useRef(submit);
  submitRef.current = submit;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        submitRef.current();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Leaving with unsaved changes asks first; switching panels doesn't.
  const leaving = useRef(false);
  const guard = useRef(dirty);
  guard.current = dirty && !readOnly;
  const blocker = useBlocker({
    shouldBlockFn: ({ current, next }) =>
      guard.current && !leaving.current && current.pathname !== next.pathname,
    enableBeforeUnload: () => guard.current && !leaving.current,
    withResolver: true,
  });

  /** Before it goes out: nothing missing, then saved. */
  const readyToGo = async () => {
    const problem = postIssues(input);
    if (problem) {
      toast.error(problem);
      return null;
    }
    return ensureSaved();
  };
  const startPublish = async () => {
    const ready = await readyToGo();
    if (ready) setDialog(emailsOnPublish(ready) ? "send" : "publish");
  };
  const startSchedule = async (at: string | null = null) => {
    const ready = await readyToGo();
    if (!ready) return;
    setScheduleAt(at);
    setDialog("schedule");
  };

  const act = useMutation({
    mutationFn: (kind: "unschedule" | "archive") =>
      post(`${postApi(saved.id)}/${kind}`, adminPostSchema),
    onSuccess: (next, kind) => {
      adopt(next);
      refreshNewsletter();
      toast.success(
        kind === "archive"
          ? "Archived. It's off the site and out of the archive."
          : "It's a draft again.",
      );
    },
    onError: (error) => toast.error(error.message),
  });
  /** Confirms an agent's time; one that has passed asks for a new one. */
  const confirmTheRequest = async (at: string) => {
    const passed = () => Date.parse(at) < Date.now() + scheduleLeadMs;
    if (passed()) return startSchedule();
    const ready = await readyToGo();
    if (!ready) return;
    // It may have passed while it saved.
    if (passed()) return startSchedule();
    confirmRequest.mutate(at);
  };
  const confirmRequest = useMutation({
    mutationFn: (at: string) =>
      post(`${postApi(saved.id)}/schedule`, adminPostSchema, { at }),
    onSuccess: (next, at) => {
      adopt(next);
      refreshNewsletter();
      toast.success(`Scheduled for ${when(at)}`);
    },
    onError: (error) => toast.error(error.message),
  });
  const destroy = useMutation({
    mutationFn: () => remove(postApi(saved.id), okSchema),
    onSuccess: () => {
      leaving.current = true;
      setDialog(null);
      refreshNewsletter();
      toast.success(`Deleted “${saved.title}”`);
      void navigate({ to: listPath });
    },
  });

  const published = (next: AdminPost) => {
    adopt(next);
    refreshNewsletter();
    toast.success(
      next.send
        ? `Published. It's sending to ${people(next.send.recipients)}.`
        : "Published",
    );
    if (next.send) setPanel("results");
  };

  const setSearch = (patch: Partial<NewsletterPostSearch>) =>
    void navigate({
      to: ".",
      search: (previous: NewsletterPostSearch) => ({ ...previous, ...patch }),
      replace: true,
    });
  const setPanel = (panel: PostPanel) => setSearch({ panel });
  // Results: what a send did, and a poll's votes, sent or not.
  const hasResults = Boolean(saved.send || saved.poll);
  const panel: PostPanel =
    search.panel === "results" && !hasResults
      ? "settings"
      : (search.panel ?? (saved.send ? "results" : "settings"));
  const emails = sendsEmail(draft.delivery);
  const view = search.view ?? (emails ? "email" : "web");

  const names = useMemo(() => {
    const all = authors.data?.authors ?? [];
    return draft.authorIds
      .map((id) => all.find((author) => author.id === id)?.name)
      .filter((name): name is string => !!name);
  }, [authors.data, draft.authorIds]);

  const request = saved.status === "draft" ? saved.scheduleRequest : null;
  const requestPassed = request
    ? Date.parse(request.at) < Date.now() + scheduleLeadMs
    : false;
  const blocked = sending.data?.blocked ?? null;
  // Emailed when it publishes: by email (as it's set now), never published.
  const willEmail = !saved.publishedAt && emails;
  const blocksSend = !!blocked && willEmail;
  const busy = save.isPending || act.isPending || confirmRequest.isPending;
  const hasBreak = draft.access !== null;
  const designed = !!draft.design;
  // A post that's scheduled or sent stays as it is: it isn't started on the
  // canvas then. Paid posts can be designed on the canvas with EmailPaywallBreak.
  const canDesign = !readOnly && saved.status !== "scheduled" && !saved.send;
  /** To the canvas, with this post's changes saved first. */
  const openCanvas = (event: MouseEvent) => {
    if (!dirty || readOnly) return;
    event.preventDefault();
    void ensureSaved().then((next) => {
      if (!next) return;
      leaving.current = true;
      void navigate({
        to: "/admin/newsletter/$postId/design",
        params: { postId: next.id },
      });
    });
  };

  return (
    <div data-post-editor className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex h-12.75 shrink-0 items-center gap-2 border-border border-b px-2.5">
        <Button asChild variant="ghost" size="icon" aria-label="All posts">
          <Link to={listPath}>
            <ArrowLeft />
          </Link>
        </Button>
        <h1 className="truncate font-[550] text-[12px] text-foreground">
          {saved.title}
        </h1>
        <PostStatusBadge status={saved.status} />
        {saved.agentDrafted && (
          <DraftedByAgent short className="max-sm:hidden" />
        )}
        {saved.status === "scheduled" && (
          <span className="truncate text-muted-foreground max-md:hidden">
            {scheduledLine(saved)}
          </span>
        )}
        <span className="flex-1" />
        {dirty && !readOnly && (
          <span
            className="text-muted-foreground max-md:hidden"
            aria-live="polite"
          >
            Unsaved changes
          </span>
        )}
        {saved.status === "published" && showsOnWeb(saved.delivery) && (
          <Button asChild variant="ghost" size="sm">
            <a href={postPath(saved.slug)} target="_blank" rel="noreferrer">
              <ExternalLink />
              <span className="max-sm:hidden">View</span>
              <span className="sr-only">(opens in a new tab)</span>
            </a>
          </Button>
        )}
        {showsOnWeb(saved.delivery) && (
          <ShareButton
            kind="post"
            id={saved.id}
            title={saved.title}
            // A draft's bar is full on a phone (Schedule, Publish and send).
            className={
              saved.status === "draft" && !readOnly
                ? "max-sm:hidden"
                : undefined
            }
          />
        )}
        {!readOnly && (
          <>
            {dirty && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setDraft(fromPost(saved));
                  clearErrors();
                }}
              >
                Discard
              </Button>
            )}
            <Button
              size="sm"
              variant={saved.status === "published" ? "primary" : "secondary"}
              loading={save.isPending}
              disabled={!dirty}
              aria-keyshortcuts="Meta+S"
              onClick={submit}
            >
              Save
            </Button>
            {saved.status === "draft" && (
              <>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={busy}
                  aria-label="Schedule"
                  onClick={() => void startSchedule()}
                >
                  <CalendarClock />
                  <span className="max-sm:hidden">Schedule</span>
                </Button>
                {/* Open while sending is blocked: the dialog says why and
                    still sends a test to your own list. */}
                <Button
                  size="sm"
                  disabled={busy}
                  onClick={() => void startPublish()}
                >
                  <Send />
                  {willEmail ? "Publish and send" : "Publish"}
                </Button>
              </>
            )}
            {saved.status === "scheduled" && (
              <Button
                size="sm"
                variant="secondary"
                loading={act.isPending && act.variables === "unschedule"}
                onClick={() => act.mutate("unschedule")}
              >
                Unschedule
              </Button>
            )}
            {saved.status === "archived" && (
              <Button
                size="sm"
                disabled={busy}
                onClick={() => void startPublish()}
              >
                Publish again
              </Button>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" aria-label="More actions">
                  <MoreHorizontal />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => setDialog("template")}>
                  Save as a template…
                </DropdownMenuItem>
                {saved.status !== "archived" && (
                  <DropdownMenuItem
                    disabled={saved.status === "scheduled"}
                    onSelect={() => act.mutate("archive")}
                  >
                    {saved.status === "scheduled"
                      ? "Archive (unschedule it first)"
                      : "Archive"}
                  </DropdownMenuItem>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  variant="destructive"
                  onSelect={() => setDialog("delete")}
                >
                  Delete…
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto grid w-full max-w-300 gap-7.5 px-5 pt-6 pb-10 lg:grid-cols-[minmax(0,1fr)_minmax(340px,420px)] lg:items-start">
          <form
            noValidate
            className="grid min-w-0 gap-5"
            onSubmit={(event) => {
              event.preventDefault();
              submit();
            }}
          >
            <fieldset disabled={readOnly} className="contents">
              <legend className="sr-only">{saved.title}</legend>
              {stale && (
                <Alert
                  tone="danger"
                  title="Not saved"
                  action={
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      loading={reload.isPending}
                      onClick={() => reload.mutate()}
                    >
                      Reload
                    </Button>
                  }
                >
                  {staleMessage} Reloading replaces your unsaved changes.
                </Alert>
              )}
              {serverError && (
                <Alert tone="danger" title="Not saved">
                  {serverError}
                </Alert>
              )}
              {request && (
                <Alert
                  tone="info"
                  title={`An agent asked for this to go out ${when(request.at)}`}
                  action={
                    !readOnly && (
                      <span className="flex gap-2">
                        {requestPassed ? (
                          <Button
                            type="button"
                            size="sm"
                            disabled={busy || blocksSend}
                            onClick={() => void startSchedule()}
                          >
                            Pick a new time
                          </Button>
                        ) : (
                          <Button
                            type="button"
                            size="sm"
                            disabled={busy || blocksSend}
                            loading={confirmRequest.isPending}
                            onClick={() => void confirmTheRequest(request.at)}
                          >
                            Confirm
                          </Button>
                        )}
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          loading={
                            act.isPending && act.variables === "unschedule"
                          }
                          onClick={() => act.mutate("unschedule")}
                        >
                          Dismiss
                        </Button>
                      </span>
                    )
                  }
                >
                  <span className="grid gap-2">
                    <span>
                      {requestPassed
                        ? "That time has passed, so it won't go out until you pick a new one."
                        : willEmail
                          ? "Nothing goes out until you confirm. Then it publishes and is emailed at that time."
                          : "Nothing goes out until you confirm. Then it publishes at that time."}
                      {blocksSend && ` It can't send yet: ${blocked}`}
                    </span>
                    {willEmail && !requestPassed && (
                      <AudienceLine postId={saved.id} />
                    )}
                  </span>
                </Alert>
              )}

              <Field
                label="Title"
                htmlFor={ids.title}
                hint={counter(draft.title, newsletterLimits.title)}
                error={issue("title")}
              >
                <Input
                  id={ids.title}
                  inputSize="lg"
                  value={draft.title}
                  maxLength={newsletterLimits.title}
                  aria-invalid={!!issue("title") || undefined}
                  onChange={(event) => set("title", event.target.value)}
                />
              </Field>
              <Field
                label="Subtitle"
                htmlFor={ids.subtitle}
                optional
                hint={counter(draft.subtitle, newsletterLimits.subtitle)}
                error={issue("subtitle")}
              >
                <Textarea
                  id={ids.subtitle}
                  rows={2}
                  value={draft.subtitle}
                  maxLength={newsletterLimits.subtitle}
                  onChange={(event) => set("subtitle", event.target.value)}
                />
              </Field>
              <CoverField
                value={draft.cover}
                disabled={readOnly}
                error={issue("cover")}
                onChange={(cover) => set("cover", cover)}
              />
              <EpisodeField
                value={draft.episode}
                locked={!!draft.access}
                disabled={readOnly}
                error={issue("episode")}
                onChange={(episode) => set("episode", episode)}
                onMembersOnly={() =>
                  set("access", {
                    rule: { ...defaultPostAccess.rule },
                    paywall: defaultPostAccess.paywall,
                  })
                }
              />
              {designed ? (
                <section
                  aria-labelledby={`${ids.body}-designed`}
                  className="grid justify-items-start gap-1.5 rounded-md border border-(--fr-card-border) px-3 py-3"
                >
                  <h2
                    id={`${ids.body}-designed`}
                    className="flex items-center gap-2 font-[550] text-foreground"
                  >
                    <LayoutTemplate
                      className="size-3.5 text-muted-foreground"
                      aria-hidden
                    />
                    Designed on the canvas
                  </h2>
                  <p className="text-muted-foreground leading-[1.5]">
                    Its email and its page are drawn from the design. Change the
                    words, pictures and layout there.
                  </p>
                  <span className="mt-1 flex flex-wrap gap-2">
                    {/* A link, so it opens for an account that only looks. */}
                    <Button asChild size="sm" variant="secondary">
                      <Link
                        to="/admin/newsletter/$postId/design"
                        params={{ postId: saved.id }}
                        onClick={openCanvas}
                      >
                        Open the canvas
                      </Link>
                    </Button>
                    {!readOnly && (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => setDialog("markdown")}
                      >
                        Write it in Markdown again
                      </Button>
                    )}
                  </span>
                </section>
              ) : (
                <Field
                  label="Post"
                  htmlFor={ids.body}
                  error={issue("body")}
                  labelAction={
                    canDesign && (
                      <Button asChild size="sm" variant="ghost">
                        <Link
                          to="/admin/newsletter/$postId/design"
                          params={{ postId: saved.id }}
                          onClick={openCanvas}
                        >
                          <LayoutTemplate />
                          Design it on the canvas
                        </Link>
                      </Button>
                    )
                  }
                >
                  <MarkdownEditor
                    id={ids.body}
                    kind="newsletter-body"
                    emailBlocks
                    label="Post"
                    self={postPath(finalSlug(draft.slug) || saved.slug)}
                    value={draft.body}
                    limit={newsletterLimits.body}
                    outline="article"
                    minHeight={360}
                    readOnly={readOnly}
                    placeholder="Write the post…"
                    onChange={(body) => set("body", body)}
                    hint={
                      hasBreak
                        ? "Above the break: everyone reads this."
                        : undefined
                    }
                  />
                </Field>
              )}

              {draft.access ? (
                <section
                  aria-labelledby={`${ids.paid}-line`}
                  className="grid gap-4"
                >
                  <div className="flex items-center gap-2 text-muted-foreground before:h-px before:flex-1 before:bg-border after:h-px after:flex-1 after:bg-border">
                    <LockKeyhole className="size-3.5" aria-hidden />
                    <span id={`${ids.paid}-line`}>{paywallBreakLine}</span>
                    {!readOnly && (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => setDialog("unbreak")}
                      >
                        Remove the break
                      </Button>
                    )}
                  </div>
                  <LockPicker
                    access={draft.access}
                    error={issue("access")}
                    onChange={(access) => set("access", access)}
                  />
                  {designed ? (
                    <p className="text-muted-foreground leading-[1.5]">
                      Blocks above and below the Paywall break are edited on the
                      canvas. Open the canvas to place or move the break.
                    </p>
                  ) : (
                    <Field
                      label="Below the break"
                      htmlFor={ids.paid}
                      error={issue("paidBody")}
                    >
                      <MarkdownEditor
                        id={ids.paid}
                        kind="newsletter-paid-body"
                        emailBlocks
                        label="Below the break"
                        self={postPath(finalSlug(draft.slug) || saved.slug)}
                        value={draft.paidBody}
                        limit={newsletterLimits.body}
                        outline="article"
                        minHeight={240}
                        readOnly={readOnly}
                        placeholder="What only these readers get…"
                        onChange={(paidBody) => set("paidBody", paidBody)}
                      />
                    </Field>
                  )}
                </section>
              ) : (
                !readOnly &&
                !designed && (
                  <div className="grid justify-items-start gap-1.5 rounded-md border border-(--fr-card-border) border-dashed px-3 py-3">
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() =>
                        set("access", {
                          rule: { ...defaultPostAccess.rule },
                          paywall: defaultPostAccess.paywall,
                        })
                      }
                    >
                      <LockKeyhole />
                      Add a paywall break
                    </Button>
                    <span className="text-muted-foreground leading-[1.5]">
                      Everything above it stays free. Below it, only the readers
                      you choose: paid subscribers unless you say otherwise.
                    </span>
                  </div>
                )
              )}

              {draft.poll ? (
                <PollFields
                  value={draft.poll}
                  saved={saved.poll}
                  error={attempted ? pollProblem(draft.poll) : null}
                  onChange={(poll) => set("poll", poll)}
                  onRemove={() => set("poll", null)}
                />
              ) : (
                !readOnly && (
                  <div className="grid justify-items-start gap-1.5 rounded-md border border-(--fr-card-border) border-dashed px-3 py-3">
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() => set("poll", blankPoll())}
                    >
                      <BarChart3 />
                      Add a poll
                    </Button>
                    <span className="text-muted-foreground leading-[1.5]">
                      One question at the end of what each reader gets. They
                      vote on the page, or with one click in the email.
                    </span>
                    {saved.poll && (
                      <span role="status" className="text-destructive">
                        Saving deletes the poll “{saved.poll.question}” and
                        every vote in it.
                      </span>
                    )}
                  </div>
                )
              )}
            </fieldset>
          </form>

          <aside className="grid min-w-0 gap-4" aria-label="Post settings">
            <Tabs
              value={panel}
              onValueChange={(value) => setPanel(value as PostPanel)}
              className="grid gap-4"
            >
              <TabsList aria-label="Panels">
                <TabsTrigger value="settings">Settings</TabsTrigger>
                <TabsTrigger value="preview">Preview</TabsTrigger>
                <TabsTrigger value="translations">Translations</TabsTrigger>
                {hasResults && (
                  <TabsTrigger value="results">Results</TabsTrigger>
                )}
              </TabsList>

              <TabsContent value="settings">
                <fieldset disabled={readOnly} className="grid min-w-0 gap-6">
                  <legend className="sr-only">Settings</legend>
                  <Field
                    label="Address"
                    htmlFor={ids.slug}
                    hint={
                      saved.publishedAt
                        ? "It can't change now it's been published: links to it would break."
                        : "Its address on the site. It can change until it's published."
                    }
                    error={slugTaken ?? issue("slug")}
                  >
                    <PrefixedInput
                      id={ids.slug}
                      prefix="/newsletter/"
                      value={draft.slug}
                      readOnly={!!saved.publishedAt}
                      maxLength={100}
                      aria-invalid={!!(slugTaken ?? issue("slug")) || undefined}
                      onChange={(event) =>
                        set("slug", typedSlug(event.target.value))
                      }
                      onBlur={() => set("slug", finalSlug(draft.slug))}
                    />
                  </Field>
                  <GroupField
                    label="Goes to"
                    hint={
                      saved.publishedAt && emails
                        ? "It's been published, so it isn't emailed now, whatever this says."
                        : emails
                          ? "Emailed once, when it publishes."
                          : "It's on the site and in the archive; nobody is emailed."
                    }
                  >
                    <Segmented
                      type="single"
                      aria-label="Goes to"
                      value={draft.delivery}
                      onValueChange={(value) =>
                        value && set("delivery", value as PostDelivery)
                      }
                    >
                      {postDeliveries.map((each) => (
                        <SegmentedItem key={each} value={each}>
                          {postDeliveryLabels[each]}
                        </SegmentedItem>
                      ))}
                    </Segmented>
                  </GroupField>
                  <div className="grid gap-2">
                    <span className="text-foreground">Topics</span>
                    <TopicPicker
                      topics={topics.data?.topics ?? []}
                      value={draft.topicIds}
                      onChange={(topicIds) => set("topicIds", topicIds)}
                    />
                  </div>
                  <GroupField
                    label="Authors"
                    hint={`Up to ${newsletterLimits.authors}, named under the title.`}
                  >
                    <AuthorsPicker
                      authors={authors.data?.authors}
                      value={draft.authorIds}
                      onChange={(authorIds) => set("authorIds", authorIds)}
                    />
                  </GroupField>
                  {showsOnWeb(draft.delivery) && (
                    <div className="grid gap-1">
                      <span className="flex items-center gap-2.5">
                        <Switch
                          id={ids.comments}
                          checked={draft.comments}
                          onCheckedChange={(on) => set("comments", on)}
                        />
                        <label
                          htmlFor={ids.comments}
                          className="text-foreground"
                        >
                          Comments
                        </label>
                      </span>
                      <p className="pl-9.5 text-[12px] text-muted-foreground">
                        Members comment under it on the site. Who can, and the
                        moderation, are in Admin → Comments.
                      </p>
                    </div>
                  )}

                  {emails && (
                    <section
                      className="grid gap-4 border-border border-t pt-5"
                      aria-labelledby={`${ids.subject}-heading`}
                    >
                      <h2
                        id={`${ids.subject}-heading`}
                        className="font-[550] text-foreground"
                      >
                        Email
                      </h2>
                      {saved.send && (
                        <p className="text-muted-foreground leading-[1.5]">
                          It's been emailed. Changing these now changes nothing
                          that was sent.
                        </p>
                      )}
                      <Field
                        label="Subject"
                        htmlFor={ids.subject}
                        optional
                        hint={`${counter(draft.subject, newsletterLimits.subject)}. Blank uses the title.`}
                        error={issue("subject")}
                      >
                        <Input
                          id={ids.subject}
                          value={draft.subject}
                          maxLength={newsletterLimits.subject}
                          placeholder={draft.title}
                          onChange={(event) =>
                            set("subject", event.target.value)
                          }
                        />
                      </Field>
                      <SubjectTestFields
                        test={draft.subjectTest}
                        subjectB={draft.subjectB}
                        first={draft.subject.trim() || draft.title.trim()}
                        disabled={Boolean(saved.send)}
                        error={issue("subjectB")}
                        onChange={(next) => {
                          setDraft((current) => ({ ...current, ...next }));
                          setServerError(null);
                        }}
                      />
                      <Field
                        label="Preview line"
                        htmlFor={ids.preheader}
                        optional
                        hint={`${counter(draft.preheader, newsletterLimits.preheader)}. The words inboxes show after the subject. Blank uses the subtitle.`}
                        error={issue("preheader")}
                      >
                        <Input
                          id={ids.preheader}
                          value={draft.preheader}
                          maxLength={newsletterLimits.preheader}
                          placeholder={draft.subtitle}
                          onChange={(event) =>
                            set("preheader", event.target.value)
                          }
                        />
                      </Field>
                      {!saved.send && (
                        <SegmentFields
                          postId={saved.id}
                          segment={draft.segment}
                          topics={topics.data?.topics}
                          onChange={(segment) => set("segment", segment)}
                        />
                      )}
                    </section>
                  )}

                  {showsOnWeb(draft.delivery) && (
                    <section
                      className="grid gap-4 border-border border-t pt-5"
                      aria-labelledby={`${ids.seoTitle}-heading`}
                    >
                      <h2
                        id={`${ids.seoTitle}-heading`}
                        className="font-[550] text-foreground"
                      >
                        In search results
                      </h2>
                      <Field
                        label="Title in search"
                        htmlFor={ids.seoTitle}
                        optional
                        hint={counter(
                          draft.seoTitle,
                          newsletterLimits.seoTitle,
                        )}
                        error={issue("seoTitle")}
                      >
                        <Input
                          id={ids.seoTitle}
                          value={draft.seoTitle}
                          maxLength={newsletterLimits.seoTitle}
                          placeholder={draft.title}
                          onChange={(event) =>
                            set("seoTitle", event.target.value)
                          }
                        />
                      </Field>
                      <Field
                        label="Description in search"
                        htmlFor={ids.seoDescription}
                        optional
                        hint={counter(
                          draft.seoDescription,
                          newsletterLimits.seoDescription,
                        )}
                        error={issue("seoDescription")}
                      >
                        <Textarea
                          id={ids.seoDescription}
                          rows={3}
                          value={draft.seoDescription}
                          maxLength={newsletterLimits.seoDescription}
                          placeholder={draft.subtitle}
                          onChange={(event) =>
                            set("seoDescription", event.target.value)
                          }
                        />
                      </Field>
                    </section>
                  )}
                </fieldset>
              </TabsContent>

              <TabsContent value="preview" className="grid gap-3">
                <Segmented
                  type="single"
                  aria-label="Preview"
                  value={view}
                  onValueChange={(value) =>
                    value && setSearch({ view: value as "email" | "web" })
                  }
                >
                  <SegmentedItem value="email">Email</SegmentedItem>
                  <SegmentedItem value="web">Web</SegmentedItem>
                </Segmented>
                {view === "email" ? (
                  emails ? (
                    <EmailPreview
                      draft={input}
                      authors={names}
                      settings={sending.data?.settings}
                      siteName={siteName}
                      copy={search.copy ?? "full"}
                      onCopyChange={(copy) => setSearch({ copy })}
                    />
                  ) : (
                    <Alert tone="neutral" title="This post isn't emailed">
                      {saved.publishedAt
                        ? "It went on the web only. A published post isn't emailed later."
                        : "It goes on the web only. Change “Goes to” in Settings to email it when it publishes."}
                    </Alert>
                  )
                ) : (
                  <WebPreview
                    draft={input}
                    authors={names}
                    published={saved.status === "published"}
                  />
                )}
              </TabsContent>

              <TabsContent value="translations">
                <PostTranslations
                  post={saved}
                  language={search.language}
                  readOnly={readOnly}
                  onLanguage={(language) => setSearch({ language })}
                />
              </TabsContent>

              {hasResults && (
                <TabsContent value="results">
                  <PostResults
                    postId={saved.id}
                    readOnly={readOnly}
                    onChanged={adopt}
                  />
                </TabsContent>
              )}
            </Tabs>
          </aside>
        </div>
      </div>

      {dialog === "send" && (
        <SendDialog
          saved={saved}
          open
          onOpenChange={(open) => !open && setDialog(null)}
          onPublished={published}
        />
      )}
      {dialog === "publish" && (
        <PublishDialog
          saved={saved}
          open
          onOpenChange={(open) => !open && setDialog(null)}
          onPublished={published}
        />
      )}
      {dialog === "schedule" && (
        <ScheduleDialog
          saved={saved}
          initial={scheduleAt}
          open
          onOpenChange={(open) => !open && setDialog(null)}
          onScheduled={(next) => {
            adopt(next);
            refreshNewsletter();
            toast.success(
              next.scheduledAt
                ? `Scheduled for ${when(next.scheduledAt)}`
                : "Scheduled",
            );
          }}
        />
      )}

      <AlertDialog
        open={dialog === "unbreak"}
        onOpenChange={(open) => !open && setDialog(null)}
      >
        <AlertDialogContent>
          <AlertDialogTitle>Remove the paywall break?</AlertDialogTitle>
          <AlertDialogDescription>
            {draft.paidBody.trim()
              ? "What you wrote below it is deleted, and the whole post is free to everyone."
              : "The whole post is free to everyone."}{" "}
            {draft.episode?.paid && "So is the episode. "}
            Nothing changes until you save.
          </AlertDialogDescription>
          <div className="flex justify-end gap-2.5">
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setDraft((current) => ({
                  ...current,
                  access: null,
                  paidBody: "",
                  // With no lock, the episode is free to everyone too.
                  episode: current.episode && {
                    ...current.episode,
                    paid: false,
                  },
                }));
                setDialog(null);
              }}
            >
              Remove the break
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={dialog === "markdown"}
        onOpenChange={(open) => !open && setDialog(null)}
      >
        <AlertDialogContent>
          <AlertDialogTitle>Write it in Markdown again?</AlertDialogTitle>
          <AlertDialogDescription>
            Its words stay, as Markdown, but the design goes: its sections,
            colours, columns and picture sizes. The email and the page follow
            the Markdown. Nothing changes until you save.
          </AlertDialogDescription>
          <div className="flex justify-end gap-2.5">
            <AlertDialogCancel>Keep the design</AlertDialogCancel>
            <AlertDialogAction onClick={() => set("design", null)}>
              Write it in Markdown
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>

      <SaveTemplateDialog
        open={dialog === "template"}
        onOpenChange={(open) => setDialog(open ? "template" : null)}
        suggestedName={draft.title}
        content={{
          subject: draft.subject || draft.title,
          preheader: draft.preheader,
          body: draft.body,
        }}
      />
      <AlertDialog
        open={dialog === "delete"}
        onOpenChange={(open) => {
          if (!open) {
            setDialog(null);
            destroy.reset();
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogTitle>Delete “{saved.title}”?</AlertDialogTitle>
          <AlertDialogDescription>
            It's gone for good
            {saved.publishedAt && showsOnWeb(saved.delivery)
              ? `, and ${postPath(saved.slug)} stops working`
              : ""}
            . A post that was emailed stays for its results: archive it instead.
          </AlertDialogDescription>
          {destroy.isError && (
            <p role="alert" className="text-destructive leading-[1.5]">
              {destroy.error.message}
            </p>
          )}
          <div className="flex justify-end gap-2.5">
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(event) => {
                event.preventDefault();
                destroy.mutate();
              }}
            >
              {destroy.isPending ? "Deleting…" : "Delete"}
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={blocker.status === "blocked"}
        onOpenChange={(open) => !open && blocker.reset?.()}
      >
        <AlertDialogContent>
          <AlertDialogTitle>Leave without saving?</AlertDialogTitle>
          <AlertDialogDescription>
            Your changes to “{saved.title}” haven't been saved and will be lost.
          </AlertDialogDescription>
          <div className="flex justify-end gap-2.5">
            <AlertDialogCancel onClick={() => blocker.reset?.()}>
              Keep editing
            </AlertDialogCancel>
            <AlertDialogAction onClick={() => blocker.proceed?.()}>
              Leave
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

/** A post; a campaign opened here goes to the email editor. */
function PostPage({ postId }: { postId: string }) {
  const query = useQuery({
    ...adminPostOptions(postId),
    // The editor holds its own copy; a refetch mustn't reset unsaved edits.
    refetchOnWindowFocus: false,
  });
  // A failed refetch keeps the copy being edited.
  if (query.isError && !query.data)
    return (
      <div className="p-5">
        <QueryError error={query.error} retry={() => query.refetch()} />
      </div>
    );
  if (!query.data)
    return (
      <div className="p-5">
        <Loading />
      </div>
    );
  if (query.data.kind === "campaign")
    return (
      <Navigate
        to="/admin/email/campaigns/$campaignId"
        params={{ campaignId: postId }}
        replace
      />
    );
  return <PostEditor key={query.data.id} initial={query.data} />;
}

export default function AdminNewsletterPostPage() {
  const { postId } = useParams({ from: "/admin/newsletter/$postId" });
  return <PostPage postId={postId} />;
}
