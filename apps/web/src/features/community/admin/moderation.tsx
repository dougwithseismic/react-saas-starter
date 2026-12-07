/*
 * Admin → Community, part A2: how moderation runs (when reports go to
 * admins, whether a new member's first post waits for approval) with the
 * reports waiting, the posts agents drafted for an admin to publish as
 * their own, and who's banned from the community.
 */
import {
  type AdminCommunity,
  communityExcerpt,
  communityHref,
  escalateHoursSchema,
  pollClosed,
  pollClosingText,
} from "@repo/contracts";
import {
  Badge,
  Button,
  Field,
  Input,
  SettingsCard,
  Switch,
  toast,
} from "@repo/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { ApiError } from "../../../lib/auth-client";
import { adminCommunity, adminCommunityOptions } from "../queries";

function useRefresh() {
  const client = useQueryClient();
  return () =>
    client.invalidateQueries({ queryKey: adminCommunityOptions.queryKey });
}

const day = (at: string) =>
  new Date(at).toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
  });

export function ModerationCard({
  data,
  readOnly,
}: {
  data: AdminCommunity;
  readOnly: boolean;
}) {
  const refresh = useRefresh();
  const ids = { hours: useId(), hold: useId() };
  const saved = data.settings;
  const [hours, setHours] = useState(String(saved.escalateHours));
  const parsed = escalateHoursSchema.safeParse(Number(hours));
  const save = useMutation({
    mutationFn: (input: { escalateHours?: number; holdFirstPosts?: boolean }) =>
      adminCommunity.saveSettings(input),
    onSuccess: () => {
      void refresh();
      toast.success("Saved");
    },
    onError: (failure) => toast.error(failure.message),
  });
  const { open, escalated, held } = data.reports;
  const queue = communityHref.moderation(saved.path);
  return (
    <SettingsCard
      find="community.moderation"
      title="Moderation"
      description="Members report posts to the space's moderators. A report nobody acts on goes to every admin, by email too, after the time below; a space with no moderator of its own sends its reports to admins at once."
    >
      <p className="flex flex-wrap items-center gap-2">
        {open + held === 0 ? (
          <span className="text-muted-foreground">Nothing waiting.</span>
        ) : (
          <>
            <Badge variant={open ? "warning" : "neutral"}>
              {open === 1 ? "1 open report" : `${open} open reports`}
            </Badge>
            {escalated > 0 && (
              <Badge variant="warning">
                {escalated} waiting past the limit
              </Badge>
            )}
            {held > 0 && (
              <Badge variant="neutral">
                {held === 1 ? "1 post to approve" : `${held} posts to approve`}
              </Badge>
            )}
          </>
        )}
        <a
          href={queue}
          target="_blank"
          rel="noreferrer"
          className="text-tint hover:underline"
        >
          Open the moderation queue
        </a>
      </p>
      <form
        className="grid gap-3 sm:grid-cols-[200px_auto] sm:items-end"
        onSubmit={(event) => {
          event.preventDefault();
          if (parsed.success) save.mutate({ escalateHours: parsed.data });
        }}
      >
        <Field
          label="Reports go to admins after"
          htmlFor={ids.hours}
          hint="Hours, from 1 to 168"
          error={
            parsed.success ? null : (parsed.error.issues[0]?.message ?? null)
          }
        >
          <Input
            id={ids.hours}
            type="number"
            inputMode="numeric"
            min={1}
            max={168}
            value={hours}
            disabled={readOnly}
            onChange={(event) => setHours(event.target.value)}
          />
        </Field>
        {!readOnly && (
          <Button
            type="submit"
            variant="secondary"
            disabled={!parsed.success || parsed.data === saved.escalateHours}
            loading={
              save.isPending && save.variables?.escalateHours !== undefined
            }
          >
            Save
          </Button>
        )}
      </form>
      <div className="flex items-start gap-3">
        <Switch
          id={ids.hold}
          checked={saved.holdFirstPosts}
          disabled={readOnly || save.isPending}
          onCheckedChange={(on) => save.mutate({ holdFirstPosts: on })}
          className="mt-0.5"
        />
        <label htmlFor={ids.hold} className="grid gap-0.5">
          <span className="font-[550] text-foreground">
            Hold new members' first post
          </span>
          <span className="text-muted-foreground">
            A member's first post or reply waits for a moderator to approve it.
            Members who've posted before aren't held.
          </span>
        </label>
      </div>
    </SettingsCard>
  );
}

