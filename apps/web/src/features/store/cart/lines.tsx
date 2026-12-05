/*
 * The cart's lines and totals, as the drawer and the cart page draw them:
 * each item with its picture, options, price (and what it was, when it has
 * changed), a quantity stepper and Remove; what's wrong with any of it
 * (sold out, fewer left, no longer sold) with the one button that fixes it.
 * A bundle's line (part D1) lists its items, with a picker for each one
 * whose variant the buyer chooses; part D2 adds its plan, and its fair
 * upgrade price when the buyer owns some of it. Checkout's order bump
 * (PRD 126, part A1) is one tick box under the order. A cart that is one
 * product with a payment plan (PRD 126) offers paying for it in
 * instalments.
 */
import {
  type Cart,
  type CartLine,
  cartLimits,
  cartReady,
  currencyWords,
  formatPrice,
  isAccountKind,
  productPath,
} from "@repo/contracts";
import { Minus, Plus } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { ApiError } from "../../../lib/auth-client";
import { CartLink } from "./link";
import { useCartActions } from "./queries";

function issueText(line: CartLine) {
  if (line.issue === "unavailable") return "No longer available";
  if (line.issue === "sold_out") return "Sold out";
  if (line.issue === "short") return `Only ${line.available} left`;
  if (line.issue === "choose") return "Choose the options below to check out";
  return null;
}

/** A bundle line's items, and a picker for each the buyer chooses. */
function BundleItems({
  line,
  busy,
  onPick,
}: {
  line: CartLine;
  busy: boolean;
  onPick: (choices: Record<string, string>) => void;
}) {
  const bundle = line.bundle;
  if (!bundle) return null;
  // The picks the line has now, which a new one adds to.
  const picks = Object.fromEntries(
    bundle.items.flatMap((item) =>
      item.choose && item.variantId ? [[item.id, item.variantId]] : [],
    ),
  );
  return (
    <>
      <ul className="ct-bundle" aria-label={`In ${line.title}`}>
        {bundle.items.map((item) => {
          const names = item.choose?.options.map((option) => option.name);
          return (
            <li key={item.id} data-issue={item.issue ?? undefined}>
              <span>
                {item.quantity > 1 ? `${item.quantity} × ` : ""}
                {item.title}
                {item.variantTitle && !item.choose
                  ? `, ${item.variantTitle}`
                  : ""}
                {item.kind === "course"
                  ? " (course)"
                  : item.kind === "plan"
                    ? " (plan)"
                    : ""}
              </span>
              {item.choose && (
                <select
                  className="ct-pick"
                  aria-label={`${item.title}: ${names?.join(" and ").toLowerCase()}`}
                  value={item.variantId ?? ""}
                  disabled={busy}
                  onChange={(event) =>
                    onPick({ ...picks, [item.id]: event.target.value })
                  }
                >
                  <option value="" disabled>
                    Choose {names?.join(" and ").toLowerCase()}
                  </option>
                  {item.choose.variants.map((variant) => (
                    <option
                      key={variant.id}
                      value={variant.id}
                      disabled={!variant.available}
                    >
                      {variant.options.join(" / ")}
                      {variant.available ? "" : " (sold out)"}
                    </option>
                  ))}
                </select>
              )}
              {item.issue === "sold_out" && (
                <span className="ct-issue"> Sold out</span>
              )}
              {item.issue === "unavailable" && (
                <span className="ct-issue"> No longer available</span>
              )}
            </li>
          );
        })}
      </ul>
      {bundle.startsSubscription && (
        <p className="ct-fine">
          Checkout starts the plan's subscription: you pay the bundle with the
          plan's first month, then the plan renews until you cancel.
        </p>
      )}
      {bundle.needsAccount && (
        <p className="ct-fine">
          {bundle.items.some((item) => item.kind === "plan")
            ? "The plan goes on your workspace, so you sign in at checkout."
            : "The course goes on your account, so you sign in at checkout."}
        </p>
      )}
    </>
  );
}

