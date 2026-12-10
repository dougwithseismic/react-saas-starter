/*
 * The Reviews block (PRD 129): a product's, a course's or the community's
 * rating and newest reviews, on any page. Each review says why it's
 * verified. With no reviews the block draws nothing for visitors (no empty
 * shell); someone who can write one sees the invitation. The list comes
 * with the page's server render; who's looking is read in the browser.
 */
import { useNode } from "@craftjs/core";
import {
  type MyReview,
  type PublicReview,
  type ReviewKind,
  type ReviewSummary,
  type ReviewsBlockProps,
  type ReviewsLayout,
  ratingText,
  reviewCountText,
  reviewRatings,
  reviewsBlockDefaults,
  reviewsBlockLimit,
  reviewsLayouts,
} from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { BadgeCheck } from "lucide-react";
import { type ReactNode, useState } from "react";
import { useHydrated } from "../../lib/ssr";
import { formatDay } from "../answers/format";
import { sessionOptions } from "../auth/queries";
import { cx, Section, WRAP } from "../site/blocks/pages/shared";
import { EText, useEditing, useSite } from "../site/kit/editable";
import { Block, defineBlock } from "../site/kit/ui";
import {
  reviewListOptions,
  reviewStandingOptions,
  reviewsTargetOn,
} from "./queries";
import { ReviewForm } from "./review-form";
import { sampleReviews, sampleSummary } from "./sample";
import { Stars } from "./stars";
import "./reviews.css";

/** In the page's column between sections, or as itself inside a layout. */
function Placed({ children }: { children: ReactNode }) {
  // A field, not a bare boolean: useNode spreads what this returns.
  const { top } = useNode((node) => ({ top: node.data.parent === "ROOT" }));
  if (!top)
    return (
      <Block as="div" className="rv-block">
        {children}
      </Block>
    );
  return (
    <Section className="rv-section" id="reviews">
      <div className={cx(WRAP, "rv-pad")}>{children}</div>
    </Section>
  );
}

export function Verified({ reason }: { reason: string }) {
  return (
    <span className="rv-verified">
      <BadgeCheck size={14} aria-hidden="true" />
      <span>
        <span className="rv-sr">Verified: </span>
        {reason}
      </span>
    </span>
  );
}

export function ReviewCard({ review }: { review: PublicReview }) {
  return (
    <article className="rv-review">
      <div className="rv-review-head">
        <Stars value={review.rating} />
        <Verified reason={review.verified.reason} />
      </div>
      <p className="rv-body t-body">{review.body}</p>
      <p className="rv-by">
        <span className="rv-author">{review.author}</span>
        <time className="rv-muted" dateTime={review.createdAt}>
          {formatDay(review.createdAt)}
        </time>
      </p>
    </article>
  );
}

