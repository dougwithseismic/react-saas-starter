/*
 * The public site: the published page for the address, between the shared
 * header and footer, each rendered read-only from the same blocks the editor
 * uses. An address with no page shows the "not-found" page.
 */
import { Editor, Frame } from "@craftjs/core";
import {
  type NavMode,
  opensAdmin,
  type PageContent,
  withoutSitePartBlocks,
} from "@repo/contracts";
import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { Link, useRouterState } from "@tanstack/react-router";
import { lazy, type ReactNode, Suspense, useEffect } from "react";
import { sessionOptions } from "../auth/queries";
import {
  assignOptions,
  experimentIdsFor,
  previewFromSearch,
} from "../experiments/runtime";
import { ExperimentContext } from "../experiments/split-test";
import { SiteContext } from "./kit/editable";
import { upgradeContent } from "./primitives";
import { siteOptions } from "./queries";
import { resolver } from "./resolver";

// Editing tools load only for admins; visitors never download them.
const LiveSite = lazy(() => import("./live-editor"));

function descriptionTag() {
  let meta = document.querySelector<HTMLMetaElement>(
    'meta[name="description"]',
  );
  if (!meta) {
    meta = document.createElement("meta");
    meta.name = "description";
    document.head.append(meta);
  }
  return meta;
}

function Content({ content }: { content: PageContent }) {
  return (
    <Editor resolver={resolver} enabled={false}>
      <Frame data={JSON.stringify(upgradeContent(content))} />
    </Editor>
  );
}

/** Before the template is installed: say how to get a site. */
function NoSite() {
  return (
    <main id="main-content" className="page">
      <h1>There is no site yet</h1>
      <p>
        Sign in as an admin and install the site template from Admin → Pages.
      </p>
      <Link to="/admin/pages">Open pages</Link>
    </main>
  );
}

export default function SiteView(): ReactNode {
  const pathname: string = useRouterState({
    select: (state) => state.location.pathname,
  });
  const search: string = useRouterState({
    select: (state) => state.location.searchStr,
  });
  const { data } = useSuspenseQuery(siteOptions(pathname));
  // The loader has already fetched the visitor's variants.
  const experimentIds = experimentIdsFor(data?.experiments ?? [], search);
  const assigned = useQuery({
    ...assignOptions(experimentIds, previewFromSearch(search)),
    enabled: experimentIds.length > 0,
  });
  const assignments = assigned.data ?? [];
  const pageVariant = assignments.find(
    (assignment) => assignment.kind === "page" && assignment.content,
  );
  const variants = Object.fromEntries(
    assignments.map((assignment) => [assignment.experimentId, assignment.key]),
  );
  const session = useQuery(sessionOptions);
  const admin = opensAdmin(session.data?.user.role);
  useEffect(() => {
    if (!data) return;
    const meta = descriptionTag();
    document.title = data.page.title;
    meta.content = data.page.description;
  }, [data]);
  // A missing address keeps its 404 meaning for crawlers.
  useEffect(() => {
    if (!data?.missing) return;
    const robots = document.createElement("meta");
    robots.name = "robots";
    robots.content = "noindex";
    document.head.append(robots);
    return () => robots.remove();
  }, [data?.missing]);
  if (!data) return <NoSite />;
  const nav =
    (data.page.content.ROOT?.props.nav as NavMode | undefined) ?? "light";
  const site = (
    <ExperimentContext.Provider value={variants}>
      {data.header && (
        <SiteContext.Provider value={{ nav, part: true }}>
          <Content
            key={`header-${data.header.publishedAt}`}
            content={data.header.content}
          />
        </SiteContext.Provider>
      )}
      <SiteContext.Provider value={{ nav, part: false }}>
        <main id="main-content">
          <Content
            key={`${data.page.slug}-${data.page.publishedAt}-${JSON.stringify(variants)}`}
            content={withoutSitePartBlocks(
              pageVariant?.content ?? data.page.content,
            )}
          />
        </main>
      </SiteContext.Provider>
      {data.footer && (
        <SiteContext.Provider value={{ nav, part: true }}>
          <Content
            key={`footer-${data.footer.publishedAt}`}
            content={data.footer.content}
          />
        </SiteContext.Provider>
      )}
    </ExperimentContext.Provider>
  );
  // A variant preview shows the page as that variant's visitors see it;
  // the editing tools would edit the page itself, not the variant.
  if (!admin || previewFromSearch(search)) return site;
  return (
    <Suspense fallback={site}>
      <LiveSite key={pathname} data={data} nav={nav}>
        {site}
      </LiveSite>
    </Suspense>
  );
}
