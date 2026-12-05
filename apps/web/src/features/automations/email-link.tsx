/*
 * Where an automation email's "stop these emails" link lands (PRD 123,
 * part A): /email/automations?token=… It asks first, then stops every
 * automation email to that address, with no sign-in: the token proves
 * whose it is. One calm card in the site's look, like the other email
 * links' pages, never indexed.
 */
import { useMutation } from "@tanstack/react-query";
import { Link, useRouterState } from "@tanstack/react-router";
import { Check, Link2Off, MailX } from "lucide-react";
import { ApiError } from "../../lib/auth-client";
import { problem } from "../audience/api";
import { Spinner } from "../audience/fields";
import { Address, Mark, Shell, Text, Title } from "../audience/landing-kit";
import { unsubscribeFromFlows } from "./queries";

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

function Invalid({ message }: { message: string }) {
  return (
    <Shell>
      <Mark icon={<Link2Off size={18} />} fill="var(--pink)" />
      <Title>This link doesn't work</Title>
      <Text>{/[.!?]$/.test(message) ? message : `${message}.`}</Text>
      <Text>
        It may have been cut short when you copied it. Open the email again and
        use the whole link.
      </Text>
      <HomeLink />
    </Shell>
  );
}

export default function AutomationEmailPage() {
  // Read as typed: a parsed search could turn a token of digits into a number.
  const search = useRouterState({
    select: (state) => state.location.searchStr,
  });
  const token = new URLSearchParams(search).get("token")?.trim() ?? "";
  const stop = useMutation({ mutationFn: unsubscribeFromFlows });
  if (!token) return <Invalid message="That link isn't valid" />;
  if (stop.isError) {
    const message = problem(stop.error);
    // A link that's wrong says so; anything else can be tried again below.
    if (
      stop.error instanceof ApiError &&
      (stop.error.status === 404 || stop.error.status === 400)
    )
      return <Invalid message={message} />;
  }
  if (stop.data)
    return (
      <Shell>
        <Mark icon={<Check size={18} strokeWidth={2.5} />} fill="var(--leaf)" />
        <Title>Stopped</Title>
        <Text>
          Done. <Address>{stop.data.email}</Address> won't get emails from these
          automations any more.
        </Text>
        <HomeLink />
      </Shell>
    );
  return (
    <Shell>
      <Mark icon={<MailX size={18} />} fill="var(--rose)" />
      <Title>Stop these emails?</Title>
      <Text>
        You'll stop getting automatic emails like the one this link came in:
        welcomes, tips and reminders sent when something happens on your
        account.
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
            "Stop these emails"
          )}
        </button>
        <HomeLink />
      </div>
    </Shell>
  );
}
