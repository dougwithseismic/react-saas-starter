/*
 * The in-place overlays (PRD 95) on an address the site's own pages don't
 * answer, like a doc or an answer (PRD 106): what its pages put there,
 * drawn at the end, after the text. The route's loader fetches them and
 * their forms with the page (`ensureInPlaceAt`, in-place-queries.ts), so
 * they're whole in the server's HTML and nothing jumps as it hydrates; an
 * address with none draws nothing.
 */
import { useQuery } from "@tanstack/react-query";
import { SiteContext } from "../kit/editable";
import { visitorResolver } from "../visitor-resolver";
import { InPlaceView } from "./in-place";
import { inPlaceAtOptions } from "./in-place-queries";

export function InPlaceAt({
  path,
  language,
}: {
  path: string;
  language?: string | null;
}) {
  const placed = useQuery(inPlaceAtOptions(path, language)).data?.inPlace;
  if (!placed?.length) return null;
  return (
    <SiteContext.Provider
      value={{ nav: "light", part: false, language: language ?? undefined }}
    >
      {placed.map((overlay) => (
        <InPlaceView
          key={overlay.id}
          overlay={overlay}
          resolver={visitorResolver}
        />
      ))}
    </SiteContext.Provider>
  );
}
