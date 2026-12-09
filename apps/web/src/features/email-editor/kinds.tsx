/*
 * Each kind of email in the editor (PRD 146): a campaign, a template, an
 * automation's email, and the email styles on a sample. Each loads its
 * email, says how it saves, and puts its own last word in the top bar.
 */
import { useEditor } from "@craftjs/core";
import {
  type AdminPost,
  adminPostSchema,
  type EmailSavedTemplate,
  type EmailTree,
  emailKey,
  emailSavedTemplateSchema,
  emailTemplateLibrarySchema,
  emailTreeBuilder,
  emailTreeFromMarkdown,
  emailTreeRoot,
  type Flow,
  type FlowStep,
  flowAllSteps,
  flowDetailSchema,
  flowLimits,
  flowPlaces,
  flowSchema,
  flowTestResultSchema,
  newsletterEmailHtmlSchema,
  newsletterLimits,
  type PostUpdate,
  postIssues,
  testSendResultSchema,
} from "@repo/contracts";
import { Button, Input, PanelSection, PropertyRow, toast } from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, Navigate, useNavigate, useParams } from "@tanstack/react-router";
import { CalendarClock, Copy, Send } from "lucide-react";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { Loading, QueryError } from "../../components/query-state";
import { api, post } from "../../lib/api";
import { ApiError } from "../../lib/auth-client";
import { queryClient } from "../../lib/query-client";
import { useReadOnly } from "../admin/export-link";
import { flowDetailOptions, flowPath, flowsKey } from "../automations/queries";
import { useVariantChrome } from "../editor/editor";
import { CampaignReach, CampaignSegmentField } from "../email/campaigns/reach";
import {
  emailLibraryApi,
  emailLibraryItemApi,
  emailLibraryKey,
  emailLibraryOptions,
} from "../email/queries";
import { PostResults } from "../newsletter/admin/results";
import { ScheduleDialog, SendDialog } from "../newsletter/admin/send-dialog";
import { people, when } from "../newsletter/admin/shared";
import {
  adminPostOptions,
  newsletterApi,
  postApi,
  refreshNewsletter,
  sendingOptions,
} from "../newsletter/queries";
import {
  type EmailDraft,
  EmailEditor,
  type EmailEditorSpec,
  type EmailGo,
} from "./email-editor";

/* Shared --------------------------------------------------------------- */

/** One request at a time, in the order asked. */
function useSerial() {
  const last = useRef<Promise<unknown>>(Promise.resolve());
  return useCallback(<T,>(run: () => Promise<T>): Promise<T> => {
    const next = last.current.then(run, run);
    last.current = next.catch(() => undefined);
    return next;
  }, []);
}

/** A version clash, as the editor's autosave knows it. */
const clash = (error: unknown) =>
  error instanceof ApiError && error.status === 409
    ? new ApiError(error.message, 409, "CONFLICT")
    : error;

const campaignReason = (siteName: string) =>
  `You're getting this because you subscribed to ${siteName || "this site"}.`;
const campaignLinks = [
  { href: "#", label: "Manage what you get" },
  { href: "#", label: "Unsubscribe" },
];

/** Drawn by the server as a campaign: what it sends, measured for Gmail. */
const campaignPreview =
  (title: string) =>
  (draft: EmailDraft): Promise<string> =>
    post(`${newsletterApi}/email-preview`, newsletterEmailHtmlSchema, {
      post: {
        title: title || "Untitled",
        subtitle: "",
        cover: null,
        body: "",
        paidBody: "",
        access: null,
        preheader: draft.preheader,
        authors: [],
        episode: null,
        poll: null,
        design: draft.design,
        campaign: true,
        subject: draft.subject,
      },
      webPath: null,
      copy: "full",
    }).then((drawn) => drawn.html);

function Problem({
  error,
  retry,
  message,
  back,
}: {
  error?: unknown;
  retry?: () => void;
  message?: string;
  back: ReactNode;
}) {
  return (
    <main
      id="main-content"
      className="grid h-dvh place-content-center gap-2.5 bg-panel text-center"
    >
      {error ? (
        <QueryError
          error={error as Error}
          retry={retry ?? (() => window.location.reload())}
        />
      ) : (
        <p>{message}</p>
      )}
      {back}
    </main>
  );
}

