/*
 * "How did we do?" in the support panel (PRD 143): under a resolved
 * conversation that isn't rated, Good, Okay or Bad and an optional
 * comment. Sent once; then it thanks them and doesn't ask again, even
 * after the conversation is reopened and resolved again. A reply email's
 * link can open it with an answer picked (rating-pick.ts). The app's
 * Support page asks the same in its own look (page.tsx).
 */
import {
  type SupportMe,
  type SupportRatingInput,
  type SupportRatingScore,
  supportRatingLabels,
  supportRatingSchema,
  supportRatingScores,
  supportTeamLimits,
} from "@repo/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useId, useState } from "react";
import { analytics } from "../../lib/analytics";
import { post, problemOf } from "../../lib/api";
import { ApiError } from "../../lib/auth-client";
import { supportConversationKey } from "./chat-queries";
import { supportMeKey } from "./queries";
import { ratingIcons as icons } from "./rating-icons";
import { takePickedRating } from "./rating-pick";
import "./rating.css";

const rateSupport = (input: SupportRatingInput) =>
  post("/api/support/rating", supportRatingSchema, input);

type Thread = NonNullable<SupportMe["thread"]>;

/**
 * The ask's state, for the panel's look and the Support page's: the answer
 * starts as the email link's (`picked`, else one the host took off the
 * address) and is recorded only when sent.
 */
export function useRatingAsk(
  thread: Thread,
  userId: string | null,
  picked?: SupportRatingScore,
) {
  const client = useQueryClient();
  const [score, setScore] = useState(
    () => picked ?? takePickedRating(thread.id),
  );
  const [comment, setComment] = useState("");
  const [sent, setSent] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const meKey = supportMeKey(userId);
  const threadKey = supportConversationKey(userId, thread.id);
  const rate = useMutation({
    mutationFn: rateSupport,
    onSuccess: (rating) => {
      setSent(true);
      analytics.track("support_rated", { score: rating.score });
      client.setQueryData<SupportMe>(meKey, (me) =>
        me?.thread?.id === thread.id
          ? { ...me, thread: { ...me.thread, rating } }
          : me,
      );
      client.setQueryData<Thread>(threadKey, (current) =>
        current ? { ...current, rating } : current,
      );
    },
    onError: (error) => {
      // Rated already (another tab) or reopened: ask the server again.
      if (error instanceof ApiError && error.status === 409) {
        void client.invalidateQueries({ queryKey: meKey });
        void client.invalidateQueries({ queryKey: threadKey });
      }
      setProblem(problemOf(error));
    },
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!score || rate.isPending) return;
    setProblem(null);
    rate.mutate({
      conversationId: thread.id,
      score,
      ...(comment.trim() ? { comment: comment.trim() } : {}),
    });
  };
  return {
    score,
    setScore,
    comment,
    setComment,
    sent,
    problem,
    pending: rate.isPending,
    submit,
  };
}

export function RatingAsk({
  thread,
  userId,
}: {
  thread: Thread;
  userId: string | null;
}) {
  const titleId = useId();
  const commentId = useId();
  const {
    score,
    setScore,
    comment,
    setComment,
    sent,
    problem,
    pending,
    submit,
  } = useRatingAsk(thread, userId);
  if (sent)
    return (
      <p className="support-told" role="status">
        Thanks for telling us.
      </p>
    );
  if (thread.rating) return null;
  return (
    <form
      className="support-ask support-rate"
      aria-labelledby={titleId}
      onSubmit={submit}
    >
      <p id={titleId} className="support-ask-title">
        How did we do?
      </p>
      <div className="support-rate-choices">
        {supportRatingScores.map((each) => {
          const Icon = icons[each];
          return (
            <button
              key={each}
              type="button"
              className="support-rate-choice"
              data-score={each}
              aria-pressed={score === each}
              onClick={() => setScore(each)}
            >
              <Icon aria-hidden="true" />
              {supportRatingLabels[each]}
            </button>
          );
        })}
      </div>
      {score && (
        <>
          <label htmlFor={commentId} className="support-label">
            Anything to add?{" "}
            <span className="support-optional">(optional)</span>
          </label>
          <textarea
            id={commentId}
            className="support-field support-rate-comment"
            rows={3}
            maxLength={supportTeamLimits.ratingComment}
            value={comment}
            onChange={(event) => setComment(event.target.value)}
          />
        </>
      )}
      {problem && (
        <p className="support-problem" role="alert">
          {problem}
        </p>
      )}
      <div className="support-ask-actions">
        <button
          type="submit"
          className="support-button"
          disabled={!score || pending}
        >
          {pending ? "Sending…" : "Send"}
        </button>
      </div>
    </form>
  );
}
