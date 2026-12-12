/*
 * /book (PRD 153, part A): every session that can be booked, each with
 * its length and price, opening its page to choose a time. Part B2: the
 * packages of sessions on sale under them. Buying one takes an account
 * (its sessions are kept there): signed out, Buy goes to sign-in and back;
 * signed in, Stripe's embedded checkout opens in a dialog, and Stripe then
 * sends the buyer to Account → Orders, where the package shows its
 * sessions once the payment lands.
 */
import {
  type BookingPackageCheckout,
  bookingLengthWords,
  bookingPackageExpiryWords,
  bookingPackageWords,
  formatPrice,
  type PublicBookingPackage,
} from "@repo/contracts";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Clock, CreditCard, Package, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { sessionOptions } from "../auth/queries";
import { StoreFrame } from "../store/cart/frame";
import { EmbeddedStripe, isSafeCheckoutUrl } from "../store/cart/stripe-form";
import { bookingTypesOptions, buyBookingPackage } from "./queries";
import { failureWords } from "./shared";
import "./bookings.css";

/** Stripe's form for a package, in a dialog. */
function PackagePayDialog({
  title,
  pay,
  onClose,
}: {
  title: string;
  pay: BookingPackageCheckout;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  // Opened once; leaving the page takes it away (see book-page.tsx).
  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="bk-pay"
      aria-labelledby={titleId}
      onClose={onClose}
      onCancel={(cancel) => {
        cancel.preventDefault();
        onClose();
      }}
    >
      <div className="bk-pay-head">
        <div>
          <h2 id={titleId} className="bk-pay-title t-h5">
            {title}
          </h2>
          <p className="bk-muted bk-small">
            {formatPrice(pay.total, pay.currency)} · its sessions go on your
            account
          </p>
        </div>
        <button
          type="button"
          className="bk-pay-close"
          aria-label="Close the payment form"
          onClick={onClose}
        >
          <X size={20} aria-hidden="true" />
        </button>
      </div>
      <EmbeddedStripe
        clientSecret={pay.clientSecret}
        publishableKey={pay.publishableKey}
        checkoutUrl={pay.checkoutUrl}
      />
    </dialog>
  );
}

function Packages({
  packages,
  currency,
}: {
  packages: PublicBookingPackage[];
  currency: string;
}) {
  const session = useQuery(sessionOptions);
  const signedIn = !!session.data?.user;
  const [paying, setPaying] = useState<{
    title: string;
    pay: BookingPackageCheckout;
  } | null>(null);
  const [problem, setProblem] = useState<{
    id: string;
    message: string;
  } | null>(null);
  const buy = useMutation({
    mutationFn: (pkg: { id: string; title: string }) =>
      buyBookingPackage(pkg.id),
    onSuccess: (pay, pkg) => {
      setProblem(null);
      if (pay.checkoutUrl && isSafeCheckoutUrl(pay.checkoutUrl)) {
        window.location.assign(pay.checkoutUrl);
        return;
      }
      setPaying({ title: pkg.title, pay });
    },
    onError: (failure, pkg) =>
      setProblem({ id: pkg.id, message: failureWords(failure) }),
  });
  const titleId = useId();
  return (
    <section className="bk-packages" aria-labelledby={titleId}>
      <h2 id={titleId} className="bk-step-title">
        Packages
      </h2>
      <p className="bk-muted bk-small">
        Pay once for several sessions, then book each one when it suits you,
        with nothing more to pay.
      </p>
      <ul className="bk-types">
        {packages.map((pkg) => (
          <li key={pkg.id} className="bk-type">
            <h3 className="bk-type-title t-h5">{pkg.title}</h3>
            <p className="bk-type-facts">
              <Package size={16} aria-hidden="true" />
              {bookingPackageWords(pkg.sessions, pkg.type.minutes)}
              <span aria-hidden="true">·</span>
              {formatPrice(pkg.price, currency)}
            </p>
            <p className="bk-type-text">
              {pkg.type.title}. {bookingPackageExpiryWords(pkg.expiryDays)}.
            </p>
            {problem?.id === pkg.id && (
              <p className="bk-error" role="alert">
                {problem.message}
              </p>
            )}
            {signedIn ? (
              <button
                type="button"
                className="site-btn bk-type-go"
                disabled={buy.isPending}
                aria-label={`Buy ${pkg.title} for ${formatPrice(pkg.price, currency)}`}
                onClick={() => buy.mutate({ id: pkg.id, title: pkg.title })}
              >
                <CreditCard size={16} aria-hidden="true" />
                {buy.isPending && buy.variables?.id === pkg.id
                  ? "Opening the checkout…"
                  : `Buy for ${formatPrice(pkg.price, currency)}`}
              </button>
            ) : (
              <Link
                to="/sign-in"
                search={{ redirect: "/book" }}
                className="site-btn bk-type-go"
                aria-label={`Sign in to buy ${pkg.title}`}
              >
                Sign in to buy
              </Link>
            )}
          </li>
        ))}
      </ul>
      {paying && (
        <PackagePayDialog
          title={paying.title}
          pay={paying.pay}
          onClose={() => setPaying(null)}
        />
      )}
    </section>
  );
}

export default function BookListPage() {
  const list = useQuery(bookingTypesOptions);
  return (
    <StoreFrame>
      <div className="ck-page bk-page">
        <h1 className="ck-title">Book a session</h1>
        {list.isPending ? (
          <div className="ck-state" role="status">
            <span className="ck-spinner" aria-hidden="true" />
            <p className="t-lg">Finding the sessions…</p>
          </div>
        ) : !list.data ? (
          <div className="ck-state" role="alert">
            <p className="t-lg">The sessions didn't load.</p>
            <button
              type="button"
              className="site-btn"
              data-variant="outline-dark"
              onClick={() => list.refetch()}
            >
              Try again
            </button>
          </div>
        ) : list.data.types.length === 0 ? (
          <div className="ck-state">
            <p className="t-lg">There's nothing to book just now.</p>
            <p className="bk-muted">Check back soon.</p>
          </div>
        ) : (
          <>
            <p className="ck-lede">
              Choose a session, then a time that suits you.
            </p>
            <ul className="bk-types">
              {list.data.types.map((type) => (
                <li key={type.slug} className="bk-type">
                  <h2 className="bk-type-title t-h5">
                    <Link to="/book/$slug" params={{ slug: type.slug }}>
                      {type.title}
                    </Link>
                  </h2>
                  <p className="bk-type-facts">
                    <Clock size={16} aria-hidden="true" />
                    {bookingLengthWords(type.minutes)}
                    <span aria-hidden="true">·</span>
                    {type.price > 0
                      ? formatPrice(type.price, list.data.currency)
                      : "Free"}
                  </p>
                  {type.description && (
                    <p className="bk-type-text">{type.description}</p>
                  )}
                  <Link
                    to="/book/$slug"
                    params={{ slug: type.slug }}
                    className="site-btn bk-type-go"
                    aria-label={`Choose a time for ${type.title}`}
                  >
                    Choose a time
                  </Link>
                </li>
              ))}
            </ul>
            {list.data.packages.length > 0 && (
              <Packages
                packages={list.data.packages}
                currency={list.data.currency}
              />
            )}
          </>
        )}
      </div>
    </StoreFrame>
  );
}
