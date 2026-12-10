/*
 * Buying a course on its own (PRD 99, part C1), in its offer: while it's on
 * sale in the store and not open to the visitor already. Signed in, Buy
 * puts its product in the cart and goes to checkout; paying opens the
 * course on their account. Signed out, it asks for an account first, as
 * the store's checkout does for anything that goes on one, and comes back
 * here. The store's product page sells it too (CourseAccess).
 */
import {
  type CourseProgress,
  checkoutPath,
  coursePath,
  formatPrice,
  instalmentTotal,
  type PublicCourseSale,
} from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { Check } from "lucide-react";
import { useId, useState } from "react";
import { ApiError } from "../../lib/auth-client";
import { useHydrated } from "../../lib/ssr";
import { useSite } from "../site/kit/editable";
import { signInHref, signUpHref } from "../site/paywall/actions";
import { purchaseModeOf } from "../store/blocks/purchase";
import { PreviewLabel } from "../store/cart/preview-label";
import { useCartActions } from "../store/cart/queries";
import { courseSaleOptions } from "../store/queries";
import { courseProgressOptions } from "./queries";

/** The course's sale, when it has one; never for a free course. */
export function useCourseSale(courseId: string, free: boolean) {
  const hydrated = useHydrated();
  // The course's own page carries its sale (PRD 156, part C1): not asked
  // for again. Shown only once hydrated, as when it's fetched. A free
  // course has none, whatever the page or the cache holds.
  const { course: site } = useSite();
  const known =
    !free && site?.kind === "course" && site.course?.id === courseId
      ? site.sale
      : undefined;
  const sale = useQuery({
    ...courseSaleOptions(courseId),
    enabled: hydrated && !free,
    ...(known === undefined ? {} : { initialData: { sale: known } }),
  });
  const found = hydrated && !free ? (sale.data?.sale ?? null) : null;
  // Nothing to buy with (no Stripe, no preview): no Buy button either.
  return found && purchaseModeOf(found) !== "off" ? found : null;
}

export function CourseBuy({
  sale,
  signedIn,
  back,
}: {
  sale: PublicCourseSale;
  signedIn: boolean;
  /** Where signing in comes back to. */
  back: string;
}) {
  const labelId = useId();
  const router = useRouter();
  const { add } = useCartActions();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const preview = purchaseModeOf(sale) === "preview";
  const price = formatPrice(sale.price, sale.currency);
  const label = `Buy for ${price}`;
  // Its payment plan (PRD 126), chosen in the cart.
  const plan = sale.instalments ? (
    <p className="co-offer-plan">
      or {sale.instalments.payments} monthly payments of{" "}
      {formatPrice(sale.instalments.price, sale.currency)} (
      {formatPrice(instalmentTotal(sale.instalments), sale.currency)} in all),
      at checkout
    </p>
  ) : null;
  if (!signedIn)
    return (
      <div className="co-offer-actions">
        <a href={signUpHref(back)} className="site-btn co-offer-start">
          {label}
        </a>
        {plan}
        <p className="co-offer-signin">
          It goes on your account: create one first, or{" "}
          <a href={signInHref(back)}>sign in</a>.
        </p>
      </div>
    );
  async function buy() {
    setBusy(true);
    setProblem(null);
    try {
      await add.mutateAsync({ variantId: sale.variantId, quantity: 1 });
      // Already in the cart is fine: checkout is where it's going.
      await router.navigate({ to: checkoutPath });
    } catch (error) {
      setProblem(
        error instanceof ApiError && error.status < 500
          ? error.message
          : "That didn't go in the cart. Try again.",
      );
      setBusy(false);
    }
  }
  return (
    <div className="co-offer-actions">
      <button
        type="button"
        className="site-btn co-offer-start"
        disabled={busy}
        aria-busy={busy || undefined}
        aria-describedby={preview ? labelId : undefined}
        onClick={() => void buy()}
      >
        {busy ? "One moment…" : label}
      </button>
      {plan}
      {problem && (
        <p role="alert" className="co-offer-problem">
          {problem}
        </p>
      )}
      {preview && <PreviewLabel id={labelId} />}
    </div>
  );
}

/**
 * A course product's page in the store: Enrolled and Continue when the
 * visitor has the course already, by any route (a plan, a bundle, free or
 * bought); otherwise the store's own buttons, with a word that signing in
 * comes first. Null while their access isn't known, so the buttons show
 * as for anyone.
 */
export function useCourseAccess(slug: string | undefined, enabled: boolean) {
  const hydrated = useHydrated();
  return useQuery({
    ...courseProgressOptions(slug ?? ""),
    enabled: hydrated && enabled && !!slug,
  }).data;
}

export function CourseOwned({
  slug,
  progress,
}: {
  slug: string;
  progress: CourseProgress;
}) {
  const started = progress.completed.length > 0 || !!progress.resume;
  return (
    <div className="st-buy">
      <p className="st-stock" data-state="ok">
        <Check size={15} aria-hidden="true" />{" "}
        {progress.enrolled ? "You're enrolled." : "This course is open to you."}
      </p>
      <div className="st-buy-row">
        <a
          href={
            (!progress.completedAt && progress.resume?.path) || coursePath(slug)
          }
          className="site-btn"
          data-variant="dark"
        >
          {progress.completedAt
            ? "Go to the course"
            : started
              ? "Continue"
              : "Start the course"}
        </a>
      </div>
    </div>
  );
}

/** Signed out on a course product: it goes on an account, so sign in first. */
export function CourseSignInNote({ back }: { back: string }) {
  return (
    <p className="t-sm st-meta">
      The course goes on your account: <a href={signInHref(back)}>sign in</a>{" "}
      before you check out.
    </p>
  );
}
