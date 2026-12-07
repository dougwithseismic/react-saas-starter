/*
 * Reviews on members' home (PRD 129): what the member is asked to review
 * (a product some days after they bought it, a course they finished, the
 * community once they've been in it long enough), each asked once and gone
 * after "Not now"; and the reviews they wrote, with what a moderator did.
 * The section shows only when there's something in it.
 */
import type { MyReview, ReviewAsk } from "@repo/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { formatDay } from "../answers/format";
import { MembersSection } from "../members/shared";
import { SiteLink, useEditing } from "../site/kit/editable";
import { defineBlock } from "../site/kit/ui";
import { OwnReviewNote, Verified } from "./block";
import {
  dismissAsk,
  myReviewsOptions,
  reviewsChanged,
  saveReviewEmails,
} from "./queries";
import { ReviewForm } from "./review-form";
import { sampleMyReviews } from "./sample";
import { Stars } from "./stars";
import "./reviews.css";

const askLine: Record<ReviewAsk["target"]["kind"], (title: string) => string> =
  {
    product: (title) => `How is ${title}?`,
    course: (title) => `You finished ${title}. How was it?`,
    community: () => "How do you find the community?",
  };

export function AskCard({
  ask,
  sample = false,
  open: startOpen = false,
}: {
  ask: ReviewAsk;
  sample?: boolean;
  /** Its form is open from the start (an email's link). */
  open?: boolean;
}) {
  const client = useQueryClient();
  const [open, setOpen] = useState(startOpen);
  const dismiss = useMutation({
    mutationFn: () => dismissAsk(ask.target.kind, ask.target.id),
    onSuccess: () => reviewsChanged(client),
  });
  return (
    <li className="rv-ask">
      <div className="rv-ask-head">
        <span className="rv-ask-title">
          {askLine[ask.target.kind](ask.target.title)}
        </span>
        <Verified reason={ask.verified.reason} />
      </div>
      {open ? (
        <ReviewForm
          target={ask.target}
          reason={ask.verified.reason}
          sample={sample}
          onCancel={() => setOpen(false)}
        />
      ) : (
        <div className="rv-actions">
          <button
            type="button"
            className="site-btn mh-btn-sm"
            data-variant="accent"
            onClick={() => setOpen(true)}
          >
            Write a review
          </button>
          <button
            type="button"
            className="rv-text-btn"
            disabled={dismiss.isPending}
            onClick={() => !sample && dismiss.mutate()}
          >
            Not now
          </button>
          {dismiss.isError && (
            <span className="rv-error" role="alert">
              That didn't save. Try again.
            </span>
          )}
        </div>
      )}
    </li>
  );
}

export function OwnReview({
  review,
  onSite = false,
}: {
  review: MyReview;
  /** Inside a site page, whose links the editor knows; else a plain link. */
  onSite?: boolean;
}) {
  const { target } = review;
  return (
    <li>
      <article className="rv-review">
        <p className="rv-mine-title">
          {!target.path ? (
            target.title
          ) : onSite ? (
            <SiteLink href={target.path}>{target.title}</SiteLink>
          ) : (
            <a href={target.path}>{target.title}</a>
          )}
        </p>
        <div className="rv-review-head">
          <Stars value={review.rating} />
          <Verified reason={review.verified.reason} />
          <time className="t-sm rv-muted" dateTime={review.createdAt}>
            {formatDay(review.createdAt)}
          </time>
        </div>
        <p className="rv-body t-body">{review.body}</p>
        <OwnReviewNote review={review} />
      </article>
    </li>
  );
}

export function ReviewEmails({ on, sample }: { on: boolean; sample: boolean }) {
  const client = useQueryClient();
  // Its own copy, so the box answers the click at once; a save that fails
  // puts it back.
  const [checked, setChecked] = useState(on);
  useEffect(() => setChecked(on), [on]);
  const save = useMutation({
    mutationFn: (emails: boolean) => saveReviewEmails(emails),
    onSuccess: () => reviewsChanged(client),
    onError: () => setChecked(on),
  });
  return (
    <>
      <label className="rv-choice">
        <input
          type="checkbox"
          checked={checked}
          onChange={(event) => {
            if (sample || save.isPending) return;
            setChecked(event.target.checked);
            save.mutate(event.target.checked);
          }}
        />
        <span>Email me when there's something to review</span>
      </label>
      {save.isError && (
        <p className="rv-error" role="alert">
          That didn't save. Try again.
        </p>
      )}
    </>
  );
}

function MembersReviewsView(_: { heading?: string }) {
  const editing = useEditing();
  const query = useQuery({ ...myReviewsOptions, enabled: !editing });
  const mine = editing ? sampleMyReviews : query.data;
  if (!mine || (!mine.asks.length && !mine.reviews.length)) return null;
  return (
    <MembersSection label="heading">
      {mine.asks.length > 0 && (
        <ul className="rv-asks" aria-label="Waiting for your review">
          {mine.asks.map((ask) => (
            <AskCard
              key={`${ask.target.kind}:${ask.target.id}`}
              ask={ask}
              sample={editing}
            />
          ))}
        </ul>
      )}
      {mine.reviews.length > 0 && (
        <ul
          className="rv-list"
          data-layout="list"
          aria-label="Reviews you wrote"
        >
          {mine.reviews.map((review) => (
            <OwnReview key={review.id} review={review} onSite />
          ))}
        </ul>
      )}
      <ReviewEmails on={mine.emails} sample={editing} />
    </MembersSection>
  );
}

export const MembersReviews = defineBlock(MembersReviewsView, {
  label: "Your reviews",
  fields: [{ type: "text", key: "heading", label: "Heading" }],
});
