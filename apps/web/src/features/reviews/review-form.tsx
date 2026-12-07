/*
 * Writing a review (PRD 129): a rating and a few words, sent once. The
 * server decides whether this person may; the form says what it answers.
 * Used in place by the Reviews block, members' home and /account/reviews.
 */
import {
  type MyReview,
  type ReviewRating,
  type ReviewTarget,
  reviewLimits,
  tidyReviewBody,
} from "@repo/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useId, useState } from "react";
import { reviewsChanged, writeReview } from "./queries";
import { StarInput } from "./stars";

const problem = (error: unknown) =>
  error instanceof Error && error.message
    ? error.message
    : "That didn't send. Check your connection and try again.";

export function ReviewForm({
  target,
  reason,
  onDone,
  onCancel,
  cancelLabel = "Cancel",
  sample = false,
}: {
  target: Pick<ReviewTarget, "kind" | "id" | "title">;
  /** Why it will count: "Bought this". */
  reason?: string;
  onDone?: (review: MyReview) => void;
  onCancel?: () => void;
  cancelLabel?: string;
  /** In the editor: drawn, never sent. */
  sample?: boolean;
}) {
  const id = useId();
  const client = useQueryClient();
  const [rating, setRating] = useState<ReviewRating | 0>(0);
  const [body, setBody] = useState("");
  const [missing, setMissing] = useState<"rating" | "body" | null>(null);
  const send = useMutation({
    mutationFn: (input: { rating: ReviewRating; body: string }) =>
      writeReview(target.kind, target.id, input),
    onSuccess: async (review) => {
      await reviewsChanged(client);
      onDone?.(review);
    },
  });
  const words = tidyReviewBody(body);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (sample || send.isPending) return;
    if (!rating) return setMissing("rating");
    if (words.length < reviewLimits.bodyMin) return setMissing("body");
    setMissing(null);
    send.mutate({ rating, body: words });
  };
  const error =
    missing === "rating"
      ? "Pick a rating from 1 to 5 stars."
      : missing === "body"
        ? "Add a few words about it."
        : send.isError
          ? problem(send.error)
          : null;
  return (
    <form className="rv-form" onSubmit={submit} noValidate>
      <p className="t-h6 rv-form-title">Review {target.title}</p>
      <StarInput
        value={rating}
        disabled={send.isPending}
        invalid={missing === "rating"}
        describedBy={error ? `${id}-error` : undefined}
        onChange={(next) => {
          setRating(next);
          if (missing === "rating") setMissing(null);
        }}
      />
      <div className="rv-field">
        <label className="rv-label" htmlFor={`${id}-body`}>
          A few words
        </label>
        <textarea
          id={`${id}-body`}
          className="rv-input"
          value={body}
          rows={4}
          maxLength={reviewLimits.body}
          disabled={send.isPending}
          aria-invalid={missing === "body" || undefined}
          aria-describedby={`${id}-hint${error ? ` ${id}-error` : ""}`}
          placeholder="What was it like? What would you tell someone deciding?"
          onChange={(event) => {
            setBody(event.target.value);
            if (missing === "body") setMissing(null);
          }}
        />
        <span className="rv-field-foot">
          <span className="rv-hint" id={`${id}-hint`}>
            {reason
              ? `Shown with your first name and "${reason}". `
              : "Shown with your first name. "}
            It can't be changed once it's posted.
          </span>
          <span className="rv-hint" aria-hidden="true">
            {body.length}/{reviewLimits.body}
          </span>
        </span>
      </div>
      {error && (
        <p className="rv-error" role="alert" id={`${id}-error`}>
          {error}
        </p>
      )}
      <div className="rv-actions">
        <button
          type="submit"
          className="site-btn"
          data-variant="accent"
          disabled={send.isPending}
          aria-busy={send.isPending || undefined}
        >
          {send.isPending ? "Posting…" : "Post review"}
        </button>
        {onCancel && (
          <button
            type="button"
            className="rv-text-btn"
            disabled={send.isPending}
            onClick={onCancel}
          >
            {cancelLabel}
          </button>
        )}
      </div>
    </form>
  );
}
