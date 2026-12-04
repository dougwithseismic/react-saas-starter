/*
 * A form's Connect tab (PRD 74): where each answer goes the moment it
 * arrives. Email the team, post to Slack, reply to the sender, add people
 * who ticked the consent box to the newsletter, email them a download
 * (PRD 95), and signed webhooks for Zapier, Make or your own server. Each step shows its last result and can
 * send a test; each answer's drawer in the inbox shows where it went.
 */
import {
  type Download,
  type FormConnect,
  type FormDestination,
  type FormDestinationConfigInput,
  type FormDestinationKind,
  type FormDestinationTest,
  type FormDetail,
  type FormField,
  formDestinationConfigSchema,
  formDestinationInfo,
  formDestinationKinds,
  formDestinationLabel,
  formDestinationLimits,
  formFields,
  formWebhookCreateSchema,
  isContentField,
  isReadOnly,
  type WebhookDelivery,
  type WebhookEndpoint,
  webhookLimits,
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
  CheckboxField,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Field,
  Input,
  Segmented,
  SegmentedItem,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SettingsCard,
  SettingsPage,
  Switch,
  toast,
} from "@repo/ui";
import {
  type UseQueryResult,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  BookOpen,
  Download as DownloadIcon,
  Ellipsis,
  ExternalLink,
  Hash,
  type LucideIcon,
  Mail,
  Newspaper,
  PackageCheck,
  Plus,
  Reply,
  Send,
  Webhook,
} from "lucide-react";
import { type FormEvent, useId, useRef, useState } from "react";
import { Loading, QueryError } from "../../../components/query-state";
import { relativeTime } from "../../account/shared";
import { SecretReveal } from "../../admin/webhook-secret";
import { downloadsOptions } from "../../audience/queries";
import { sessionOptions } from "../../auth/queries";
import { ShortTextField } from "../../markdown/short-text-field";
import {
  addDestination,
  addFormWebhook,
  connectOptions,
  removeDestination,
  sampleFormWebhook,
  testDestination,
  updateDestination,
} from "../api";

type Kind = FormDestinationKind | "webhook";

export const destinationIcons: Record<Kind, LucideIcon> = {
  email: Mail,
  slack: Hash,
  reply: Reply,
  newsletter: Newspaper,
  download: DownloadIcon,
  stock: PackageCheck,
  webhook: Webhook,
};

const kindInfo: Record<Kind, { label: string; description: string }> = {
  ...formDestinationInfo,
  webhook: {
    label: "Send to a webhook",
    description:
      "A signed POST for Zapier, Make, n8n or your own server, with every answer.",
  },
};

/** Where the docs explain wiring a form up to other tools. */
const recipes = [
  {
    title: "Google Sheets",
    description: "A row per answer, through Zapier or Make.",
    href: "/docs/connect-forms#google-sheets",
  },
  {
    title: "HubSpot",
    description: "Create or update a contact from each lead.",
    href: "/docs/connect-forms#hubspot",
  },
  {
    title: "Your own server",
    description: "Check the signature and take the JSON.",
    href: "/docs/connect-forms#your-own-server",
  },
];

/** The questions an email can quote: everything that takes an answer. */
const answerFields = (form: FormDetail) =>
  formFields(form.published ?? form.draft).filter(
    (field) => !isContentField(field.type),
  );

function useRefresh(formId: string) {
  const queryClient = useQueryClient();
  return () =>
    queryClient.invalidateQueries({
      queryKey: connectOptions(formId).queryKey,
    });
}

/** What the server is missing for this step to send, if anything. */
function setupIssue(
  config: FormDestination["config"],
  setup: FormConnect["setup"],
) {
  switch (config.kind) {
    case "email":
      return setup.email
        ? null
        : "Email isn't set up on the server, so these are skipped for now. Admin → Setup says what to add.";
    case "reply":
      return setup.reply
        ? null
        : "Email isn't set up on the server, so auto-replies are skipped for now. Admin → Setup says what to add.";
    case "newsletter":
      return setup.newsletter
        ? null
        : "The newsletter's confirmation email isn't set up, so sign-ups are skipped for now.";
    case "slack":
      return config.channel === "alerts" && !setup.alertsChannel
        ? "No Slack channel is set in Admin → Alerts yet."
        : null;
    case "download":
      if (!config.slug)
        return "Choose the download to send: until you do, the form can't go live.";
      return setup.download
        ? null
        : "Email isn't set up on the server, so downloads aren't sent for now. Admin → Setup says what to add.";
    case "stock":
      return setup.stock
        ? null
        : "Addresses are saved, but email isn't set up on the server, so they wait until it is. Admin → Setup says what to add.";
  }
}

