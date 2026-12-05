/*
 * A subscriber's own referrals (PRD 100, part B), at /email/referrals?token=…
 * from every issue's "Refer a friend" link: their link to share, how many
 * friends it brought, and the milestones with what each unlocked. Only
 * their own count; no one else's referrals are shown anywhere. No sign-in:
 * the token in the link proves the address, as for their preferences.
 */
import "../site/kit/site.css";
import "../audience/audience.css";
import {
  coursePath,
  type ReferralPage,
  referralPageSchema,
  referralRewardKindLabels,
} from "@repo/contracts";
import {
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { Link, useRouterState } from "@tanstack/react-router";
import { Check, Copy, Gift, Link2Off, Lock } from "lucide-react";
import { useEffect, useState } from "react";
import { api, post } from "../../lib/api";
import { ApiError } from "../../lib/auth-client";
import { problem } from "../audience/api";
import { Spinner } from "../audience/fields";
import {
  Address,
  Mark,
  Shell,
  Text,
  Title,
  Working,
} from "../audience/landing-kit";

const referralsPath = "/api/newsletter/referrals";

const referralsOptions = (token: string) =>
  queryOptions({
    queryKey: ["newsletter-site", "referrals", token],
    queryFn: ({ signal }) =>
      api(
        `${referralsPath}?token=${encodeURIComponent(token)}`,
        referralPageSchema,
        signal,
      ),
    // A friend may confirm while the page is open in another tab.
    staleTime: 0,
  });

function Broken({ error }: { error: unknown }) {
  const invalid =
    !error ||
    (error instanceof ApiError &&
      (error.status === 404 || error.status === 400));
  return (
    <>
      <Mark icon={<Link2Off size={18} />} fill="var(--pink)" />
      <Title>
        {invalid ? "This link isn't valid" : "Something went wrong"}
      </Title>
      <Text>
        {invalid
          ? "It may have been cut short when you copied it, or come from an old email. Open the newest issue and use its “Refer a friend” link."
          : problem(error)}
      </Text>
      <Link to="/" className="site-btn mt-2" data-variant="outline-dark">
        Go to the site
      </Link>
    </>
  );
}

/** The link, and a button that copies it. */
function ShareLink({ link }: { link: string }) {
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1600);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <div className="grid gap-2">
      <span className="t-h6" style={{ color: "var(--neutral)" }}>
        Your link
      </span>
      <div className="flex flex-wrap items-center gap-2">
        <input
          readOnly
          value={link}
          aria-label="Your referral link"
          onFocus={(event) => event.currentTarget.select()}
          className="t-body min-w-0 flex-1 rounded-[4px] border bg-white px-3 py-2"
          style={{ borderColor: "var(--stroke)", color: "var(--neutral)" }}
        />
        <button
          type="button"
          className="site-btn"
          data-variant="accent"
          onClick={() =>
            void navigator.clipboard
              .writeText(link)
              .then(() => {
                setFailed(false);
                setCopied(true);
              })
              .catch(() => setFailed(true))
          }
        >
          {copied ? (
            <>
              <Check size={16} aria-hidden="true" />
              <span>Copied</span>
            </>
          ) : (
            <>
              <Copy size={16} aria-hidden="true" />
              <span>Copy link</span>
            </>
          )}
        </button>
      </div>
      <p role="status" className="t-sm" style={{ color: "var(--grey)" }}>
        {failed
          ? "Couldn't copy it. Select the link and copy it."
          : "Share it however you like. Your friend gets the same newsletter, and it counts once they confirm their address."}
      </p>
    </div>
  );
}

type Milestone = ReferralPage["milestones"][number];