function Line({
  line,
  currency,
  added,
  onNavigate,
}: {
  line: CartLine;
  currency: string;
  added: boolean;
  onNavigate?: () => void;
}) {
  const { setQuantity } = useCartActions();
  const busy = setQuantity.isPending;
  const issue = issueText(line);
  const max = Math.min(
    cartLimits.quantity,
    line.available ?? cartLimits.quantity,
  );
  // What the server said back: fewer left than asked for, or a failure.
  const [said, setSaid] = useState<string | null>(null);
  const change = (quantity: number, choices?: Record<string, string>) => {
    setSaid(null);
    setQuantity.mutate(
      { variantId: line.variantId, quantity, choices },
      {
        onSuccess: (result) => setSaid(result.notice),
        onError: () => setSaid("That didn't update. Try again."),
      },
    );
  };
  const name = line.variantTitle
    ? `${line.title}, ${line.variantTitle}`
    : line.title;
  const title = line.slug ? (
    <CartLink
      href={productPath(line.slug)}
      onClick={onNavigate}
      className="ct-title"
    >
      {line.title}
    </CartLink>
  ) : (
    <span className="ct-title">{line.title}</span>
  );
  return (
    <li
      className="ct-line"
      data-added={added || undefined}
      data-issue={line.issue ?? undefined}
    >
      <div className="ct-image">
        {line.image ? (
          <img src={line.image} alt="" loading="lazy" width={72} height={72} />
        ) : null}
      </div>
      <div className="ct-body">
        <div className="ct-head">
          <div className="min-w-0">
            {title}
            {line.variantTitle && (
              <p className="ct-variant">{line.variantTitle}</p>
            )}
          </div>
          <p className="ct-total">
            {line.issue === "unavailable" || line.issue === "sold_out"
              ? null
              : formatPrice(line.total, currency)}
          </p>
        </div>
        <p className="ct-unit">
          {formatPrice(line.unitPrice, currency)}
          {line.quantity > 1 ? " each" : ""}
          {line.wasPrice !== null && (
            <span className="ct-was">
              {" "}
              (was <s>{formatPrice(line.wasPrice, currency)}</s>)
            </span>
          )}
        </p>
        {line.upgrade && (
          <p className="ct-fine">
            Your upgrade price: it's {formatPrice(line.upgrade.price, currency)}
            , less what you paid for {line.upgrade.owned.join(", ")}.
          </p>
        )}
        {line.bump && <p className="ct-fine">Added at checkout</p>}
        {said && !issue && (
          <p className="ct-issue" role="status">
            {said}
          </p>
        )}
        {issue && (
          <p className="ct-issue" role="status">
            {issue}
            {line.issue === "short" ? `: you have ${line.quantity}` : ""}
          </p>
        )}
        <BundleItems
          line={line}
          busy={busy}
          onPick={(choices) => change(line.quantity, choices)}
        />
        {isAccountKind(line.kind) && (
          <p className="ct-fine">
            The {line.kind} goes on your account, so you sign in at checkout.
          </p>
        )}
        <div className="ct-actions">
          {line.issue === "unavailable" || line.issue === "sold_out" ? (
            <span />
          ) : (
            <div className="st-qty ct-qty">
              <button
                type="button"
                aria-label={`One fewer ${name}`}
                disabled={busy}
                onClick={() => change(line.quantity - 1)}
              >
                <Minus size={14} aria-hidden="true" />
              </button>
              <output aria-live="polite" aria-label={`Quantity of ${name}`}>
                {line.quantity}
              </output>
              <button
                type="button"
                aria-label={`One more ${name}`}
                disabled={busy || line.quantity >= max}
                onClick={() => change(line.quantity + 1)}
              >
                <Plus size={14} aria-hidden="true" />
              </button>
            </div>
          )}
          <button
            type="button"
            className="ct-remove"
            disabled={busy}
            onClick={() => change(0)}
          >
            Remove<span className="st-sr"> {name}</span>
          </button>
        </div>
      </div>
    </li>
  );
}