/** A name typed in the settings panel, saved when it's left. */
function NameRow({
  value,
  label,
  max,
  disabled,
  onSave,
}: {
  value: string;
  label: string;
  max: number;
  disabled: boolean;
  onSave: (value: string) => Promise<unknown>;
}) {
  const id = useId();
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = () => {
    const next = draft.trim();
    if (!next) {
      setDraft(value);
      return;
    }
    if (next !== value)
      void onSave(next).catch((error: Error) => {
        toast.error(error.message);
        setDraft(value);
      });
  };
  return (
    <PropertyRow label={label} htmlFor={id}>
      <Input
        id={id}
        value={draft}
        maxLength={max}
        disabled={disabled}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === "Enter") (event.target as HTMLInputElement).blur();
        }}
      />
    </PropertyRow>
  );
}

/** Save: everything goes as it's made, so this says it's all kept. */
function SaveButton({ go, what }: { go: EmailGo; what: string }) {
  const [saving, setSaving] = useState(false);
  return (
    <Button
      disabled={saving}
      onClick={async () => {
        setSaving(true);
        try {
          await go.flush();
          toast.success(`Saved ${what}`);
        } catch (error) {
          toast.error(error instanceof Error ? error.message : "Not saved");
        } finally {
          setSaving(false);
        }
      }}
    >
      Save
    </Button>
  );
}

/* A campaign ------------------------------------------------------------- */

export function CampaignEmailPage() {
  const { campaignId = "" } = useParams({ strict: false }) as {
    campaignId?: string;
  };
  const query = useQuery({ ...adminPostOptions(campaignId), staleTime: 0 });
  const back = (
    <Link to="/admin/email" search={{ view: "campaigns" }}>
      Back to campaigns
    </Link>
  );
  if (query.isPending) return <Loading page />;
  if (query.error || !query.data)
    return (
      <Problem error={query.error} retry={() => query.refetch()} back={back} />
    );
  if (query.data.kind !== "campaign")
    return (
      <Navigate
        to="/admin/newsletter/$postId"
        params={{ postId: campaignId }}
        replace
      />
    );
  return <CampaignEditor key={campaignId} initial={query.data} />;
}

