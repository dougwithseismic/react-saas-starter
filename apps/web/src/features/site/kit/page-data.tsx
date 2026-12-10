import {
  boundField,
  type FieldUse,
  fieldValue,
  hiddenNote,
  isSafeUrl,
  type PageData,
  type SiteEvents,
} from "@repo/contracts";
import { createContext, type ReactNode, useContext, useMemo } from "react";

const PageDataContext = createContext<PageData | undefined>(undefined);

/**
 * The item this page shows, for the fields in its layers (PRD 155): the
 * event on an event's page, or the one the editor previews. Its own context,
 * set once per event, so layers don't redraw with the rest of the site's.
 */
export function PageDataProvider({
  events,
  children,
}: {
  events: SiteEvents | undefined;
  children: ReactNode;
}) {
  const event = events?.kind === "event" ? events.event : undefined;
  const data = useMemo(() => (event ? { event } : undefined), [event]);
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
 * link or image can come from the event.
 */
export const useFieldUrl = (raw: string) => useBoundValue(raw).value;