/** The cart's items, newest at the bottom. */
export function CartLines({
  cart,
  added = null,
  onNavigate,
}: {
  cart: Cart;
  /** The variant just added, highlighted. */
  added?: string | null;
  onNavigate?: () => void;
}) {
  return (
    <ul className="ct-lines" aria-label="Items in your cart">
      {cart.lines.map((line) => (
        <Line
          key={line.variantId}
          line={line}
          currency={cart.currency}
          added={line.variantId === added}
          onNavigate={onNavigate}
        />
      ))}
    </ul>
  );
}

/** Lines that can't be bought as they are, and the button that sorts them. */
export function CartProblems({ cart }: { cart: Cart }) {
  const { fix } = useCartActions();
  if (cartReady(cart) || !cart.lines.length) return null;
  const gone = cart.lines.filter(
    (line) => line.issue && line.issue !== "short" && line.issue !== "choose",
  ).length;
  const short = cart.lines.filter((line) => line.issue === "short").length;
  const choose = cart.lines.filter((line) => line.issue === "choose").length;
  const parts = [
    gone
      ? `${gone === 1 ? "An item is" : `${gone} items are`} sold out or no longer sold`
      : "",
    short
      ? `${short === 1 ? "an item has" : `${short} items have`} fewer left than you picked`
      : "",
  ].filter(Boolean);
  const sentence = parts.join(", and ");
  // A bundle waiting for its picks is sorted in its line, not by Update.
  if (!sentence)
    return (
      <div className="ct-problem" role="alert">
        <p>
          {choose === 1 ? "A bundle needs its" : `${choose} bundles need their`}{" "}
          options chosen before you check out.
        </p>
      </div>
    );
  return (
    <div className="ct-problem" role="alert">
      <p>
        {sentence.charAt(0).toUpperCase() + sentence.slice(1)}. Update your cart
        to carry on.
      </p>
      <button
        type="button"
        className="site-btn ct-small"
        data-variant="dark"
        disabled={fix.isPending}
        onClick={() => fix.mutate()}
      >
        {fix.isPending ? "Updating…" : "Update cart"}
      </button>
    </div>
  );
}

/** A note for the seller, saved when the field loses focus. */
export function CartNote({ cart }: { cart: Cart }) {
  const id = useId();
  const { note } = useCartActions();
  const [open, setOpen] = useState(Boolean(cart.note));
  const [text, setText] = useState(cart.note);
  useEffect(() => setText(cart.note), [cart.note]);
  if (!open)
    return (
      <button type="button" className="ct-link" onClick={() => setOpen(true)}>
        Add a note for the seller
      </button>
    );
  return (
    <div className="ct-note">
      <label htmlFor={id} className="st-label block">
        Note for the seller
      </label>
      <textarea
        id={id}
        rows={2}
        maxLength={cartLimits.note}
        value={text}
        placeholder="Gift wrap, delivery instructions…"
        onChange={(event) => setText(event.target.value)}
        onBlur={() => {
          if (text.trim() !== cart.note) note.mutate(text);
        }}
      />
    </div>
  );
}

/**
 * Checkout's order bump (PRD 126, part A1): one more product, offered with
 * one tick box, paid in the same payment. Ticking it puts its line in the
 * cart; `onChange` starts a fresh payment form for the new total.
 */