function CampaignEditor({ initial }: { initial: AdminPost }) {
  const navigate = useNavigate();
  const key = adminPostOptions(initial.id).queryKey;
  const live = useQuery(adminPostOptions(initial.id)).data ?? initial;
  const sending = useQuery(sendingOptions);
  const siteName = sending.data?.siteName ?? "";
  const serial = useSerial();
  const base = useRef(initial.updatedAt);
  // The last copy the server sent back: the cache gets it as this closes,
  // so the canvas doesn't redraw on every save.
  const latest = useRef(initial);
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, as it closes
  useEffect(
    () => () => {
      queryClient.setQueryData(key, latest.current);
      refreshNewsletter();
    },
    [],
  );
  const put = useCallback(
    (patch: Omit<PostUpdate, "baseUpdatedAt">, show = false) =>
      serial(async () => {
        try {
          const next = await post(
            postApi(initial.id),
            adminPostSchema,
            { ...patch, baseUpdatedAt: base.current },
            "PUT",
          );
          base.current = next.updatedAt;
          latest.current = next;
          if (show) queryClient.setQueryData(key, next);
          return next;
        } catch (error) {
          throw clash(error);
        }
      }),
    [serial, initial.id, key],
  );
  const adopt = (next: AdminPost) => {
    base.current = next.updatedAt;
    latest.current = next;
    queryClient.setQueryData(key, next);
    refreshNewsletter();
  };
  const sent = !!live.send || live.status === "published";
  const viewer = useReadOnly();
  // biome-ignore lint/correctness/useExhaustiveDependencies: adopt reads refs
  const spec = useMemo<EmailEditorSpec>(
    () => ({
      kind: "campaign",
      id: initial.id,
      name: live.title,
      emailKey: emailKey("post", initial.id),
      share: true,
      initial: {
        design: initial.design ?? emailTreeFromMarkdown(initial.body),
        subject: initial.subject,
        preheader: initial.preheader,
        updatedAt: initial.updatedAt,
      },
      readOnly:
        live.status === "draft"
          ? null
          : live.status === "scheduled"
            ? `Scheduled for ${live.scheduledAt ? when(live.scheduledAt) : "later"}. Unschedule it to change it.`
            : "It's been sent, so it stays as it went.",
      backLabel: "Back to campaigns",
      back: () =>
        navigate({ to: "/admin/email", search: { view: "campaigns" } }),
      save: async (patch) => {
        await put(patch);
      },
      reload: async () => {
        const fresh = await api(postApi(initial.id), adminPostSchema);
        adopt(fresh);
        return {
          design: fresh.design ?? emailTreeFromMarkdown(fresh.body),
          subject: fresh.subject,
          preheader: fresh.preheader,
          updatedAt: fresh.updatedAt,
        };
      },
      conflict:
        "This campaign changed elsewhere (an agent or another tab may have saved it).",
      preview: campaignPreview(live.title),
      test: () =>
        post(`${postApi(initial.id)}/test`, testSendResultSchema).then(
          (result) => result.sentTo.join(", "),
        ),
      limits: {
        subject: newsletterLimits.subject,
        preheader: newsletterLimits.preheader,
      },
      envelope: true,
      footer: { reason: campaignReason(siteName), links: campaignLinks },
      settings: (
        <PanelSection title="Campaign">
          <NameRow
            label="Name"
            value={live.title}
            max={newsletterLimits.title}
            disabled={live.status !== "draft"}
            onSave={(title) => put({ title }, true)}
          />
          <div className="grid gap-2 px-2.5 pt-2">
            <CampaignSegmentField
              value={live.segment.segmentId}
              disabled={live.status !== "draft"}
              onChange={(segmentId) =>
                void put(
                  { segment: { ...live.segment, segmentId } },
                  true,
                ).catch((error: Error) => toast.error(error.message))
              }
            />
            {!sent && (
              <CampaignReach
                campaignId={initial.id}
                segmentId={live.segment.segmentId}
              />
            )}
          </div>
        </PanelSection>
      ),
      tabs: sent
        ? [
            {
              value: "results",
              label: "Results",
              content: (
                <div className="px-2.5 py-3">
                  <PostResults
                    postId={initial.id}
                    readOnly={viewer}
                    onChanged={adopt}
                  />
                </div>
              ),
            },
          ]
        : [],
      tab: sent ? "results" : undefined,
      primary: (go) => (
        <CampaignPrimary go={go} campaign={live} onChanged={adopt} />
      ),
    }),
    [live, siteName, sent, put, navigate, initial, viewer],
  );
  return <EmailEditor spec={spec} />;
}

