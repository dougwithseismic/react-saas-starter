/*
 * The frame every tools page shares: the site's header and footer, the
 * site's look, and the Book a call section from the contact page, carrying
 * what the page adds to the booking notes. The frame is built once per site
 * load, so typing into a tool re-renders only the tool.
 */
import { buildContent, type PageContent } from "@repo/contracts";
import { useSuspenseQuery } from "@tanstack/react-query";
import { type ReactNode, useMemo } from "react";
import { BookingContext } from "../site/blocks/book-call";
import { SiteContext } from "../site/kit/editable";
import { Content } from "../site/page";
import { type SiteResult, siteOptions } from "../site/queries";
import { templateProps } from "../site/registry";
import { toolSitePath } from "./routes";
import "./tools.css";

const part = { nav: "light", part: true } as const;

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
