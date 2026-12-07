/*
 * Admin → Newsletter → Sending (PRD 100, part A): the provider, the sender
 * and its domain's records, why sends past the test list are refused, the
 * warm-up and the last 30 days' complaints, and the addresses nothing is
 * sent to. A pause for complaints is resumed here.
 */
import {
  complaintRates,
  type DnsCheck,
  type DnsRecordCheck,
  dnsCheckSchema,
  type NewsletterSettings,
  newsletterLimits,
  newsletterProviderLabels,
  newsletterSettingsSchema,
  okSchema,
  type SendingOverview,
  sendingOverviewSchema,
  suppressionInputSchema,
  suppressionReasonLabels,
  suppressionReasons,
  warmupCaps,
} from "@repo/contracts";
import {
  Alert,
  Badge,
  Button,
  CopyField,
  Field,
  Input,
  Progress,
  SettingsCard,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Textarea,
  toast,
} from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { RefreshCw, X } from "lucide-react";
import { useId, useMemo, useState } from "react";
import { Loading, QueryError } from "../../../components/query-state";
import { post, remove } from "../../../lib/api";
import { queryClient } from "../../../lib/query-client";
import { relativeTime } from "../../account/shared";
import { EmptyRow, ListToolbar, Pager, Tile } from "../../admin/list";
import {
  newsletterApi,
  newsletterKey,
  sendingOptions,
  suppressionsOptions,
} from "../queries";
import {
  CopyButton,
  count,
  NewsletterTabs,
  percent,
  useReadOnly,
  when,
} from "./shared";

const setOverview = (overview: SendingOverview) =>
  queryClient.setQueryData(sendingOptions.queryKey, overview);

/* Provider ---------------------------------------------------------------- */

function ProviderCard({ provider }: { provider: SendingOverview["provider"] }) {
  return (
    <SettingsCard
      find="newsletter.provider"
      title="Provider"
      description="Chosen by the server's environment, with its keys. It can't be changed here."
    >
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-4 gap-y-2.5">
        <dt className="text-muted-foreground">Sends with</dt>
        <dd className="text-foreground">
          {provider.kind ? newsletterProviderLabels[provider.kind] : "None set"}
        </dd>
        <dt className="text-muted-foreground">Ready</dt>
        <dd className="flex flex-wrap items-center gap-2">
          <Badge variant={provider.ready ? "success" : "warning"}>
            {provider.ready ? "Ready" : "Not ready"}
          </Badge>
          {provider.problem && (
            <span className="text-foreground">{provider.problem}</span>
          )}
        </dd>
        <dt className="text-muted-foreground">Webhook</dt>
        <dd className="flex flex-wrap items-center gap-2">
          <Badge variant={provider.webhook ? "success" : "warning"}>
            {provider.webhook ? "Set" : "Not set"}
          </Badge>
          {!provider.webhook && (
            <span className="text-foreground">
              Without it, bounces and complaints don't reach us, so bad
              addresses keep getting mail.
            </span>
          )}
        </dd>
      </dl>
      <Field
        find="newsletter.webhook"
        label="Webhook address"
        hint="Point the provider's delivery, bounce and complaint events here. Opens and clicks are counted on your own domain."
      >
        <CopyField value={provider.webhookUrl} aria-label="Webhook address" />
      </Field>
    </SettingsCard>
  );
}

/* Sender settings --------------------------------------------------------- */

type SettingsDraft = Omit<NewsletterSettings, "testEmails"> & {
  /** One address a line, as typed. */
  testEmails: string;
};

const draftOf = (settings: NewsletterSettings): SettingsDraft => ({
  ...settings,
  testEmails: settings.testEmails.join("\n"),
});
const inputOf = (draft: SettingsDraft) => ({
  ...draft,
  testEmails: draft.testEmails
    .split(/[\s,;]+/)
    .map((email) => email.trim())
    .filter(Boolean),
  dkimTokens: draft.dkimTokens.map((token) => token.trim()).filter(Boolean),
});

