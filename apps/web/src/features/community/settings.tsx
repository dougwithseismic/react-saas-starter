/*
 * A member's notification settings (PRD 102, part A2), at the community's
 * `/settings`: the digest (each day, each week or never), mention and reply
 * emails, and for each space they can read what they hear in the app and
 * by email. Each change saves at once.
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
} from "@repo/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useId } from "react";
import { SiteLink } from "../site/kit/editable";
import { preferencesOptions, problemOf, savePreferences } from "./queries";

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
          What the community tells you, in the bell and by email. Changes save
          as you make them.
        </p>
      </header>
      {readOnly && (
        <p className="cm-note">
          This account can look at these settings but not change them.
        </p>
      )}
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
        </fieldset>
      </section>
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
        {save.isError ? "" : save.isSuccess ? "Saved." : ""}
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
