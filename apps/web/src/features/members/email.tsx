/*
 * The member's newsletter on their home (PRD 101, part A), by their
 * account's address: every issue or only some topics, and unsubscribe from
 * everything. Only a verified address reads or changes it. Subscribing
 * sends a confirmation email first, like any signup form, with the
 * newsletter's consent line stored as proof. Once the member can read a
 * community space, the community's digest is chosen here too (PRD 102,
 * part A2), with a link to the rest of its notification settings; and
 * emails about comments on lessons and posts (PRD 101, part B).
 */
import {
  type CommunityDigest,
  communityDigestChoices,
  communityDigestLabels,
  communityHref,
  type MemberEmail,
  memberEmailSchema,
  type SubscriberStatus,
} from "@repo/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Mail, MessageSquareText, MessagesSquare } from "lucide-react";
import { type FormEvent, useId, useRef, useState } from "react";
import { post } from "../../lib/api";
import { ApiError } from "../../lib/auth-client";
import { useHydrated } from "../../lib/ssr";
import { authMethodsOptions } from "../auth/queries";
import { commentEmailOptions, saveCommentEmails } from "../comments/queries";
import { preferencesOptions, savePreferences } from "../community/queries";
import { newsletterConsent } from "../newsletter/blocks/shared";
import { SiteLink } from "../site/kit/editable";
import { defineBlock } from "../site/kit/ui";
import { setMemberEmail } from "./queries";
import { MembersSection, useMembersHome } from "./shared";

const base = "/api/members/home/email";

const problem = (error: unknown) =>
  error instanceof Error ? error.message : "That didn't save. Try again.";

