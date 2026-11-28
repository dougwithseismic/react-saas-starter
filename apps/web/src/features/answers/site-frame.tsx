/*
 * The answers pages sit inside the site's own header and footer, rendered
 * read-only from the published home page's response (the same blocks the
 * page editor uses), around a `.site` page so the template's type, colours
 * and container breakpoints apply.
 */
import { Editor, Frame } from "@craftjs/core";
import type { PageContent } from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { SiteContext } from "../site/kit/editable";
import { upgradeContent } from "../site/primitives";
import { siteOptions } from "../site/queries";
import { resolver } from "../site/resolver";

function Part({ content }: { content: PageContent }) {
  return (
    <SiteContext.Provider value={{ nav: "light", part: true }}>
      <Editor resolver={resolver} enabled={false}>
        <Frame data={JSON.stringify(upgradeContent(content))} />
      </Editor>
    </SiteContext.Provider>
  );
}

export function AnswersFrame({ children }: { children: ReactNode }) {
  // The loader has fetched it; a site without a home page has no chrome.
  const site = useQuery(siteOptions("/")).data;
  return (
    <>
      {site?.header && (
        <Part
          key={`header-${site.header.publishedAt}`}
          content={site.header.content}
        />
      )}
      <main id="main-content" className="site answers @container/page w-full">
        {children}
      </main>
      {site?.footer && (
        <Part
          key={`footer-${site.footer.publishedAt}`}
          content={site.footer.content}
        />
      )}
    </>
  );
}
