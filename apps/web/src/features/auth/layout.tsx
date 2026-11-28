import { Avatar, AvatarGroup } from "@repo/ui";
import { Link } from "@tanstack/react-router";
import { Check, Star } from "lucide-react";
import type { ReactNode } from "react";

/** The product's mark. Replace with your logo. */
export function Logo({ className }: { className?: string }) {
  return (
    <Link
      to="/"
      className={`inline-flex items-center gap-2 font-[600] text-[14px] text-foreground no-underline hover:no-underline ${className ?? ""}`}
    >
      <span className="flex size-6 items-center justify-center rounded-[7px] bg-[linear-gradient(135deg,var(--fr-tint),var(--fr-component))] text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.25)]">
        <svg
          viewBox="0 0 16 16"
          className="size-3.5"
          fill="currentColor"
          aria-hidden
        >
          <path d="M8 1.5 14 5v6l-6 3.5L2 11V5l6-3.5Zm0 2.3L4 6.1v3.8l4 2.3 4-2.3V6.1L8 3.8Z" />
        </svg>
      </span>
      React SaaS Starter
    </Link>
  );
}

// Social proof beside the form: a real quote beats a feature list. Swap these
// for your own customers before launch.
const quote = {
  body: "We went from idea to paying customers in a weekend. Auth, teams and billing were already done, so we spent our time on the product.",
  name: "Maya Fischer",
  role: "Founder, Lumen Analytics",
};
const benefits = [
  "Teams, roles and invitations built in",
  "Passkeys, two-factor and social sign-in",
  "Stripe billing with free trials",
];
const customers = [
  "Alex Kim",
  "Priya Shah",
  "Tom Okafor",
  "Lena Berg",
  "Sam Ruiz",
];

function BrandPanel() {
  return (
    <aside className="relative hidden overflow-hidden bg-[#0b0d12] p-10 text-white lg:flex lg:flex-col">
      <div
        aria-hidden
        className="absolute inset-0 bg-[radial-gradient(60%_50%_at_20%_10%,rgb(0_153_255/0.35),transparent_70%),radial-gradient(50%_45%_at_90%_80%,rgb(136_85_255/0.32),transparent_70%)]"
      />
      <div
        aria-hidden
        className="absolute inset-0 opacity-[0.12] [background-image:linear-gradient(rgb(255_255_255/0.5)_1px,transparent_1px),linear-gradient(90deg,rgb(255_255_255/0.5)_1px,transparent_1px)] [background-size:44px_44px] [mask-image:radial-gradient(70%_60%_at_50%_40%,black,transparent)]"
      />
      <div className="relative mt-auto grid max-w-120 gap-8">
        <ul className="grid gap-3">
          {benefits.map((benefit) => (
            <li
              key={benefit}
              className="flex items-center gap-2.5 text-[14px] text-white/85"
            >
              <span className="flex size-5 items-center justify-center rounded-full bg-white/10 ring-1 ring-white/15">
                <Check className="size-3" strokeWidth={3} />
              </span>
              {benefit}
            </li>
          ))}
        </ul>
        <figure className="grid gap-5 rounded-2xl border border-white/10 bg-white/[0.06] p-6 backdrop-blur-md">
          <div
            className="flex gap-0.5 text-[#ffc94d]"
            role="img"
            aria-label="5 out of 5 stars"
          >
            {[0, 1, 2, 3, 4].map((star) => (
              <Star key={star} className="size-3.5 fill-current" />
            ))}
          </div>
          <blockquote className="text-[17px] text-white leading-[1.5] tracking-[-0.01em]">
            “{quote.body}”
          </blockquote>
          <figcaption className="flex items-center gap-3">
            <Avatar name={quote.name} size="lg" />
            <span className="grid leading-[1.35]">
              <span className="font-[550] text-[13px] text-white">
                {quote.name}
              </span>
              <span className="text-[12px] text-white/60">{quote.role}</span>
            </span>
          </figcaption>
        </figure>
        <div className="flex items-center gap-3 text-[12px] text-white/60">
          <AvatarGroup
            people={customers.map((name) => ({ name }))}
            size="md"
            className="[&>*]:ring-[#0b0d12]"
          />
          Joined by 2,400+ teams this year
        </div>
      </div>
    </aside>
  );
}

/**
 * Sign-in and sign-up: the form on the left, proof it's worth it on the right.
 * On small screens only the form shows, with nothing above the fold but it.
 */
export function AuthLayout({
  title,
  description,
  children,
  footer,
}: {
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <div className="grid min-h-dvh bg-background lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
      <main
        id="main-content"
        className="flex min-h-dvh flex-col px-5 py-6 sm:px-10"
      >
        <Logo />
        <div className="mx-auto my-auto grid w-full max-w-[380px] gap-6 py-10 animate-in-rise">
          <div className="grid gap-1.5">
            <h1 className="font-[600] text-[24px] text-foreground tracking-[-0.02em]">
              {title}
            </h1>
            {description && (
              <p className="text-[14px] text-muted-foreground leading-[1.5]">
                {description}
              </p>
            )}
          </div>
          {children}
          {footer && (
            <p className="text-center text-[13px] text-muted-foreground">
              {footer}
            </p>
          )}
        </div>
        <p className="flex flex-wrap justify-center gap-x-4 gap-y-1 text-(--fr-text-muted) text-[11px]">
          <Link
            to="/$"
            params={{ _splat: "legal/terms" }}
            className="text-inherit"
          >
            Terms
          </Link>
          <Link
            to="/$"
            params={{ _splat: "legal/privacy" }}
            className="text-inherit"
          >
            Privacy
          </Link>
          <Link to="/design-system" className="text-inherit">
            Design system
          </Link>
        </p>
      </main>
      <BrandPanel />
    </div>
  );
}
