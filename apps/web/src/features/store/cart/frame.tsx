/*
 * The cart and checkout pages sit inside the site's own header and footer,
 * from the published home page (the same blocks the editor uses), around a
 * `.site` page so the template's type, colours and breakpoints apply. They
 * open on white, so the header takes its light bar with a spacer under it.
 */
import type { PageContent } from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { chromePath } from "../../answers/queries";
import { SiteContext } from "../../site/kit/editable";
import { Content } from "../../site/page";
import { siteOptions } from "../../site/queries";
import "../../site/kit/site.css";
import "../store.css";
import "./cart.css";

const part = { nav: "light", part: true } as const;

function Part({ content }: { content: PageContent }) {
  return (
    <SiteContext.Provider value={part}>
      <Content content={content} />
    </SiteContext.Provider>
  );
}

export function StoreFrame({ children }: { children: ReactNode }) {
  const site = useQuery(siteOptions(chromePath())).data;
  return (
    <>
      {site?.header && (
        <Part
          key={`header-${site.header.publishedAt}`}
          content={site.header.content}
        />
      )}
      <main id="main-content" className="site @container/page w-full">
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