function lastResult(destination: FormDestination) {
  if (!destination.lastAt || !destination.lastStatus) return "Nothing sent yet";
  const when = relativeTime(destination.lastAt);
  if (destination.lastStatus === "sent") return `Sent ${when}`;
  const what = destination.lastStatus === "failed" ? "Failed" : "Skipped";
  return `${what} ${when}: ${destination.lastError ?? "no reason given"}`;
}

function webhookResult(endpoint: WebhookEndpoint) {
  const last = endpoint.lastDelivery;
  if (!last) return "Nothing sent yet";
  const what =
    last.status === "delivered"
      ? "Delivered"
      : last.status === "pending"
        ? "Retrying"
        : "Failed";
  return `${what}${last.statusCode ? ` (${last.statusCode})` : ""} ${relativeTime(last.at)}`;
}

/** Where a test went, in the words of the step. */
function testedTo(config: FormDestination["config"]) {
  switch (config.kind) {
    case "email":
      return "Test sent. Check the team's inbox.";
    case "reply":
      return "Test reply sent to your own address.";
    case "slack":
      return "Test posted to Slack.";
    case "newsletter":
      return "The newsletter is ready: people who tick the box get the confirmation email.";
    case "download":
      return "Ready: whoever fills it in gets the download's link by email.";
  }
}

/** What a test send says, the same from the row and from the "Added" toast. */
function toastTest(
  config: FormDestination["config"],
  result: FormDestinationTest,
) {
  if (result.status === "sent") toast.success(testedTo(config));
  else if (result.status === "skipped")
    toast.warning(result.error ?? "Nothing was sent");
  else toast.error(result.error ?? "The test didn't go");
}

/** What a webhook sample says, from its row or right after adding it. */
function toastSample(delivery: WebhookDelivery) {
  const attempt = delivery.attempts.at(-1);
  if (delivery.status === "delivered")
    toast.success(
      `Sample delivered (${attempt?.statusCode ?? "ok"}). Zapier and Make can now map the fields.`,
    );
  else toast.error(attempt?.error ?? "The sample didn't arrive");
}

function RowIcon({ kind }: { kind: Kind }) {
  const Icon = destinationIcons[kind];
  return (
    <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-(--fr-input) text-muted-foreground [&_svg]:size-4">
      <Icon aria-hidden />
    </span>
  );
}

/** Puts a {{tag}} where the cursor was, or at the end. */
function insertTag(
  element: HTMLInputElement | HTMLTextAreaElement | null,
  value: string,
  tag: string,
  set: (next: string) => void,
) {
  const start = element?.selectionStart ?? value.length;
  const end = element?.selectionEnd ?? value.length;
  set(value.slice(0, start) + tag + value.slice(end));
  requestAnimationFrame(() => {
    element?.focus();
    element?.setSelectionRange(start + tag.length, start + tag.length);
  });
}

function MergeTags({
  fields,
  onPick,
}: {
  fields: FormField[];
  onPick: (tag: string) => void;
}) {
  const tags = [{ key: "form", label: "The form's name" }, ...fields];
  return (
    <div className="flex flex-wrap items-center gap-1">
      <span className="mr-0.5 text-(--fr-text-muted)">Insert an answer:</span>
      {tags.map((field) => (
        <button
          key={field.key}
          type="button"
          title={field.label || field.key}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => onPick(`{{${field.key}}}`)}
          className="rounded-sm bg-(--fr-input) px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground hover:text-foreground"
        >
          {`{{${field.key}}}`}
        </button>
      ))}
    </div>
  );
}

const defaultReply = (fields: FormField[]) => {
  const name = fields.find((field) => /name/i.test(field.key));
  return {
    subject: "Thanks, we got your message",
    body: `${name ? `Hi {{${name.key}}},` : "Hi,"}\n\nThanks for getting in touch. A person reads every message, and we'll reply within a working day.\n\nThe team`,
  };
};