function SenderCard({
  overview,
  readOnly,
}: {
  overview: SendingOverview;
  readOnly: boolean;
}) {
  const ids = {
    fromName: useId(),
    fromLocal: useId(),
    domain: useId(),
    replyTo: useId(),
    postalAddress: useId(),
    testEmails: useId(),
    warmup: useId(),
    dkim: useId(),
  };
  const [saved, setSaved] = useState(overview.settings);
  const [draft, setDraft] = useState(() => draftOf(overview.settings));
  const [attempted, setAttempted] = useState(false);
  const input = useMemo(() => inputOf(draft), [draft]);
  const dirty =
    JSON.stringify(input) !== JSON.stringify(inputOf(draftOf(saved)));
  const parsed = newsletterSettingsSchema.safeParse(input);
  const issues = parsed.success ? [] : parsed.error.issues;
  const issue = (key: keyof NewsletterSettings, index?: number) =>
    attempted
      ? (issues.find(
          (each) =>
            each.path[0] === key &&
            (index === undefined || each.path[1] === index),
        )?.message ?? null)
      : null;
  const testEmailIssue = () => {
    if (!attempted) return null;
    const found = issues.find((each) => each.path[0] === "testEmails");
    if (!found) return null;
    const at = found.path[1];
    return typeof at === "number" && input.testEmails[at]
      ? `“${input.testEmails[at]}” isn't an email address`
      : found.message;
  };
  const set = <K extends keyof SettingsDraft>(
    key: K,
    value: SettingsDraft[K],
  ) => setDraft((current) => ({ ...current, [key]: value }));
  const save = useMutation({
    mutationFn: (body: NewsletterSettings) =>
      post(`${newsletterApi}/settings`, sendingOverviewSchema, body, "PUT"),
    onSuccess: (next) => {
      setOverview(next);
      setSaved(next.settings);
      setDraft(draftOf(next.settings));
      setAttempted(false);
      void queryClient.invalidateQueries({ queryKey: newsletterKey });
      toast.success("Saved");
    },
    onError: (error) => toast.error(error.message),
  });
  const ses = overview.provider.kind === "ses";
  const domain = draft.domain.trim() || "news.example.com";
  return (
    <SettingsCard
      find="newsletter.sender"
      title="Sender"
      description="Who emails come from, and where replies go. Send from a subdomain, so newsletter mail can't hurt sign-in and receipt mail."
    >
      <form
        noValidate
        className="grid gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          setAttempted(true);
          if (!parsed.success) {
            toast.error("Check the marked fields before saving.");
            return;
          }
          save.mutate(parsed.data);
        }}
      >
        <fieldset disabled={readOnly} className="grid gap-4">
          <legend className="sr-only">Sender</legend>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              find="newsletter.fromName"
              label="From name"
              htmlFor={ids.fromName}
              optional
              hint={`Blank uses "${overview.siteName}".`}
              error={issue("fromName")}
            >
              <Input
                id={ids.fromName}
                value={draft.fromName}
                maxLength={newsletterLimits.fromName}
                onChange={(event) => set("fromName", event.target.value)}
              />
            </Field>
            <Field
              find="newsletter.domain"
              label="Sending domain"
              htmlFor={ids.domain}
              hint="A subdomain you own, like news.example.com."
              error={issue("domain")}
            >
              <Input
                id={ids.domain}
                value={draft.domain}
                placeholder="news.example.com"
                aria-invalid={!!issue("domain") || undefined}
                onChange={(event) => set("domain", event.target.value)}
              />
            </Field>
            <Field
              find="newsletter.fromLocal"
              label="From address"
              htmlFor={ids.fromLocal}
              hint={`Sends as ${draft.fromLocal || "hello"}@${domain}.`}
              error={issue("fromLocal")}
            >
              <Input
                id={ids.fromLocal}
                value={draft.fromLocal}
                maxLength={64}
                aria-invalid={!!issue("fromLocal") || undefined}
                onChange={(event) => set("fromLocal", event.target.value)}
              />
            </Field>
            <Field
              find="newsletter.replyTo"
              label="Reply-to"
              htmlFor={ids.replyTo}
              optional
              hint="Where replies go. Blank: to the from address."
              error={issue("replyTo")}
            >
              <Input
                id={ids.replyTo}
                type="email"
                value={draft.replyTo}
                maxLength={newsletterLimits.replyTo}
                aria-invalid={!!issue("replyTo") || undefined}
                onChange={(event) => set("replyTo", event.target.value)}
              />
            </Field>
          </div>
          <Field
            find="newsletter.postalAddress"
            label="Postal address"
            htmlFor={ids.postalAddress}
            hint="The law and every provider want one at the foot of each email. Nothing sends past the test list without it."
            error={issue("postalAddress")}
          >
            <Textarea
              id={ids.postalAddress}
              rows={2}
              value={draft.postalAddress}
              maxLength={newsletterLimits.postalAddress}
              onChange={(event) => set("postalAddress", event.target.value)}
            />
          </Field>
          <Field
            find="newsletter.testEmails"
            label="Test list"
            htmlFor={ids.testEmails}
            optional
            hint={`One address a line, up to ${newsletterLimits.testEmails}. Test sends go to you and these, and they're all a blocked domain can send to.`}
            error={testEmailIssue()}
          >
            <Textarea
              id={ids.testEmails}
              rows={3}
              value={draft.testEmails}
              aria-invalid={!!testEmailIssue() || undefined}
              onChange={(event) => set("testEmails", event.target.value)}
            />
          </Field>
          <div className="flex items-start gap-2.5">
            <Switch
              id={ids.warmup}
              className="mt-px"
              checked={draft.warmup}
              onCheckedChange={(on) => set("warmup", on)}
            />
            <label htmlFor={ids.warmup} className="grid gap-0.5">
              <span className="text-foreground">Warm up the domain</span>
              <span className="text-muted-foreground leading-[1.5]">
                Caps each day's sends for the first {warmupCaps.length} days,
                from {count(warmupCaps[0])} to {count(warmupCaps.at(-1) ?? 0)},
                so inboxes learn to trust a new domain. What's over the cap goes
                the next day.
              </span>
            </label>
          </div>
          {ses && (
            <fieldset className="grid gap-2">
              <legend className="mb-2 text-foreground">SES DKIM tokens</legend>
              <span className="text-muted-foreground leading-[1.5]">
                The three tokens SES shows for the domain under Easy DKIM.
              </span>
              {[0, 1, 2].map((index) => (
                <Input
                  key={index}
                  aria-label={`DKIM token ${index + 1}`}
                  value={draft.dkimTokens[index] ?? ""}
                  aria-invalid={!!issue("dkimTokens", index) || undefined}
                  onChange={(event) => {
                    const tokens = [0, 1, 2].map(
                      (each) => draft.dkimTokens[each] ?? "",
                    );
                    tokens[index] = event.target.value;
                    set("dkimTokens", tokens);
                  }}
                />
              ))}
              {issue("dkimTokens") && (
                <span role="alert" className="text-[11px] text-destructive">
                  {issue("dkimTokens")}
                </span>
              )}
            </fieldset>
          )}
        </fieldset>
        {!readOnly && (
          <div className="flex items-center justify-end gap-2">
            {dirty && (
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setDraft(draftOf(saved));
                  setAttempted(false);
                }}
              >
                Discard
              </Button>
            )}
            <Button type="submit" disabled={!dirty} loading={save.isPending}>
              Save
            </Button>
          </div>
        )}
      </form>
    </SettingsCard>
  );
}

