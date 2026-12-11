/*
 * The public site: the published page for the address, between the shared
 * header and footer, each rendered read-only from the same blocks the editor
 * uses. An address with no page shows the "not-found" page.
 */
import { Editor, Frame } from "@craftjs/core";
import {
  homeSlug,
  isReadOnly,
  localisedPath,
  type NavMode,
  opensAdmin,
  overlayAddressParam,
  overlayPreviewParam,
  type PageContent,
  pagePath,
  pageText,
  paywallResumeParam,
  paywallReturnParam,
  roleSeesRealSite,
  type SiteCourse,
  type SitePaywall,
  withInPlaceOverlays,
  withoutSitePartBlocks,
} from "@repo/contracts";
import {
  useQuery,
  useQueryClient,
  useSuspenseQuery,
} from "@tanstack/react-query";
import { Link, useMatch, useRouterState } from "@tanstack/react-router";
import {
  lazy,
  type ReactNode,
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { analytics } from "../../lib/analytics";
import { useConsent } from "../../lib/consent";
import { useHydrated } from "../../lib/ssr";
import { noteVisit } from "../../lib/visit";
import { noteExperiments } from "../../lib/web-vitals";
import { useUiStore } from "../../stores/ui-store";
import { rememberLanding } from "../audience/api";
import { sessionOptions } from "../auth/queries";
import { LessonPlayer } from "../courses/lesson-player";
import {
  assignOptions,
  experimentIdsFor,
  previewFromSearch,
} from "../experiments/runtime";
import { ExperimentContext } from "../experiments/split-test";
import { GlossaryTerms } from "../glossary/links";
import { rememberLesson } from "../install/device";
import { useFetchedMedia } from "../media/editor-media";
import { breakOpened, newsletterBreakLock } from "../newsletter/blocks/data";
import { siteStylesOptions } from "../site-styles/queries";
import { SiteStylesContext, SiteStylesSheet } from "../site-styles/sheet";
import { VideoInsightsFor } from "../video/measured";
import { useSiteCode } from "./code";
import { ConsentBanner } from "./consent/banner";
import { useDocumentLanguage } from "./document-language";
import { SiteContext } from "./kit/editable";
import { MediaContext } from "./kit/media";
import { PageDataProvider } from "./kit/page-data";
import { type PreviewMarkMap, PreviewMarks } from "./kit/preview-marks";
import { useOverlayRequests, useOverlaysWanted } from "./overlays/context";
import { overlaysMayOpen } from "./overlays/facts";
import { InPlaceContext } from "./overlays/in-place";
import { BannerRoom, overlayRoomOn } from "./overlays/room";
import { PasswordGate } from "./password-gate";
import { pageOpened } from "./paywall/actions";
import { type PagePaywalls, PagePaywallsContext } from "./paywall/context";
import { PaywallReturn, type SealedLock, sealedLocks } from "./paywall/return";
import { upgradeContent } from "./primitives";
import { personaliseOptions, siteOptions } from "./queries";
import { footerSpotting, SpottingContext } from "./spotting/state";
import { SpotHost } from "./spotting/switch";
import { visitorResolver } from "./visitor-resolver";

// Editing tools load only for admins; visitors never download them.
const LiveSite = lazy(() => import("./live-editor"));
// Overlays (PRD 79, part C) load only on pages that carry one.
const OverlayRuntime = lazy(() => import("./overlays/runtime"));
// The test preview bar (PRD 84) loads only for admins.
const ExperimentPreviewBar = lazy(() => import("../experiments/preview-bar"));
// The site's status for admins while it isn't live (PRD 92). Not for the
// read-only demo, which sees what visitors see.
const SiteStatusPill = lazy(() => import("../site-status/site-pill"));

/** A course's lesson plays inside the lesson player (PRD 99); any other page is itself. */
function InPlayer({
  course,
  sealed,
  children,
}: {
  course: SiteCourse | undefined;
  sealed: boolean;
  children: ReactNode;
}) {
  if (course?.kind !== "lesson") return children;
  return (
    <LessonPlayer site={course} sealed={sealed}>
      {children}
    </LessonPlayer>
  );
}

export function Content({ content }: { content: PageContent }) {
  return (
    <Editor resolver={visitorResolver} enabled={false}>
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
  // The page this route shows, from its own match: the address changes as
  // soon as a navigation starts, while this page is still on screen. Read
  // from the address, this page asked for the next one's data before its
  // loader had it, suspended, and blanked the screen (the app's own
  // background, black in dark mode) until the next page arrived.
  const pathname = useMatch({
    strict: false,
    select: (match) => match.pathname,
  });
  const search: string = useRouterState({
    select: (state) =>
      state.location.pathname === pathname
        ? state.location.searchStr
        : (state.resolvedLocation?.searchStr ?? ""),
  });
  const { data } = useSuspenseQuery(siteOptions(pathname));
  // The loader has already fetched the visitor's variants.
  const experimentIds = experimentIdsFor(data?.experiments ?? [], search);
  const assigned = useQuery({
    ...assignOptions(experimentIds, previewFromSearch(search)),
    enabled: experimentIds.length > 0,
  });
  const assignments = assigned.data ?? [];
  // The variant an admin previews (PRD 84), and whether it's on the page.
  const [previewed] = Object.entries(previewFromSearch(search) ?? {});
  const preview = previewed
    ? { experimentId: previewed[0], key: previewed[1] }
    : null;
  const previewShown =
    !!preview &&
    assignments.some(
      (assignment) =>
        assignment.experimentId === preview.experimentId &&
        assignment.key === preview.key,
    );
  // The blocks the preview bar outlines; null for everyone else.
  const [previewMarks, setPreviewMarks] = useState<PreviewMarkMap | null>(null);
  const pageVariant = assignments.find(
    (assignment) => assignment.kind === "page" && assignment.content,
  );
  // An audience's content (PRD 49), unless a test of the page decides it.
  const personal = useQuery({
    ...personaliseOptions(data?.page.slug ?? ""),
    enabled: Boolean(data?.personalised) && !previewFromSearch(search),
  });
  // A test's control has no content of its own, so any page test's
  // assignment, control included, keeps the audience's content off.
  const testing = assignments.some((assignment) => assignment.kind === "page");
  const audience = testing ? null : (personal.data ?? null);
  const variants = Object.fromEntries(
    assignments.map((assignment) => [assignment.experimentId, assignment.key]),
  );
  // Speed samples from this page load count towards its tests' variants.
  const assignedIds = Object.keys(variants).join(",");
  useEffect(() => {
    noteExperiments(pathname, assignedIds ? assignedIds.split(",") : []);
  }, [pathname, assignedIds]);
  const session = useQuery(sessionOptions);
  const admin = opensAdmin(session.data?.user.role);
  // Only someone who can save edits gets the page's editing tools: a
  // read-only account (the shared demo, PRD 106) sees the site as a
  // visitor does.
  const editor = admin && !isReadOnly(session.data?.user.role);
  // The address being edited in place, so leaving it ends the edit.
  const [editingPath, setEditingPath] = useState<string | null>(null);
  const editing = editingPath === pathname;
  // The page's language (PRD 54): `<html lang>` for the browser and screen
  // readers. A translation is remembered so checkout opens in it; the
  // default language clears it, so Stripe picks from the browser.
  const language = data?.language;
  const languages = data?.missing ? undefined : data?.alternates;
  const translated = !!languages?.some(
    (alternate) => alternate.language === language && !alternate.isDefault,
  );
  const setSiteLanguage = useUiStore((state) => state.setSiteLanguage);
  useEffect(() => {
    if (!data || data.missing) return;
    setSiteLanguage(translated && language ? language : null);
  }, [data, translated, language, setSiteLanguage]);
  useDocumentLanguage(language);
  // The site's and the page's custom code (PRD 80), once the cookie banner
  // allows it (part D).
  useSiteCode(data?.code, useConsent().allowed);
  // Library images' sizes and placeholders, by id (PRD 75). The page's
  // entries cover its running and paused tests; a variant an admin
  // previews may be a draft test's, so its images are fetched as they show.
  const media = useFetchedMedia(data?.media, admin && !!preview);
  // Overlays draw in the browser only, so the server's HTML is the page.
  const hydrated = useHydrated();
  // Editing in place draws the page in the draft styles, as the full
  // editor's canvas does (PRD 77, part B); visitors get the published ones.
  const draftStyles = useQuery({
    ...siteStylesOptions,
    enabled: hydrated && editing && editor,
  });
  const previewOverlay = admin
    ? new URLSearchParams(search).get(overlayPreviewParam)
    : null;
  const overlays = data?.overlays ?? [];
  // A link to an overlay, the developer call, `?overlay=` or
  // `#overlay-name` opens one this page doesn't carry (PRD 88, part B):
  // the overlay code loads then, and not before.
  useOverlayRequests();
  const wanted = useOverlaysWanted();
  const hash: string = useRouterState({
    select: (state) => state.location.hash,
  });
  const addressed =
    hydrated &&
    (new URLSearchParams(search).has(overlayAddressParam) ||
      hash.startsWith("overlay-"));
  // None on the coming soon or maintenance page (PRD 92).
  const overlaysAllowed = !editing && !data?.locked && !data?.siteStatus;
  // The page's own load the overlay code only while one can still open
  // without a link (PRD 106): closed for good or shown enough, they don't.
  const carried = data?.overlays;
  // biome-ignore lint/correctness/useExhaustiveDependencies: weighed again on each page, whose overlays may be the same list
  const mayOpen = useMemo(
    () => hydrated && !!carried?.length && overlaysMayOpen(carried),
    [hydrated, carried, pathname],
  );
  const overlaysOn =
    overlaysAllowed && (mayOpen || !!previewOverlay || wanted || addressed);
  // Each page view counts towards overlay rules' visit facts, and the
  // first keeps where the visit came from for any form sent later, even one
  // that only appears pages on (an overlay).
  useEffect(() => {
    if (!data || data.missing) return;
    rememberLanding();
    noteVisit(pathname);
  }, [data, pathname]);
  // A top banner that makes room keeps it from the server's first paint.
  // As the server drew it: the room decides for itself whether it's due.
  const room =
    overlaysAllowed && !previewOverlay ? overlayRoomOn(overlays) : null;
  // What the page shows without a test, for the preview bar to compare with.
  const previewContents = useMemo(
    () =>
      data && {
        page: data.page.content,
        parts: [data.header?.content, data.footer?.content].filter(
          (content): content is PageContent => !!content,
        ),
      },
    [data],
  );
  // Members-only content (PRD 94): what's still locked for this visitor in
  // what the page shows (a test's variant, an audience's content or the
  // page), the header and the footer, and the paywalls the server chose
  // for them.
  const shownContent =
    pageVariant?.content ?? audience?.content ?? data?.page.content;
  // In-place overlays (PRD 95) stand where they sit in what the page
  // shows, whichever version that is.
  const inPlace = data?.inPlace;
  const mainContent = useMemo(
    () =>
      shownContent &&
      withInPlaceOverlays(
        withoutSitePartBlocks(shownContent),
        (inPlace ?? []).map((overlay) => ({
          id: overlay.id,
          at: overlay.settings.inPlace.at,
        })),
      ),
    [shownContent, inPlace],
  );
  // A newsletter post's paywall break (PRD 100) is one of the locks too.
  const breakLock = useMemo(
    () => newsletterBreakLock(data?.newsletter),
    [data],
  );
  const sealed = useMemo(
    () =>
      data && !data.locked
        ? [
            ...sealedLocks(data.header?.content),
            ...sealedLocks(shownContent),
            ...(breakLock ? [breakLock] : []),
            ...sealedLocks(data.footer?.content),
          ]
        : [],
    [data, shownContent, breakLock],
  );
  // The lesson they're reading stays on this device for the offline page
  // (PRD 102, part D): only one they can read in full, not a preview.
  useEffect(() => {
    const course = data?.course;
    if (!data || data.missing || data.locked || sealed.length || editing)
      return;
    if (course?.kind !== "lesson" || course.preview || !shownContent) return;
    rememberLesson({
      title: data.page.title,
      course: course.course?.title ?? "",
      path: pathname,
      text: pageText(shownContent),
    });
  }, [data, pathname, sealed, shownContent, editing]);
  // Soft content views for Event and Newsletter pages (PRD 162), once per item.
  const trackedItem = useRef<string | null>(null);
  useEffect(() => {
    if (!data || data.missing || editing) return;
    const event =
      data.events?.kind === "event" && !data.events.preview
        ? data.events.event
        : null;
    if (event) {
      const key = `event:${event.id}`;
      if (trackedItem.current !== key) {
        trackedItem.current = key;
        analytics.track("event_viewed", { event: event.id });
      }
      return;
    }
    const post =
      data.newsletter?.kind === "post" && !data.newsletter.preview
        ? data.newsletter.post
        : null;
    if (post) {
      const key = `post:${post.id}`;
      if (trackedItem.current !== key) {
        trackedItem.current = key;
        analytics.track("newsletter_post_viewed", {
          post: post.slug,
          paid: Boolean(post.paid),
        });
      }
    }
  }, [data, editing]);
  const variantPaywalls = pageVariant?.paywalls;
  const audiencePaywalls = audience?.paywalls;
  const client = useQueryClient();
  // What the page shows, as it is for them now: the page, and the variant
  // or audience content it shows instead. After checkout, or once "Free
  // with your email" opens it (part B).
  const reopen = () =>
    Promise.all([
      client.refetchQueries({ queryKey: siteOptions(pathname).queryKey }),
      pageVariant ? assigned.refetch() : null,
      audience ? personal.refetch() : null,
    ]);
  const reopenRef = useRef(reopen);
  reopenRef.current = reopen;
  const homePath = localisedPath(
    translated && language ? language : null,
    homeSlug,
  );
  const paywalls = useMemo((): PagePaywalls | null => {
    if (!data) return null;
    const byId = new Map<string, SitePaywall>();
    for (const paywall of [
      ...(data.paywalls ?? []),
      ...(variantPaywalls ?? []),
      ...(audiencePaywalls ?? []),
    ])
      byId.set(paywall.id, paywall);
    // One lock draws its paywall over the page: the page's own, else the
    // first that would, header first. The others show only their place.
    const overPage = (lock: SealedLock) =>
      !!lock.paywall &&
      byId.get(lock.paywall)?.settings.paywall.display === "page";
    const own = sealed.find((lock) => lock.page && overPage(lock));
    return {
      paywalls: [...byId.values()],
      pageTitle: data.page.title,
      path: pathname,
      dialog: (own ?? sealed.find(overPage))?.id ?? null,
      home:
        pathname === homePath
          ? null
          : { name: data.site?.name || "the home page", path: homePath },
      ...(data.meter ? { meter: data.meter } : {}),
      ...(data.timeZone ? { timeZone: data.timeZone } : {}),
      reopen: () => reopenRef.current(),
    };
  }, [data, pathname, sealed, variantPaywalls, audiencePaywalls, homePath]);
  const paywallParams = new URLSearchParams(search);
  const backFromPaywall =
    paywallParams.has(paywallReturnParam) ||
    paywallParams.has(paywallResumeParam);
  // Kept once it's there, so "You're in" stays after the page opens.
  const wantsPaywallReturn = sealed.length > 0 || backFromPaywall;
  const [paywallPath, setPaywallPath] = useState<string | null>(null);
  useEffect(() => {
    if (wantsPaywallReturn) setPaywallPath(pathname);
  }, [wantsPaywallReturn, pathname]);
  if (!data) return <NoSite />;
  const nav =
    (data.page.content.ROOT?.props.nav as NavMode | undefined) ?? "light";
  // Feature spotting (PRD 106): the footer's setting says whether the
  // site has it, for the Features menu's switch and the outlines too.
  const spotting = footerSpotting(data.footer?.content);
  // The glossary terms the page mentions (PRD 96); none on a translation.
  const site = (
    <SpottingContext.Provider value={spotting}>
      <GlossaryTerms terms={data.terms}>
        <PagePaywallsContext.Provider value={paywalls}>
          <InPlaceContext.Provider value={inPlace ?? null}>
            <MediaContext.Provider value={media}>
              <ExperimentContext.Provider value={variants}>
                <PreviewMarks.Provider value={admin ? previewMarks : null}>
                  <VideoInsightsFor on={hydrated && admin && !editing}>
                    {data.header && (
                      <SiteContext.Provider
                        value={{ nav, part: true, languages, language }}
                      >
                        <Content
                          key={`header-${language ?? ""}-${data.header.publishedAt}-${sealed.length}`}
                          content={data.header.content}
                        />
                      </SiteContext.Provider>
                    )}
                    <SiteContext.Provider
                      value={{
                        nav,
                        part: false,
                        languages,
                        language,
                        siteStatus: data.siteStatus,
                        store: data.store,
                        course: data.course,
                        community: data.community,
                        newsletter: data.newsletter,
                        events: data.events,
                      }}
                    >
                      <PageDataProvider
                        events={data.events}
                        store={data.store}
                        newsletter={data.newsletter}
                        course={data.course}
                        booking={data.booking}
                        answer={data.answer}
                        term={data.term}
                      >
                        <main id="main-content">
                          {data.locked ? (
                            <PasswordGate path={pathname} page={data.page} />
                          ) : (
                            <InPlayer
                              course={data.course}
                              sealed={sealed.some((lock) => lock.page)}
                            >
                              <Content
                                key={`${language ?? ""}-${data.page.slug}-${data.page.publishedAt}-${JSON.stringify(variants)}-${audience?.ruleId ?? ""}-${sealed.map((lock) => lock.id).join(",")}`}
                                content={
                                  mainContent ??
                                  withoutSitePartBlocks(data.page.content)
                                }
                              />
                            </InPlayer>
                          )}
                        </main>
                      </PageDataProvider>
                    </SiteContext.Provider>
                    {data.footer && (
                      <SiteContext.Provider
                        value={{ nav, part: true, languages, language }}
                      >
                        <Content
                          key={`footer-${language ?? ""}-${data.footer.publishedAt}-${sealed.length}`}
                          content={data.footer.content}
                        />
                      </SiteContext.Provider>
                    )}
                  </VideoInsightsFor>
                </PreviewMarks.Provider>
              </ExperimentContext.Provider>
            </MediaContext.Provider>
          </InPlaceContext.Provider>
        </PagePaywallsContext.Provider>
      </GlossaryTerms>
      {/* Its outlines, once `?spot=1` is on. */}
      <SpotHost editing={editing} />
    </SpottingContext.Provider>
  );
  // A variant preview shows the page as that variant's visitors see it;
  // the editing tools would edit the page itself, not the variant. A
  // translation is edited in the full editor, not in place.
  // Nor the coming soon or maintenance page shown instead of the page
  // (PRD 92): it's edited from Admin → Pages.
  const showing = data.siteStatus?.mode ?? null;
  // Only once hydrated, like the preview bar and the status pill: the
  // server renders a page without the session, and the session can arrive
  // before the page's own Suspense boundary hydrates, so an admin's tools
  // there would be markup the server never sent (React's #418).
  const tools =
    hydrated &&
    editor &&
    !previewFromSearch(search) &&
    !translated &&
    !data.locked &&
    !showing;
  // The page keeps one place in the tree whoever is looking: the admin tools
  // render beside it, never around it. Wrapping it once the session, the
  // tools' code or the page list arrived moved it, so React drew the whole
  // page again each time and every entrance played over.
  const styles =
    (editing && tools && draftStyles.data?.draft) || data.site?.styles;
  return (
    // The published styles (PRD 77, part B), or the draft while the page is
    // edited in place, and for the editing tools' pickers. Always here, so
    // the page's place in the tree never moves.
    <SiteStylesContext.Provider value={styles ?? null}>
      <SiteStylesSheet styles={styles} />
      {room && <BannerRoom key={pathname} overlay={room} nav={nav} />}
      {editing && tools ? null : site}
      {!editing && <ConsentBanner consent={data.site?.consent} />}
      {hydrated &&
        !data.locked &&
        !editing &&
        (wantsPaywallReturn || paywallPath === pathname) && (
          <PaywallReturn
            key={pathname}
            sealed={sealed.length > 0}
            paywall={
              (sealed.find((lock) => lock.page) ?? sealed[0])?.paywall ?? null
            }
            check={() =>
              // The page's access check doesn't know a post's break.
              breakLock
                ? breakOpened(breakLock.rule)
                : pageOpened(pathname, sealed)
            }
            reopen={reopen}
            signedOutCopy={!!data.paywalled && data.signedIn === false}
            // Sealed without asking the meter (the server's shared render):
            // asked once more, so a free read left opens it.
            uncounted={
              sealed.some((lock) => "meter" in lock && lock.meter) &&
              !data.meter
            }
          />
        )}
      {hydrated && overlaysOn && (
        // Images and split tests inside overlays work as on the page.
        <MediaContext.Provider value={media}>
          <ExperimentContext.Provider value={variants}>
            <Suspense fallback={null}>
              <OverlayRuntime
                key={pathname}
                overlays={overlays}
                rules={data.overlayRules}
                path={pagePath(data.page.slug)}
                previewId={previewOverlay}
                nav={nav}
                languages={languages}
                language={language}
              />
            </Suspense>
          </ExperimentContext.Provider>
        </MediaContext.Provider>
      )}
      {hydrated &&
        admin &&
        previewContents &&
        !editing &&
        !data.locked &&
        !translated &&
        !showing && (
          <Suspense fallback={null}>
            <ExperimentPreviewBar
              key={pathname}
              slug={data.page.slug}
              contents={previewContents}
              preview={preview}
              shown={previewShown}
              raised={tools}
              onMarks={setPreviewMarks}
            />
          </Suspense>
        )}
      {hydrated && roleSeesRealSite(session.data?.user.role) && !editing && (
        <Suspense fallback={null}>
          <SiteStatusPill pathname={pathname} showing={showing} />
        </Suspense>
      )}
      {tools && (
        <Suspense fallback={null}>
          <LiveSite
            key={pathname}
            data={data}
            nav={nav}
            page={site}
            editing={editing}
            onEditing={(on) => setEditingPath(on ? pathname : null)}
          />
        </Suspense>
      )}
    </SiteStylesContext.Provider>
  );
}