/** Add or change an email, Slack, auto-reply, newsletter or download step. */
function DestinationForm({
  form,
  kind,
  destination,
  setup,
  onDone,
  onCancel,
}: {
  form: FormDetail;
  kind: FormDestinationKind;
  destination?: FormDestination;
  setup: FormConnect["setup"];
  onDone: (added?: FormDestination) => void;
  onCancel: () => void;
}) {
  const ids = { to: useId(), subject: useId(), url: useId(), body: useId() };
  const refresh = useRefresh(form.id);
  const fields = answerFields(form);
  const checkboxes = fields.filter((field) => field.type === "checkbox");
  const saved = destination?.config;
  const reply = defaultReply(fields);
  const [admins, setAdmins] = useState(
    saved?.kind === "email" ? saved.admins : true,
  );
  const [to, setTo] = useState(
    saved?.kind === "email" ? saved.to.join(", ") : "",
  );
  const [subject, setSubject] = useState(
    saved?.kind === "email" || saved?.kind === "reply"
      ? saved.subject
      : kind === "reply"
        ? reply.subject
        : "New answer to {{form}}",
  );
  const [body, setBody] = useState(
    saved?.kind === "reply" ? saved.body : reply.body,
  );
  // "markdown" once the reply is formatted (PRD 97 part B).
  const [bodyFormat, setBodyFormat] = useState(
    saved?.kind === "reply" ? saved.format : undefined,
  );
  const bodyInsert = useRef<((text: string) => void) | null>(null);
  const [channel, setChannel] = useState<"alerts" | "own">(
    saved?.kind === "slack"
      ? saved.channel
      : setup.alertsChannel
        ? "alerts"
        : "own",
  );
  const [url, setUrl] = useState("");
  const [field, setField] = useState(
    saved?.kind === "newsletter" ? saved.field : (checkboxes[0]?.key ?? ""),
  );
  const [slug, setSlug] = useState(
    saved?.kind === "download" ? saved.slug : "",
  );
  const downloads = useQuery({
    ...downloadsOptions,
    enabled: kind === "download",
  });
  const emails = fields.some((item) => item.type === "email");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const subjectRef = useRef<HTMLInputElement>(null);
  const keepsUrl =
    saved?.kind === "slack" &&
    saved.channel === "own" &&
    Boolean(saved.urlHint);

  const save = useMutation({
    mutationFn: (config: FormDestinationConfigInput) =>
      destination
        ? updateDestination(form.id, destination.id, { config })
        : addDestination(form.id, { config }),
    onSuccess: (next) => {
      void refresh();
      if (destination) toast.success("Saved");
      onDone(destination ? undefined : next);
    },
    onError: (error) => setErrors({ form: error.message }),
  });

  const config = (): FormDestinationConfigInput => {
    switch (kind) {
      case "email":
        return {
          kind,
          admins,
          to: to
            .split(/[\s,;]+/)
            .map((entry) => entry.trim())
            .filter(Boolean),
          subject,
        };
      case "slack":
        return channel === "own" && (url.trim() || !keepsUrl)
          ? { kind, channel, url: url.trim() }
          : { kind, channel };
      case "reply":
        return {
          kind,
          subject,
          body,
          ...(bodyFormat ? { format: bodyFormat } : {}),
        };
      case "newsletter":
        return { kind, field };
      case "download":
        return { kind, slug };
      case "stock":
        return { kind };
    }
  };
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (kind === "download" && !slug) {
      setErrors({ slug: "Choose the download to send" });
      return;
    }
    const parsed = formDestinationConfigSchema.safeParse(config());
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues)
        next[String(issue.path[0] ?? "form")] ??= issue.message;
      setErrors(next);
      return;
    }
    setErrors({});
    save.mutate(config());
  };
  const clear = (key: string) =>
    errors[key] && setErrors(({ [key]: _, ...rest }) => rest);

  return (
    <form
      noValidate
      onSubmit={submit}
      aria-label={kindInfo[kind].label}
      className="grid gap-4"
    >
      {kind === "email" && (
        <>
          <CheckboxField
            label="Every admin"
            description="Whoever is an admin when the answer arrives."
            checked={admins}
            onCheckedChange={(on) => {
              setAdmins(on === true);
              clear("to");
            }}
          />
          <Field
            label={admins ? "And these addresses" : "Send to"}
            htmlFor={ids.to}
            error={errors.to}
            hint={`Up to ${formDestinationLimits.recipients}, separated by commas. Replying to the email answers the person who sent the form.`}
          >
            <Input
              id={ids.to}
              value={to}
              autoComplete="off"
              spellCheck={false}
              placeholder="sales@example.com, ana@example.com"
              onChange={(event) => {
                setTo(event.target.value);
                clear("to");
              }}
            />
          </Field>
        </>
      )}

      {(kind === "email" || kind === "reply") && (
        <Field label="Subject" htmlFor={ids.subject} error={errors.subject}>
          <Input
            id={ids.subject}
            ref={subjectRef}
            value={subject}
            maxLength={formDestinationLimits.subject}
            onChange={(event) => {
              setSubject(event.target.value);
              clear("subject");
            }}
          />
        </Field>
      )}

      {kind === "reply" && (
        <Field
          label="Message"
          htmlFor={ids.body}
          error={errors.body}
          hint="Goes once spam is ruled out, at most once an hour to the same address."
        >
          <ShortTextField
            id={ids.body}
            kind="form-reply"
            label="Message"
            value={body}
            format={bodyFormat}
            limit={formDestinationLimits.body}
            minHeight={168}
            placeholder="Write the reply, and select words to format them"
            insertRef={bodyInsert}
            onChange={(next, format) => {
              setBody(next);
              setBodyFormat(format);
              clear("body");
            }}
          />
        </Field>
      )}

      {(kind === "email" || kind === "reply") && (
        <MergeTags
          fields={fields}
          onPick={(tag) => {
            const inBody =
              kind === "reply" && document.activeElement !== subjectRef.current;
            if (inBody && bodyInsert.current) bodyInsert.current(tag);
            else insertTag(subjectRef.current, subject, tag, setSubject);
          }}
        />
      )}

      {kind === "slack" && (
        <>
          <Segmented
            type="single"
            aria-label="Channel"
            value={channel}
            className="w-auto justify-self-start"
            onValueChange={(next) => {
              if (next) setChannel(next as "alerts" | "own");
              clear("url");
            }}
          >
            <SegmentedItem value="alerts" className="whitespace-nowrap px-3">
              The alerts channel
            </SegmentedItem>
            <SegmentedItem value="own" className="whitespace-nowrap px-3">
              Its own channel
            </SegmentedItem>
          </Segmented>
          {channel === "alerts" ? (
            <p className="text-(--fr-text-muted) leading-[1.6]">
              {setup.alertsChannel ? (
                "Posts go to the channel set in Admin → Alerts, next to sign-ups and payments."
              ) : (
                <>
                  No channel is set yet.{" "}
                  <Link
                    to="/admin/alerts"
                    className="text-tint hover:underline"
                  >
                    Set one in Admin → Alerts
                  </Link>{" "}
                  or give this form its own.
                </>
              )}
            </p>
          ) : (
            <Field
              label="Slack webhook address"
              htmlFor={ids.url}
              error={errors.url ?? errors.form}
              hint="In Slack: Apps → Incoming Webhooks → Add to a channel, then copy the address."
            >
              <Input
                id={ids.url}
                value={url}
                autoComplete="off"
                spellCheck={false}
                placeholder={
                  keepsUrl && saved?.kind === "slack"
                    ? `Keep ${saved.urlHint}`
                    : "https://hooks.slack.com/services/…"
                }
                onChange={(event) => {
                  setUrl(event.target.value);
                  clear("url");
                  clear("form");
                }}
              />
            </Field>
          )}
        </>
      )}

      {kind === "newsletter" &&
        (checkboxes.length ? (
          <Field
            label="The consent box"
            htmlFor={ids.to}
            error={errors.field}
            hint="Only people who tick it are added, and they confirm by email first (double opt-in)."
          >
            <Select value={field} onValueChange={setField}>
              <SelectTrigger id={ids.to}>
                <SelectValue placeholder="Pick the checkbox" />
              </SelectTrigger>
              <SelectContent>
                {checkboxes.map((box) => (
                  <SelectItem key={box.key} value={box.key}>
                    {box.label || box.key}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        ) : (
          <Alert tone="warning" title="Add a consent checkbox first">
            Add a checkbox such as “Send me the newsletter” in Build, publish
            the form, then come back. People are only added when they tick it.
          </Alert>
        ))}

      {kind === "download" && (
        <DownloadPicker
          id={ids.to}
          value={slug}
          error={errors.slug}
          downloads={downloads}
          emails={emails}
          onChange={(next) => {
            setSlug(next);
            clear("slug");
          }}
        />
      )}

      {kind === "stock" && (
        <>
          <p className="text-muted-foreground">
            On a sold-out product's page, the address in the form's email field
            waits for the product. When it can be bought again, it gets one
            email with a link to it, and the address isn't kept after that. Sent
            from any other page, nothing is saved.
          </p>
          {!emails && (
            <Alert tone="warning" title="Add an email field">
              The email goes to the address in the form's email field, and this
              form doesn't have one yet.
            </Alert>
          )}
        </>
      )}

      {errors.form && kind !== "slack" && (
        <p role="alert" className="text-destructive">
          {errors.form}
        </p>
      )}
      <DialogFooter>
        <Button type="button" variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
        <Button
          type="submit"
          loading={save.isPending}
          disabled={
            (kind === "newsletter" && !checkboxes.length) ||
            (kind === "download" && downloads.data?.downloads.length === 0)
          }
        >
          {destination ? "Save" : "Add"}
        </Button>
      </DialogFooter>
    </form>
  );
}

/** Which download a "Email a download" step sends, from Admin → Audience. */
function DownloadPicker({
  id,
  value,
  error,
  downloads,
  emails,
  onChange,
}: {
  id: string;
  value: string;
  error?: string;
  downloads: UseQueryResult<{ downloads: Download[] }>;
  emails: boolean;
  onChange: (slug: string) => void;
}) {
  if (downloads.isPending) return <Loading />;
  if (downloads.isError)
    return (
      <QueryError error={downloads.error} retry={() => downloads.refetch()} />
    );
  const list = downloads.data.downloads;
  if (!list.length)
    return (
      <Alert tone="warning" title="Add a download first">
        There are no downloads yet.{" "}
        <Link
          to="/admin/audience"
          search={{ tab: "downloads" }}
          className="text-tint hover:underline"
        >
          Add one in Admin → Audience → Downloads
        </Link>
        , then come back and choose it here.
      </Alert>
    );
  // A saved slug whose download was deleted since still shows, as missing.
  const gone = value && !list.some((item) => item.slug === value);
  return (
    <>
      <Field
        label="The download"
        htmlFor={id}
        error={
          error ??
          (gone
            ? `No download is called “${value}” any more. Choose another.`
            : undefined)
        }
        hint="Whoever fills in the form gets an email with its link. Opening it counts in Admin → Audience → Downloads."
      >
        <Select value={gone ? "" : value} onValueChange={onChange}>
          <SelectTrigger id={id}>
            <SelectValue placeholder="Choose a download" />
          </SelectTrigger>
          <SelectContent>
            {list.map((item) => (
              <SelectItem key={item.id} value={item.slug}>
                {item.title}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      {!emails && (
        <Alert tone="warning" title="Add an email field">
          The link goes to the address in the form's email field, and this form
          doesn't have one yet.
        </Alert>
      )}
    </>
  );
}

/** A webhook for this form only; its secret is shown once, straight after. */
function WebhookForm({
  form,
  onCreated,
  onCancel,
}: {
  form: FormDetail;
  onCreated: (secret: string, endpointId: string) => void;
  onCancel: () => void;
}) {
  const urlId = useId();
  const nameId = useId();
  const refresh = useRefresh(form.id);
  const [url, setUrl] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState<string | null>(null);
  const add = useMutation({
    mutationFn: () => addFormWebhook(form.id, { url, description }),
    onSuccess: (created) => {
      void refresh();
      onCreated(created.secret, created.id);
    },
    onError: (failure) => setError(failure.message),
  });
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsed = formWebhookCreateSchema.safeParse({ url, description });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Check the address");
      return;
    }
    add.mutate();
  };
  return (
    <form
      noValidate
      onSubmit={submit}
      aria-label="New webhook"
      className="grid gap-4"
    >
      <Field
        label="Endpoint address"
        htmlFor={urlId}
        error={error}
        hint="The https:// address Zapier, Make or your server gave you. It hears this form only; Admin → Integrations has webhooks for every form."
      >
        <Input
          id={urlId}
          value={url}
          autoFocus
          autoComplete="off"
          spellCheck={false}
          placeholder="https://hooks.zapier.com/hooks/catch/…"
          onChange={(event) => {
            setUrl(event.target.value);
            setError(null);
          }}
        />
      </Field>
      <Field label="Name" htmlFor={nameId} hint="Optional, to tell them apart.">
        <Input
          id={nameId}
          value={description}
          maxLength={webhookLimits.description}
          autoComplete="off"
          placeholder={`Zapier: ${form.name} to Google Sheets`}
          onChange={(event) => setDescription(event.target.value)}
        />
      </Field>
      <DialogFooter>
        <Button type="button" variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" loading={add.isPending}>
          Add webhook
        </Button>
      </DialogFooter>
    </form>
  );
}

function DestinationRow({
  form,
  destination,
  setup,
  readOnly,
  onEdit,
}: {
  form: FormDetail;
  destination: FormDestination;
  setup: FormConnect["setup"];
  readOnly: boolean;
  onEdit: () => void;
}) {
  const refresh = useRefresh(form.id);
  const [confirming, setConfirming] = useState(false);
  const toggle = useMutation({
    mutationFn: (enabled: boolean) =>
      updateDestination(form.id, destination.id, { enabled }),
    onSuccess: (next) => {
      void refresh();
      toast.success(next.enabled ? "Turned on" : "Turned off");
    },
    onError: (error) => toast.error(error.message),
  });
  const test = useMutation({
    mutationFn: () => testDestination(form.id, destination.id),
    onSuccess: (result) => {
      void refresh();
      toastTest(destination.config, result);
    },
    onError: (error) => toast.error(error.message),
  });
  const drop = useMutation({
    mutationFn: () => removeDestination(form.id, destination.id),
    onSuccess: () => {
      void refresh();
      toast.success("Removed");
    },
    onError: (error) => toast.error(error.message),
  });
  const label = formDestinationLabel(destination.config);
  const issue = setupIssue(destination.config, setup);
  const failed = destination.lastStatus === "failed";
  return (
    <li
      aria-label={label}
      className="flex flex-wrap items-start gap-x-3 gap-y-2 border-(--fr-card-border) border-b py-3 first:pt-0.5 last:border-b-0 last:pb-0.5 sm:flex-nowrap"
    >
      <RowIcon kind={destination.config.kind} />
      <div className="grid min-w-0 flex-1 gap-0.5">
        <span className="flex flex-wrap items-center gap-2">
          <span className="font-[550] text-foreground">{label}</span>
          {!destination.enabled && <Badge variant="neutral">Off</Badge>}
        </span>
        {destination.config.kind !== "newsletter" &&
          "subject" in destination.config && (
            <span className="truncate text-(--fr-text-muted)">
              {destination.config.subject}
            </span>
          )}
        <span
          className={failed ? "text-destructive" : "text-(--fr-text-muted)"}
        >
          {lastResult(destination)}
        </span>
        {issue && destination.enabled && (
          <span className="text-(--fr-warning)">{issue}</span>
        )}
      </div>
      {!readOnly && (
        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            loading={test.isPending}
            onClick={() => test.mutate()}
          >
            <Send />
            Send a test
          </Button>
          <Switch
            aria-label={`Send to ${label}`}
            checked={destination.enabled}
            disabled={toggle.isPending}
            onCheckedChange={(on) => toggle.mutate(on)}
          />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                aria-label={`More for ${label}`}
              >
                <Ellipsis />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={onEdit}>Edit</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                variant="destructive"
                onSelect={() => setConfirming(true)}
              >
                Remove
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      )}
      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogTitle>{`Remove “${label}”?`}</AlertDialogTitle>
          <AlertDialogDescription>
            New answers stop going there. Answers already sent stay where they
            went.
          </AlertDialogDescription>
          <div className="flex justify-end gap-2.5">
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => drop.mutate()}>
              Remove
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </li>
  );
}

function WebhookRow({
  form,
  endpoint,
  readOnly,
}: {
  form: FormDetail;
  endpoint: WebhookEndpoint;
  readOnly: boolean;
}) {
  const refresh = useRefresh(form.id);
  const sample = useMutation({
    mutationFn: () => sampleFormWebhook(form.id, endpoint.id),
    onSuccess: (delivery) => {
      void refresh();
      toastSample(delivery);
    },
    onError: (error) => toast.error(error.message),
  });
  const name = endpoint.description || endpoint.url;
  const scope =
    endpoint.formIds.length === 0
      ? "Every form"
      : endpoint.formIds.length === 1
        ? "This form only"
        : `This and ${endpoint.formIds.length - 1} more`;
  return (
    <li
      aria-label={name}
      className="flex flex-wrap items-start gap-x-3 gap-y-2 border-(--fr-card-border) border-b py-3 first:pt-0.5 last:border-b-0 last:pb-0.5 sm:flex-nowrap"
    >
      <RowIcon kind="webhook" />
      <div className="grid min-w-0 flex-1 gap-0.5">
        <span className="flex flex-wrap items-center gap-2">
          <span className="font-[550] text-foreground">{name}</span>
          <Badge variant="neutral">{scope}</Badge>
          {!endpoint.enabled && (
            <Badge
              variant={endpoint.disabledReason ? "destructive" : "neutral"}
            >
              Off
            </Badge>
          )}
        </span>
        {endpoint.description && (
          <span
            title={endpoint.url}
            className="truncate font-mono text-(--fr-text-muted) text-[12px]"
          >
            {endpoint.url}
          </span>
        )}
        <span
          className={
            endpoint.lastDelivery?.status === "failed"
              ? "text-destructive"
              : "text-(--fr-text-muted)"
          }
        >
          {webhookResult(endpoint)}
        </span>
      </div>
      <div className="flex items-center gap-2">
        {!readOnly && (
          <Button
            variant="secondary"
            size="sm"
            loading={sample.isPending}
            onClick={() => sample.mutate()}
          >
            <Send />
            Send a sample
          </Button>
        )}
        <Button
          asChild
          variant="ghost"
          size="icon"
          aria-label="Open in Integrations"
        >
          <Link to="/admin/integrations" search={{ endpoint: endpoint.id }}>
            <ExternalLink />
          </Link>
        </Button>
      </div>
    </li>
  );
}

function AddMenu({ onPick }: { onPick: (kind: Kind) => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button>
          <Plus />
          Add
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72">
        {[...formDestinationKinds, "webhook" as const].map((kind) => {
          const Icon = destinationIcons[kind];
          return (
            <DropdownMenuItem
              key={kind}
              onSelect={() => onPick(kind)}
              className="h-auto items-start py-2"
            >
              <Icon className="mt-0.5" />
              <span className="grid gap-0.5">
                <span className="font-[550] text-foreground">
                  {kindInfo[kind].label}
                </span>
                <span className="text-(--fr-text-muted)">
                  {kindInfo[kind].description}
                </span>
              </span>
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The first thing a form shows here: every way to send answers on. */
function Starters({ onPick }: { onPick: (kind: Kind) => void }) {
  return (
    <ul className="grid grid-cols-2 gap-2.5 max-sm:grid-cols-1">
      {[...formDestinationKinds, "webhook" as const].map((kind) => {
        const Icon = destinationIcons[kind];
        return (
          <li key={kind}>
            <button
              type="button"
              onClick={() => onPick(kind)}
              className="flex h-full w-full items-start gap-3 rounded-lg border border-(--fr-card-border) p-3 text-left transition-colors hover:border-tint hover:bg-tint-dimmed/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-(--fr-input) text-muted-foreground [&_svg]:size-4">
                <Icon aria-hidden />
              </span>
              <span className="grid gap-0.5">
                <span className="font-[550] text-foreground">
                  {kindInfo[kind].label}
                </span>
                <span className="text-(--fr-text-muted) leading-[1.5]">
                  {kindInfo[kind].description}
                </span>
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

type Dialogs =
  | { kind: FormDestinationKind; destination?: FormDestination }
  | { kind: "webhook" }
  | { kind: "secret"; secret: string; endpointId: string }
  | null;

export function ConnectTab({ form }: { form: FormDetail }) {
  const query = useQuery(connectOptions(form.id));
  const session = useQuery(sessionOptions);
  const readOnly = isReadOnly(session.data?.user.role);
  const [dialog, setDialog] = useState<Dialogs>(null);
  const sample = useMutation({
    mutationFn: (endpointId: string) => sampleFormWebhook(form.id, endpointId),
    onSuccess: toastSample,
    onError: (error) => toast.error(error.message),
  });
  const refresh = useRefresh(form.id);

  if (query.isPending) return <Loading />;
  if (query.isError || !query.data)
    return (
      <div className="p-5">
        <QueryError error={query.error} retry={() => query.refetch()} />
      </div>
    );
  const { destinations, webhooks, setup } = query.data;
  const empty = !destinations.length && !webhooks.length;
  const pick = (kind: Kind) => setDialog({ kind });
  const added = (destination?: FormDestination) => {
    setDialog(null);
    if (!destination) return;
    toast.success("Added. New answers go there from now on.", {
      action: {
        label: "Send a test",
        onClick: () =>
          void testDestination(form.id, destination.id)
            .then((result) => {
              void refresh();
              toastTest(destination.config, result);
            })
            .catch((error: Error) => toast.error(error.message)),
      },
    });
  };
  const title =
    dialog?.kind === "secret"
      ? "Copy the signing secret"
      : dialog
        ? "destination" in dialog && dialog.destination
          ? `Edit: ${formDestinationLabel(dialog.destination.config)}`
          : kindInfo[dialog.kind].label
        : "";

  return (
    <div className="min-h-0 flex-1 overflow-auto">
      <SettingsPage
        title="Connect"
        description="Where each answer goes the moment it arrives. Answers caught as spam go once you restore them; ones you type in yourself never do."
        actions={!readOnly && !empty ? <AddMenu onPick={pick} /> : undefined}
      >
        {form.status === "draft" && (
          <Alert tone="info" title="Nothing arrives until you publish">
            Set things up now. Answers start once the form is live.
          </Alert>
        )}
        {(form.published ?? form.draft).settings.sandbox && (
          <Alert tone="info" title="A sandbox form">
            It's for trying forms out. Its answers stay in its inbox: nothing
            below, and no webhook or hook, hears of them, so none reaches your
            audience.
          </Alert>
        )}
        {empty ? (
          <SettingsCard
            title="Send answers somewhere"
            description={
              readOnly
                ? "Nothing is connected yet."
                : "Pick one to start. You can add up to ten, plus webhooks."
            }
          >
            {!readOnly && <Starters onPick={pick} />}
          </SettingsCard>
        ) : (
          <>
            {destinations.length > 0 && (
              <SettingsCard title="Destinations">
                <ul className="grid">
                  {destinations.map((destination) => (
                    <DestinationRow
                      key={destination.id}
                      form={form}
                      destination={destination}
                      setup={setup}
                      readOnly={readOnly}
                      onEdit={() =>
                        setDialog({
                          kind: destination.config.kind,
                          destination,
                        })
                      }
                    />
                  ))}
                </ul>
              </SettingsCard>
            )}
            {webhooks.length > 0 && (
              <SettingsCard
                title="Webhooks"
                description="Signed with the webhook's secret. form.submitted carries every answer with its question, plus the page and campaign."
              >
                <ul className="grid">
                  {webhooks.map((endpoint) => (
                    <WebhookRow
                      key={endpoint.id}
                      form={form}
                      endpoint={endpoint}
                      readOnly={readOnly}
                    />
                  ))}
                </ul>
              </SettingsCard>
            )}
          </>
        )}
        <SettingsCard title="Recipes">
          <ul className="grid grid-cols-3 gap-2.5 max-md:grid-cols-1">
            {recipes.map((recipe) => (
              <li key={recipe.href}>
                <a
                  href={recipe.href}
                  target="_blank"
                  rel="noreferrer"
                  className="flex h-full items-start gap-2.5 rounded-lg border border-(--fr-card-border) p-3 transition-colors hover:border-tint"
                >
                  <BookOpen
                    aria-hidden
                    className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                  />
                  <span className="grid gap-0.5">
                    <span className="font-[550] text-foreground">
                      {recipe.title}
                    </span>
                    <span className="text-(--fr-text-muted) leading-[1.5]">
                      {recipe.description}
                    </span>
                  </span>
                </a>
              </li>
            ))}
          </ul>
        </SettingsCard>
      </SettingsPage>

      <Dialog
        open={dialog !== null}
        onOpenChange={(next) => {
          // The secret stays up until it's been copied.
          if (!next && dialog?.kind !== "secret") setDialog(null);
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogTitle>{title}</DialogTitle>
          {dialog && dialog.kind !== "secret" && (
            <DialogDescription>
              {kindInfo[dialog.kind].description}
            </DialogDescription>
          )}
          {dialog?.kind === "secret" ? (
            <SecretReveal
              secret={dialog.secret}
              onDone={() => {
                const { endpointId } = dialog;
                setDialog(null);
                toast.success("Webhook added", {
                  action: {
                    label: "Send a sample",
                    onClick: () => sample.mutate(endpointId),
                  },
                });
              }}
            />
          ) : dialog?.kind === "webhook" ? (
            <WebhookForm
              form={form}
              onCancel={() => setDialog(null)}
              onCreated={(secret, endpointId) =>
                setDialog({ kind: "secret", secret, endpointId })
              }
            />
          ) : dialog ? (
            <DestinationForm
              key={
                "destination" in dialog ? dialog.destination?.id : dialog.kind
              }
              form={form}
              kind={dialog.kind}
              destination={
                "destination" in dialog ? dialog.destination : undefined
              }
              setup={setup}
              onCancel={() => setDialog(null)}
              onDone={added}
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