export function CheckoutBump({
  cart,
  busy = false,
  onChange,
}: {
  cart: Cart;
  /** A payment form starting: wait for it. */
  busy?: boolean;
  onChange?: () => void;
}) {
  const id = useId();
  const { bump } = useCartActions();
  const [error, setError] = useState<string | null>(null);
  const offer = cart.bump;
  if (!offer) return null;
  const lower = offer.price < offer.regularPrice;
  return (
    <div className="ck-bump" data-added={offer.added || undefined}>
      <input
        id={id}
        type="checkbox"
        className="ck-bump-box"
        checked={offer.added}
        disabled={busy || bump.isPending}
        aria-describedby={`${id}-price${error ? ` ${id}-error` : ""}`}
        onChange={(event) => {
          setError(null);
          bump.mutate(event.target.checked, {
            onSuccess: () => onChange?.(),
            onError: (caught) =>
              setError(
                caught instanceof ApiError
                  ? caught.message
                  : "That didn't change. Try again.",
              ),
          });
        }}
      />
      {offer.image && (
        <img className="ck-bump-image" src={offer.image} alt="" />
      )}
      <div className="ck-bump-body">
        <label htmlFor={id} className="ck-bump-text">
          {offer.text}
        </label>
        <p id={`${id}-price`} className="ck-bump-price">
          {formatPrice(offer.price, cart.currency)}
          {lower && (
            <span className="ct-was">
              {" "}
              (was <s>{formatPrice(offer.regularPrice, cart.currency)}</s>)
            </span>
          )}
          <span className="ct-fine"> · in the same payment</span>
        </p>
        {error && (
          <p id={`${id}-error`} className="ct-issue" role="alert">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}

/**
 * The discount code field. The server checks the code against the store's
 * own and says why it won't take one; checkout hands Stripe only that code.
 * `onChange` runs after the code is applied or removed.
 */
export function CartDiscount({
  cart,
  onChange,
}: {
  cart: Cart;
  onChange?: () => void;
}) {
  const id = useId();
  const { applyCode, removeCode } = useCartActions();
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const applied = cart.discount;
  // A payment plan takes no code: it would come off the first payment only.
  const instalments = Boolean(cart.instalments?.chosen);
  if ((!cart.codes || instalments) && !applied) return null;
  if (applied)
    return (
      <div className="ct-discount">
        <p className="ct-row">
          <span>
            Discount code <span className="ct-code">{applied.code}</span>
          </span>
          <button
            type="button"
            className="ct-link"
            disabled={removeCode.isPending}
            onClick={() =>
              removeCode.mutate(undefined, { onSuccess: onChange })
            }
          >
            Remove<span className="st-sr"> code {applied.code}</span>
          </button>
        </p>
        {(applied.issue || instalments) && (
          <p className="ct-issue" role="status">
            {applied.issue ??
              "Codes don't apply when you pay in instalments: pay in full to use it."}
          </p>
        )}
      </div>
    );
  return (
    <form
      className="ct-discount"
      onSubmit={(event) => {
        event.preventDefault();
        const typed = code.trim();
        if (!typed) return;
        setError(null);
        applyCode.mutate(typed, {
          onSuccess: () => {
            setCode("");
            onChange?.();
          },
          onError: (caught) =>
            setError(
              caught instanceof ApiError
                ? caught.message
                : "That code didn't apply. Try again.",
            ),
        });
      }}
    >
      <label htmlFor={id} className="st-label block">
        Discount code
      </label>
      <div className="ct-code-row">
        <input
          id={id}
          value={code}
          maxLength={40}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          onChange={(event) => {
            setCode(event.target.value);
            setError(null);
          }}
        />
        <button
          type="submit"
          className="site-btn ct-small"
          data-variant="dark"
          disabled={!code.trim() || applyCode.isPending}
        >
          {applyCode.isPending ? "Applying…" : "Apply"}
        </button>
      </div>
      {error && (
        <p id={`${id}-error`} className="ct-issue" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}

/**
 * Paying in full or in instalments (PRD 126), while the cart is one
 * product with a payment plan. `onChange` runs after the choice is saved.
 */
export function CartInstalments({
  cart,
  onChange,
}: {
  cart: Cart;
  onChange?: () => void;
}) {
  const id = useId();
  const { instalments } = useCartActions();
  const [error, setError] = useState<string | null>(null);
  // The choice being saved, set in the click itself so the radio doesn't
  // flick back before the mutation's pending state arrives; once saved the
  // cart has it, and an error puts the saved one back.
  const [picked, setPicked] = useState<boolean | null>(null);
  const plan = cart.instalments;
  if (!plan) return null;
  const chosen = picked ?? plan.chosen;
  const choose = (next: boolean) => {
    if (next === chosen) return;
    setError(null);
    setPicked(next);
    instalments.mutate(next, {
      onSuccess: () => onChange?.(),
      onError: (caught) =>
        setError(
          caught instanceof ApiError
            ? caught.message
            : "That didn't save. Try again.",
        ),
      onSettled: () => setPicked(null),
    });
  };
  const money = (amount: number) => formatPrice(amount, cart.currency);
  return (
    <fieldset className="ct-plan" disabled={instalments.isPending}>
      <legend className="st-label">How to pay</legend>
      <label className="ct-plan-option">
        <input
          type="radio"
          name={`${id}-plan`}
          checked={!chosen}
          onChange={() => choose(false)}
        />
        <span>
          Pay in full <strong>{money(cart.subtotal)}</strong>
        </span>
      </label>
      <label className="ct-plan-option">
        <input
          type="radio"
          name={`${id}-plan`}
          checked={chosen}
          onChange={() => choose(true)}
        />
        <span>
          {plan.payments} monthly payments of{" "}
          <strong>{money(plan.price)}</strong>
          <span className="ct-plan-total">{money(plan.total)} in all</span>
        </span>
      </label>
      {error && (
        <p className="ct-issue" role="alert">
          {error}
        </p>
      )}
    </fieldset>
  );
}

/** What's due today on a payment plan, and the payments after it. */
export function InstalmentRows({ cart }: { cart: Cart }) {
  const plan = cart.instalments;
  if (!plan?.chosen) return null;
  const later = plan.payments - 1;
  const money = (amount: number) => formatPrice(amount, cart.currency);
  return (
    <>
      <p className="ct-row" data-strong="">
        <span>Due today</span>
        <span>{money(plan.price)}</span>
      </p>
      <p className="ct-fine">
        Then {later} monthly payment{later === 1 ? "" : "s"} of{" "}
        {money(plan.price)}, {money(plan.total)} in all. It goes on your
        account, where each payment shows.
      </p>
    </>
  );
}

/** The discount a code takes off, and what's left, when one applies. */
export function DiscountRows({ cart }: { cart: Cart }) {
  const discount = cart.discount;
  if (cart.instalments?.chosen) return <InstalmentRows cart={cart} />;
  if (!discount || discount.issue || discount.amount <= 0) return null;
  return (
    <>
      <p className="ct-row">
        <span>Discount ({discount.code})</span>
        <span>−{formatPrice(discount.amount, cart.currency)}</span>
      </p>
      <p className="ct-row" data-strong="">
        <span>Estimated total</span>
        <span>
          {formatPrice(cart.subtotal - discount.amount, cart.currency)}
        </span>
      </p>
    </>
  );
}

/**
 * The currency an order is charged in, by its code: "$" alone could be any
 * dollar.
 */
export function ChargedIn({ currency }: { currency: string }) {
  return <p className="ct-fine">Charged in {currencyWords(currency)}.</p>;
}

/** The subtotal, and what checkout adds to it. */
export function CartTotals({ cart }: { cart: Cart }) {
  return (
    <div className="ct-totals">
      <p className="ct-row">
        <span>Subtotal</span>
        <span>{formatPrice(cart.subtotal, cart.currency)}</span>
      </p>
      <DiscountRows cart={cart} />
      <p className="ct-fine">
        {cart.pricesIncludeTax
          ? "Tax included. "
          : "Tax is added at checkout. "}
        {cart.shipping ? "Shipping is worked out at checkout." : ""}
      </p>
      <ChargedIn currency={cart.currency} />
    </div>
  );
}
