/*
 * A member's notification settings (PRD 102, part A2), at the community's
 * `/settings`: the digest (each day, each week or never), mention, reply
 * and event emails, for each space they can read what they hear in the app
 * and by email, and their calendar feed (part B). Each change saves at once.
 * Part D puts the recent notifications on top (the phone tab bar's
 * Notifications opens here) and web push for this device (on-device.tsx).
 * Direct messages (PRD 118, part A) add who can message the member, whom
 * they blocked, the unread-messages email and a way into the inbox.
 */
import {
  type CommunityDigest,
  type CommunityNoticeLevel,
  type CommunityPreferences,
  type CommunityPreferencesInput,
  communityDigestChoices,
  communityDigestLabels,
  communityHref,
  communityNoticeLabels,
  communityNoticeLevels,
  type WhoCanMessage,
  whoCanMessageChoices,
  whoCanMessageLabels,
} from "@repo/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, MessageCircle } from "lucide-react";
import { useId, useState } from "react";
import { SiteLink } from "../site/kit/editable";
import { Avatar, ConfirmButton } from "./body";
import {
  messageSettingsOptions,
  refreshInbox,
  saveMessageSettings,
  unblockMember,
} from "./message-queries";
import { DevicePushSection, RecentNotifications } from "./on-device";
import {
  calendarFeed,
  notificationCountOptions,
  preferencesOptions,
  problemOf,
  savePreferences,
} from "./queries";

/** The way into the inbox, with what's unread (the phone's tab bar opens this page). */
function MessagesLink({ base }: { base: string }) {
  const count = useQuery(notificationCountOptions);
  const unread = count.data?.messages ?? 0;
  return (
    <SiteLink
      href={communityHref.messages(base)}
      className="cm-card cm-messages-link"
    >
      <MessageCircle size={18} aria-hidden="true" />
      <span className="cm-strong">Messages</span>
      {unread > 0 && (
        <span className="cm-count">
          {unread}
          <span className="cm-sr"> unread</span>
        </span>
      )}
    </SiteLink>
  );
}

