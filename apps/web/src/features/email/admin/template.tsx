/*
 * One account email in the editor (PRD 116, part B). Left: its subject,
 * preview line and words, with the variables this email is given. Right:
 * the email as it arrives, rendered by the server with sample values and
 * sized against Gmail's clip, and every version saved. Saving refuses a
 * draft missing a variable the email needs; Reset goes back to the
 * template in code. The demo login reads only.
 */
import type { EmailEditorRef } from "@react-email/editor";
import {
  type EmailKind,
  type EmailTemplateDetail,
  type EmailTemplateDoc,
  type EmailTemplateDraft,
  type EmailTemplateVersion,
  emailKindSchema,
  emailRenderedSchema,
  emailTemplateDetailSchema,
  emailTemplateProblem,
  emailTemplateTestResultSchema,
  newsletterLimits,
} from "@repo/contracts";
import {
  Alert,
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  Badge,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Field,
  Input,
  Progress,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  toast,
} from "@repo/ui";
import { keepPreviousData, useMutation, useQuery } from "@tanstack/react-query";
import { Link, useBlocker, useParams } from "@tanstack/react-router";
import { ArrowLeft, MoreHorizontal, Send } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Loading, QueryError } from "../../../components/query-state";
import { post } from "../../../lib/api";
import { queryClient } from "../../../lib/query-client";
import { relativeTime } from "../../account/shared";
import { useReadOnly } from "../../admin/export-link";
import { useSettled } from "../../newsletter/admin/shared";
import {
  emailTemplateOptions,
  emailTemplatesOptions,
  emailTemplateVersionOptions,
  templateApi,
} from "../queries";
import BodyEditor from "./body-editor";

export default function AdminEmailTemplatePage() {
  const { kind } = useParams({ from: "/admin/email/templates/$kind" });
  const parsed = emailKindSchema.safeParse(kind);
  if (!parsed.success)
    return (
      <div className="p-5">
        <Alert tone="warning" title="There's no email by that name">
          <Link to="/admin/email/templates" className="underline">
            See every email
          </Link>
        </Alert>
      </div>
    );
  return <TemplateLoader kind={parsed.data} />;
}

function TemplateLoader({ kind }: { kind: EmailKind }) {
  const detail = useQuery(emailTemplateOptions(kind));
  if (detail.isError)
    return (
      <div className="p-5">
        <QueryError error={detail.error} retry={() => detail.refetch()} />
      </div>
    );
  if (!detail.data)
    return (
      <div className="p-5">
        <Loading />
      </div>
    );
  return <TemplateEditor key={kind} kind={kind} detail={detail.data} />;
}

type Target = "subject" | "preview" | "body";

type Starting = {
  subject: string;
  preview: string;
  body: EmailTemplateDoc | string;
};

/** What the editor starts from: an edit, or the template in code. */
function startingPoint(
  detail: EmailTemplateDetail,
  edit: EmailTemplateDraft | null = detail.current,
): Starting {
  return {
    subject: edit?.subject ?? detail.default.subject,
    preview: edit?.preview ?? detail.default.preview,
    body: edit?.content ?? detail.default.html,
  };
}

