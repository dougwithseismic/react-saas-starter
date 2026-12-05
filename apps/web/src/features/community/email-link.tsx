/*
 * Where a community email's "turn these off" link lands (PRD 102, part A2):
 * /email/community?token=… What the email was for (the digest, mention or
 * reply emails, or one space's new posts) stops on arrival, with no
 * sign-in: the token proves whose it is. The card links to the member's
 * notification settings to change it back. One calm card in the site's
 * look, like the other email links' pages.
 */
import "../site/kit/site.css";
import "../audience/audience.css";
import { Link, useRouterState } from "@tanstack/react-router";
import { BellOff } from "lucide-react";
import {
  Broken,
  Mark,
  Shell,
  Text,
  Title,
  usePostOnce,
  Working,
} from "../audience/landing-kit";
import { unsubscribeCommunity } from "./queries";

export default function CommunityEmailPage() {
  // Read as typed: a parsed search could turn a token of digits into a number.
  const search = useRouterState({
    select: (state) => state.location.searchStr,
  });
  const token = new URLSearchParams(search).get("token")?.trim() ?? "";
  const valid = token.length >= 16 && token.length <= 600;
  // Turned off once, on arrival (the page is rendered on the server too).
  const off = usePostOnce(valid ? token : undefined, unsubscribeCommunity);
  if (!valid || off.isError)
    return (
      <Shell>
        <Broken error={off.error} what="turn these emails off" />
      </Shell>
    );
  if (!off.data)
    return (
      <Shell>
        <Working>Turning these emails off…</Working>
      </Shell>
    );
  return (
    <Shell>
      <Mark icon={<BellOff size={18} />} fill="var(--rose)" />
      <Title>Turned off</Title>
      <Text>
        We won't send you {off.data.turnedOff} any more. Everything else stays
        as it was, and the bell on the site still shows what's new.
      </Text>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <a
          href={off.data.settings}
          className="site-btn"
          data-variant="outline-dark"
        >
          Notification settings
        </a>
        <Link
          to="/"
          className="t-h6 underline decoration-1 underline-offset-4 transition-colors hover:text-(--primary)"
          style={{ color: "var(--neutral)" }}
        >
          Go to the site
        </Link>
      </div>
    </Shell>
  );
}