function Topics({ email, sample }: { email: MemberEmail; sample: boolean }) {
  const id = useId();
  const { available } = email;
  const [mode, setMode] = useState<"all" | "some">(
    !email.topics?.length || available.length === 0 ? "all" : "some",
  );
  const [chosen, setChosen] = useState<string[]>(email.topics ?? []);
  const [missing, setMissing] = useState(false);
  const save = useMutation({
    mutationFn: (topics: string[] | null) =>
      post(base, memberEmailSchema, { topics }, "PUT"),
    onSuccess: setMemberEmail,
  });
  const leave = useMutation({
    mutationFn: () => post(`${base}/unsubscribe`, memberEmailSchema),
    onSuccess: setMemberEmail,
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (sample) return;
    if (mode === "some" && chosen.length === 0) {
      setMissing(true);
      return;
    }
    save.mutate(mode === "all" ? null : chosen);
  };
  const error = save.error ?? leave.error;
  return (
    <form className="mh-topics" onSubmit={submit} noValidate>
      {available.length > 0 && (
        <fieldset className="mh-fieldset">
          <legend className="t-sm co-muted">What you get</legend>
          <label className="mh-choice">
            <input
              type="radio"
              name={`${id}-mode`}
              checked={mode === "all"}
              onChange={() => {
                setMode("all");
                setMissing(false);
                save.reset();
              }}
            />
            Every issue
          </label>
          <label className="mh-choice">
            <input
              type="radio"
              name={`${id}-mode`}
              checked={mode === "some"}
              onChange={() => {
                setMode("some");
                save.reset();
              }}
            />
            Only some topics
          </label>
          {mode === "some" && (
            <div className="mh-topic-list">
              {available.map((topic) => (
                <label key={topic.id} className="mh-choice">
                  <input
                    type="checkbox"
                    checked={chosen.includes(topic.id)}
                    onChange={(event) => {
                      setMissing(false);
                      save.reset();
                      const on = event.target.checked;
                      setChosen((current) =>
                        on
                          ? [...current.filter((x) => x !== topic.id), topic.id]
                          : current.filter((x) => x !== topic.id),
                      );
                    }}
                  />
                  {topic.name}
                </label>
              ))}
            </div>
          )}
        </fieldset>
      )}
      {missing && (
        <p className="mh-alert" role="alert">
          Tick at least one topic, or choose every issue.
        </p>
      )}
      {error && (
        <p className="mh-alert" role="alert">
          {problem(error)}
        </p>
      )}
      <div className="mh-actions">
        {available.length > 0 && (
          <button
            type="submit"
            className="site-btn mh-btn"
            data-variant="dark"
            disabled={save.isPending}
          >
            {save.isPending ? "Saving…" : "Save"}
          </button>
        )}
        <button
          type="button"
          className="mh-text-btn"
          disabled={leave.isPending}
          onClick={() => {
            if (!sample) leave.mutate();
          }}
        >
          Unsubscribe from everything
        </button>
        <span role="status" className="t-sm mh-saved">
          {save.isSuccess && (
            <>
              <Check size={16} aria-hidden="true" /> Saved
            </>
          )}
        </span>
      </div>
    </form>
  );
}

function Subscribe({
  status,
  sample,
}: {
  status: SubscriberStatus | null;
  sample: boolean;
}) {
  // The signup forms' bot check: how long the button was on screen.
  const shownAt = useRef(Date.now());
  const join = useMutation({
    mutationFn: async () => {
      // An unsubscribed address that once agreed comes back as it left.
      if (status === "unsubscribed")
        try {
          return await post(`${base}/resubscribe`, memberEmailSchema);
        } catch (error) {
          if (!(error instanceof ApiError && error.status === 409)) throw error;
        }
      return post(`${base}/subscribe`, memberEmailSchema, {
        consent: newsletterConsent,
        elapsedMs: Date.now() - shownAt.current,
      });
    },
    onSuccess: setMemberEmail,
  });
  if (join.isSuccess && join.data.status !== "confirmed")
    return (
      <p className="t-body" role="status">
        Check your inbox: we sent a link to confirm.
      </p>
    );
  return (
    <div className="mh-subscribe">
      <p className="t-sm co-muted">{newsletterConsent}</p>
      {join.error && (
        <p className="mh-alert" role="alert">
          {problem(join.error)}
        </p>
      )}
      <div className="mh-actions">
        <button
          type="button"
          className="site-btn mh-btn"
          disabled={join.isPending}
          onClick={() => {
            if (!sample) join.mutate();
          }}
        >
          {status === "unsubscribed" ? "Subscribe again" : "Subscribe"}
        </button>
      </div>
    </div>
  );
}

/**
 * The community's digest, for a member who can read one of its spaces:
 * each day, each week or never. Asked in the browser, like the community.
 */
function CommunityDigestCard() {
  const id = useId();
  const client = useQueryClient();
  const hydrated = useHydrated();
  const preferences = useQuery({ ...preferencesOptions, enabled: hydrated });
  const save = useMutation({
    mutationFn: (digest: CommunityDigest) =>
      savePreferences({ email: { digest } }),
    onSuccess: (saved) =>
      client.setQueryData(preferencesOptions.queryKey, saved),
  });
  // Only for a member who can read one of its spaces.
  if (!preferences.data?.spaces.length) return null;
  const chosen = save.isPending
    ? save.variables
    : preferences.data.email.digest;
  const { readOnly, path } = preferences.data;
  return (
    <div className="mh-card">
      <div className="mh-membership-head">
        <span className="mh-row-icon" aria-hidden="true">
          <MessagesSquare size={20} />
        </span>
        <div className="mh-row-main">
          <p className="mh-row-title">The community digest</p>
          <p className="t-sm co-muted">
            The most active posts from your spaces, skipped when you've been
            there since the last one.
          </p>
        </div>
      </div>
      <div className="mh-topics">
        <fieldset className="mh-fieldset">
          <legend className="t-sm co-muted">How often</legend>
          {communityDigestChoices.map((choice) => (
            <label key={choice} className="mh-choice">
              <input
                type="radio"
                name={`${id}-digest`}
                checked={chosen === choice}
                disabled={readOnly || save.isPending}
                onChange={() => save.mutate(choice)}
              />
              {communityDigestLabels[choice]}
            </label>
          ))}
        </fieldset>
        {save.isError && (
          <p className="mh-alert" role="alert">
            {problem(save.error)}
          </p>
        )}
        <div className="mh-actions">
          <SiteLink href={communityHref.settings(path)} className="mh-text-btn">
            Mentions, replies and each space
          </SiteLink>
          <span role="status" className="t-sm mh-saved">
            {save.isSuccess && (
              <>
                <Check size={16} aria-hidden="true" /> Saved
              </>
            )}
          </span>
        </div>
      </div>
    </div>
  );
}

/**
 * Emails about comments on lessons and posts (PRD 101, part B): replies to
 * the member's comments (the community's reply setting, shared), and, for
 * a teacher or an author, comments on what they teach or wrote.
 */
function CommentEmailsCard() {
  const client = useQueryClient();
  const hydrated = useHydrated();
  const settings = useQuery({ ...commentEmailOptions, enabled: hydrated });
  const save = useMutation({
    mutationFn: saveCommentEmails,
    onSuccess: (saved) => {
      client.setQueryData(commentEmailOptions.queryKey, saved);
      // Reply emails are one setting with the community's Notifications.
      void client.invalidateQueries({ queryKey: preferencesOptions.queryKey });
    },
  });
  if (!settings.data) return null;
  const shown = { ...settings.data, ...(save.isPending ? save.variables : {}) };
  const locked = shown.readOnly || save.isPending;
  return (
    <div className="mh-card">
      <div className="mh-membership-head">
        <span className="mh-row-icon" aria-hidden="true">
          <MessageSquareText size={20} />
        </span>
        <div className="mh-row-main">
          <p className="mh-row-title">Comments</p>
          <p className="t-sm co-muted">
            {shown.sending
              ? "One email for each, sent to your account's address."
              : "This site doesn't send email yet, so these wait until it does."}
          </p>
        </div>
      </div>
      <div className="mh-topics">
        <label className="mh-choice">
          <input
            type="checkbox"
            checked={shown.replyEmails}
            disabled={locked}
            onChange={(event) =>
              save.mutate({ replyEmails: event.target.checked })
            }
          />
          When someone replies to my comment
        </label>
        {shown.writes && (
          <label className="mh-choice">
            <input
              type="checkbox"
              checked={shown.commentEmails}
              disabled={locked}
              onChange={(event) =>
                save.mutate({ commentEmails: event.target.checked })
              }
            />
            When someone comments on a lesson I teach or a post I wrote
          </label>
        )}
        {save.isError && (
          <p className="mh-alert" role="alert">
            {problem(save.error)}
          </p>
        )}
        <span role="status" className="t-sm mh-saved">
          {save.isSuccess && (
            <>
              <Check size={16} aria-hidden="true" /> Saved
            </>
          )}
        </span>
      </div>
    </div>
  );
}

function MembersEmailView(_: { heading?: string }) {
  const { home, editing } = useMembersHome();
  // Whether the verification email can go; until the answer is in, say it did.
  const methods = useQuery(authMethodsOptions);
  if (!home) return null;
  const { email } = home;
  const canVerify = methods.data?.emailVerification ?? true;
  return (
    <MembersSection label="heading">
      <div className="mh-card">
        <div className="mh-membership-head">
          <span className="mh-row-icon" aria-hidden="true">
            <Mail size={20} />
          </span>
          <div className="mh-row-main">
            <p className="mh-row-title">The newsletter</p>
            <p className="t-sm co-muted mh-email">
              {!email.verified
                ? `${email.address} isn't verified yet`
                : email.status === "confirmed"
                  ? `Sent to ${email.address}`
                  : email.status === "pending"
                    ? `Waiting for ${email.address} to confirm`
                    : email.status === "unsubscribed"
                      ? `${email.address} is unsubscribed`
                      : `Not sent to ${email.address} yet`}
            </p>
          </div>
        </div>
        {!email.verified ? (
          <p className="t-body">
            {canVerify
              ? "Verify your email address to manage the newsletter here. The link is in the email we sent when you signed up."
              : "Verify your email address to manage the newsletter here. This site isn't sending email yet, so the link will come once it is."}
          </p>
        ) : email.status === "confirmed" ? (
          <Topics email={email} sample={editing} />
        ) : email.status === "pending" ? (
          <p className="t-body">
            Open the email we sent to {email.address} and confirm to start
            getting it.
          </p>
        ) : (
          <Subscribe status={email.status} sample={editing} />
        )}
      </div>
      {!editing && <CommunityDigestCard />}
      {!editing && <CommentEmailsCard />}
    </MembersSection>
  );
}

export const MembersEmail = defineBlock(MembersEmailView, {
  label: "Your email",
  fields: [{ type: "text", key: "heading", label: "Heading" }],
});
