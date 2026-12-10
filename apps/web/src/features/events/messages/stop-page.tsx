/*
 * Where a message to an event's attendees sends its "stop these" link
 * (PRD 147, part C2): /email/events?token=… It asks first, then stops that
 * event's messages to the address, with no sign-in: the token proves whose
 * it is. Tickets, reminders and the after-event email still come. One calm
 * card in the site's look, like the other email links' pages.
 */
import { useMutation } from "@tanstack/react-query";
import { Link, useRouterState } from "@tanstack/react-router";
import { Check, MailX } from "lucide-react";
import { ApiError } from "../../../lib/auth-client";
import { problem } from "../../audience/api";
import { Spinner } from "../../audience/fields";
import {
  Address,
  Broken,
  Mark,
  Shell,
  Text,
  Title,
} from "../../audience/landing-kit";
import { stopEventMessages } from "./queries";

function HomeLink() {
  return (
    <Link
      to="/"
      className="t-h6 underline decoration-1 underline-offset-4 transition-colors hover:text-(--primary)"
      style={{ color: "var(--neutral)" }}
    >
      Go to the site
    </Link>
  );
}

export default function EventMessagesStopPage() {
  // Read as typed: a parsed search could turn a token of digits into a number.
  const search = useRouterState({
    select: (state) => state.location.searchStr,
  });
  const token = new URLSearchParams(search).get("token")?.trim() ?? "";
  const stop = useMutation({ mutationFn: stopEventMessages });
  const broken =
    !token ||
    (stop.error instanceof ApiError &&
      (stop.error.status === 404 || stop.error.status === 400));
  if (broken)
    return (
      <Shell>
        <Broken error={stop.error} what="stop these messages" />
      </Shell>
    );
  if (stop.data)
    return (
      <Shell>
        <Mark icon={<Check size={18} strokeWidth={2.5} />} fill="var(--leaf)" />
        <Title>Stopped</Title>
        <Text>
          Done. <Address>{stop.data.email}</Address> won't get more messages
          about {stop.data.event}. Your tickets and reminders still come.
        </Text>
        <HomeLink />
      </Shell>
    );
  return (
    <Shell>
      <Mark icon={<MailX size={18} />} fill="var(--rose)" />
      <Title>Stop messages about this event?</Title>
      <Text>
        You'll stop getting messages the organiser sends to this event's
        attendees, like the one this link came in. Your tickets, reminders and
        the email after it ends still come.
      </Text>
      {stop.isError && (
        <p role="alert" className="t-sm" style={{ color: "#b42318" }}>
          {problem(stop.error)}
        </p>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => stop.mutate(token)}
          disabled={stop.isPending}
          aria-busy={stop.isPending || undefined}
          className="site-btn"
          data-variant="accent"
        >
          {stop.isPending ? (
            <>
              <Spinner />
              <span>Stopping them…</span>
            </>
          ) : (
            "Stop these messages"
          )}
        </button>
        <HomeLink />
      </div>
    </Shell>
  );
}
