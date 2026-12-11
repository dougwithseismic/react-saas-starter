/*
 * A page's draft drawn in Admin → Design's own page (PRD 107, part B), for
 * the previews that show its first screen: the Pages list, the map's cards
 * and the page map's. The draft frame (draft-frame.tsx) draws the same
 * draft in an iframe, which boots the whole app per page; here every
 * preview shares the page's app, its draft queries and one copy of the
 * site's styles. Only the top of the page is drawn: the header and the
 * first blocks, more until they fill the preview, and the footer once the
 * whole page fits. Motion is drawn at rest (StillMotion), as a picture,
 * and so is CSS motion (`data-still` in site.css): an animation left running
 * keeps the canvas re-layering its drafts on every frame of a pan.
 */
import {
  answerPageSlugs,
  bookingPageSlugs,
  designSourceOf,
  glossaryPageSlugs,
  isEventDesignSlug,
  type NavMode,
  newsletterPageSlugs,
  type PageContent,
  type SiteCourse,
  type SiteEvents,
  type SiteStore,
  type SiteStyles,
  sitePartSlugs,
  siteStylesCss,
  storePageKindOf,
  withoutSitePartBlocks,
} from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import {
  type CSSProperties,
  useEffect,
  useInsertionEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { sampleAnswer } from "../answers/blocks/sample";
import { sampleBooking } from "../bookings/blocks/sample";
import { editorSampleSite } from "../courses/sample";
import { sampleSiteEvents } from "../events/queries";
import { ExperimentContext } from "../experiments/split-test";
import { sampleTerm } from "../glossary/blocks/sample";
import { sampleSiteNewsletter } from "../newsletter/blocks/sample";
import { SiteContext } from "../site/kit/editable";
import { MediaContext } from "../site/kit/media";
import { StillMotion } from "../site/kit/motion";
import { PageDataProvider } from "../site/kit/page-data";
import { Content } from "../site/page";
import { siteStylesOptions } from "../site-styles/queries";
import { SiteStylesContext } from "../site-styles/sheet";
import { sampleStoreIn, useStoreCurrency } from "../store/blocks/sample";
import { DrawBoundary } from "./draft-frame";
import { instanceContent, pageTop, rootBlocks } from "./instance";
import { designDraftOptions } from "./queries";

const noTests = {};
/** Blocks drawn first, and how many more each time the top falls short. */
const firstBlocks = 3;
const moreBlocks = 3;

// One <style> for the site's draft styles, however many previews show them.
const sheets = new Map<string, { element: HTMLStyleElement; users: number }>();

function SharedSiteSheet({ styles }: { styles: SiteStyles | null }) {
  const css = useMemo(() => (styles ? siteStylesCss(styles) : ""), [styles]);
  useInsertionEffect(() => {
    if (!css) return;
    let sheet = sheets.get(css);
    if (!sheet) {
      const element = document.createElement("style");
      element.dataset.siteStyles = "design";
      element.textContent = css;
      document.head.append(element);
      sheet = { element, users: 0 };
      sheets.set(css, sheet);
    }
    const held = sheet;
    held.users += 1;
    return () => {
      held.users -= 1;
      if (held.users > 0) return;
      held.element.remove();
      sheets.delete(css);
    };
  }, [css]);
  return null;
}

export default function DraftPreview({
  page: pageId,
  node,
  events: given,
  store: givenStore,
  course: givenCourse,
  height,
  onDrawn,
  onError,
}: {
  /** The page's id. */
  page: string;
  /** One block of it; the top of the page when left out. */
  node?: string;
  /**
   * The item its fields are filled in with (PRD 155): an event design
   * draws the sample event when left out.
   */
  events?: SiteEvents;
  /**
   * The product or category a store page or design is filled in with (PRD
   * 156): the made-up product, or /shop, when left out.
   */
  store?: SiteStore;
  /**
   * The course a course design is filled in with (PRD 156, part C2): the
   * sample course when left out.
   */
  course?: SiteCourse;
  /** How much of it the preview shows, in CSS pixels at a desktop's width. */
  height: number;
  /** Called once what's drawn has settled: the draft, its styles, its blocks. */
  onDrawn: () => void;
  onError: (message: string) => void;
}) {
  const draft = useQuery(designDraftOptions(pageId));
  const styles = useQuery(siteStylesOptions);
  const data = draft.data;
  const media = useMemo(() => ({ entries: data?.media ?? {} }), [data?.media]);
  const instance = useMemo(
    () => (data && node ? instanceContent(data.page.content, node) : null),
    [data, node],
  );
  const missing = Boolean(data && node && !instance);
  const part = Boolean(data && sitePartSlugs.includes(data.page.slug));
  // The store's pages are drawn with the made-up product, and /shop (PRD
  // 156), in the store's currency.
  const kind = data && storePageKindOf(data.page.slug);
  const currency = useStoreCurrency(!!kind && !givenStore);
  const body = useMemo(
    () => (data ? withoutSitePartBlocks(data.page.content) : null),
    [data],
  );
  const blocks = body ? rootBlocks(body) : 0;
  const [count, setCount] = useState(firstBlocks);
  const whole = count >= blocks;
  const top = useMemo(
    () => (body && !whole ? pageTop(body, count) : body),
    [body, count, whole],
  );
  const box = useRef<HTMLDivElement>(null);
  const said = useRef({ onDrawn, onError });
  said.current = { onDrawn, onError };

  useEffect(() => {
    if (draft.isError) said.current.onError(draft.error.message);
    else if (missing)
      said.current.onError("This block isn't on the page's draft any more");
  }, [draft.isError, draft.error, missing]);

  // Drawn once the draft and the site's styles are in and the blocks have
  // had a frame to lay out: Craft draws its tree after its first render. A
  // top that doesn't fill the preview draws more of the page first.
  const settled = Boolean(data) && !styles.isPending && !missing;
  // biome-ignore lint/correctness/useExhaustiveDependencies: each new top (count) is measured again
  useEffect(() => {
    if (!settled) return;
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => {
        const short = (box.current?.offsetHeight ?? 0) < height;
        if (short && !node && !part && !whole)
          setCount((now) => now + moreBlocks);
        else said.current.onDrawn();
      });
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
    };
  }, [settled, height, node, part, whole, count]);

  if (draft.isError)
    return (
      <p role="alert" className="p-6 text-destructive">
        This page couldn't be drawn: {draft.error.message}
      </p>
    );
  if (!data || !top) return null;
  if (missing)
    return (
      <p role="alert" className="p-6 text-muted-foreground">
        This block isn't on the page's draft any more.
      </p>
    );
  const nav =
    (data.page.content.ROOT?.props.nav as NavMode | undefined) ?? "light";
  const events =
    given ?? (isEventDesignSlug(data.page.slug) ? sampleSiteEvents : undefined);
  const store =
    givenStore ?? (kind ? sampleStoreIn(kind, currency) : undefined);
  // The Post page is drawn with the sample issue (PRD 156, part B).
  const newsletter =
    data.page.slug === newsletterPageSlugs.post
      ? sampleSiteNewsletter
      : undefined;
  // The Course page and course designs with the sample course (PRD 156,
  // parts C1 and C2).
  const course =
    givenCourse ??
    (designSourceOf(data.page.slug) === "course"
      ? editorSampleSite
      : undefined);
  // The Booking type page with the made-up type (PRD 156, part D).
  const booking =
    data.page.slug === bookingPageSlugs.type ? sampleBooking : undefined;
  // The Answer and Glossary term pages with their samples (PRD 159, part A).
  const answer =
    data.page.slug === answerPageSlugs.answer ? sampleAnswer : undefined;
  const term =
    data.page.slug === glossaryPageSlugs.term ? sampleTerm : undefined;
  const drawn = (key: string, content: PageContent, asPart: boolean) => (
    <SiteContext.Provider
      value={{
        nav,
        part: asPart,
        preview: true,
        ...(events && !asPart ? { events } : {}),
        ...(store && !asPart ? { store } : {}),
        ...(newsletter && !asPart ? { newsletter } : {}),
        ...(course && !asPart ? { course } : {}),
      }}
    >
      <Content key={key} content={content} />
    </SiteContext.Provider>
  );
  const draftStyles = styles.data?.draft ?? null;
  return (
    <DrawBoundary
      what="page"
      onError={(message) => said.current.onError(message)}
    >
      <SiteStylesContext.Provider value={draftStyles}>
        <SharedSiteSheet styles={draftStyles} />
        <MediaContext.Provider value={media}>
          <PageDataProvider
            events={events}
            store={store}
            newsletter={newsletter}
            course={course}
            booking={booking}
            answer={answer}
            term={term}
          >
            {/* Split tests show their first variant; no one is assigned. */}
            <ExperimentContext.Provider value={noTests}>
              <StillMotion>
                <div
                  ref={box}
                  // CSS motion stops too (site.css): a picture runs nothing.
                  data-still=""
                  // A full-screen block is as tall as the preview, as it is
                  // in a frame that size.
                  style={{ "--site-screen": `${height}px` } as CSSProperties}
                >
                  {instance ? (
                    // A block on its own is as tall as it is, as a shared part.
                    drawn(`node-${node}`, instance, true)
                  ) : part ? (
                    drawn("part", data.page.content, true)
                  ) : (
                    <>
                      {data.header &&
                        drawn("header", data.header.content, true)}
                      <div data-draft-page={pageId}>
                        {drawn(`page-${count}`, top, false)}
                      </div>
                      {whole &&
                        data.footer &&
                        drawn("footer", data.footer.content, true)}
                    </>
                  )}
                </div>
              </StillMotion>
            </ExperimentContext.Provider>
          </PageDataProvider>
        </MediaContext.Provider>
      </SiteStylesContext.Provider>
    </DrawBoundary>
  );
}