function CampaignPrimary({
  go,
  campaign,
  onChanged,
}: {
  go: EmailGo;
  campaign: AdminPost;
  onChanged: (next: AdminPost) => void;
}) {
  const chrome = useVariantChrome();
  const { actions } = useEditor();
  const [dialog, setDialog] = useState<"send" | "schedule" | null>(null);
  const [saved, setSaved] = useState<AdminPost | null>(null);
  const [busy, setBusy] = useState(false);
  const start = async (which: "send" | "schedule") => {
    setBusy(true);
    try {
      if (!(await go.ready())) return;
      const fresh = await api(postApi(campaign.id), adminPostSchema);
      const problem = postIssues({
        ...fresh,
        campaign: { segmentId: fresh.segment.segmentId },
      });
      if (problem) {
        toast.error(problem);
        if (/segment/i.test(problem)) {
          // The segment is the email's own setting, in the right panel.
          actions.selectNode();
          chrome.sheet("right");
        }
        return;
      }
      setSaved(fresh);
      setDialog(which);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Try again.");
    } finally {
      setBusy(false);
    }
  };
  const unschedule = useMutation({
    mutationFn: () =>
      post(`${postApi(campaign.id)}/unschedule`, adminPostSchema),
    onSuccess: (next) => {
      onChanged(next);
      toast.success("It's a draft again.");
    },
    onError: (error) => toast.error(error.message),
  });
  if (campaign.status === "scheduled")
    return (
      <Button
        variant="secondary"
        disabled={unschedule.isPending}
        onClick={() => unschedule.mutate()}
      >
        Unschedule
      </Button>
    );
  if (campaign.status !== "draft") return null;
  return (
    <>
      <Button
        variant="secondary"
        disabled={busy}
        onClick={() => void start("schedule")}
        className="max-sm:px-2"
      >
        <CalendarClock />
        <span className="max-sm:sr-only">Schedule</span>
      </Button>
      <Button disabled={busy} onClick={() => void start("send")}>
        <Send />
        Send
      </Button>
      {saved && dialog === "send" && (
        <SendDialog
          saved={saved}
          open
          onOpenChange={(open) => !open && setDialog(null)}
          onPublished={(next) => {
            onChanged(next);
            toast.success(
              next.send
                ? `Sent. It's sending to ${people(next.send.recipients)}.`
                : "Sent",
            );
            chrome.setTab("results");
            chrome.sheet("left");
          }}
        />
      )}
      {saved && dialog === "schedule" && (
        <ScheduleDialog
          saved={saved}
          open
          onOpenChange={(open) => !open && setDialog(null)}
          onScheduled={(next) => {
            onChanged(next);
            toast.success(
              next.scheduledAt
                ? `Scheduled for ${when(next.scheduledAt)}`
                : "Scheduled",
            );
          }}
        />
      )}
    </>
  );
}

/* A template ------------------------------------------------------------- */

export function TemplateEmailPage() {
  const { id = "" } = useParams({ strict: false }) as { id?: string };
  const library = useQuery({ ...emailLibraryOptions, staleTime: 0 });
  const back = (
    <Link to="/admin/email" search={{ view: "templates" }}>
      Back to templates
    </Link>
  );
  if (library.isPending) return <Loading page />;
  if (library.error || !library.data)
    return (
      <Problem
        error={library.error}
        retry={() => library.refetch()}
        back={back}
      />
    );
  const saved = library.data.saved.find((each) => each.id === id);
  const starter = library.data.starters.find((each) => each.key === id);
  if (!saved && !starter)
    return (
      <Problem message="This template isn't there any more." back={back} />
    );
  return (
    <TemplateEditor
      key={id}
      saved={saved ?? null}
      starter={
        starter
          ? {
              key: starter.key,
              name: starter.name,
              subject: starter.subject,
              preheader: starter.preheader,
              body: starter.body,
            }
          : null
      }
    />
  );
}