export function DraftsCard({
  data,
  readOnly,
}: {
  data: AdminCommunity;
  readOnly: boolean;
}) {
  const refresh = useRefresh();
  const publish = useMutation({
    mutationFn: (id: string) => adminCommunity.publishDraft(id),
    onSuccess: (made) => {
      void refresh();
      toast.success("Published as your post", {
        action: {
          label: "Open",
          onClick: () =>
            window.open(
              communityHref.post(data.settings.path, made.space, made.id),
              "_blank",
            ),
        },
      });
    },
    onError: (failure) => toast.error(failure.message),
  });
  const discard = useMutation({
    mutationFn: (id: string) => adminCommunity.discardDraft(id),
    onSuccess: () => void refresh(),
    onError: (failure) => toast.error(failure.message),
  });
  return (
    <section id="drafts">
      <SettingsCard
        title="Drafts from agents"
        description="Agents can draft a post in a space with the draft_community_post tool. Nothing goes up until an admin publishes it here, as their own post."
      >
        {data.drafts.length === 0 ? (
          <p className="text-muted-foreground">No drafts waiting.</p>
        ) : (
          <ul className="grid divide-y divide-(--fr-panel-divider)">
            {data.drafts.map((draft) => (
              <li key={draft.id} className="grid gap-1.5 py-2.5">
                <span className="flex flex-wrap items-center gap-2">
                  <Badge variant="neutral">
                    {draft.space.emoji ? `${draft.space.emoji} ` : ""}
                    {draft.space.name}
                  </Badge>
                  {draft.question && <Badge variant="tint">Question</Badge>}
                  {draft.poll && <Badge variant="tint">Poll</Badge>}
                  <span className="text-(--fr-text-muted)">
                    {draft.author ? `${draft.author}'s agent, ` : ""}
                    {day(draft.createdAt)}
                  </span>
                </span>
                {draft.title && (
                  <span className="font-[550] text-foreground">
                    {draft.title}
                  </span>
                )}
                <span className="line-clamp-3 text-muted-foreground">
                  {communityExcerpt(draft.body, 320)}
                </span>
                {draft.poll && (
                  <span className="grid gap-0.5 text-muted-foreground">
                    <span className="text-foreground">
                      Poll: {draft.poll.question}
                    </span>
                    <span>
                      {draft.poll.answers
                        .map((answer) => answer.label)
                        .join(" · ")}
                    </span>
                    {draft.poll.closesAt &&
                      (pollClosed(draft.poll) ? (
                        <span className="text-destructive">
                          Its closing time has passed, so it can't be published.
                          Discard it and ask for it again.
                        </span>
                      ) : (
                        <span>{pollClosingText(draft.poll)}</span>
                      ))}
                  </span>
                )}
                {!readOnly && (
                  <span className="flex gap-2">
                    <Button
                      size="sm"
                      loading={
                        publish.isPending && publish.variables === draft.id
                      }
                      disabled={publish.isPending || discard.isPending}
                      onClick={() => publish.mutate(draft.id)}
                    >
                      Publish
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={publish.isPending || discard.isPending}
                      onClick={() => discard.mutate(draft.id)}
                    >
                      Discard
                    </Button>
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </SettingsCard>
    </section>
  );
}

export function BansCard({
  data,
  readOnly,
}: {
  data: AdminCommunity;
  readOnly: boolean;
}) {
  const refresh = useRefresh();
  const ids = { email: useId(), reason: useId() };
  const [email, setEmail] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const ban = useMutation({
    mutationFn: () =>
      adminCommunity.ban({ email: email.trim(), reason: reason.trim() }),
    onSuccess: () => {
      void refresh();
      setEmail("");
      setReason("");
      toast.success("Banned from the community");
    },
    onError: (failure) =>
      failure instanceof ApiError && failure.status < 500
        ? setError(failure.message)
        : toast.error(failure.message),
  });
  const unban = useMutation({
    mutationFn: (userId: string) => adminCommunity.unban(userId),
    onSuccess: () => void refresh(),
    onError: (failure) => toast.error(failure.message),
  });
  return (
    <SettingsCard
      title="Banned"
      description="A banned member can't open the community at all. Their account, plan and courses stay as they are; that's for Admin → Users. You can ban from the moderation queue too."
    >
      {data.bans.length === 0 ? (
        <p className="text-muted-foreground">Nobody is banned.</p>
      ) : (
        <ul className="grid divide-y divide-(--fr-panel-divider)">
          {data.bans.map((each) => (
            <li
              key={each.userId}
              className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2"
            >
              <span className="grid min-w-0 flex-1 gap-0.5">
                <span className="font-[550] text-foreground">{each.name}</span>
                <span className="break-all text-(--fr-text-muted)">
                  {each.email} · since {day(each.createdAt)}
                  {each.reason ? ` · ${each.reason}` : ""}
                </span>
              </span>
              {!readOnly && (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={unban.isPending}
                  onClick={() => unban.mutate(each.userId)}
                >
                  Unban
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {!readOnly && (
        <form
          className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            if (!email.trim()) return setError("Enter the account's email");
            ban.mutate();
          }}
        >
          <Field label="Email" htmlFor={ids.email} error={error}>
            <Input
              id={ids.email}
              type="email"
              autoComplete="off"
              value={email}
              placeholder="name@example.com"
              onChange={(event) => {
                setEmail(event.target.value);
                setError(null);
              }}
            />
          </Field>
          <Field label="Reason" htmlFor={ids.reason} optional>
            <Input
              id={ids.reason}
              maxLength={300}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
            />
          </Field>
          <Button type="submit" variant="secondary" loading={ban.isPending}>
            Ban
          </Button>
        </form>
      )}
    </SettingsCard>
  );
}