/* Domain records ---------------------------------------------------------- */

const statusBadge: Record<
  DnsRecordCheck["status"],
  { label: string; variant: "success" | "destructive" | "warning" }
> = {
  pass: { label: "Passes", variant: "success" },
  fail: { label: "Not found", variant: "destructive" },
  warn: { label: "Check", variant: "warning" },
};

/**
 * Checks both domains' records again (the newsletter's and account mail's);
 * `done` says how it went.
 */
function useDnsCheck(done: (dns: DnsCheck | null) => string) {
  return useMutation({
    mutationFn: () =>
      post(`${newsletterApi}/dns-check`, dnsCheckSchema.nullable()),
    onSuccess: (dns: DnsCheck | null) => {
      queryClient.setQueryData(sendingOptions.queryKey, (old) =>
        old ? { ...old, dns } : old,
      );
      // The block and account mail's records follow.
      void queryClient.invalidateQueries({ queryKey: newsletterKey });
      toast.success(done(dns));
    },
    onError: (error) => toast.error(error.message),
  });
}

/** "Check again", and when the records were last checked. */
function CheckRow({
  readOnly,
  done,
  checked,
}: {
  readOnly: boolean;
  done: (dns: DnsCheck | null) => string;
  checked: string;
}) {
  const check = useDnsCheck(done);
  return (
    <div className="flex flex-wrap items-center gap-2">
      {!readOnly && (
        <Button
          size="sm"
          variant="secondary"
          loading={check.isPending}
          onClick={() => check.mutate()}
        >
          <RefreshCw />
          Check again
        </Button>
      )}
      <span className="text-muted-foreground">{checked}</span>
    </div>
  );
}

