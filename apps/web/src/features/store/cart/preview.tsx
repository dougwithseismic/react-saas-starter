/*
 * The checkout preview (PRD 104, part B): what a store without Stripe's
 * keys shows, so everyone can see the basket and checkout working. The
 * basket is the real one; checkout opens in its own layout with the order
 * beside a disabled lookalike of Stripe's form, labelled on every view,
 * and never starts a payment (the server's 503 stays its guard). An admin
 * also gets the settings Stripe needs; the server sends their names only
 * to an admin.
 */
import {
  type Cart,
  type CheckoutInfo,
  checkoutPreviewLabel,
  countryName,
} from "@repo/contracts";
import { CreditCard, Lock } from "lucide-react";
import { type ReactNode, useId } from "react";
import { CartLink } from "./link";
import { PreviewLabel } from "./preview-label";

/** For an admin only: what to set so checkout takes payments. */
function ConnectStripe({ missing }: { missing: string[] }) {
  const id = useId();
  return (
    <section className="ck-connect" aria-labelledby={id}>
      <h2 id={id} className="ck-connect-title">
        Connect Stripe
      </h2>
      <p>
        Only admins see this. Set{" "}
        {missing.length === 1 ? "this setting" : "these settings"} on the server
        and restart it, and checkout takes payments with Stripe's own form:
      </p>
      <ul className="ck-connect-list">
        {missing.map((name) => (
          <li key={name}>
            <code>{name}</code>
          </li>
        ))}
      </ul>
      <p>
        Start with test keys: <code>sk_test_…</code> and <code>pk_test_…</code>.{" "}
        <CartLink href="/admin/setup" className="ct-link">
          Open Setup
        </CartLink>
      </p>
    </section>
  );
}

/** What the preview says before anything else, and Connect Stripe for an admin. */
export function PreviewNotice({
  info,
  labelId,
}: {
  info: CheckoutInfo;
  labelId: string;
}) {
  return (
    <div className="ck-preview-top">
      <section className="ck-preview" aria-labelledby={labelId}>
        <PreviewLabel id={labelId} />
        <p className="ck-preview-text">
          This is checkout as it will look. The shop can't take payments yet, so
          nothing here can be paid for, and no order is made.
        </p>
      </section>
      {info.missing && info.missing.length > 0 && (
        <ConnectStripe missing={info.missing} />
      )}
    </div>
  );
}

function Field({
  label,
  hint,
  wide,
  children,
}: {
  label: string;
  hint?: string;
  wide?: boolean;
  children: (id: string) => ReactNode;
}) {
  const id = useId();
  return (
    <div className="ck-pv-field" data-wide={wide || undefined}>
      <label htmlFor={id}>
        {label}
        {hint && <span className="ck-pv-hint"> {hint}</span>}
      </label>
      {children(id)}
    </div>
  );
}

/** A text field of the lookalike form: there, but nothing can be typed in it. */
function Blank({
  label,
  hint,
  placeholder,
  type = "text",
  wide,
  icon,
}: {
  label: string;
  hint?: string;
  placeholder?: string;
  type?: string;
  wide?: boolean;
  icon?: ReactNode;
}) {
  return (
    <Field label={label} hint={hint} wide={wide}>
      {(id) => (
        <span className="ck-pv-control">
          <input
            id={id}
            type={type}
            placeholder={placeholder}
            autoComplete="off"
          />
          {icon}
        </span>
      )}
    </Field>
  );
}

function Country({ label, code }: { label: string; code: string }) {
  return (
    <Field label={label} wide>
      {(id) => (
        <select id={id} className="ck-select" defaultValue={code}>
          <option value={code}>{countryName(code)}</option>
        </select>
      )}
    </Field>
  );
}

/**
 * Checkout's form as it will be once Stripe is connected: contact, where
 * it goes (for anything posted) and the card, all disabled, then Pay,
 * which reads "Preview only". Nothing is sent anywhere.
 */
export function PreviewForm({
  cart,
  info,
  labelId,
}: {
  cart: Cart;
  info: CheckoutInfo;
  labelId: string;
}) {
  const id = useId();
  const country = info.country ?? info.countries?.[0]?.code ?? "GB";
  return (
    <form
      className="ck-pv"
      aria-labelledby={`${id}-name`}
      aria-describedby={labelId}
      noValidate
      onSubmit={(event) => event.preventDefault()}
    >
      <h2 id={`${id}-name`} className="st-sr">
        Payment, a preview
      </h2>
      <fieldset className="ck-pv-fields" disabled>
        <legend className="st-sr">{checkoutPreviewLabel}</legend>
        <section className="ck-pv-section" aria-labelledby={`${id}-contact`}>
          <h3 id={`${id}-contact`} className="ck-heading">
            Contact
          </h3>
          <div className="ck-pv-grid">
            <Blank
              label="Email"
              type="email"
              placeholder="you@example.com"
              wide
            />
          </div>
        </section>
        {cart.shipping && (
          <section className="ck-pv-section" aria-labelledby={`${id}-delivery`}>
            <h3 id={`${id}-delivery`} className="ck-heading">
              Delivery
            </h3>
            <div className="ck-pv-grid">
              <Country label="Country or region" code={country} />
              <Blank label="Full name" wide />
              <Blank label="Address" placeholder="Address line 1" wide />
              <Blank
                label="Address line 2"
                hint="(optional)"
                placeholder="Flat, suite or building"
                wide
              />
              <Blank label="City" />
              <Blank label="Postcode" />
            </div>
          </section>
        )}
        <section className="ck-pv-section" aria-labelledby={`${id}-payment`}>
          <h3 id={`${id}-payment`} className="ck-heading">
            Payment
          </h3>
          <div className="ck-pv-card">
            <p className="ck-pv-method">
              <CreditCard size={18} aria-hidden="true" />
              Card
            </p>
            <div className="ck-pv-grid">
              <Blank
                label="Card number"
                placeholder="1234 1234 1234 1234"
                wide
                icon={
                  <Lock size={16} aria-hidden="true" className="ck-pv-icon" />
                }
              />
              <Blank label="Expiry" placeholder="MM / YY" />
              <Blank label="Security code" placeholder="CVC" />
              <Country label="Country or region" code={country} />
            </div>
          </div>
        </section>
      </fieldset>
      {/* Focusable, so the keyboard reaches it and hears why it does nothing. */}
      <button
        type="button"
        className="site-btn ck-pv-pay"
        data-variant="dark"
        aria-disabled="true"
        aria-describedby={`${id}-pay`}
        onClick={(event) => event.preventDefault()}
      >
        Preview only
      </button>
      <p id={`${id}-pay`} className="ct-fine ck-pv-fine">
        Payments aren't connected yet, so nothing is charged and no order is
        made.
      </p>
    </form>
  );
}
