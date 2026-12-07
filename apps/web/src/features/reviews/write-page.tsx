/*
 * /account/reviews (PRD 129): where a review request's email lands, signed
 * in. With `?of=product:<id>` (or `course:<id>`, `community`) it opens
 * that thing's form, if this person may review it; below, everything else
 * they're asked about and the reviews they've written, with what a
 * moderator did. It works whatever the site's own pages look like.
 */
import "../site/kit/site.css";
import "../audience/audience.css";
import "./reviews.css";
import { type ReviewKind, reviewsBlockTarget } from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { Link, useRouterState } from "@tanstack/react-router";
import { BadgeCheck, MessageSquareText } from "lucide-react";
import { useState } from "react";
import { problem } from "../audience/api";
import { Mark, Shell, Text, Title, Working } from "../audience/landing-kit";
import { OwnReviewNote } from "./block";
import { AskCard, OwnReview, ReviewEmails } from "./members";
import { myReviewsOptions, reviewStandingOptions } from "./queries";
import { ReviewForm } from "./review-form";

function Asked({ of }: { of: { kind: ReviewKind; id: string } }) {
  const standing = useQuery(reviewStandingOptions(of.kind, of.id));
  const list = useQuery(myReviewsOptions);
  const [posted, setPosted] = useState(false);
  const ask = list.data?.asks.find(
    (each) => each.target.kind === of.kind && each.target.id === of.id,
  );
  if (posted)
    return (
      <p className="rv-quiet" role="status">
        Thanks. Your review is up.
      </p>
    );
  if (standing.isError)
    return (
      <p className="rv-quiet" role="alert">
        {problem(standing.error)}
      </p>
    );
  if (!standing.data) return <Working>Checking…</Working>;
  if (standing.data.review)
    return (
      <>
        <p className="rv-quiet" role="status">
          You've already reviewed this. It's below.
        </p>
        <OwnReviewNote review={standing.data.review} />
      </>
    );
  if (!standing.data.can)
    return (
      <p className="rv-quiet" role="status">
        {standing.data.message}
      </p>
    );
  return (
    <ReviewForm
      target={standing.data.target}
      reason={ask?.verified.reason}
      onDone={() => setPosted(true)}
    />
  );
}

export default function ReviewsPage() {
  // Read as typed: a parsed search could turn an id of digits into a number.
  const search = useRouterState({
    select: (state) => state.location.searchStr,
  });
  const of = reviewsBlockTarget(new URLSearchParams(search).get("of") ?? "");
  const mine = useQuery(myReviewsOptions);
  const asks = (mine.data?.asks ?? []).filter(
    (ask) => !(of && ask.target.kind === of.kind && ask.target.id === of.id),
  );
  const reviews = mine.data?.reviews ?? [];
  return (
    <Shell live={false}>
      <Mark icon={<MessageSquareText size={18} />} fill="var(--mint)" />
      <Title>Your reviews</Title>
      <Text>
        A rating and a few words help the next person decide. Each review is
        marked <BadgeCheck size={14} className="inline" aria-hidden="true" />{" "}
        verified, with why: you bought it, finished it or have been a member.
      </Text>
      {of && <Asked of={of} />}
      {mine.isError ? (
        <p className="rv-quiet" role="alert">
          {problem(mine.error)}
        </p>
      ) : !mine.data ? (
        mine.data === null ? (
          <Text>
            <Link to="/sign-in" className="underline underline-offset-4">
              Sign in
            </Link>{" "}
            to see what you can review.
          </Text>
        ) : (
          <Working>Loading…</Working>
        )
      ) : (
        <>
          {asks.length > 0 && (
            <section className="grid w-full gap-3">
              <h2 className="t-h6">
                {of
                  ? "Also waiting for your review"
                  : "Waiting for your review"}
              </h2>
              <ul className="rv-asks">
                {asks.map((ask) => (
                  <AskCard
                    key={`${ask.target.kind}:${ask.target.id}`}
                    ask={ask}
                  />
                ))}
              </ul>
            </section>
          )}
          {reviews.length > 0 && (
            <section className="grid w-full gap-3">
              <h2 className="t-h6">Reviews you wrote</h2>
              <ul className="rv-list" data-layout="list">
                {reviews.map((review) => (
                  <OwnReview key={review.id} review={review} />
                ))}
              </ul>
            </section>
          )}
          {!of && !asks.length && !reviews.length && (
            <p className="rv-quiet">
              Nothing to review yet. When you've bought something, finished a
              course or been in the community a while, it shows here.
            </p>
          )}
          <ReviewEmails on={mine.data.emails} sample={false} />
        </>
      )}
    </Shell>
  );
}
