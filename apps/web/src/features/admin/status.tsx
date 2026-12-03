/*
 * Admin → Status (PRD 72): what the server's checks see (with why a check
 * failed, which the public page never shows), and the incidents visitors
 * read on /status and in its feed. Post one, add updates as it moves on,
 * and resolve it with a closing note. Each write is in the audit log; an
 * agent's drafts wait in Agents for approval.
 */
import {
  type AdminStatus,
  type Incident,
  incidentImpacts,
  incidentInputSchema,
  incidentResolveInputSchema,
  incidentSchema,
  incidentStatusLabels,
  incidentUpdateInputSchema,
  openIncidentStatuses,
  type StatusCheckState,
  type StatusComponentId,
  statusComponentIds,
  statusComponentInfo,
  statusLimits,
  statusPagePath,
  uptimeText,
} from "@repo/contracts";
import {
  Badge,
  Button,
  CheckboxField,
  Field,
  Input,
  Segmented,
  SegmentedItem,
  SettingsCard,
  SettingsPage,
  Textarea,
  toast,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Activity, ExternalLink, Plus } from "lucide-react";
import { type FormEvent, type ReactNode, useId, useState } from "react";
import type { z } from "zod";
import { Loading, QueryError } from "../../components/query-state";
import { post } from "../../lib/api";
import { relativeTime } from "../account/shared";
import { plural } from "../experiments/queries";
import { adminStatusOptions, statusKey } from "../status/queries";

type OpenStatus = (typeof openIncidentStatuses)[number];
type Impact = (typeof incidentImpacts)[number];

/** Saves, then reads Admin → Status and the public status again. */
function useIncidentWrite(path: string, success: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: object) => post(path, incidentSchema, input),
    onSuccess: async () => {
      toast.success(success);
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: adminStatusOptions.queryKey,
        }),
        queryClient.invalidateQueries({ queryKey: statusKey }),
      ]);
    },
    onError: (error) => toast.error(error.message),
  });
}

/** The first problem a schema finds, by field. */
function problems(error: z.ZodError) {
  const found: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? "form");
    found[key] ??= issue.message;
  }
  return found;
}

const checkBadge: Record<
  StatusCheckState,
  { label: string; variant: "neutral" | "warning" | "success" }
> = {
  off: { label: "Not set up", variant: "neutral" },
  degraded: { label: "Degraded", variant: "warning" },
  up: { label: "Operational", variant: "success" },
};

const uptimeCopy = (share: number | null) =>
  share === null ? "No checks yet" : `${uptimeText(share)} uptime`;

