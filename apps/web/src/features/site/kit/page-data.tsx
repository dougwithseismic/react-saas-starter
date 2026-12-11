import {
  boundField,
  coursePageData,
  type FieldUse,
  fieldValue,
  hiddenNote,
  isSafeUrl,
  newsletterPageData,
  type PageData,
  type PageProduct,
  type SiteAnswer,
  type SiteBooking,
  type SiteCourse,
  type SiteEvents,
  type SiteNewsletter,
  type SiteStore,
  type SiteTerm,
  storePageData,
} from "@repo/contracts";
import { createContext, type ReactNode, useContext, useMemo } from "react";

const PageDataContext = createContext<PageData | undefined>(undefined);

/**
 * The items this page shows, for the fields in its layers (PRD 155): the
 * event on an event's page, the product or category on a store page (PRD
 * 156), the post and its first author on a post's page (PRD 156, part B),
 * the course on a course's page (part C1), the booking type at
 * /book/<slug> (part D), or the one the editor previews. Its own context,
 * set once per item, so layers don't redraw with the rest of the site's.
 * Inside another (a
 * block showing an item picked in its panel: `product`), the items it
 * doesn't set stay the page's.
 */
export function PageDataProvider({
  events,
  store,
  product,
  newsletter,
  course,
  booking,
  answer,
  term,
  children,
}: {
  events?: SiteEvents | undefined;
  store?: SiteStore | undefined;
  product?: PageProduct | undefined;
  newsletter?: SiteNewsletter | undefined;
  course?: SiteCourse | undefined;
  /** A booking type's page's type (PRD 156, part D). */
  booking?: SiteBooking | undefined;
  /** An answer's page's answer (PRD 159, part A). */
  answer?: SiteAnswer | undefined;
  /** A glossary term's page's term (PRD 159, part A). */
  term?: SiteTerm | undefined;
  children: ReactNode;
}) {
  const outer = useContext(PageDataContext);
  const event = events?.kind === "event" ? events.event : undefined;
  const data = useMemo(() => {
    const own: PageData = {
      ...(event ? { event } : {}),
      ...storePageData(store),
      ...(product ? { product } : {}),
      ...newsletterPageData(newsletter),
      ...coursePageData(course),
      ...(booking ? { booking } : {}),
      ...(answer ? { answer } : {}),
      ...(term ? { term } : {}),
    };
    if (!outer) return Object.keys(own).length ? own : undefined;
    return Object.keys(own).length ? { ...outer, ...own } : outer;
  }, [outer, event, store, product, newsletter, course, booking, answer, term]);
  return (
    <PageDataContext.Provider value={data}>{children}</PageDataContext.Provider>
  );
}

export const usePageData = () => useContext(PageDataContext);

/**
 * A prop that may be bound to a field (an Image's `{event.cover}`, a
 * Button's `{event.register}`): its value on this page, the field, and why
 * it's hidden on the site when the item has none. A filled-in address is
 * checked as a typed one is when it's saved.
 */
export function useBoundValue(raw: string | undefined): {
  value: string;
  use?: FieldUse;
  hidden?: string;
} {
  const data = usePageData();
  const use = boundField(raw);
  if (!use) return { value: raw ?? "" };
  const value = fieldValue(use, data);
  if (value === undefined) return { value: "", use };
  if (value === "")
    return { value, use, hidden: use.field && hiddenNote([use.field]) };
  return { value: isSafeUrl(value) ? value : "", use };
}

/**
 * A link's or picture's address with its field filled in: where every site
 * link (`SiteLink`) and picture (`useMediaImage`) ends up, so any block's
 * link or image can come from the page's item.
 */
export const useFieldUrl = (raw: string) => useBoundValue(raw).value;