function TemplateEditor({
  saved,
  starter,
}: {
  saved: EmailSavedTemplate | null;
  starter: {
    key: string;
    name: string;
    subject: string;
    preheader: string;
    body: string;
  } | null;
}) {
  const navigate = useNavigate();
  const sending = useQuery(sendingOptions);
  const siteName = sending.data?.siteName ?? "";
  const serial = useSerial();
  const source = (saved ?? starter) as NonNullable<
    typeof saved | typeof starter
  >;
  const design =
    (saved?.design as EmailTree | null | undefined) ??
    emailTreeFromMarkdown(source.body);
  const id = saved?.id ?? starter?.key ?? "";
  // Every field goes with each save: the library keeps whole templates.
  // A template written in words opens converted, but its design is only
  // sent once the canvas changes it: a new name or subject leaves it words.
  const latest = useRef<{
    name: string;
    subject: string;
    preheader: string;
    body: string;
    design?: EmailTree;
  }>({
    name: source.name,
    subject: source.subject,
    preheader: source.preheader,
    body: source.body,
    design: saved?.design ?? undefined,
  });
  const [name, setName] = useState(source.name);
  useEffect(
    () => () => {
      void queryClient.invalidateQueries({ queryKey: emailLibraryKey });
    },
    [],
  );
  const put = useCallback(
    (patch: Partial<typeof latest.current>) =>
      serial(async () => {
        const body = { ...latest.current, ...patch };
        const next = await post(
          emailLibraryItemApi(id),
          emailSavedTemplateSchema,
          body,
          "PUT",
        );
        latest.current = {
          ...body,
          body: next.body,
          design: next.design ?? body.design,
        };
        return next;
      }),
    [serial, id],
  );
  const copy = useMutation({
    mutationFn: () =>
      post(emailLibraryApi, emailSavedTemplateSchema, {
        name: `${source.name} (copy)`.slice(0, 80),
        subject: source.subject,
        preheader: source.preheader,
        body: source.body,
        // A starting template is words: its copy stays words until built.
        design: saved?.design ?? null,
      }),
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: emailLibraryKey });
      toast.success("Saved a copy you can change");
      void navigate({
        to: "/admin/email/library/$id",
        params: { id: created.id },
      });
    },
    onError: (error) => toast.error(error.message),
  });
  // biome-ignore lint/correctness/useExhaustiveDependencies: read once per template
  const spec = useMemo<EmailEditorSpec>(
    () => ({
      kind: "template",
      id,
      name,
      // A starting template has no history: its copy does.
      emailKey: saved ? emailKey("template", saved.id) : undefined,
      share: !!saved,
      initial: {
        design,
        subject: source.subject,
        preheader: source.preheader,
        updatedAt: saved?.updatedAt ?? "",
      },
      readOnly: saved
        ? null
        : "A starting template. Save a copy to make it your own.",
      backLabel: "Back to templates",
      back: () =>
        navigate({ to: "/admin/email", search: { view: "templates" } }),
      save: async (patch) => {
        await put(patch);
      },
      // The template as the server has it now (after a restore, say).
      reload: saved
        ? async () => {
            const fresh = (
              await api(emailLibraryApi, emailTemplateLibrarySchema)
            ).saved.find((each) => each.id === saved.id);
            if (!fresh) throw new Error("This template was deleted.");
            latest.current = {
              ...latest.current,
              subject: fresh.subject,
              preheader: fresh.preheader,
              body: fresh.body,
              design: fresh.design ?? undefined,
            };
            return {
              design:
                (fresh.design as EmailTree | null) ??
                emailTreeFromMarkdown(fresh.body),
              subject: fresh.subject,
              preheader: fresh.preheader,
              updatedAt: fresh.updatedAt,
            };
          }
        : undefined,
      preview: campaignPreview(name),
      limits: {
        subject: newsletterLimits.subject,
        preheader: newsletterLimits.preheader,
      },
      envelope: true,
      footer: { reason: campaignReason(siteName), links: campaignLinks },
      settings: (
        <PanelSection title="Template">
          <NameRow
            label="Name"
            value={name}
            max={80}
            disabled={!saved}
            onSave={async (next) => {
              await put({ name: next });
              setName(next);
            }}
          />
          <p className="px-2.5 pt-1.5 text-(--fr-text-muted) leading-[1.6]">
            New campaigns and automation emails can start from it: its subject
            line, preview text and blocks are copied in.
          </p>
        </PanelSection>
      ),
      primary: (go) =>
        saved ? (
          <SaveButton go={go} what="the template" />
        ) : (
          <Button disabled={copy.isPending} onClick={() => copy.mutate()}>
            <Copy />
            Save a copy
          </Button>
        ),
    }),
    [id, name, siteName, put, copy.isPending],
  );
  return <EmailEditor spec={spec} />;
}

/* An automation's email ---------------------------------------------------- */

const replaceStep = (
  steps: readonly FlowStep[],
  stepId: string,
  change: (step: Extract<FlowStep, { type: "email" }>) => FlowStep,
): FlowStep[] =>
  steps.map((step) => {
    if (step.id === stepId && step.type === "email") return change(step);
    if (step.type === "branch")
      return {
        ...step,
        yes: replaceStep(step.yes, stepId, change) as typeof step.yes,
        no: replaceStep(step.no, stepId, change) as typeof step.no,
      };
    return step;
  });

const inputOf = (flow: Flow) => ({
  name: flow.name,
  description: flow.description,
  trigger: flow.trigger,
  conditions: flow.conditions,
  steps: flow.steps,
  repeat: flow.repeat,
});

