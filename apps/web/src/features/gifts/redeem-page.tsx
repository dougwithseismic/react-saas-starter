/*
 * /gift/<token> (PRD 121): the link a gift is redeemed with, emailed to
 * its recipient or passed on by its giver. It shows who it's from and
 * their message; signed in, it names the workspace the plan goes on (a
 * choice, for someone who runs more than one) and one button puts it there
 * for the gift's months. Someone with no workspace names one first and
 * comes straight back.
 */
import {
  type GiftRedeemed,
  type GiftView,
  giftRedeemCodes,
  giftRedeemedSchema,
  giftTerm,
  giftTitle,
  paywallPayerCodes,
  plans,
} from "@repo/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useParams } from "@tanstack/react-router";
import { useId, useState } from "react";
import { post } from "../../lib/api";
import { ApiError } from "../../lib/auth-client";
import { sessionOptions } from "../auth/queries";
import { formatDate } from "../billing/copy";
import { signInHref, signUpHref } from "../site/paywall/actions";
import { StoreFrame } from "../store/cart/frame";
import { giftsKey, giftViewOptions } from "./queries";
import "./gifts.css";

function Redeemed({ redeemed }: { redeemed: GiftRedeemed }) {
  return (
    <div className="ck-state" role="status">
      <p className="t-lg">
        {plans[redeemed.plan].name} is on {redeemed.workspace.name} until{" "}
        {formatDate(redeemed.endsAt)}.
      </p>
      <p>
        Nothing renews by itself. A week before it ends we'll ask if you'd like
        to keep it.
      </p>
      <a href="/dashboard" className="site-btn" data-variant="dark">
        Open your dashboard
      </a>
    </div>
  );
}

function NoWorkspace({ path, alert }: { path: string; alert?: boolean }) {
  return (
    <div
      className={alert ? "ck-error" : "gf-note"}
      role={alert ? "alert" : undefined}
    >
      <p>
        A gift goes to a workspace you run, and you don't have one yet. Name
        one, and you'll come straight back here.
      </p>
      <a
        href={`/onboarding?step=workspace&redirect=${encodeURIComponent(path)}`}
        className="site-btn ct-small"
        data-variant="dark"
      >
        Set up a workspace
      </a>
    </div>
  );
}

function RedeemError({ error, path }: { error: Error; path: string }) {
  const code = error instanceof ApiError ? error.code : undefined;
  if (code === paywallPayerCodes["no-workspace"])
    return <NoWorkspace path={path} alert />;
  return (
    <div className="ck-error" role="alert">
      <p>
        {error instanceof ApiError
          ? error.message
          : "Something went wrong. Try again."}
      </p>
      {code === paywallPayerCodes["already-subscribed"] && (
        <a href="/billing" className="site-btn ct-small">
          See billing
        </a>
      )}
    </div>
  );
}

