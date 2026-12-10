/* What the booking pages share (PRD 153, part A). */
import { ApiError } from "../../lib/auth-client";

/** What a failed booking, move or cancel says: the server's words, or try again. */
export const failureWords = (failure: unknown) =>
  failure instanceof ApiError &&
  (failure.status < 500 || failure.status === 503)
    ? failure.message
    : "That didn't go through. Try again in a moment.";

/** The token at the end of a booking's address ("/bookings/<token>"). */
export const tokenOf = (href: string) =>
  decodeURIComponent(href.split("/").pop() ?? "");
