/*
 * An account email on the canvas (PRD 146, part C): Reset password, Verify
 * email, an order's receipt… each opens as itself, its template in code
 * (or the words an admin wrote for it) made into blocks. Its action
 * button and its message block are what it's for, so they're locked in
 * place and Checks holds Publish without them. Changes are a draft until
 * Publish: nothing half-made sends, and Discard goes back to what does.
 */
import {
  type AccountEmailDesign,
  accountEmailDesignSchema,
  accountEmailSavedSchema,
  accountEmailSlots,
  type EmailKind,
  emailKey,
  emailKinds,
  emailRenderedSchema,
  emailTemplateTestResultSchema,
  emailTemplateVariables,
  eventEmailValuesUsed,
} from "@repo/contracts";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  Badge,
  Button,
  PanelSection,
  PropertyRow,
  toast,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Link,
  useNavigate,
  useParams,
  useSearch,
} from "@tanstack/react-router";
import { Info, RotateCcw, Upload } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Loading, QueryError } from "../../components/query-state";
import { api, post } from "../../lib/api";
import { relativeTime } from "../account/shared";
import { useReadOnly } from "../admin/export-link";
import { useVariantChrome } from "../editor/editor";
import { PreviewingBar } from "../editor/event-preview";
import { emailListOptions } from "../email/admin/list-queries";
import { shownListSearch } from "../email/admin/list-search";
import { emailTemplatesKey, templateApi } from "../email/queries";
import { sendingOptions } from "../newsletter/queries";
import { clash, useSerial } from "./autosave";
import { SampleMessage } from "./blocks";
import type { EmailVariable } from "./canvas";
import {
  type EmailDraft,
  EmailEditor,
  type EmailEditorSpec,
  type EmailGo,
} from "./email-editor";
import { eventFieldVariables, usePreviewedEventFields } from "./event-fields";

const designApi = (kind: EmailKind) => `${templateApi(kind)}/design`;

const accountDesignOptions = (kind: EmailKind) => ({
  queryKey: [...emailTemplatesKey, kind, "design"],
  queryFn: ({ signal }: { signal: AbortSignal }) =>
    api(designApi(kind), accountEmailDesignSchema, signal),
  staleTime: 0,
});

/** A note as a sentence, its first word lower-cased after a colon. */
const sentence = (note: string, after = false) => {
  const text =
    after && /^[A-Z][a-z]/.test(note)
      ? note.charAt(0).toLowerCase() + note.slice(1)
      : note;
  return /[.!?]$/.test(text) ? text : `${text}.`;
};

const isEmailKind = (kind: string): kind is EmailKind =>
  (emailKinds as readonly string[]).includes(kind);

const liveCopy: Record<AccountEmailDesign["live"], string> = {
  design: "Its design",
  words: "Its written words",
  code: "The original",
};

export function AccountEmailPage() {
  const { kind } = useParams({ strict: false }) as { kind?: string };
  // `?tab=styles` opens it on Styles: where admin search's "Email styles"
  // lands, since there's no sample email to show them on.
  const { tab } = useSearch({ strict: false }) as { tab?: unknown };
  const back = (
    <Link to="/admin/email" search={shownListSearch()}>
      Back to emails
    </Link>
  );
  if (!kind || !isEmailKind(kind))
    return (
      <main
        id="main-content"
        className="grid h-dvh place-content-center gap-2.5 bg-panel text-center"
      >
        <p>There's no such email.</p>
        {back}
      </main>
    );
  return (
    <AccountEmailLoader
      key={kind}
      kind={kind}
      tab={tab === "styles" ? "styles" : undefined}
    />
  );
}

function AccountEmailLoader({
  kind,
  tab,
}: {
  kind: EmailKind;
  tab?: "styles";
}) {
  const design = useQuery(accountDesignOptions(kind));
  if (design.isPending) return <Loading page />;
  if (design.error || !design.data)
    return (
      <main
        id="main-content"
        className="grid h-dvh place-content-center gap-2.5 bg-panel"
      >
        <QueryError error={design.error} retry={() => design.refetch()} />
        <Link to="/admin/email" className="text-center">
          Back to emails
        </Link>
      </main>
    );
  return <AccountEmailEditor kind={kind} initial={design.data} tab={tab} />;
}