function Ready({
  gift,
  token,
  path,
}: {
  gift: GiftView;
  token: string;
  path: string;
}) {
  const id = useId();
  const client = useQueryClient();
  const session = useQuery(sessionOptions);
  // Where it can go: workspaces they run with no subscription, the active
  // one first. The first is chosen until they pick another.
  const open = gift.workspaces.filter((each) => !each.subscribed);
  const [picked, pick] = useState<string | null>(null);
  const chosen = open.find((each) => each.id === picked) ?? open[0] ?? null;
  const redeem = useMutation({
    mutationFn: (organizationId: string) =>
      post("/api/gifts/redeem", giftRedeemedSchema, { token, organizationId }),
    onSuccess: () =>
      void client.invalidateQueries({ queryKey: [...giftsKey, "view", token] }),
  });
  if (redeem.data) return <Redeemed redeemed={redeem.data} />;
  // Someone else redeemed it, or it was refunded, since the page opened.
  const gone =
    redeem.error instanceof ApiError &&
    (redeem.error.code === giftRedeemCodes.redeemed ||
      redeem.error.code === giftRedeemCodes.refunded);
  const signedOut = !session.isPending && !session.data?.user;
  return (
    <div className="gf-form">
      {gift.message && (
        <blockquote className="gf-message">{gift.message}</blockquote>
      )}
      <p>
        It puts {plans[gift.plan].name} on your workspace for{" "}
        {giftTerm(gift.months)}. If you already have a term of it, this one
        starts when that ends. Nothing renews by itself, and there's no card to
        give.
      </p>
      {redeem.error && <RedeemError error={redeem.error} path={path} />}
      {signedOut ? (
        <>
          <div className="gf-actions">
            <a href={signUpHref(path)} className="site-btn" data-variant="dark">
              Create an account to redeem
            </a>
            <a href={signInHref(path)} className="site-btn">
              Sign in
            </a>
          </div>
          <p className="gf-hint">
            The link stays good until it's redeemed, so there's no rush.
          </p>
        </>
      ) : session.isPending || gone ? null : !gift.workspaces.length ? (
        !redeem.error && <NoWorkspace path={path} />
      ) : !chosen ? (
        <div className="gf-note">
          <p>
            {gift.workspaces.length > 1
              ? "Each workspace you run already has a subscription"
              : `${gift.workspaces[0]?.name} already has a subscription`}
            , so the gift would pay for what it pays for. Redeem it once that
            ends: the link stays good until then.
          </p>
          <a href="/billing" className="site-btn ct-small">
            See billing
          </a>
        </div>
      ) : (
        <>
          {gift.workspaces.length > 1 ? (
            <fieldset className="gf-field">
              <legend>Which workspace gets it?</legend>
              <div className="gf-choices">
                {gift.workspaces.map((each) => (
                  <label key={each.id} className="gf-choice">
                    <input
                      type="radio"
                      name={`${id}-workspace`}
                      value={each.id}
                      checked={each.id === chosen.id}
                      disabled={each.subscribed || redeem.isPending}
                      onChange={() => pick(each.id)}
                    />
                    <strong>{each.name}</strong>
                    {each.subscribed && <span>Already subscribed</span>}
                  </label>
                ))}
              </div>
            </fieldset>
          ) : (
            <p>
              It goes on <strong>{chosen.name}</strong>.
            </p>
          )}
          <div className="gf-actions">
            <button
              type="button"
              className="site-btn"
              data-variant="dark"
              disabled={redeem.isPending}
              onClick={() => redeem.mutate(chosen.id)}
            >
              {redeem.isPending ? "Redeeming…" : `Redeem for ${chosen.name}`}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

export default function GiftRedeemPage() {
  const { token } = useParams({ from: "/gift/$token" });
  const path = `/gift/${encodeURIComponent(token)}`;
  const view = useQuery(giftViewOptions(token));
  const gift = view.data;

  const body = () => {
    if (view.isPending)
      return (
        <div className="ck-state" role="status">
          <span className="ck-spinner" aria-hidden="true" />
        </div>
      );
    if (view.isError || !gift)
      return (
        <div className="ck-state" role="alert">
          <p className="t-lg">
            {view.error instanceof ApiError && view.error.status === 404
              ? "This gift link doesn't work."
              : "We couldn't open this gift."}
          </p>
          <p>
            {view.error instanceof ApiError && view.error.status === 404
              ? "Check it's the whole link from the email or message. If it still doesn't work, ask the person who gave it to you."
              : "Try again in a moment."}
          </p>
          {!(view.error instanceof ApiError && view.error.status === 404) && (
            <button
              type="button"
              className="site-btn"
              data-variant="dark"
              onClick={() => void view.refetch()}
            >
              Try again
            </button>
          )}
        </div>
      );
    if (gift.state === "refunded")
      return (
        <div className="ck-state" role="status">
          <p className="t-lg">This gift was refunded.</p>
          <p>It can't be redeemed any more.</p>
        </div>
      );
    if (gift.state === "redeemed")
      return (
        <div className="ck-state" role="status">
          {gift.endsAt ? (
            <>
              <p className="t-lg">
                You've redeemed this gift. {plans[gift.plan].name} is yours
                until {formatDate(gift.endsAt)}.
              </p>
              <a href="/dashboard" className="site-btn" data-variant="dark">
                Open your dashboard
              </a>
            </>
          ) : (
            <>
              <p className="t-lg">This gift has already been redeemed.</p>
              <p>If that wasn't you, ask the person who gave it to you.</p>
            </>
          )}
        </div>
      );
    return <Ready gift={gift} token={token} path={path} />;
  };

  return (
    <StoreFrame>
      <div className="ck-page gf-page">
        <h1 className="ck-title">
          {gift
            ? `${giftTitle(gift.plan, gift.months)}, from ${gift.fromName}`
            : "A gift"}
        </h1>
        {gift?.recipientName && gift.state === "ready" && (
          <p className="ck-lede">For {gift.recipientName}.</p>
        )}
        {body()}
      </div>
    </StoreFrame>
  );
}
