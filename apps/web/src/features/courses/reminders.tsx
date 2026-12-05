/*
 * Where a course reminder's "turn these off" link lands (PRD 99, part B1):
 * /email/course-reminders?token=… The nudge after a quiet week and the
 * lesson-opening emails stop for that course on arrival, with no sign-in
 * (the token proves the enrolment), and the same card offers to turn them
 * back on. The welcome and completion emails aren't reminders. One calm
 * card in the site's look, like the other email links' pages.
 */
import "../site/kit/site.css";
import "../audience/audience.css";
import { useMutation } from "@tanstack/react-query";
import { Link, useRouterState } from "@tanstack/react-router";
import { BellOff, BellRing, Link2Off } from "lucide-react";
import { useEffect, useRef } from "react";
import { ApiError } from "../../lib/auth-client";
import { problem } from "../audience/api";
import { Spinner } from "../audience/fields";
import { Mark, Shell, Text, Title, Working } from "../audience/landing-kit";
import { setCourseReminders } from "./queries";

function Broken({ error }: { error: unknown }) {
  const missing =
    !error ||
    (error instanceof ApiError &&
      (error.status === 404 || error.status === 400));
  return (
    <>
      <Mark icon={<Link2Off size={18} />} fill="var(--pink)" />
      <Title>
        {missing ? "This link doesn't work" : "Something went wrong"}
      </Title>
      <Text>
        {missing
          ? "It may have been cut short when you copied it. Open the email again and use the whole link to turn off these reminders."
          : problem(error)}
      </Text>
      <Link to="/" className="site-btn mt-2" data-variant="outline-dark">
        Go to the site
      </Link>
    </>
  );
}

export default function CourseRemindersPage() {
  // Read as typed: a parsed search could turn a token of digits into a number.
  const search = useRouterState({
    select: (state) => state.location.searchStr,
  });
  const token = new URLSearchParams(search).get("token")?.trim() ?? "";
  const valid = token.length >= 16 && token.length <= 200;
  const off = useMutation({
    mutationFn: () => setCourseReminders({ token, on: false }),
  });
  const on = useMutation({
    mutationFn: () => setCourseReminders({ token, on: true }),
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
        <Broken error={off.error} />
      </Shell>
    );
  if (!off.data)
    return (
      <Shell>
        <Working>Turning off these reminders…</Working>
      </Shell>
    );
  if (on.data?.on)
    return (
      <Shell>
        <Mark icon={<BellRing size={18} />} fill="var(--leaf)" />
        <Title>Reminders are back on</Title>
        <Text>
          We'll email you again when a lesson in {on.data.course} opens, and
          after a quiet week.
        </Text>
        <Link to="/" className="site-btn mt-2" data-variant="accent">
          Go to the site
        </Link>
      </Shell>
    );
  return (
    <Shell>
      <Mark icon={<BellOff size={18} />} fill="var(--rose)" />
      <Title>Reminders are off</Title>
      <Text>
        We won't email you when a lesson in {off.data.course} opens, or after a
        quiet week. Your place in the course is kept, and you'll still hear from
        us when you finish it.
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
