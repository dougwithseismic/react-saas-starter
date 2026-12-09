/*
 * A newsletter post designed on the canvas (PRD 146, part C), full window.
 * The canvas is the post's email and its page: what's built here is what
 * subscribers get and what /newsletter/<slug> shows. Everything saves as
 * it's made; Save says so. Sending stays in the post editor, with the
 * post's title, address, cover and who gets it. A post with a paywall break
 * stays in Markdown for now, and one that's scheduled or sent is only
 * looked at here.
 */
import {
  type AdminPost,
  adminPostSchema,
  designedWithBreak,
  type EmailTree,
  emailKey,
  emailTreeFromMarkdown,
  newsletterEmailHtmlSchema,
  newsletterLimits,
  type PostUpdate,
  pollSettingsOf,
  postPath,
  showsOnWeb,
  testSendResultSchema,
} from "@repo/contracts";
import { Button, PanelSection, toast } from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { Link, Navigate, useNavigate, useParams } from "@tanstack/react-router";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Loading, QueryError } from "../../components/query-state";
import { api, post } from "../../lib/api";
import { ApiError } from "../../lib/auth-client";
import { queryClient } from "../../lib/query-client";
import { when } from "../newsletter/admin/shared";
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

const reason = (siteName: string) =>
  `You're getting this because you subscribed to ${siteName || "this site"}.`;
const links = [
  { href: "#", label: "Manage what you get" },
  { href: "#", label: "Unsubscribe" },
];

/** What the canvas starts from: its design, or one made from its words. */
const designOf = (saved: AdminPost): EmailTree =>
  saved.design ?? emailTreeFromMarkdown(saved.body);

/** Why nothing changes here, or null. */
function readOnlyOf(saved: AdminPost): string | null {
  if (saved.status === "scheduled")
    return `Scheduled for ${saved.scheduledAt ? when(saved.scheduledAt) : "later"}. Unschedule it in the post editor to change it.`;
  if (saved.send) return "It's been sent, so it stays as it went.";
  return null;
}

/**
 * Drawn by the server as the post's email (not a campaign: its page link and
 * poll come too), as the test send fills it, measured for Gmail's clip.
 */
const postPreview =
  (saved: AdminPost) =>
  (draft: EmailDraft): Promise<string> => {
    const poll = saved.poll && pollSettingsOf(saved.poll);
    return post(`${newsletterApi}/email-preview`, newsletterEmailHtmlSchema, {
      post: {
        title: saved.title || "Untitled",
        subtitle: saved.subtitle,
        cover: null,
        body: "",
        paidBody: "",
        access: null,
        preheader: draft.preheader,
        authors: [],
        episode: null,
        poll: poll && {
          question: poll.question,
          answers: poll.answers.map((answer) => ({ label: answer.label })),
          multiple: poll.multiple,
          closesAt: poll.closesAt,
          results: poll.results,
        },
        design: draft.design,
        campaign: false,
        subject: draft.subject,
      },
      webPath: showsOnWeb(saved.delivery) ? postPath(saved.slug) : null,
      copy: "full",
    }).then((drawn) => drawn.html);
  };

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
        <p className="max-w-110 leading-[1.5]">{message}</p>
      )}
      {back}
    </main>
  );
}

/** Save: everything goes as it's made, so this says it's all kept. */
function SaveButton({ go }: { go: EmailGo }) {
  const [saving, setSaving] = useState(false);
  return (
    <Button
      disabled={saving}
      onClick={async () => {
        setSaving(true);
        try {
          await go.flush();
          toast.success("Saved the post");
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

export function PostEmailPage() {
  const { postId = "" } = useParams({ strict: false }) as { postId?: string };
  const query = useQuery({ ...adminPostOptions(postId), staleTime: 0 });
  const back = (
    <Link to="/admin/newsletter/$postId" params={{ postId }}>
      Back to the post
    </Link>
  );
  if (query.isPending) return <Loading page />;
  if (query.error || !query.data)
    return (
      <Problem error={query.error} retry={() => query.refetch()} back={back} />
    );
  if (query.data.kind === "campaign")
    return (
      <Navigate
        to="/admin/email/campaigns/$campaignId"
        params={{ campaignId: postId }}
        replace
      />
    );
  // The canvas has no paywall break yet: such a post stays in Markdown.
  if (query.data.access || query.data.paidBody.trim())
    return <Problem message={designedWithBreak} back={back} />;
  return <PostDesignEditor key={postId} initial={query.data} />;
}

function PostDesignEditor({ initial }: { initial: AdminPost }) {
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
    (patch: Omit<PostUpdate, "baseUpdatedAt">) =>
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
          return next;
        } catch (error) {
          throw clash(error);
        }
      }),
    [serial, initial.id],
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: reads refs
  const spec = useMemo<EmailEditorSpec>(
    () => ({
      kind: "post",
      id: initial.id,
      name: live.title,
      initial: {
        design: designOf(initial),
        subject: initial.subject,
        preheader: initial.preheader,
        updatedAt: initial.updatedAt,
      },
      readOnly: readOnlyOf(live),
      emailKey: emailKey("post", initial.id),
      share: true,
      backLabel: "Back to the post",
      back: async () => {
        // The saves still going finish first, so the post editor opens on
        // the copy they made.
        await serial(() => Promise.resolve());
        queryClient.setQueryData(key, latest.current);
        await navigate({
          to: "/admin/newsletter/$postId",
          params: { postId: initial.id },
        });
      },
      save: async (patch) => {
        await put(patch);
      },
      reload: async () => {
        const fresh = await api(postApi(initial.id), adminPostSchema);
        base.current = fresh.updatedAt;
        latest.current = fresh;
        queryClient.setQueryData(key, fresh);
        refreshNewsletter();
        return {
          design: designOf(fresh),
          subject: fresh.subject,
          preheader: fresh.preheader,
          updatedAt: fresh.updatedAt,
        };
      },
      conflict:
        "This post changed elsewhere (an agent or another tab may have saved it).",
      preview: postPreview(live),
      test: () =>
        post(`${postApi(initial.id)}/test`, testSendResultSchema).then(
          (result) => result.sentTo.join(", "),
        ),
      limits: {
        subject: newsletterLimits.subject,
        preheader: newsletterLimits.preheader,
      },
      envelope: true,
      footer: { reason: reason(siteName), links },
      settings: (
        <PanelSection title="Post">
          <p className="px-2.5 pb-2 text-muted-foreground leading-[1.5]">
            This is the post's email and its page
            {showsOnWeb(live.delivery) ? ` at ${postPath(live.slug)}` : ""}. Its
            title, address, cover and who gets it are in the post editor, where
            it's published and sent.
            {live.status === "published" && showsOnWeb(live.delivery)
              ? " It's published: each change shows on its page as it saves."
              : ""}
          </p>
        </PanelSection>
      ),
      primary: (go) => <SaveButton go={go} />,
    }),
    [live, siteName, put, navigate, initial, serial],
  );
  return <EmailEditor spec={spec} />;
}
