import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { SiteMark } from "../site/kit/mark";
import { Logo, useSiteBrand } from "./brand";

// The site's mark and name (brand.tsx), for the screens that share it.
export { Logo };

/**
 * Beside the form on wide screens: the site's own mark, name and the home
 * page's description, on a quiet dark panel. Nothing here is invented (no
 * sample quote, customer count or feature list), so it fits any site as it
 * is. With no description it's the mark and name alone.
 */
function BrandPanel() {
  const { name, summary } = useSiteBrand();
  return (
    <aside
      aria-label={name ? `About ${name}` : undefined}
      className="relative hidden overflow-hidden bg-[#0b0d12] p-10 text-white lg:flex lg:flex-col"
    >
      <div
        aria-hidden
        className="absolute inset-0 bg-[radial-gradient(60%_50%_at_20%_10%,rgb(255_255_255/0.10),transparent_70%),radial-gradient(50%_45%_at_90%_80%,rgb(255_255_255/0.06),transparent_70%)]"
      />
      <div
        aria-hidden
        className="absolute inset-0 opacity-[0.12] [background-image:linear-gradient(rgb(255_255_255/0.5)_1px,transparent_1px),linear-gradient(90deg,rgb(255_255_255/0.5)_1px,transparent_1px)] [background-size:44px_44px] [mask-image:radial-gradient(70%_60%_at_50%_40%,black,transparent)]"
      />
      <div className="relative mt-auto grid max-w-120 gap-5">
        <SiteMark
          className="size-11"
          hole="size-4 rounded-[4px] bg-[#0b0d12]"
        />
        {name && (
          <p className="font-[600] text-[32px] text-white leading-[1.1] tracking-[-0.03em]">
            {name}
          </p>
        )}
        {summary && (
          <p className="text-[16px] text-white/70 leading-[1.55]">{summary}</p>
        )}
      </div>
    </aside>
  );
}

/**
 * Sign-in and sign-up: the form on the left under the site's brand, the
 * site's own words on the right. On small screens only the form shows,
 * with nothing above the fold but it.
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
        <Logo className="self-start" />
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
        </p>
      </main>
      <BrandPanel />
    </div>
  );
}