export function AutomationEmailPage() {
  const { flowId = "", stepId = "" } = useParams({ strict: false }) as {
    flowId?: string;
    stepId?: string;
  };
  const detail = useQuery({ ...flowDetailOptions(flowId), staleTime: 0 });
  const back = (
    <Link to="/admin/automations/people/$flowId" params={{ flowId }}>
      Back to the automation
    </Link>
  );
  if (detail.isPending) return <Loading page />;
  if (detail.error || !detail.data)
    return (
      <Problem
        error={detail.error}
        retry={() => detail.refetch()}
        back={back}
      />
    );
  const step = flowAllSteps(detail.data.flow.steps).find(
    (each) => each.id === stepId,
  );
  if (step?.type !== "email")
    return (
      <Problem
        message="This email isn't in the automation. Save the automation, then open it again."
        back={back}
      />
    );
  return (
    <AutomationEmailEditor
      key={`${flowId}:${stepId}`}
      flow={detail.data.flow}
      step={step}
      email={detail.data.email}
    />
  );
}

function AutomationEmailEditor({
  flow,
  step,
  email,
}: {
  flow: Flow;
  step: Extract<FlowStep, { type: "email" }>;
  email: { ready: boolean; reason: string | null };
}) {
  const navigate = useNavigate();
  const sending = useQuery(sendingOptions);
  const siteName = sending.data?.siteName ?? "";
  const serial = useSerial();
  const key = flowDetailOptions(flow.id).queryKey;
  const live = useQuery(flowDetailOptions(flow.id)).data?.flow ?? flow;
  const latest = useRef<Flow>(flow);
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, as it closes
  useEffect(
    () => () => {
      queryClient.setQueryData(key, (current) =>
        current ? { ...current, flow: latest.current } : current,
      );
      void queryClient.invalidateQueries({ queryKey: flowsKey });
    },
    [],
  );
  const place = flowPlaces(flow.steps).get(step.id)?.name ?? "Email";
  const on = live.status === "on";
  // biome-ignore lint/correctness/useExhaustiveDependencies: read once per email
  const spec = useMemo<EmailEditorSpec>(
    () => ({
      kind: "automation",
      id: `${flow.id}-${step.id}`,
      emailKey: emailKey("automation", flow.id, step.id),
      share: true,
      name: `${live.name} · ${place}`,
      initial: {
        design:
          (step.design as EmailTree | null | undefined) ??
          emailTreeFromMarkdown(step.body),
        subject: step.subject,
        preheader: step.preheader,
        updatedAt: flow.updatedAt,
      },
      readOnly: on
        ? "It's on, so its emails can't change. Turn it off in the automation to edit."
        : null,
      backLabel: "Back to the automation",
      back: () =>
        navigate({
          to: "/admin/automations/people/$flowId",
          params: { flowId: flow.id },
        }),
      // The automation as it is now, with this email changed in it.
      save: (patch) =>
        serial(async () => {
          const fresh = (await api(flowPath(flow.id), flowDetailSchema)).flow;
          if (fresh.status === "on")
            throw new Error(
              "It's on now, so this change wasn't saved. Turn it off to edit its emails.",
            );
          if (!flowAllSteps(fresh.steps).some((each) => each.id === step.id))
            throw new Error(
              "This email was taken out of the automation elsewhere.",
            );
          const next = await post(
            flowPath(flow.id),
            flowSchema,
            {
              ...inputOf(fresh),
              steps: replaceStep(fresh.steps, step.id, (current) => ({
                ...current,
                ...patch,
              })),
            },
            "PUT",
          );
          latest.current = next;
        }),
      // The email as the server has it now (after a restore, say).
      reload: async () => {
        const fresh = (await api(flowPath(flow.id), flowDetailSchema)).flow;
        latest.current = fresh;
        const now = flowAllSteps(fresh.steps).find(
          (each) => each.id === step.id,
        );
        if (now?.type !== "email")
          throw new Error(
            "This email was taken out of the automation elsewhere.",
          );
        return {
          design:
            (now.design as EmailTree | null | undefined) ??
            emailTreeFromMarkdown(now.body),
          subject: now.subject,
          preheader: now.preheader,
          updatedAt: fresh.updatedAt,
        };
      },
      preview: (draft) =>
        post(
          "/api/admin/automations/email-preview",
          newsletterEmailHtmlSchema,
          {
            step: {
              subject: draft.subject,
              preheader: draft.preheader,
              body: step.body,
              design: draft.design,
            },
          },
        ).then((drawn) => drawn.html),
      test: () =>
        post(`${flowPath(flow.id)}/test`, flowTestResultSchema, {
          stepId: step.id,
        }).then((result) => result.sentTo),
      testBlocked: email.ready
        ? null
        : `Emails can't be sent yet${email.reason ? `: ${email.reason.replace(/[.\s]+$/, "")}` : ""}.`,
      limits: {
        subject: flowLimits.subjectMax,
        preheader: flowLimits.preheaderMax,
      },
      envelope: true,
      footer: {
        reason: `You're getting this because of your account with ${siteName || "this site"}, or something you signed up for there.`,
        links: [{ href: "#", label: "Unsubscribe" }],
      },
      settings: (
        <PanelSection title="Automation email">
          <p className="px-2.5 text-(--fr-text-muted) leading-[1.6]">
            {place} of {live.name}. It goes when someone reaches it; its timing
            and conditions are set in the automation.
          </p>
          <div className="px-2.5 pt-2">
            <Button
              size="sm"
              variant="secondary"
              onClick={() =>
                navigate({
                  to: "/admin/automations/people/$flowId",
                  params: { flowId: flow.id },
                })
              }
            >
              Open the automation
            </Button>
          </div>
        </PanelSection>
      ),
      primary: (go) => <SaveButton go={go} what="to the automation" />,
    }),
    [live.name, live.status, siteName, email.ready, email.reason],
  );
  return <EmailEditor spec={spec} />;
}