function Checks({ status }: { status: AdminStatus }) {
  const uptime = new Map(status.components.map((c) => [c.id, c.uptime]));
  return (
    <SettingsCard
      title="Checks"
      description="Every minute. Two failures in a row show a component as degraded on /status; one pass brings it back."
    >
      <ul aria-label="Checks" className="grid">
        {status.checks.map((check) => {
          const info = statusComponentInfo[check.id];
          const badge = checkBadge[check.state];
          return (
            <li
              key={check.id}
              aria-label={info.name}
              className="flex flex-wrap items-start gap-x-3 gap-y-1 border-(--fr-card-border) border-b py-2.5 first:pt-0.5 last:border-b-0 last:pb-0.5"
            >
              <div className="grid min-w-0 flex-1 gap-0.5">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="font-[550] text-foreground">
                    {info.name}
                  </span>
                  <Badge variant={badge.variant}>{badge.label}</Badge>
                </span>
                <span className="text-(--fr-text-muted)">
                  {check.state === "off"
                    ? "Its settings aren't set, so /status leaves it out."
                    : `${uptimeCopy(uptime.get(check.id) ?? null)} over ${statusLimits.days} days${check.lastCheckedAt ? ` · checked ${relativeTime(check.lastCheckedAt)}` : ""}`}
                </span>
                {check.detail && (
                  <span className="text-destructive">
                    {check.failures > 1
                      ? `Failed ${check.failures} times in a row: `
                      : "Last check failed: "}
                    {check.detail}
                  </span>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </SettingsCard>
  );
}

/** One of a few options, as a segmented control. */
function Choice<T extends string>({
  label,
  options,
  labels,
  value,
  onChange,
}: {
  label: string;
  options: readonly T[];
  labels: Record<T, string>;
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <Segmented
      type="single"
      aria-label={label}
      value={value}
      onValueChange={(next) => next && onChange(next as T)}
    >
      {options.map((option) => (
        <SegmentedItem key={option} value={option}>
          {labels[option]}
        </SegmentedItem>
      ))}
    </Segmented>
  );
}

const impactLabels: Record<Impact, string> = {
  minor: "Minor",
  major: "Major outage",
};

function StatusChoice(props: {
  value: OpenStatus;
  onChange: (value: OpenStatus) => void;
}) {
  return (
    <Choice
      label="Status"
      options={openIncidentStatuses}
      labels={incidentStatusLabels}
      {...props}
    />
  );
}

/** A group of choices under a heading: the segmented controls and the checkboxes. */
function Choices({
  legend,
  children,
}: {
  legend: string;
  children: ReactNode;
}) {
  return (
    <fieldset className="grid gap-2">
      <legend className="mb-2 text-foreground">{legend}</legend>
      {children}
    </fieldset>
  );
}

function NewIncident({ onDone }: { onDone: () => void }) {
  const ids = { title: useId(), message: useId() };
  const [title, setTitle] = useState("");
  const [impact, setImpact] = useState<Impact>("minor");
  const [components, setComponents] = useState<StatusComponentId[]>([]);
  const [status, setStatus] = useState<OpenStatus>("investigating");
  const [message, setMessage] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useIncidentWrite(
    "/api/admin/status/incidents",
    "Posted. It's on /status now.",
  );
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsed = incidentInputSchema.safeParse({
      title,
      impact,
      components,
      status,
      message,
    });
    if (!parsed.success) return setErrors(problems(parsed.error));
    save.mutate(parsed.data, { onSuccess: onDone });
  };
  return (
    <SettingsCard
      title="New incident"
      description="Visitors read this on /status and in its feed, as you write it."
    >
      <form
        noValidate
        onSubmit={submit}
        aria-label="New incident"
        className="grid gap-4"
      >
        <Field label="Title" htmlFor={ids.title} error={errors.title}>
          <Input
            id={ids.title}
            value={title}
            autoFocus
            maxLength={statusLimits.title}
            placeholder="Sign-in emails are delayed"
            onChange={(event) => {
              setTitle(event.target.value);
              setErrors(({ title: _, ...rest }) => rest);
            }}
          />
        </Field>
        <Choices legend="Impact">
          <Choice
            label="Impact"
            options={incidentImpacts}
            labels={impactLabels}
            value={impact}
            onChange={setImpact}
          />
        </Choices>
        <Choices legend="Affected">
          <div className="grid gap-2 sm:grid-cols-2">
            {statusComponentIds.map((id) => (
              <CheckboxField
                key={id}
                label={statusComponentInfo[id].name}
                checked={components.includes(id)}
                onCheckedChange={(on) =>
                  setComponents((current) =>
                    on
                      ? [...current, id]
                      : current.filter((entry) => entry !== id),
                  )
                }
              />
            ))}
          </div>
        </Choices>
        <Choices legend="Status">
          <StatusChoice value={status} onChange={setStatus} />
        </Choices>
        <Field
          label="What's happening"
          htmlFor={ids.message}
          error={errors.message}
        >
          <Textarea
            id={ids.message}
            rows={4}
            value={message}
            maxLength={statusLimits.message}
            placeholder="Some sign-in emails are arriving late. We're looking into it."
            onChange={(event) => {
              setMessage(event.target.value);
              setErrors(({ message: _, ...rest }) => rest);
            }}
          />
        </Field>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onDone}>
            Cancel
          </Button>
          <Button type="submit" loading={save.isPending}>
            Post incident
          </Button>
        </div>
      </form>
    </SettingsCard>
  );
}

function UpdateForm({
  incident,
  resolving,
  onDone,
}: {
  incident: Incident;
  resolving: boolean;
  onDone: () => void;
}) {
  const id = useId();
  const [status, setStatus] = useState<OpenStatus>(
    incident.status === "resolved" ? "monitoring" : incident.status,
  );
  const [message, setMessage] = useState("");
  const [error, setError] = useState<string | null>(null);
  const save = useIncidentWrite(
    `/api/admin/status/incidents/${encodeURIComponent(incident.id)}/${resolving ? "resolve" : "updates"}`,
    resolving ? "Resolved." : "Update posted.",
  );
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsed = resolving
      ? incidentResolveInputSchema.safeParse({ message })
      : incidentUpdateInputSchema.safeParse({ status, message });
    if (!parsed.success)
      return setError(parsed.error.issues[0]?.message ?? "Check the note");
    save.mutate(parsed.data, { onSuccess: onDone });
  };
  return (
    <form
      noValidate
      onSubmit={submit}
      aria-label={resolving ? "Resolve" : "Post an update"}
      className="grid gap-3 rounded-lg bg-(--fr-input) p-3"
    >
      {!resolving && <StatusChoice value={status} onChange={setStatus} />}
      <Field
        label={resolving ? "Closing note" : "Update"}
        htmlFor={id}
        error={error}
      >
        <Textarea
          id={id}
          rows={3}
          autoFocus
          value={message}
          maxLength={statusLimits.message}
          placeholder={
            resolving
              ? "Sign-in emails are arriving on time again."
              : "We found the cause and are rolling out a fix."
          }
          onChange={(event) => {
            setMessage(event.target.value);
            if (error) setError(null);
          }}
        />
      </Field>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" size="sm" loading={save.isPending}>
          {resolving ? "Resolve incident" : "Post update"}
        </Button>
      </div>
    </form>
  );
}

function IncidentRow({ incident }: { incident: Incident }) {
  const [form, setForm] = useState<null | "update" | "resolve">(null);
  const latest = incident.updates[0];
  const open = incident.status !== "resolved";
  return (
    <li
      aria-label={incident.title}
      className="grid gap-2 border-(--fr-card-border) border-b py-2.5 first:pt-0.5 last:border-b-0 last:pb-0.5"
    >
      <div className="flex flex-wrap items-start gap-x-3 gap-y-1.5">
        {/* 16rem before the buttons wrap under it, so a phone keeps the
            title and message at full width. */}
        <div className="grid min-w-0 flex-1 basis-64 gap-0.5">
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-[550] text-foreground">{incident.title}</span>
            <Badge variant={open ? "warning" : "neutral"}>
              {incidentStatusLabels[incident.status]}
            </Badge>
            {incident.impact === "major" && open && (
              <Badge variant="destructive">Major</Badge>
            )}
          </span>
          <span className="text-(--fr-text-muted)">
            {[
              incident.components
                .map((id) => statusComponentInfo[id].name)
                .join(", "),
              open
                ? `opened ${relativeTime(incident.createdAt)}`
                : `resolved ${relativeTime(incident.resolvedAt ?? incident.updatedAt)}`,
              plural(incident.updates.length, "update"),
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
          {latest && (
            <span className="line-clamp-2 text-foreground">
              {latest.message}
            </span>
          )}
        </div>
        {open && !form && (
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setForm("update")}
            >
              Post an update
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setForm("resolve")}
            >
              Resolve
            </Button>
          </div>
        )}
      </div>
      {form && (
        <UpdateForm
          incident={incident}
          resolving={form === "resolve"}
          onDone={() => setForm(null)}
        />
      )}
    </li>
  );
}

function Incidents({
  title,
  incidents,
  empty,
}: {
  title: string;
  incidents: Incident[];
  empty: string;
}) {
  return (
    <SettingsCard title={title}>
      {incidents.length === 0 ? (
        <div className="grid justify-items-center gap-1.5 px-4 py-6 text-center">
          <Activity aria-hidden className="size-5 text-(--fr-text-muted)" />
          <p className="max-w-[44ch] text-(--fr-text-muted) leading-[1.6]">
            {empty}
          </p>
        </div>
      ) : (
        <ul aria-label={title} className="grid">
          {incidents.map((incident) => (
            <IncidentRow key={incident.id} incident={incident} />
          ))}
        </ul>
      )}
    </SettingsCard>
  );
}

export default function AdminStatusPage() {
  const status = useQuery(adminStatusOptions);
  const [creating, setCreating] = useState(false);
  return (
    <div className="flex-1 overflow-y-auto">
      <SettingsPage
        title="Status"
        description="What /status shows visitors: the checks the server runs every minute, and the incidents you post. An agent's drafts wait in Agents for your approval."
        actions={
          <>
            <Button variant="ghost" size="sm" asChild>
              <a href={statusPagePath} target="_blank" rel="noreferrer">
                <ExternalLink /> View
              </a>
            </Button>
            {!creating && (
              <Button size="sm" onClick={() => setCreating(true)}>
                <Plus /> New incident
              </Button>
            )}
          </>
        }
      >
        {status.isPending ? (
          <Loading />
        ) : status.isError ? (
          <QueryError error={status.error} retry={() => status.refetch()} />
        ) : (
          <>
            {creating && <NewIncident onDone={() => setCreating(false)} />}
            <Incidents
              title="Open incidents"
              incidents={status.data.incidents.open}
              empty="Nothing open. Post an incident when something affects visitors; it shows on /status at once."
            />
            <Checks status={status.data} />
            <Incidents
              title={`Resolved in the last ${statusLimits.days} days`}
              incidents={status.data.incidents.recent}
              empty="No incidents resolved recently."
            />
          </>
        )}
      </SettingsPage>
    </div>
  );
}
