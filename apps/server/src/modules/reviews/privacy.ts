/*
 * Reviews as a read-only account reads them (PRD 129): a real reviewer is
 * named by their initials, in pages' lists and in Admin → Reviews, where
 * their address is masked too. A review pages don't show (hidden, or no
 * longer verified) reads "Hidden in the demo". The demo's own people read
 * whole.
 */
import type {
  AdminReview,
  AdminReviews,
  PageReviews,
  PublicReview,
  ReviewList,
} from "@repo/contracts";
import type { Privacy } from "../../lib/demo-privacy.js";
import type { OwnedList, OwnedPage, OwnedReview } from "./service.js";

export function reviewsView(privacy: Privacy) {
  const review = ({ userId, ...row }: OwnedReview): PublicReview =>
    !privacy.masks || privacy.shows(userId)
      ? row
      : { ...row, author: privacy.name(row.author) };
  const admin = (row: AdminReview): AdminReview => {
    if (!privacy.masks || privacy.shows(row.author.id)) return row;
    return {
      ...row,
      author: privacy.person(row.author),
      body: row.state === "visible" ? row.body : privacy.text(row.body),
      hidden: row.hidden && {
        ...row.hidden,
        reason: privacy.text(row.hidden.reason),
        by: privacy.name(row.hidden.by),
      },
    };
  };
  return {
    list: (list: OwnedList): ReviewList => ({
      ...list,
      reviews: list.reviews.map(review),
    }),
    /** What a product's or course's page carries, for its structured data. */
    page: (page: OwnedPage): PageReviews => ({
      ...page,
      reviews: page.reviews.map(review),
    }),
    admin,
    adminList: (list: AdminReviews): AdminReviews => ({
      ...list,
      reviews: list.reviews.map(admin),
    }),
  };
}