/* The email styles, on a sample -------------------------------------------- */

/** An email with one of most blocks, to see the styles on. */
function sampleTree(): EmailTree {
  const { tree, add, footer } = emailTreeBuilder();
  const top = add("EmailSection", emailTreeRoot, {
    ground: "card",
    padding: "medium",
  });
  add("EmailHeading", top, {
    text: "This is how your emails look",
    level: "h1",
    align: "left",
  });
  add("EmailText", top, {
    text: "Every email is drawn in these styles: your colours, fonts and logo, with **bold**, *italics* and [links](https://example.com) in the accent where it reads.",
    style: "large",
    align: "left",
  });
  add("EmailButton", top, {
    label: "A button",
    href: "https://example.com",
    align: "left",
    width: "auto",
  });
  const accent = add("EmailSection", emailTreeRoot, {
    ground: "accent",
    padding: "medium",
  });
  add("EmailHeading", accent, {
    text: "A section on the accent",
    level: "h2",
    align: "center",
  });
  add("EmailText", accent, {
    text: "Words on it take the colour that reads best.",
    style: "body",
    align: "center",
  });
  const last = add("EmailSection", emailTreeRoot, {
    ground: "card",
    padding: "medium",
  });
  add("EmailText", last, {
    text: "A quote, as a reply or a review might be.",
    style: "quote",
    align: "left",
  });
  add("EmailDivider", last, {});
  add("EmailSocial", last, { align: "center" });
  footer({ text: "", align: "center" });
  return tree;
}

export function EmailStylesPage() {
  const navigate = useNavigate();
  const sending = useQuery(sendingOptions);
  const siteName = sending.data?.siteName ?? "";
  const spec = useMemo<EmailEditorSpec>(
    () => ({
      kind: "design",
      id: "styles",
      name: "Email styles",
      initial: {
        design: sampleTree(),
        subject: "",
        preheader: "",
        updatedAt: "",
      },
      readOnly:
        "A sample email, to see your styles on. Open an email in Emails to build it.",
      backLabel: "Back to Emails",
      back: () => navigate({ to: "/admin/email" }),
      save: async () => undefined,
      limits: {
        subject: newsletterLimits.subject,
        preheader: newsletterLimits.preheader,
      },
      envelope: false,
      footer: { reason: campaignReason(siteName), links: campaignLinks },
      tab: "styles",
    }),
    [navigate, siteName],
  );
  return <EmailEditor spec={spec} />;
}