function Summary({ summary }: { summary: ReviewSummary }) {
  if (summary.average === null) return null;
  return (
    <div className="rv-summary">
      <p className="rv-average">
        <span className="t-h2 rv-average-number">
          {ratingText(summary.average)}
        </span>
        <span className="grid gap-1">
          <Stars value={summary.average} size={20} />
          <span className="t-sm rv-muted">
            {reviewCountText(summary.count)}
          </span>
        </span>
      </p>
      <ul className="rv-bars" aria-label="Reviews by rating">
        {[...reviewRatings].reverse().map((rating) => {
          const count = summary.stars[rating - 1] ?? 0;
          return (
            <li key={rating}>
              <span>
                {rating} {rating === 1 ? "star" : "stars"}
              </span>
              <span className="rv-bar" aria-hidden="true">
                <span
                  style={{
                    width: `${summary.count ? (count / summary.count) * 100 : 0}%`,
                  }}
                />
              </span>
              <span>{count}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** The average and the reviews, as a list or cards (the Reviews blocks'). */
export function ReviewsList({
  summary,
  reviews,
  layout,
  showSummary,
}: {
  summary: ReviewSummary;
  reviews: PublicReview[];
  layout: ReviewsLayout;
  showSummary: boolean;
}) {
  return (
    <div className="rv-layout" data-summary={showSummary || undefined}>
      {showSummary && <Summary summary={summary} />}
      <ul className="rv-list" data-layout={layout}>
        {reviews.map((review) => (
          <li key={review.id}>
            <ReviewCard review={review} />
          </li>
        ))}
      </ul>
    </div>
  );
}

/** What a moderator did to their own review, or why it's off the page. */
export function OwnReviewNote({ review }: { review: MyReview }) {
  if (review.hidden)
    return (
      <p className="rv-alert" role="status">
        <strong>A moderator hid your review.</strong>
        <span>Their reason: {review.hidden.reason}</span>
        <span>It doesn't show on the site or count towards the rating.</span>
      </p>
    );
  if (!review.counts)
    return (
      <p className="rv-quiet" role="status">
        Your review no longer shows, because what verified it has ended (a
        refunded order, for example).
      </p>
    );
  return null;
}

export function Writing({
  target,
  title,
}: {
  target: { kind: ReviewKind; id: string };
  title: string;
}) {
  const hydrated = useHydrated();
  const session = useQuery({ ...sessionOptions, enabled: hydrated });
  const standing = useQuery({
    ...reviewStandingOptions(target.kind, target.id),
    enabled: hydrated && !!session.data,
  });
  const [open, setOpen] = useState(false);
  const [posted, setPosted] = useState(false);
  const mine = standing.data?.review ?? null;
  if (posted)
    return (
      <p className="rv-quiet" role="status">
        Thanks. Your review is up.
      </p>
    );
  if (mine) return <OwnReviewNote review={mine} />;
  if (!standing.data?.can) return null;
  if (open)
    return (
      <ReviewForm
        target={{ ...target, title }}
        onCancel={() => setOpen(false)}
        onDone={() => setPosted(true)}
      />
    );
  return (
    <button
      type="button"
      className="site-btn"
      data-variant="outline-dark"
      onClick={() => setOpen(true)}
    >
      Write a review
    </button>
  );
}

/** Where this visitor stands with the thing, once they're known to be signed in. */
export function useStanding(
  target: { kind: ReviewKind; id: string } | null,
  enabled: boolean,
) {
  const hydrated = useHydrated();
  const session = useQuery({
    ...sessionOptions,
    enabled: hydrated && enabled && !!target,
  });
  const standing = useQuery({
    ...reviewStandingOptions(target?.kind ?? "product", target?.id ?? ""),
    enabled: hydrated && enabled && !!target && !!session.data,
  });
  return standing.data;
}

function ReviewsView(given: Partial<ReviewsBlockProps>) {
  const props = { ...reviewsBlockDefaults, ...given };
  const editing = useEditing();
  const target = reviewsTargetOn(props.of, useSite());
  const limit = reviewsBlockLimit(props.limit);
  const layout = reviewsLayouts.includes(props.layout) ? props.layout : "list";
  const list = useQuery({
    ...reviewListOptions(target?.kind ?? "product", target?.id ?? "", limit),
    enabled: !editing && !!target,
  });
  const standing = useStanding(target, !editing && props.allowWriting);

  if (editing) {
    const reviews = sampleReviews.slice(0, limit);
    return (
      <Placed>
        <EText path="heading" as="h2" className="t-h3 rv-heading" />
        <p className="rv-note" role="note" contentEditable={false}>
          Sample reviews. Visitors see the real ones, each from a verified
          buyer, student or member, and nothing here until there's one.
        </p>
        <ReviewsList
          summary={sampleSummary}
          reviews={reviews}
          layout={layout}
          showSummary={props.showSummary}
        />
      </Placed>
    );
  }
  // Nothing to show yet, or it couldn't be read: no empty shell.
  if (!target || !list.data) return null;
  const { summary, reviews } = list.data;
  const empty = summary.count === 0;
  // With none, only someone who can write one, or whose own was hidden,
  // has anything to see here.
  if (empty && !standing?.can && !standing?.review) return null;
  return (
    <Placed>
      {props.heading.trim() && (
        <EText path="heading" as="h2" className="t-h3 rv-heading" />
      )}
      {empty ? (
        standing?.can && (
          <p className="t-body rv-muted">
            No reviews yet. Yours would be the first.
          </p>
        )
      ) : (
        <ReviewsList
          summary={summary}
          reviews={reviews}
          layout={layout}
          showSummary={props.showSummary}
        />
      )}
      {props.allowWriting && (
        <div className="rv-foot">
          <Writing target={target} title={list.data.target.title} />
        </div>
      )}
    </Placed>
  );
}

export const Reviews = defineBlock(ReviewsView, {
  label: "Reviews",
  fields: [
    { type: "reviewed", key: "of", label: "Reviews of" },
    { type: "text", key: "heading", label: "Heading" },
    {
      type: "number",
      key: "limit",
      label: "How many",
      min: 1,
      max: 50,
      integer: true,
    },
    {
      type: "choice",
      key: "layout",
      label: "Layout",
      options: [
        ["list", "List"],
        ["grid", "Cards"],
      ],
    },
    {
      type: "toggle",
      key: "showSummary",
      label: "Average and count",
      fallback: true,
    },
    {
      type: "toggle",
      key: "allowWriting",
      label: "Write a review",
      fallback: true,
    },
  ],
});
