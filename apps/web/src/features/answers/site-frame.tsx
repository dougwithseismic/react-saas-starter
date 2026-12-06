/*
 * The answers pages sit inside the site's own header and footer, rendered
 * read-only from the published home page's response (the same blocks the
 * page editor uses), around a `.site` page so the template's type, colours
 * and container breakpoints apply. Every answers page opens on a dark hero,
 * so the header floats over it ("transparent": no spacer under the bar). A
 * translation (PRD 60) takes the header and footer from the home page in its
 * language, where there's one, and passes its languages to the footer's
 * language switcher. An admin gets the Stats switch on the measured videos
 * in a doc or an answer (PRD 132), as on a site page.
 */
import { Editor, Frame } from "@craftjs/core";
import {
  opensAdmin,
  type PageAlternate,
  type PageContent,
} from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { useHydrated } from "../../lib/ssr";
import { sessionOptions } from "../auth/queries";
import { useDocumentLanguage } from "../site/document-language";
import { SiteContext } from "../site/kit/editable";
import { InPlaceAt } from "../site/overlays/in-place-at";
import { upgradeContent } from "../site/primitives";
import { siteOptions } from "../site/queries";
import { resolver } from "../site/resolver";
import { VideoInsightsFor } from "../video/measured";
import { chromePath } from "./queries";

function Part({
  content,
  languages,
  language,
}: {
  content: PageContent;
  languages?: PageAlternate[];
  language?: string;
}) {
  return (
    <SiteContext.Provider
      value={{ nav: "transparent", part: true, languages, language }}
    >
      <Editor resolver={resolver} enabled={false}>
        <Frame data={JSON.stringify(upgradeContent(content))} />
      </Editor>
    </SiteContext.Provider>
  );
}

export function AnswersFrame({
  children,
  language,
  alternates,
  inPlace,
}: {
  children: ReactNode;
  /** A translation's language, or none for the original. */
  language?: string | null;
  /** Every language the page is in, for the language switcher. */
  alternates?: PageAlternate[];
  /**
   * Its address, when overlays can be set in place on it (a doc, an
   * answer: PRD 106): they're drawn at the end of the page.
   */
  inPlace?: string;
}) {
  // The loader has fetched it; a site without a home page has no chrome.
  const site = useQuery(siteOptions(chromePath(language))).data;
  // The page's own language, so the switcher marks the right one.
  const current =
    language ?? alternates?.find((alternate) => alternate.isDefault)?.language;
  useDocumentLanguage(language);
  const admin = opensAdmin(useQuery(sessionOptions).data?.user.role);
  const hydrated = useHydrated();
  return (
    <>
      {site?.header && (
        <Part
          key={`header-${language ?? ""}-${site.header.publishedAt}`}
          content={site.header.content}
          languages={alternates}
          language={current}
        />
      )}
      <main id="main-content" className="site answers @container/page w-full">
        <VideoInsightsFor on={hydrated && admin}>{children}</VideoInsightsFor>
        {inPlace && <InPlaceAt path={inPlace} language={language} />}
      </main>
      {site?.footer && (
        <Part
          key={`footer-${language ?? ""}-${site.footer.publishedAt}`}
          content={site.footer.content}
          languages={alternates}
          language={current}
        />
      )}
    </>
  );
}
