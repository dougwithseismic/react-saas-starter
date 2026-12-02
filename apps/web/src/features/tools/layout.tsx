/*
 * The frame every tools page shares: the site's header and footer, the
 * site's look, and the Book a call section from the contact page, carrying
 * what the page adds to the booking notes. Every tools page opens on the
 * inner pages' dark hero, so the header floats over it ("transparent": no
 * spacer under the bar). The frame is built once per site load, so typing
 * into a tool re-renders only the tool.
 */
import { buildContent, type PageContent } from "@repo/contracts";
import { useSuspenseQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { type ReactNode, useMemo } from "react";
import { BookingContext } from "../site/blocks/book-call";
import { HeroBadge } from "../site/blocks/pages/shared";
import { SiteContext } from "../site/kit/editable";
import { Content } from "../site/page";
import { type SiteResult, siteOptions } from "../site/queries";
import { templateProps } from "../site/template-props";
import { toolSitePath } from "./routes";
import "../site/blocks/marketing.css";
import "./tools.css";

const part = { nav: "transparent", part: true } as const;

/** A button's label, rolling up to a copy of itself in hover (the kit's). */
export function Roll({ children }: { children: string }) {
  return (
    <span className="site-roll">
      <span className="site-roll-inner">
        <span>{children}</span>
        <span aria-hidden="true">{children}</span>
      </span>
    </span>
  );
}

/**
 * The tools pages' hero: the inner pages' dark band, with the breadcrumb
 * (links, then where this page is, dot-separated), the Tanker title and the
 * mark after it, a line of text and anything under them.
 */
export function ToolsHero({
  trail = [],
  current,
  title,
  titleClass = "t-hero",
  lead,
  children,
}: {
  trail?: { name: string; to: string }[];
  current: string;
  title: string;
  titleClass?: string;
  lead?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className="pages-hero">
      <div className="site-wrap">
        <div className="mk-hero-wrap site-appear site-appear-grow">
          <nav aria-label="Breadcrumb">
            <ol className="mk-crumbs">
              {trail.map((crumb) => (
                <li key={crumb.to} className="flex items-center gap-2">
                  <Link to={crumb.to}>{crumb.name}</Link>
                  <span aria-hidden="true" className="mk-crumbs-dot" />
                </li>
              ))}
              <li aria-current="page">{current}</li>
            </ol>
          </nav>
          <div className="mk-hero-title tools-hero-title">
            <h1 className={titleClass}>{title}</h1>
            <HeroBadge />
          </div>
          {lead && <p className="t-lg mk-hero-text">{lead}</p>}
          {children}
        </div>
      </div>
    </header>
  );
}

/** A published part (header, footer, a section) outside a stored page. */
function Part({ content }: { content: PageContent }) {
  return (
    <SiteContext.Provider value={part}>
      <Content content={content} />
    </SiteContext.Provider>
  );
}

/** The contact page's Book a call section, or the template's when it has none. */
function bookingContent(data: SiteResult): PageContent {
  const node = Object.values(data?.page.content ?? {}).find(
    (candidate) => candidate.type.resolvedName === "BookCall",
  );
  const props = node?.props ?? templateProps("BookCall");
  return buildContent([{ block: "BookCall", props }], { nav: "light" });
}

type Booking = { slug?: string; notes?: () => string };

export function ToolsLayout({
  booking,
  children,
  after,
}: {
  /** Keep it stable (memoised) so the section doesn't re-render. */
  booking: Booking;
  children: ReactNode;
  /** Outside the page container: fixed bars that follow the window. */
  after?: ReactNode;
}) {
  const { data } = useSuspenseQuery(siteOptions(toolSitePath));
  const header = useMemo(
    () =>
      data?.header && (
        <Part
          key={`header-${data.header.publishedAt}`}
          content={data.header.content}
        />
      ),
    [data],
  );
  const footer = useMemo(
    () =>
      data?.footer && (
        <Part
          key={`footer-${data.footer.publishedAt}`}
          content={data.footer.content}
        />
      ),
    [data],
  );
  const section = useMemo(
    () => (
      <BookingContext.Provider value={booking}>
        <Part content={bookingContent(data)} />
      </BookingContext.Provider>
    ),
    [data, booking],
  );
  return (
    <>
      {header}
      <main id="main-content">
        <div className="site @container/page tools-page w-full">{children}</div>
        {section}
        {after && <div className="site tools-page">{after}</div>}
      </main>
      {footer}
    </>
  );
}
