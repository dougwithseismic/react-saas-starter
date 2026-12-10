/*
 * Where the after-event email's "How was it?" lands (PRD 147, part C2):
 * /feedback/<token>?score=4. The score in the link is shown chosen, and
 * kept only on a click (that score again, another, or "Send my score"
 * under the box for anything to add): mail scanners open every link in an
 * email, and a score kept as the page opened would be the last one they
 * opened. The token is signed for that event and address, so there's no
 * sign-in, and a second visit shows what they said. One calm card in the
 * site's look, never indexed.
 */
import {
  type EventFeedbackInput,
  eventFeedbackScoreLabels,
  eventFeedbackScores,
  eventMessageLimits,
} from "@repo/contracts";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useParams, useRouterState } from "@tanstack/react-router";
import { Check, MessageCircleHeart } from "lucide-react";
import { useId, useState } from "react";
import { queryClient } from "../../../lib/query-client";
import { problem } from "../../audience/api";
import { Spinner } from "../../audience/fields";
import {
  Broken,
  Mark,
  Shell,
  Text,
  Title,
  Working,
} from "../../audience/landing-kit";
import "../../audience/contact-form.css";
import { answerFeedback, feedbackLinkOptions } from "./queries";

/** The score a link carries, if it's one of the five. */
function linkedScore(search: string) {
  const score = Number(new URLSearchParams(search).get("score"));
  return (eventFeedbackScores as readonly number[]).includes(score)
    ? score
    : null;
}

export default function EventFeedbackPage() {
  const { token = "" } = useParams({ strict: false }) as { token?: string };
  const search = useRouterState({
    select: (state) => state.location.searchStr,
  });
  const fromLink = linkedScore(search);
  const options = feedbackLinkOptions(token);
  const link = useQuery({ ...options, enabled: Boolean(token) });
  const answer = useMutation({
    mutationFn: (input: EventFeedbackInput) => answerFeedback(token, input),
    onSuccess: (next) => queryClient.setQueryData(options.queryKey, next),
  });

  if (!token || link.isError)
    return (
      <Shell>
        <Broken error={link.error} what="answer" />
      </Shell>
    );
  if (!link.data)
    return (
      <Shell>
        <Working>Opening your answer…</Working>
      </Shell>
    );
  const { event, score, comment } = link.data;
  // What's shown chosen: what they said, or the link's score until then.
  const chosen = score ?? fromLink;
  return (
    <Shell live={false}>
      <Mark icon={<MessageCircleHeart size={18} />} fill="var(--rose)" />
      <Title>How was {event.title}?</Title>
      <Text>{event.when}</Text>
      <fieldset className="grid w-full gap-3">
        <legend className="t-h6 mb-3" style={{ color: "var(--neutral)" }}>
          Your score
        </legend>
        <div className="flex flex-wrap gap-2">
          {eventFeedbackScores.map((each) => (
            <button
              key={each}
              type="button"
              aria-pressed={chosen === each}
              disabled={answer.isPending}
              onClick={() => answer.mutate({ score: each })}
              className="site-btn min-w-[88px]"
              data-variant={chosen === each ? "dark" : "outline-dark"}
            >
              {each} · {eventFeedbackScoreLabels[each]}
            </button>
          ))}
        </div>
      </fieldset>
      {answer.isError && (
        <p role="alert" className="t-sm" style={{ color: "#b42318" }}>
          {problem(answer.error)}
        </p>
      )}
      {chosen !== null && (
        <>
          <p
            role="status"
            className="t-sm inline-flex items-center gap-2"
            style={{ color: "var(--dark-text)" }}
          >
            {score !== null ? (
              <>
                <Check size={16} strokeWidth={2.5} aria-hidden="true" />
                Thanks, we've kept your score. You can change it here.
              </>
            ) : (
              "Tap your score to send it, or add a word first."
            )}
          </p>
          <Comment
            key={comment}
            saved={comment}
            unsent={score === null}
            pending={answer.isPending}
            onSend={(text) => answer.mutate({ score: chosen, comment: text })}
          />
        </>
      )}
      {event.href && (
        <a
          href={event.href}
          className="t-h6 underline decoration-1 underline-offset-4 transition-colors hover:text-(--primary)"
          style={{ color: "var(--neutral)" }}
        >
          See the event's page
        </a>
      )}
    </Shell>
  );
}

/**
 * Anything to add: sent with the score, kept until they change it. Before
 * the score is kept, its button sends the score with or without words.
 */
function Comment({
  saved,
  unsent,
  pending,
  onSend,
}: {
  saved: string;
  unsent: boolean;
  pending: boolean;
  onSend: (comment: string) => void;
}) {
  const id = useId();
  const [text, setText] = useState(saved);
  const changed = text.trim() !== saved;
  const ready = unsent || changed;
  return (
    <form
      className="aud-form w-full"
      onSubmit={(submit) => {
        submit.preventDefault();
        if (ready) onSend(text.trim());
      }}
    >
      <label htmlFor={id} className="aud-form-item">
        <span className="aud-form-label t-h6">Anything to add?</span>
        <textarea
          id={id}
          value={text}
          readOnly={pending}
          maxLength={eventMessageLimits.comment}
          placeholder="What worked, what didn't, what you'd like next time"
          className="aud-form-field aud-form-area"
          onChange={(change) => setText(change.target.value)}
        />
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={pending || !ready}
          aria-busy={pending || undefined}
          className="site-btn"
          data-variant="accent"
        >
          {pending ? (
            <>
              <Spinner />
              <span>Sending…</span>
            </>
          ) : unsent ? (
            "Send my score"
          ) : saved ? (
            "Update what you said"
          ) : (
            "Send"
          )}
        </button>
        {saved && !changed && !unsent && (
          <span className="t-sm" style={{ color: "var(--dark-text)" }}>
            Sent. Thank you.
          </span>
        )}
      </div>
    </form>
  );
}