function TemplateEditor({
  kind,
  detail,
}: {
  kind: EmailKind;
  detail: EmailTemplateDetail;
}) {
  const readOnly = useReadOnly();
  const ids = { subject: useId(), preview: useId() };
  const [start] = useState(() => startingPoint(detail));
  const [subject, setSubject] = useState(start.subject);
  const [preview, setPreview] = useState(start.preview);
  const [content, setContent] = useState<EmailTemplateDoc | null>(null);
  // The editor reads its content when it mounts; a new seed remounts it.
  const [seed, setSeed] = useState({ key: 0, body: start.body });
  const [dirty, setDirty] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const editorRef = useRef<EmailEditorRef>(null);
  const subjectRef = useRef<HTMLInputElement>(null);
  const previewRef = useRef<HTMLInputElement>(null);
  const lastField = useRef<Target>("body");

  const allowed = useMemo(
    () => detail.variables.map((v) => v.name),
    [detail.variables],
  );
  const draft = useMemo<EmailTemplateDraft | null>(
    () => (content ? { subject, preview, content } : null),
    [subject, preview, content],
  );
  const problem = draft ? emailTemplateProblem(kind, draft) : null;

  /** Put the editor back on a version, the template in code or an edit. */
  const load = (from: Starting, changed: boolean) => {
    setSubject(from.subject);
    setPreview(from.preview);
    setContent(null);
    setSeed((current) => ({ key: current.key + 1, body: from.body }));
    setDirty(changed);
    save.reset();
  };
  const edited = (change: () => void) => {
    change();
    setDirty(true);
    if (save.isError) save.reset();
  };

  // The preview follows the draft once it changes; until then it's what
  // sends now, which the detail already carries.
  const pending = useSettled(dirty ? draft : null);
  const rendered = useQuery({
    queryKey: ["email-template-preview", kind, pending],
    queryFn: () =>
      post(`${templateApi(kind)}/preview`, emailRenderedSchema, pending),
    enabled: pending !== null,
    placeholderData: keepPreviousData,
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 60_000,
    retry: false,
  });
  const shown = (dirty && rendered.data) || detail.sample;

  const settle = (next: EmailTemplateDetail) => {
    queryClient.setQueryData(emailTemplateOptions(kind).queryKey, next);
    void queryClient.invalidateQueries({
      queryKey: emailTemplatesOptions.queryKey,
      exact: true,
    });
  };
  const save = useMutation({
    mutationFn: (body: EmailTemplateDraft) =>
      post(templateApi(kind), emailTemplateDetailSchema, body, "PUT"),
    onSuccess: (next) => {
      settle(next);
      setDirty(false);
      toast.success("Saved: the next email of this kind uses it");
    },
  });
  const reset = useMutation({
    mutationFn: () =>
      post(`${templateApi(kind)}/reset`, emailTemplateDetailSchema),
    onSuccess: (next) => {
      settle(next);
      load(startingPoint(next), false);
      toast.success("Back to the template in code");
    },
    onError: (error) => toast.error(error.message),
  });
  const test = useMutation({
    mutationFn: () =>
      post(
        `${templateApi(kind)}/test`,
        emailTemplateTestResultSchema,
        dirty && draft ? { draft } : {},
      ),
    onSuccess: ({ to }) =>
      toast.success(
        dirty ? `This draft went to ${to}` : `What sends now went to ${to}`,
      ),
    onError: (error) => toast.error(error.message),
  });

  const submit = () => {
    if (readOnly || !dirty || !draft || save.isPending) return;
    if (problem) {
      toast.error(problem);
      return;
    }
    save.mutate(draft);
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

  const blocker = useBlocker({
    shouldBlockFn: ({ current, next }) =>
      dirty && !readOnly && current.pathname !== next.pathname,
    enableBeforeUnload: () => dirty && !readOnly,
    withResolver: true,
  });

  /** A variable goes where the cursor was: subject, preview or words. */
  const insert = (name: string) => {
    const text = `{{${name}}}`;
    const field = lastField.current;
    if (field === "body") {
      editorRef.current?.editor?.chain().focus().insertContent(text).run();
      return;
    }
    const input = field === "subject" ? subjectRef.current : previewRef.current;
    const value = field === "subject" ? subject : preview;
    const start = input?.selectionStart ?? value.length;
    const end = input?.selectionEnd ?? start;
    const next = value.slice(0, start) + text + value.slice(end);
    edited(() => (field === "subject" ? setSubject : setPreview)(next));
    requestAnimationFrame(() => {
      input?.focus();
      input?.setSelectionRange(start + text.length, start + text.length);
    });
  };

  const busy = save.isPending || reset.isPending;

  return (
    <div data-email-template className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex h-12.75 shrink-0 items-center gap-2 border-border border-b px-2.5">
        <Button asChild variant="ghost" size="icon" aria-label="All emails">
          <Link to="/admin/email/templates">
            <ArrowLeft />
          </Link>
        </Button>
        <h1 className="truncate font-[550] text-[12px] text-foreground">
          {detail.label}
        </h1>
        {detail.edited ? (
          <Badge variant="tint">Your edit</Badge>
        ) : (
          <Badge variant="neutral">Default</Badge>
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
        {!readOnly && (
          <>
            {dirty && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => load(startingPoint(detail), false)}
              >
                Discard
              </Button>
            )}
            <Button
              size="sm"
              variant="secondary"
              aria-label="Send me a test"
              loading={test.isPending}
              disabled={busy}
              onClick={() => test.mutate()}
            >
              <Send />
              <span className="max-sm:hidden">Send me a test</span>
            </Button>
            <Button
              size="sm"
              loading={save.isPending}
              disabled={!dirty || reset.isPending}
              aria-keyshortcuts="Meta+S"
              onClick={submit}
            >
              Save
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" aria-label="More actions">
                  <MoreHorizontal />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem
                  disabled={!detail.edited || busy}
                  onSelect={() => setConfirmReset(true)}
                >
                  {detail.edited
                    ? "Reset to default…"
                    : "Reset to default (it's the default)"}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto grid w-full max-w-300 gap-7.5 px-5 pt-6 pb-10 lg:grid-cols-[minmax(0,1fr)_minmax(340px,440px)] lg:items-start">
          <form
            noValidate
            className="grid min-w-0 gap-5"
            onSubmit={(event) => {
              event.preventDefault();
              submit();
            }}
          >
            <fieldset disabled={readOnly} className="contents">
              <legend className="sr-only">{detail.label}</legend>
              <p className="text-muted-foreground leading-[1.5]">
                {detail.description} Your site's name on top and the footer
                saying why it came stay the same in every email.
              </p>
              {save.error && (
                <Alert tone="danger" title="Not saved">
                  {save.error.message}
                </Alert>
              )}
              <Field label="Subject" htmlFor={ids.subject}>
                <Input
                  id={ids.subject}
                  ref={subjectRef}
                  value={subject}
                  maxLength={300}
                  onFocus={() => {
                    lastField.current = "subject";
                  }}
                  onChange={(event) =>
                    edited(() => setSubject(event.target.value))
                  }
                />
              </Field>
              <Field
                label="Preview line"
                htmlFor={ids.preview}
                optional
                hint="Shown after the subject in most inboxes."
              >
                <Input
                  id={ids.preview}
                  ref={previewRef}
                  value={preview}
                  maxLength={300}
                  onFocus={() => {
                    lastField.current = "preview";
                  }}
                  onChange={(event) =>
                    edited(() => setPreview(event.target.value))
                  }
                />
              </Field>
              <div className="grid gap-2">
                <fieldset className="flex flex-wrap items-center gap-1.5">
                  <legend className="sr-only">Variables</legend>
                  <span aria-hidden className="mr-1 font-[550] text-foreground">
                    Variables
                  </span>
                  {detail.variables.map((variable) => (
                    <button
                      key={variable.name}
                      type="button"
                      aria-label={`Add ${variable.label.toLowerCase()}, {{${variable.name}}}${variable.required ? " (needed)" : ""}`}
                      title={`${variable.label}: adds it where the cursor is`}
                      // Keeps the cursor where it was while the chip is pressed.
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => insert(variable.name)}
                      className="inline-flex h-6 items-center gap-1 rounded-sm bg-tint-dimmed px-1.5 font-mono text-[11px] text-tint hover:bg-tint/15 disabled:opacity-50"
                    >
                      {`{{${variable.name}}}`}
                      {variable.required && (
                        <span className="font-sans text-[10px] opacity-75">
                          needed
                        </span>
                      )}
                    </button>
                  ))}
                </fieldset>
                {allowed.includes("body") && (
                  <p className="text-muted-foreground leading-[1.5]">
                    <code>{"{{body}}"}</code> on a line of its own is the
                    message itself, as the site writes it. Inside a sentence
                    it's plain text, without its tables or links.
                  </p>
                )}
              </div>
              <Field label="Words" error={problem ?? undefined}>
                <BodyEditor
                  key={seed.key}
                  content={seed.body}
                  allowed={allowed}
                  editable={!readOnly}
                  editorRef={editorRef}
                  onReady={(ref) => {
                    setContent(ref.getJSON() as EmailTemplateDoc);
                    ref.editor?.view.dom.setAttribute("aria-label", "Words");
                    ref.editor?.on("focus", () => {
                      lastField.current = "body";
                    });
                  }}
                  onChange={(ref) =>
                    edited(() => setContent(ref.getJSON() as EmailTemplateDoc))
                  }
                />
              </Field>
            </fieldset>
          </form>

          <aside
            className="grid min-w-0 gap-4"
            aria-label="Preview and history"
          >
            <Tabs defaultValue="preview" className="grid gap-4">
              <TabsList aria-label="Panels">
                <TabsTrigger value="preview">Preview</TabsTrigger>
                <TabsTrigger value="history">
                  History
                  {detail.versions.length > 0 && (
                    <Badge className="ml-1">{detail.versions.length}</Badge>
                  )}
                </TabsTrigger>
              </TabsList>
              <TabsContent value="preview" className="grid gap-3">
                <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1">
                  <dt className="text-muted-foreground">Subject</dt>
                  <dd className="truncate text-foreground">{shown.subject}</dd>
                </dl>
                <ClipMeter bytes={shown.bytes} />
                <iframe
                  title={`${detail.label}, with sample values`}
                  srcDoc={shown.html}
                  sandbox="allow-popups allow-popups-to-escape-sandbox"
                  className="h-[640px] w-full rounded-md border border-(--fr-card-border) bg-white"
                />
                <p className="text-muted-foreground leading-[1.5]">
                  {dirty
                    ? "Your draft, with sample values. Nothing sends until you save."
                    : "What sends now, with sample values."}
                </p>
              </TabsContent>
              <TabsContent value="history">
                <History
                  detail={detail}
                  onLoad={async (version, latest) => {
                    try {
                      const words = version.reset
                        ? null
                        : (
                            await queryClient.fetchQuery(
                              emailTemplateVersionOptions(
                                kind,
                                version.version,
                              ),
                            )
                          ).edit;
                      // The latest version is what sends now: no change.
                      load(startingPoint(detail, words), !latest);
                    } catch (error) {
                      toast.error((error as Error).message);
                    }
                  }}
                />
              </TabsContent>
            </Tabs>
          </aside>
        </div>
      </div>

      <AlertDialog open={confirmReset} onOpenChange={setConfirmReset}>
        <AlertDialogContent>
          <AlertDialogTitle>Reset to the template in code?</AlertDialogTitle>
          <AlertDialogDescription>
            The next {detail.label.toLowerCase()} email sends the template that
            ships with the site. Your edit stays in the history, so you can load
            it again.{dirty && " Your unsaved changes go too."}
          </AlertDialogDescription>
          <div className="flex justify-end gap-2">
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => reset.mutate()}>
              Reset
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
            Your changes to this email haven't been saved.
          </AlertDialogDescription>
          <div className="flex justify-end gap-2">
            <AlertDialogCancel onClick={() => blocker.reset?.()}>
              Stay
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

const kb = (bytes: number) => `${Math.round(bytes / 1000)} KB`;

const clipLevels = {
  over: {
    tone: "destructive",
    text: "text-destructive",
    note: ": Gmail will clip it and hide the rest behind “View entire message”.",
  },
  near: {
    tone: "warning",
    text: "text-warning",
    note: ": close to where Gmail clips it. Cut some words or blocks.",
  },
  fine: { tone: "tint", text: "text-muted-foreground", note: "" },
} as const;

/** The email's size against Gmail's clip, past which it hides the rest. */
function ClipMeter({ bytes }: { bytes: number }) {
  const { clipBytes, clipWarnBytes } = newsletterLimits;
  const level =
    clipLevels[
      bytes >= clipBytes ? "over" : bytes >= clipWarnBytes ? "near" : "fine"
    ];
  return (
    <div className="grid gap-1.5">
      <Progress
        label="The email's size against Gmail's clip"
        value={(bytes / clipBytes) * 100}
        tone={level.tone}
      />
      <p className={level.text}>
        {kb(bytes)} of Gmail's {kb(clipBytes)}
        {level.note}
      </p>
    </div>
  );
}

function History({
  detail,
  onLoad,
}: {
  detail: EmailTemplateDetail;
  onLoad: (version: EmailTemplateVersion, latest: boolean) => void;
}) {
  if (detail.versions.length === 0)
    return (
      <p className="text-muted-foreground leading-[1.5]">
        No edits yet: this email sends the template in code. Each save and reset
        is kept here.
      </p>
    );
  return (
    <ol className="grid gap-1">
      {detail.versions.map((version, index) => (
        <li
          key={version.version}
          className="flex items-center gap-2 rounded-md border border-(--fr-card-border) px-3 py-2"
        >
          <span className="grid min-w-0 flex-1 gap-0.5">
            <span className="flex items-center gap-1.5">
              <span className="font-[550] text-foreground">
                Version {version.version}
              </span>
              {index === 0 && (
                <Badge variant={version.reset ? "neutral" : "tint"}>
                  Sends now
                </Badge>
              )}
            </span>
            <span className="truncate text-muted-foreground">
              {version.reset
                ? "Reset to the template in code"
                : version.subject}
            </span>
            <span className="text-(--fr-text-muted) text-[11px]">
              {relativeTime(version.createdAt)}
              {version.author ? ` by ${version.author}` : ""}
            </span>
          </span>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => onLoad(version, index === 0)}
            aria-label={`Load version ${version.version} into the editor`}
          >
            Load
          </Button>
        </li>
      ))}
    </ol>
  );
}