function DnsCard({
  overview,
  readOnly,
}: {
  overview: SendingOverview;
  readOnly: boolean;
}) {
  const dns = overview.dns;
  const domain = overview.settings.domain;
  return (
    <SettingsCard
      find="newsletter.dkimTokens"
      title="Domain records"
      description={
        domain
          ? `Add these at the DNS host for ${domain}. SPF, DKIM and DMARC must pass before anything goes past your test list. Changes can take an hour to show.`
          : "Set a sending domain above, then add the records it needs."
      }
    >
      {domain && (
        <CheckRow
          readOnly={readOnly}
          done={(dns) =>
            dns?.passes
              ? "Checked. SPF, DKIM and DMARC all pass."
              : "Checked. Some records still need adding."
          }
          checked={
            dns
              ? `Checked ${relativeTime(dns.checkedAt)}${dns.domain !== domain ? `, for ${dns.domain}` : ""}.`
              : "Not checked yet."
          }
        />
      )}
      {dns && <RecordsTable check={dns} />}
    </SettingsCard>
  );
}

/** A domain's records: what to add where, and whether each was found. */
function RecordsTable({ check }: { check: DnsCheck }) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Record</TableHead>
          <TableHead>Type</TableHead>
          <TableHead>Name</TableHead>
          <TableHead>Value</TableHead>
          <TableHead>Status</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {check.records.map((record) => (
          <TableRow key={record.id}>
            <TableCell className="align-top">
              <span className="grid gap-0.5">
                <span className="flex items-center gap-1.5 font-[550] text-foreground">
                  {record.label}
                  {!record.required && (
                    <Badge variant="outline">Optional</Badge>
                  )}
                </span>
                {record.note && (
                  <span className="max-w-60 whitespace-normal text-muted-foreground leading-[1.5]">
                    {record.note}
                  </span>
                )}
              </span>
            </TableCell>
            <TableCell className="align-top font-mono text-[11px]">
              {record.type}
            </TableCell>
            <TableCell className="max-w-40 align-top">
              <span className="flex items-center gap-1">
                <code className="truncate text-[11px]" title={record.name}>
                  {record.name}
                </code>
                <CopyButton
                  value={record.name}
                  label={`the ${record.label} name`}
                />
              </span>
            </TableCell>
            <TableCell className="max-w-48 align-top">
              <span className="flex items-center gap-1">
                <code className="truncate text-[11px]" title={record.value}>
                  {record.value}
                </code>
                <CopyButton
                  value={record.value}
                  label={`the ${record.label} value`}
                />
              </span>
            </TableCell>
            <TableCell className="align-top">
              <Badge variant={statusBadge[record.status].variant}>
                {statusBadge[record.status].label}
              </Badge>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
/**
 * Account mail's domain (PRD 116): resets, invitations and the rest go from
 * EMAIL_FROM's domain, mail. on yours. Nothing waits on these records: the
 * provider itself won't send from a domain it hasn't verified.
 */
function AccountDnsCard({
  account,
  readOnly,
}: {
  account: SendingOverview["account"];
  readOnly: boolean;
}) {
  if (!account.domain) return null;
  const dns = account.dns;
  return (
    <SettingsCard
      find="newsletter.accountDomain"
      title="Account mail's domain"
      description={`Password resets, invitations, orders and every other account email go from ${account.domain}. Add these at its DNS host too; the provider won't send from it until it's verified there.`}
    >
      <CheckRow
        readOnly={readOnly}
        done={() => "Checked."}
        checked={
          dns ? `Checked ${relativeTime(dns.checkedAt)}.` : "Not checked yet."
        }
      />
      {dns && <RecordsTable check={dns} />}
    </SettingsCard>
  );
}

/* Warm-up and health ------------------------------------------------------ */

function WarmupCard({ warmup }: { warmup: SendingOverview["warmup"] }) {
  const { on, day, cap, sentToday } = warmup;
  return (
    <SettingsCard
      find="newsletter.warmup"
      title="Warm-up"
      description={
        !on
          ? "Off: sends go at the provider's full speed."
          : day === null
            ? "Starts with the first send to subscribers."
            : cap === null
              ? "Done: there's no daily cap any more."
              : "Today's sends stop at the cap; the rest go tomorrow."
      }
    >
      <div className="grid grid-cols-3 gap-2">
        <Tile
          label="Day"
          value={
            day === null
              ? "Not started"
              : `${Math.min(day + 1, warmupCaps.length)} of ${warmupCaps.length}`
          }
        />
        <Tile
          label="Today's cap"
          value={on && cap !== null ? count(cap) : "No cap"}
        />
        <Tile label="Sent today" value={count(sentToday)} />
      </div>
      {on && cap !== null && (
        <Progress
          label="Today's sends against the cap"
          value={(sentToday / cap) * 100}
          tone={sentToday >= cap ? "warning" : "tint"}
        />
      )}
    </SettingsCard>
  );
}

function HealthCard({ health }: { health: SendingOverview["health"] }) {
  const high = health.complaintRate >= complaintRates.ceiling;
  const over = health.complaintRate >= complaintRates.target;
  return (
    <SettingsCard
      title="Last 30 days"
      description={`Gmail and Yahoo want complaints under ${percent(complaintRates.target)} of what's sent. Sending pauses at ${percent(complaintRates.ceiling)}.`}
    >
      {health.warning && (
        <Alert tone="warning" title="Complaints are rising">
          {health.warning}
        </Alert>
      )}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Tile label="Sent" value={count(health.sent)} />
        <Tile label="Delivered" value={count(health.delivered)} />
        <Tile label="Bounced" value={count(health.bounced)} />
        <Tile
          label="Complaints"
          value={count(health.complaints)}
          hint={
            <span className={high ? "text-destructive" : undefined}>
              {percent(health.complaintRate)}
            </span>
          }
        />
      </div>
      <Progress
        label="The complaint rate against the ceiling"
        value={(health.complaintRate / complaintRates.ceiling) * 100}
        tone={high ? "destructive" : over ? "warning" : "success"}
      />
      <p className="text-muted-foreground">
        {high
          ? `${percent(health.complaintRate)}: at or over the ceiling.`
          : over
            ? `${percent(health.complaintRate)}: over the target, under the ceiling. Send to fewer, more interested people.`
            : `${percent(health.complaintRate)}: under the target.`}
      </p>
    </SettingsCard>
  );
}

/* Suppressions ------------------------------------------------------------ */

function SuppressionsCard({
  overview,
  readOnly,
}: {
  overview: SendingOverview;
  readOnly: boolean;
}) {
  const search = useSearch({ from: "/admin/newsletter/sending" });
  const navigate = useNavigate({ from: "/admin/newsletter/sending" });
  const page = search.page ?? 1;
  const list = useQuery(suppressionsOptions(page));
  const ids = { email: useId(), detail: useId() };
  const [email, setEmail] = useState("");
  const [detail, setDetail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const refresh = () =>
    void queryClient.invalidateQueries({ queryKey: newsletterKey });
  const add = useMutation({
    mutationFn: (body: { email: string; detail: string }) =>
      post(`${newsletterApi}/suppressions`, okSchema, body),
    onSuccess: (_, body) => {
      setEmail("");
      setDetail("");
      setError(null);
      refresh();
      toast.success(`Nothing more goes to ${body.email}`);
    },
    onError: (failure) => setError(failure.message),
  });
  const drop = useMutation({
    mutationFn: (address: string) =>
      remove(
        `${newsletterApi}/suppressions/${encodeURIComponent(address)}`,
        okSchema,
      ),
    onSuccess: (_, address) => {
      refresh();
      toast.success(`${address} can get emails again`);
    },
    onError: (failure) => toast.error(failure.message),
  });
  const total = suppressionReasons.reduce(
    (sum, reason) => sum + (overview.suppressions[reason] ?? 0),
    0,
  );
  return (
    <SettingsCard
      find="newsletter.suppressed"
      title="Suppressed addresses"
      description="Nothing is sent to these. Bounces and complaints are added by themselves and stay; only addresses an admin added can be taken off."
    >
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-muted-foreground">
        <li>
          <span className="font-[550] text-foreground tabular-nums">
            {count(total)}
          </span>{" "}
          in all
        </li>
        {suppressionReasons.map((reason) => (
          <li key={reason}>
            <span className="text-foreground tabular-nums">
              {count(overview.suppressions[reason] ?? 0)}
            </span>{" "}
            {suppressionReasonLabels[reason].toLowerCase()}
          </li>
        ))}
      </ul>
      {!readOnly && (
        <form
          noValidate
          className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-start"
          onSubmit={(event) => {
            event.preventDefault();
            const parsed = suppressionInputSchema.safeParse({ email, detail });
            if (!parsed.success)
              return setError(
                parsed.error.issues[0]?.message ?? "Enter an email address",
              );
            add.mutate(parsed.data);
          }}
        >
          <Field label="Email" htmlFor={ids.email} error={error}>
            <Input
              id={ids.email}
              type="email"
              value={email}
              aria-invalid={!!error || undefined}
              onChange={(event) => {
                setEmail(event.target.value);
                setError(null);
              }}
            />
          </Field>
          <Field label="Why" htmlFor={ids.detail} optional>
            <Input
              id={ids.detail}
              value={detail}
              maxLength={200}
              placeholder="Asked by email to stop"
              onChange={(event) => setDetail(event.target.value)}
            />
          </Field>
          <Button type="submit" className="sm:mt-5.5" loading={add.isPending}>
            Suppress
          </Button>
        </form>
      )}
      {list.isError ? (
        <QueryError error={list.error} retry={() => list.refetch()} />
      ) : !list.data ? (
        <Loading />
      ) : (
        <div className="grid">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Email</TableHead>
                <TableHead>Why</TableHead>
                <TableHead>Added</TableHead>
                {!readOnly && (
                  <TableHead>
                    <span className="sr-only">Actions</span>
                  </TableHead>
                )}
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.data.suppressions.length === 0 ? (
                <EmptyRow columns={readOnly ? 3 : 4}>
                  No suppressed addresses.
                </EmptyRow>
              ) : (
                list.data.suppressions.map((row) => (
                  <TableRow key={row.email}>
                    <TableCell className="max-w-56 truncate text-foreground">
                      {row.email}
                    </TableCell>
                    <TableCell>
                      <span className="grid gap-0.5">
                        <span className="text-foreground">
                          {suppressionReasonLabels[row.reason]}
                        </span>
                        {row.detail && (
                          <span className="max-w-64 truncate text-muted-foreground">
                            {row.detail}
                          </span>
                        )}
                      </span>
                    </TableCell>
                    <TableCell
                      className="text-muted-foreground"
                      title={when(row.createdAt)}
                    >
                      {relativeTime(row.createdAt)}
                    </TableCell>
                    {!readOnly && (
                      <TableCell className="text-right">
                        {row.reason === "manual" && (
                          <Button
                            size="icon-sm"
                            variant="ghost"
                            aria-label={`Take ${row.email} off the list`}
                            title="Take it off the list"
                            disabled={drop.isPending}
                            onClick={() => drop.mutate(row.email)}
                          >
                            <X />
                          </Button>
                        )}
                      </TableCell>
                    )}
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
          <Pager
            page={page}
            pageSize={newsletterLimits.pageSize}
            total={list.data.total}
            onPage={(next) =>
              void navigate({
                search: (prev) => ({
                  ...prev,
                  page: next > 1 ? next : undefined,
                }),
              })
            }
          />
        </div>
      )}
    </SettingsCard>
  );
}

/* The page ---------------------------------------------------------------- */

export default function AdminNewsletterSendingPage() {
  const readOnly = useReadOnly();
  const overview = useQuery(sendingOptions);
  const resume = useMutation({
    mutationFn: () => post(`${newsletterApi}/resume`, sendingOverviewSchema),
    onSuccess: (next) => {
      setOverview(next);
      void queryClient.invalidateQueries({ queryKey: newsletterKey });
      toast.success("Sending resumed");
    },
    onError: (error) => toast.error(error.message),
  });
  const data = overview.data;
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <ListToolbar title="Newsletter" titleOnPhones={false}>
        <NewsletterTabs current="/admin/newsletter/sending" />
      </ListToolbar>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {/* A failed refetch keeps the page and its unsaved settings. */}
        {overview.isError && !data ? (
          <div className="p-5">
            <QueryError
              error={overview.error}
              retry={() => overview.refetch()}
            />
          </div>
        ) : !data ? (
          <div className="p-5">
            <Loading />
          </div>
        ) : (
          <div className="mx-auto grid w-full max-w-215 gap-7.5 px-5 pt-6 pb-10">
            {data.health.paused && (
              <Alert
                tone="danger"
                title={`Sending paused ${when(data.health.paused.at)}`}
                action={
                  !readOnly && (
                    <Button
                      size="sm"
                      loading={resume.isPending}
                      onClick={() => resume.mutate()}
                    >
                      Resume sending
                    </Button>
                  )
                }
              >
                {data.health.paused.reason} Nothing goes out until you resume,
                and sends in progress wait where they are. Find out why people
                complained first.
              </Alert>
            )}
            {data.blocked ? (
              <Alert
                tone="warning"
                title="Emails can only go to your test list"
              >
                {data.blocked}
              </Alert>
            ) : (
              !data.health.paused && (
                <Alert tone="success" title="Ready to send">
                  Posts go to every subscriber they're meant for.
                </Alert>
              )
            )}
            <ProviderCard provider={data.provider} />
            <SenderCard overview={data} readOnly={readOnly} />
            <DnsCard overview={data} readOnly={readOnly} />
            <AccountDnsCard account={data.account} readOnly={readOnly} />
            <WarmupCard warmup={data.warmup} />
            <HealthCard health={data.health} />
            <SuppressionsCard overview={data} readOnly={readOnly} />
          </div>
        )}
      </div>
    </div>
  );
}