function MilestoneRow({
  token,
  milestone,
}: {
  token: string;
  milestone: Milestone;
}) {
  const client = useQueryClient();
  const claim = useMutation({
    mutationFn: () =>
      post(`${referralsPath}/claim`, referralPageSchema, {
        token,
        rewardId: milestone.id,
      }),
    onSuccess: (page) =>
      client.setQueryData(referralsOptions(token).queryKey, page),
  });
  const { unlocked } = milestone;
  return (
    <li
      className="grid gap-2 rounded-[4px] bg-white p-4"
      style={{ opacity: unlocked ? 1 : 0.8 }}
    >
      <div className="flex items-center gap-2">
        {unlocked ? (
          <Gift
            size={16}
            aria-hidden="true"
            style={{ color: "var(--primary)" }}
          />
        ) : (
          <Lock size={16} aria-hidden="true" style={{ color: "var(--grey)" }} />
        )}
        <span
          className="t-body font-medium"
          style={{ color: "var(--neutral)" }}
        >
          {milestone.title}
        </span>
        <span className="t-sm ml-auto" style={{ color: "var(--grey)" }}>
          {unlocked
            ? "Unlocked"
            : `At ${milestone.referrals} ${milestone.referrals === 1 ? "referral" : "referrals"}`}
        </span>
      </div>
      {!unlocked && (
        <p className="t-sm" style={{ color: "var(--grey)" }}>
          {referralRewardKindLabels[milestone.kind]}
        </p>
      )}
      {unlocked && milestone.message && (
        <p className="t-body whitespace-pre-line">{milestone.message}</p>
      )}
      {unlocked && milestone.download && (
        <a
          href={milestone.download.url}
          className="site-btn justify-self-start"
          data-variant="outline-dark"
        >
          Download {milestone.download.title}
        </a>
      )}
      {unlocked && milestone.code && (
        <p className="t-body">
          Your code:{" "}
          <code
            className="rounded-[2px] px-1.5 py-0.5 font-mono"
            style={{ background: "#f2f4f7", color: "var(--neutral)" }}
          >
            {milestone.code}
          </code>{" "}
          <span className="t-sm" style={{ color: "var(--grey)" }}>
            Enter it at checkout.
          </span>
        </p>
      )}
      {unlocked && milestone.course && (
        <div className="flex flex-wrap items-center gap-3">
          {milestone.course.claimed ? (
            // Course pages are site pages, served by the page route.
            <a
              href={coursePath(milestone.course.slug)}
              className="site-btn"
              data-variant="outline-dark"
            >
              Open {milestone.course.title}
            </a>
          ) : (
            <button
              type="button"
              className="site-btn"
              data-variant="accent"
              disabled={claim.isPending}
              aria-busy={claim.isPending || undefined}
              onClick={() => claim.mutate()}
            >
              {claim.isPending ? (
                <>
                  <Spinner />
                  <span>Adding…</span>
                </>
              ) : (
                `Get ${milestone.course.title}`
              )}
            </button>
          )}
          {claim.isError && (
            <span role="alert" className="t-sm" style={{ color: "#b42318" }}>
              {problem(claim.error)}
            </span>
          )}
        </div>
      )}
    </li>
  );
}

export default function NewsletterReferralsPage() {
  // Read as typed: a parsed search could turn a token of digits into a number.
  const search = useRouterState({
    select: (state) => state.location.searchStr,
  });
  const token = new URLSearchParams(search).get("token")?.trim() ?? "";
  const valid = token.length >= 16 && token.length <= 200;
  const page = useQuery({ ...referralsOptions(token), enabled: valid });
  if (!valid || (page.isError && !page.data))
    return (
      <Shell>
        <Broken error={page.error} />
      </Shell>
    );
  if (!page.data)
    return (
      <Shell>
        <Working>Loading your referrals…</Working>
      </Shell>
    );
  const { email, on, link, confirmed, pending, milestones } = page.data;
  return (
    <Shell live={false}>
      <Mark icon={<Gift size={18} />} fill="var(--sky)" />
      <Title>Refer a friend</Title>
      <Text>
        Referrals for <Address>{email}</Address>. Only you see this page.
      </Text>
      {!on && (
        <p
          className="t-sm rounded-[4px] px-3 py-2"
          style={{ background: "#fffaeb", color: "#93370d" }}
        >
          Referrals are paused for now. Your count is kept, and anything you
          unlocked stays here.
        </p>
      )}
      {link && <ShareLink link={link} />}
      <p
        className="t-body"
        aria-live="polite"
        style={{ color: "var(--neutral)" }}
      >
        <span className="font-medium">
          {confirmed} {confirmed === 1 ? "friend" : "friends"} subscribed
        </span>
        {pending > 0 && (
          <span style={{ color: "var(--grey)" }}>
            {" "}
            · {pending} waiting to confirm
          </span>
        )}
      </p>
      {milestones.length > 0 && (
        <section className="grid w-full gap-3" aria-labelledby="milestones">
          <h2
            id="milestones"
            className="t-h6"
            style={{ color: "var(--neutral)" }}
          >
            What you can unlock
          </h2>
          <ul className="grid gap-2">
            {milestones.map((milestone) => (
              <MilestoneRow
                key={milestone.id}
                token={token}
                milestone={milestone}
              />
            ))}
          </ul>
        </section>
      )}
    </Shell>
  );
}
