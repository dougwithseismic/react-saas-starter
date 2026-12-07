/*
 * What the Reviews blocks draw in the editor (PRD 129): sample reviews, so
 * there are real words to design with. Visitors never see them, and
 * nothing here is written to the site: a page shows only reviews from
 * verified buyers, students and members.
 */
import {
  type MyReviews,
  type PublicReview,
  reviewSummaryOf,
  verifiedReason,
} from "@repo/contracts";

const review = (
  id: string,
  rating: number,
  author: string,
  body: string,
  verified: PublicReview["verified"],
  day: number,
): PublicReview => ({
  id,
  rating,
  author,
  body,
  verified,
  createdAt: `2026-11-${String(day).padStart(2, "0")}T09:00:00.000Z`,
});
const bought = {
  by: "purchase" as const,
  days: null,
  reason: verifiedReason({ by: "purchase" }),
};
const finished = {
  by: "completion" as const,
  days: null,
  reason: verifiedReason({ by: "completion" }),
};
const member = {
  by: "membership" as const,
  days: 95,
  reason: verifiedReason({ by: "membership", days: 95 }),
};

export const sampleReviews: PublicReview[] = [
  review(
    "sample-review-1",
    5,
    "Sam R.",
    "Exactly what it says. I had it set up in an afternoon, and the notes at the end saved me a week.",
    bought,
    28,
  ),
  review(
    "sample-review-2",
    4,
    "Priya N.",
    "Clear and short. I'd have liked one more worked example in the last module.",
    finished,
    24,
  ),
  review(
    "sample-review-3",
    5,
    "Jo M.",
    "Kind people and quick answers. I ask something most weeks and always hear back.",
    member,
    19,
  ),
  review(
    "sample-review-4",
    4,
    "Alex T.",
    "Good value. Delivery took a few days longer than I expected.",
    bought,
    12,
  ),
  review(
    "sample-review-5",
    5,
    "Dana K.",
    "The best money I spent this year.",
    bought,
    6,
  ),
  review(
    "sample-review-6",
    3,
    "Chris L.",
    "Solid, though the first lessons cover ground I already knew.",
    finished,
    2,
  ),
];

export const sampleSummary = reviewSummaryOf(
  sampleReviews.map(({ rating }) => ({
    rating,
    hidden: false,
    verified: true,
  })),
);

/** Members' home in the editor: one thing to review, one already written. */
export const sampleMyReviews: MyReviews = {
  asks: [
    {
      target: {
        kind: "course",
        id: "sample-course",
        title: "Pricing basics",
        path: null,
      },
      verified: finished,
    },
  ],
  reviews: [
    {
      ...(sampleReviews[0] as PublicReview),
      target: {
        kind: "product",
        id: "sample-product",
        title: "The field notebook",
        path: null,
      },
      hidden: null,
      counts: true,
    },
  ],
  emails: true,
};