/** Who can message the member, and the people they blocked. */
function MessageSettings({ readOnly }: { readOnly: boolean }) {
  const client = useQueryClient();
  const settings = useQuery(messageSettingsOptions);
  const key = messageSettingsOptions.queryKey;
  const save = useMutation({
    mutationFn: (choice: WhoCanMessage) => saveMessageSettings(choice),
    onMutate: async (choice) => {
      await client.cancelQueries({ queryKey: key });
      const before = client.getQueryData(key);
      if (before)
        client.setQueryData(key, { ...before, whoCanMessage: choice });
      return { before };
    },
    onError: (_error, _choice, context) => {
      if (context?.before) client.setQueryData(key, context.before);
    },
  });
  const unblock = useMutation({
    mutationFn: (userId: string) => unblockMember(userId),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: key });
      refreshInbox(client);
    },
  });
  return (
    <section
      className="cm-card cm-settings-section"
      aria-labelledby="cm-messages-heading"
    >
      <h2 id="cm-messages-heading" className="cm-section-title">
        Messages
      </h2>
      {settings.isPending ? (
        <p className="cm-muted cm-small">Loading…</p>
      ) : settings.isError ? (
        <p role="alert" className="cm-problem">
          {problemOf(settings.error)}
        </p>
      ) : (
        <>
          <fieldset className="cm-choices">
            <legend className="cm-strong">Who can message me</legend>
            <p className="cm-muted cm-small">
              It applies to conversations you already have too. With Nobody, you
              can't send messages either, so nobody is left unable to answer
              you.
            </p>
            {whoCanMessageChoices.map((choice) => (
              <label key={choice} className="cm-check">
                <input
                  type="radio"
                  name="community-who-can-message"
                  value={choice}
                  checked={settings.data.whoCanMessage === choice}
                  disabled={readOnly || save.isPending}
                  onChange={() => save.mutate(choice)}
                />
                {whoCanMessageLabels[choice]}
              </label>
            ))}
          </fieldset>
          <div className="cm-choices">
            <p className="cm-strong">Blocked</p>
            {settings.data.blocked.length === 0 ? (
              <p className="cm-muted cm-small">
                Nobody. Block someone from your conversation with them; they
                aren't told.
              </p>
            ) : (
              <ul className="cm-blocked">
                {settings.data.blocked.map((person) => (
                  <li key={person.id} className="cm-blocked-row">
                    <Avatar author={person} size={28} />
                    <span>{person.name}</span>
                    <button
                      type="button"
                      className="cm-action"
                      disabled={readOnly || unblock.isPending}
                      onClick={() => unblock.mutate(person.id)}
                    >
                      Unblock
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
      {(save.isError || unblock.isError) && (
        <p role="alert" className="cm-problem">
          {problemOf(save.error ?? unblock.error)}
        </p>
      )}
    </section>
  );
}

/**
 * The member's own calendar feed (part B): a private address their
 * calendar app subscribes to, with the events they answered. Made when
 * asked for; a new one stops the old one working.
 */
function CalendarFeed({ readOnly }: { readOnly: boolean }) {
  const id = useId();
  const [copied, setCopied] = useState(false);
  const feed = useMutation({
    mutationFn: (reset: boolean) => calendarFeed(reset),
    onSuccess: () => setCopied(false),
  });
  const copy = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      document.getElementById(id)?.focus();
    }
  };
  return (
    <section
      className="cm-card cm-settings-section"
      aria-labelledby="cm-calendar-heading"
    >
      <h2 id="cm-calendar-heading" className="cm-section-title">
        Your calendar
      </h2>
      <p className="cm-muted cm-small">
        Subscribe in Google Calendar, Apple Calendar or Outlook and the events
        you answer appear there, kept up to date. The address is yours alone:
        anyone who has it can see those events.
      </p>
      {readOnly ? (
        <p className="cm-note">This account doesn't get a calendar address.</p>
      ) : feed.data ? (
        <>
          <div className="cm-feed">
            <label htmlFor={id} className="cm-sr">
              Your calendar address
            </label>
            <input
              id={id}
              className="cm-input"
              readOnly
              value={feed.data.url}
              onFocus={(event) => event.target.select()}
            />
            <button
              type="button"
              className="cm-tool"
              onClick={() => void copy(feed.data.url)}
            >
              {copied ? (
                <Check size={16} aria-hidden="true" />
              ) : (
                <Copy size={16} aria-hidden="true" />
              )}
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
          <ConfirmButton
            label="Make a new address"
            question="The old one stops working, and calendars subscribed to it stop updating."
            disabled={feed.isPending}
            onConfirm={() => feed.mutate(true)}
          />
        </>
      ) : (
        <button
          type="button"
          className="site-btn cm-new"
          data-variant="outline-dark"
          disabled={feed.isPending}
          onClick={() => feed.mutate(false)}
        >
          Show my calendar address
        </button>
      )}
      {feed.isError && (
        <p role="alert" className="cm-problem">
          {problemOf(feed.error)}
        </p>
      )}
    </section>
  );
}

function LevelSelect({
  label,
  space,
  value,
  disabled,
  onChange,
}: {
  label: string;
  /** The space's name, for screen readers. */
  space: string;
  value: CommunityNoticeLevel;
  disabled: boolean;
  onChange: (value: CommunityNoticeLevel) => void;
}) {
  const id = useId();
  return (
    <div className="cm-field">
      <label htmlFor={id} className="cm-small">
        {label}
        <span className="cm-sr">, {space}</span>
      </label>
      <select
        id={id}
        className="cm-input"
        value={value}
        disabled={disabled}
        onChange={(event) =>
          onChange(event.target.value as CommunityNoticeLevel)
        }
      >
        {communityNoticeLevels.map((level) => (
          <option key={level} value={level}>
            {communityNoticeLabels[level]}
          </option>
        ))}
      </select>
    </div>
  );
}

export function CommunitySettingsView({
  base,
  readOnly,
}: {
  base: string;
  readOnly: boolean;
}) {
  const client = useQueryClient();
  const preferences = useQuery(preferencesOptions);
  const save = useMutation({
    mutationFn: (input: CommunityPreferencesInput) => savePreferences(input),
    onMutate: async (input) => {
      await client.cancelQueries({ queryKey: preferencesOptions.queryKey });
      const before = client.getQueryData(preferencesOptions.queryKey);
      if (before)
        client.setQueryData(
          preferencesOptions.queryKey,
          applied(before, input),
        );
      return { before };
    },
    onError: (_error, _input, context) => {
      if (context?.before)
        client.setQueryData(preferencesOptions.queryKey, context.before);
    },
    onSuccess: (saved) =>
      client.setQueryData(preferencesOptions.queryKey, saved),
  });
  const crumbs = (
    <nav className="cm-crumbs" aria-label="Breadcrumb">
      <SiteLink href={communityHref.home(base)}>Community</SiteLink>
      <span aria-hidden="true">/</span>
      <span>Notifications</span>
    </nav>
  );
  if (preferences.isPending)
    return (
      <div className="cm-thread">
        {crumbs}
        <div className="cm-card cm-skeleton cm-skeleton-tall" aria-busy="true">
          <span className="cm-sr">Loading your settings</span>
        </div>
      </div>
    );
  if (preferences.isError)
    return (
      <div className="cm-thread">
        {crumbs}
        <div className="cm-empty" role="alert">
          <p>{problemOf(preferences.error)}</p>
        </div>
      </div>
    );
  const { email, spaces, sending, suppressed } = preferences.data;
  const off = readOnly || save.isPending;
  return (
    <div className="cm-thread cm-settings">
      {crumbs}
      <header className="cm-space-head">
        <h1 className="cm-space-title">Notifications</h1>
        <p className="cm-muted cm-small">
          What the community tells you, in the bell, on your devices and by
          email. Changes save as you make them.
        </p>
      </header>
      {readOnly && (
        <p className="cm-note">
          This account can look at these settings but not change them.
        </p>
      )}
      <MessagesLink base={base} />
      <RecentNotifications readOnly={readOnly} />
      <DevicePushSection readOnly={readOnly} />
      <section
        className="cm-card cm-settings-section"
        aria-labelledby="cm-email"
      >
        <h2 id="cm-email" className="cm-section-title">
          Email
        </h2>
        {suppressed ? (
          <p className="cm-note">
            Email to your address bounced or was marked as spam, so the
            community doesn't send you any. These settings apply again once your
            address works.
          </p>
        ) : !sending ? (
          <p className="cm-note">
            This site isn't sending email yet. These settings apply once it
            does.
          </p>
        ) : null}
        <fieldset className="cm-choices">
          <legend className="cm-strong">The digest</legend>
          <p className="cm-muted cm-small">
            The most active posts from your spaces. It's skipped when you've
            been here since the last one, or when there's nothing to show.
          </p>
          {communityDigestChoices.map((choice: CommunityDigest) => (
            <label key={choice} className="cm-check">
              <input
                type="radio"
                name="community-digest"
                value={choice}
                checked={email.digest === choice}
                disabled={off}
                onChange={() => save.mutate({ email: { digest: choice } })}
              />
              {communityDigestLabels[choice]}
            </label>
          ))}
        </fieldset>
        <fieldset className="cm-choices">
          <legend className="cm-strong">Straight away</legend>
          <label className="cm-check">
            <input
              type="checkbox"
              checked={email.mentionEmails}
              disabled={off}
              onChange={(event) =>
                save.mutate({ email: { mentionEmails: event.target.checked } })
              }
            />
            When someone mentions you
          </label>
          <label className="cm-check">
            <input
              type="checkbox"
              checked={email.replyEmails}
              disabled={off}
              onChange={(event) =>
                save.mutate({ email: { replyEmails: event.target.checked } })
              }
            />
            When someone replies to your post or quotes you
          </label>
          <label className="cm-check">
            <input
              type="checkbox"
              checked={email.eventEmails}
              disabled={off}
              onChange={(event) =>
                save.mutate({ email: { eventEmails: event.target.checked } })
              }
            />
            Events you answered: reminders the day and the hour before, a new
            time, a cancellation, a place opening for you
          </label>
          <label className="cm-check">
            <input
              type="checkbox"
              checked={email.messageEmails}
              disabled={off}
              onChange={(event) =>
                save.mutate({ email: { messageEmails: event.target.checked } })
              }
            />
            Messages you haven't read after a while, together in one email (it
            says who wrote, not what)
          </label>
        </fieldset>
      </section>
      <MessageSettings readOnly={readOnly} />
      <CalendarFeed readOnly={readOnly} />
      <section
        className="cm-card cm-settings-section"
        aria-labelledby="cm-spaces-heading"
      >
        <h2 id="cm-spaces-heading" className="cm-section-title">
          Each space
        </h2>
        <p className="cm-muted cm-small">
          “Nothing” in a space also stops its mention and reply emails.
        </p>
        {spaces.length === 0 ? (
          <p className="cm-muted">None of the spaces are open to you yet.</p>
        ) : (
          <ul className="cm-settings-spaces">
            {spaces.map((space) => (
              <li key={space.id}>
                <p className="cm-strong">
                  {space.emoji && (
                    <span aria-hidden="true">{space.emoji} </span>
                  )}
                  {space.name}
                </p>
                <div className="cm-settings-levels">
                  <LevelSelect
                    label="In the app"
                    space={space.name}
                    value={space.app}
                    disabled={off}
                    onChange={(app) =>
                      save.mutate({ spaces: [{ id: space.id, app }] })
                    }
                  />
                  <LevelSelect
                    label="By email"
                    space={space.name}
                    value={space.email}
                    disabled={off}
                    onChange={(value) =>
                      save.mutate({ spaces: [{ id: space.id, email: value }] })
                    }
                  />
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
      <p className="cm-small cm-muted" role="status" aria-live="polite">
        {save.isSuccess ? "Saved." : ""}
      </p>
      {save.isError && (
        <p role="alert" className="cm-problem">
          {problemOf(save.error)}
        </p>
      )}
    </div>
  );
}

/** The settings with a change applied, shown before the server answers. */
function applied(
  before: CommunityPreferences,
  input: CommunityPreferencesInput,
): CommunityPreferences {
  const changes = new Map((input.spaces ?? []).map((each) => [each.id, each]));
  return {
    ...before,
    email: { ...before.email, ...input.email },
    spaces: before.spaces.map((space) => {
      const change = changes.get(space.id);
      return change
        ? {
            ...space,
            app: change.app ?? space.app,
            email: change.email ?? space.email,
          }
        : space;
    }),
  };
}
