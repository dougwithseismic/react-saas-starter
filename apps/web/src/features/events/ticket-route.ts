/*
 * A ticket's page (PRD 147, part B1), /tickets/<token>: the server sends
 * the plain shell (the link is the ticket, never indexed), so the loader
 * fetches the site's frame and the ticket for one draw.
 */
import { queryClient } from "../../lib/query-client";
import { loadCartChrome } from "../store/cart/routes";

/** The frame and the ticket; the page says so itself if the link doesn't hold. */
export async function loadTicket(token: string) {
  await Promise.all([
    loadCartChrome(),
    import("./queries").then(({ ticketOptions }) =>
      queryClient.ensureQueryData(ticketOptions(token)).catch(() => null),
    ),
  ]);
}
