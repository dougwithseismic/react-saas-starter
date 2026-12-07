/*
 * Where a review request's "stop these" link lands (PRD 129):
 * /email/review-requests?token=… The requests stop on arrival, with no
 * sign-in (the token proves whose), and the same card offers to turn them
 * back on. Members' home still shows what there is to review. One calm
 * card in the site's look, like the other email links' pages.
 */
import "../site/kit/site.css";
import "../audience/audience.css";
import { useMutation } from "@tanstack/react-query";
import { useRouterState } from "@tanstack/react-router";
import { BellOff, BellRing } from "lucide-react";
import { useEffect, useRef } from "react";
import { problem } from "../audience/api";
import { Spinner } from "../audience/fields";
import {
  Broken,
  HomeButton,
  Mark,
  Shell,
  Text,
  Title,
  Working,
} from "../audience/landing-kit";
import { setReviewRequests } from "./queries";

export default function ReviewRequestsPage() {
  // Read as typed: a parsed search could turn a token of digits into a number.
  const search = useRouterState({
    select: (state) => state.location.searchStr,
  });
  const token = new URLSearchParams(search).get("token")?.trim() ?? "";
  const valid = token.length >= 16 && token.length <= 300;
  const off = useMutation({
    mutationFn: () => setReviewRequests({ token, on: false }),
  });
  const on = useMutation({
    mutationFn: () => setReviewRequests({ token, on: true }),
  });
  // Turned off once, on arrival (the page is rendered on the server too).
  const sent = useRef(false);
  useEffect(() => {
    if (sent.current || !valid) return;
    sent.current = true;
    off.mutate();
  }, [valid, off]);
  if (!valid || off.isError)
    return (
      <Shell>
        <Broken error={off.error} what="stop review requests" />
      </Shell>
    );
  if (!off.data)
    return (
      <Shell>
        <Working>Turning off review requests…</Working>
      </Shell>
    );
  if (on.data?.on)
    return (
      <Shell>
        <Mark icon={<BellRing size={18} />} fill="var(--leaf)" />
        <Title>Review requests are back on</Title>
        <Text>
          We'll email you once after you buy something or finish a course, to
          ask what you thought.
        </Text>
        <HomeButton />
      </Shell>
    );
  return (
    <Shell>
      <Mark icon={<BellOff size={18} />} fill="var(--rose)" />
      <Title>Review requests are off</Title>
      <Text>
        We won't email you asking for a review. You can still leave one from
        your members' home, or from the page of anything you bought or finished.
      </Text>
      {on.isError && (
        <p role="alert" className="t-sm" style={{ color: "#b42318" }}>
          {problem(on.error)}
        </p>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => on.mutate()}
          disabled={on.isPending}
          aria-busy={on.isPending || undefined}
          className="site-btn"
          data-variant="outline-dark"
        >
          {on.isPending ? (
            <>
              <Spinner />
              <span>Turning them on…</span>
            </>
          ) : (
            "Turn them back on"
          )}
        </button>
      </div>
    </Shell>
  );
}