function AccountEmailEditor({
  kind,
  initial,
  tab,
}: {
  kind: EmailKind;
  initial: AccountEmailDesign;
  tab?: "styles";
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const serial = useSerial();
  // What the server has now: its draft's stamp, and whether it differs
  // from what sends.
  const [state, setState] = useState(initial);
  const base = useRef(initial.draft.updatedAt);
  // The draft as the server keeps it, which a test sends: the event's
  // fields go with it only as it uses them.
  const kept = useRef<EmailDraft>(initial.draft);
  const adopt = useCallback((next: AccountEmailDesign) => {
    base.current = next.draft.updatedAt;
    kept.current = next.draft;
    setState(next);
  }, []);
  // Off, and why, as the list says it: account mail is off only while
  // email isn't set up, and then no test can go either.
  const listed = useQuery(emailListOptions).data?.emails.find(
    (email) => email.ref.kind === "account" && email.ref.emailKind === kind,
  );
  const off = listed?.state === "off" ? listed.note : null;
  const refetch = useCallback(async () => {
    const next = await api(designApi(kind), accountEmailDesignSchema);
    adopt(next);
    return next;
  }, [kind, adopt]);
  useEffect(
    () => () => {
      void queryClient.invalidateQueries({ queryKey: emailTemplatesKey });
    },
    [queryClient],
  );
  // An event's email holds its fields too, drawn with the event the
  // canvas previews (PRD 155, part E); its previews and tests use it.
  const about = !!emailTemplateVariables[kind].sources?.includes("event");
  const fields = usePreviewedEventFields(about);
  const variables = useMemo<EmailVariable[]>(
    () => [
      ...initial.variables.map((variable) => ({
        name: variable.name,
        label: variable.label,
        sample: initial.sample.values[variable.name] ?? "",
      })),
      ...(fields ? eventFieldVariables(fields) : []),
    ],
    [initial, fields],
  );
  // The sample message as the email draws it, in the canvas's look and
  // view; its links are drawn, not followed, as every link on the canvas.
  const message = useMemo(() => {
    const { body, html, blocks } = initial.sample.message;
    return body || html || blocks?.length ? (
      <SampleMessage body={body} html={html} blocks={blocks} />
    ) : undefined;
  }, [initial]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: read once per email
  const spec = useMemo<EmailEditorSpec>(
    () => ({
      kind: "account",
      id: kind,
      name: initial.label,
      initial: initial.draft,
      readOnly: null,
      backLabel: "Back to emails",
      back: () => navigate({ to: "/admin/email", search: shownListSearch() }),
      save: (patch) =>
        serial(async () => {
          try {
            const saved = await post(
              designApi(kind),
              accountEmailSavedSchema,
              { ...patch, baseUpdatedAt: base.current },
              "PUT",
            );
            base.current = saved.updatedAt;
            kept.current = { ...kept.current, ...patch };
            // Only the first save changes what the panels show (it's a
            // draft now); later ones keep the editor's frame as it is.
            setState((current) =>
              current.changed ? current : { ...current, changed: true },
            );
          } catch (error) {
            throw clash(error);
          }
        }),
      reload: async () => (await refetch()).draft,
      conflict:
        "This email's draft changed elsewhere (an agent or another tab may have saved it).",
      // Only the fields it uses: a description or a calendar link can be
      // long, and most emails hold a few.
      preview: (draft) =>
        post(
          `${designApi(kind)}/preview`,
          emailRenderedSchema,
          fields
            ? { ...draft, fields: eventEmailValuesUsed(fields, draft) }
            : draft,
        ).then((drawn) => drawn.html),
      test: () =>
        post(
          `${designApi(kind)}/test`,
          emailTemplateTestResultSchema,
          fields ? { fields: eventEmailValuesUsed(fields, kept.current) } : {},
        ).then((sent) => sent.to),
      testBlocked: off ? sentence(off) : null,
      limits: { subject: 300, preheader: 300 },
      envelope: true,
      footer: initial.footer,
      emailKey: emailKey("account", kind),
      variables,
      message,
      slots: accountEmailSlots(kind),
      cards: false,
      share: true,
      settings: <AccountSettings state={state} off={off} />,
      sending: <AccountSending />,
      primary: (go) => (
        <AccountPrimary kind={kind} go={go} state={state} adopt={adopt} />
      ),
      tab,
      banner: about ? <PreviewingBar what="email" /> : undefined,
    }),
    [kind, state, off, adopt, refetch, variables, message, fields, about],
  );
  return <EmailEditor spec={spec} />;
}

/** The right panel with nothing chosen: what it is and what sends now. */
function AccountSettings({
  state,
  off,
}: {
  state: AccountEmailDesign;
  /** Why it doesn't send now, as the list says; or null. */
  off: string | null;
}) {
  return (
    <PanelSection title="Account email">
      <p className="px-2.5 text-(--fr-text-muted) leading-[1.6]">
        {state.description}
      </p>
      {off && (
        <p className="flex gap-1.5 px-2.5 pt-1 text-(--fr-text-muted) leading-[1.6]">
          <Info aria-hidden="true" className="mt-1 size-3 shrink-0" />
          <span>Off: {sentence(off, true)}</span>
        </p>
      )}
      <PropertyRow label="In use">
        <span className="flex min-w-0 flex-wrap items-center gap-1.5">
          <span className="text-foreground leading-snug">
            {liveCopy[state.live]}
          </span>
          {state.changed && <Badge variant="tint">Draft</Badge>}
        </span>
      </PropertyRow>
      {state.publishedAt && (
        <PropertyRow label="Published">
          <span className="block min-w-0 truncate text-foreground">
            {relativeTime(state.publishedAt)}
            {state.publishedBy ? `, ${state.publishedBy}` : ""}
          </span>
        </PropertyRow>
      )}
      <p className="px-2.5 pt-1.5 text-(--fr-text-muted) leading-[1.6]">
        {state.changed
          ? "Your changes are a draft: the one in use stays as it was until you publish."
          : "Changes you make are a draft until you publish them."}
      </p>
    </PanelSection>
  );
}

/** Who account mail goes from: EMAIL_FROM, not the newsletter's sender. */
function AccountSending() {
  const sending = useQuery(sendingOptions);
  const domain = sending.data?.account.domain;
  const from = domain ? `EMAIL_FROM, on ${domain}` : "EMAIL_FROM";
  return (
    <PanelSection title="Sending">
      <PropertyRow label="From">
        <span className="block min-w-0 truncate text-foreground" title={from}>
          {from}
        </span>
      </PropertyRow>
      <p className="px-2.5 pt-1 text-(--fr-text-muted) leading-[1.6]">
        Set where the server runs, not in Newsletter → Sending.
      </p>
    </PanelSection>
  );
}

/** Publish, Discard and going back to the template. */
function AccountPrimary({
  kind,
  go,
  state,
  adopt,
}: {
  kind: EmailKind;
  go: EmailGo;
  state: AccountEmailDesign;
  adopt: (next: AccountEmailDesign) => void;
}) {
  const { changed } = state;
  const chrome = useVariantChrome();
  const viewer = useReadOnly();
  const [confirm, setConfirm] = useState<"discard" | "reset" | null>(null);
  const after = async (next: AccountEmailDesign) => {
    adopt(next);
    await chrome.reload();
  };
  const publish = useMutation({
    mutationFn: async () => {
      if (!(await go.ready())) return null;
      return post(`${designApi(kind)}/publish`, accountEmailDesignSchema, {});
    },
    onSuccess: async (next) => {
      if (!next) return;
      await after(next);
      toast.success(
        `Published. The next “${next.label}” email sends like this.`,
      );
    },
    onError: (error) => toast.error(error.message),
  });
  const undo = useMutation({
    mutationFn: async (what: "discard" | "reset") => {
      await go.flush().catch(() => undefined);
      return post(`${designApi(kind)}/${what}`, accountEmailDesignSchema, {});
    },
    onSuccess: async (next, what) => {
      await after(next);
      toast.success(
        what === "discard"
          ? "Draft discarded: this is the one in use."
          : "Back to the original: it's the one in use now.",
      );
    },
    onError: (error) => toast.error(error.message),
  });
  if (viewer) return null;
  // Nothing to undo: no draft, and the original is in use.
  const undoable = changed || state.live !== "code";
  return (
    <>
      {undoable && (
        // Just the icon: with its words the bar has no room left for the
        // saved state ("Subject line not saved"), which a draft is when it shows.
        <Button
          variant="ghost"
          size="icon"
          disabled={undo.isPending}
          aria-label={changed ? "Discard changes" : "Start over"}
          title={changed ? "Discard changes" : "Start over"}
          onClick={() => setConfirm(changed ? "discard" : "reset")}
        >
          <RotateCcw />
        </Button>
      )}
      <Button
        disabled={!changed || publish.isPending}
        loading={publish.isPending}
        title={changed ? undefined : "Nothing to publish yet"}
        onClick={() => publish.mutate()}
      >
        <Upload />
        Publish
      </Button>
      <AlertDialog
        open={confirm !== null}
        onOpenChange={(open) => {
          if (!open) setConfirm(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogTitle>
            {confirm === "discard"
              ? "Discard your changes?"
              : "Start over from the original?"}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {confirm === "discard"
              ? "The canvas goes back to the one in use. Your draft stays in History."
              : `The next ${state.label.toLowerCase()} email uses the original, as it ships with the site. What's in use now stays in History.`}
          </AlertDialogDescription>
          <div className="flex justify-end gap-2">
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (confirm) undo.mutate(confirm);
              }}
            >
              {confirm === "discard" ? "Discard" : "Start over"}
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
