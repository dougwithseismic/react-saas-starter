/*
 * The header every public page shares, kept in the "site-header" page: the
 * reference's floating bar (the Brandfluencer template), a #1e1e1e card with 8px
 * corners inside the container, 20px from the top (24 from 1440, 28 from
 * 1920, 16 below 992). The logo on the left, grey Tanker links in the middle
 * that turn off-white on hover, the orange button on the right. It slides
 * away while scrolling down and comes back while scrolling up.
 *
 * A link with items opens a mega menu under the bar: an intro with a link to
 * the section's index page, a grid of items with icons and a featured card.
 * Menus open on hover (with a short intent delay), on click and from the
 * keyboard, slide between each other, and close on Escape, on leaving the
 * header or on navigation. Below 1280px the links become a full-height
 * drawer where each menu is an accordion.
 *
 * The Features link (`features`) lists the feature catalogue's live
 * features instead of its own items, as the page renders (PRD 104): on
 * desktop the groups as columns, each feature's name and a few words; in
 * the drawer each group as an accordion of its own. A feature that ships
 * joins it with no edit to the header. It reads only the features' names
 * and addresses (feature-index), and its links render once the menu first
 * opens, so a page doesn't carry 43 hidden links: /features and the
 * footer are where crawlers and visitors without scripts find them.
 */
import {
  type FeatureSummary,
  featureGroupInfo,
  featureHref,
  liveGroups,
  liveSummary,
  sitemap,
  summariesIn,
} from "@repo/contracts";
import { useRouterState } from "@tanstack/react-router";
import { ChevronDown, Play, Plus } from "lucide-react";
import {
  type FocusEvent,
  type PointerEvent,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useChangelogNews } from "../../changelog/queries";
import { NavBellButton } from "../../community/bell";
import { NavCartButton } from "../../store/cart/nav-button";
import {
  EImage,
  ELink,
  EText,
  type ImageValue,
  type LinkValue,
  SiteLink,
  useEditing,
  useSite,
} from "../kit/editable";
import type { Field } from "../kit/fields";
import { FeatureIconView, Glyph } from "../kit/glyph";
import { MediaImg } from "../kit/media";
import { Block, defineBlock } from "../kit/ui";
import { useScrollLock } from "../scroll-lock";
import { NavSearchButton } from "../search/dialog";
import { MenuSpotSwitch } from "../spotting/switch";
import "./nav.css";

type MenuItem = LinkValue & { text?: string; icon?: string };
type NavLink = LinkValue & {
  kicker?: string;
  intro?: string;
  /** The label of the link to the section's own page (href). */
  more?: string;
  items?: MenuItem[];
  /** Lists every live feature from the catalogue, instead of its items. */
  features?: boolean;
  /** The Features menu's link to every clip, beside "All features". */
  demos?: LinkValue;
  /**
   * A feature's key in the catalogue (PRD 106): the link waits, hidden,
   * until that feature is live, and shows then with no edit.
   */
  whenLive?: string;
  feature?: {
    tag?: string;
    title?: string;
    text?: string;
    image?: ImageValue;
    href?: string;
  };
};
type NavProps = {
  brand?: string;
  links?: NavLink[];
  cta?: LinkValue;
  /** A search button beside the menu (PRD 80, part F). */
  search?: boolean;
};

const hasMenu = (link: NavLink) =>
  Boolean(link.features) || (link.items?.length ?? 0) > 0;

/** A link waiting for a feature that isn't live yet. */
const waiting = (link: NavLink) =>
  Boolean(link.whenLive) && !liveSummary(link.whenLive);

type MenuGroup = { key: string; name: string; features: FeatureSummary[] };

/**
 * The Features menu's columns: a group of more than eleven features takes
 * two, and small groups (four or fewer) share one while it holds eight.
 */
const featureColumns = (() => {
  const groups: MenuGroup[] = liveGroups.map((group) => ({
    key: group,
    name: featureGroupInfo[group].name,
    features: summariesIn(group),
  }));
  const columns: { wide: boolean; groups: MenuGroup[] }[] = [];
  const size = (list: MenuGroup[]) =>
    list.reduce((sum, group) => sum + group.features.length, 0);
  for (const group of groups) {
    const last = columns.at(-1);
    const small = group.features.length <= 4;
    if (
      small &&
      last?.groups.every((each) => each.features.length <= 4) &&
      size(last.groups) + group.features.length <= 8
    )
      last.groups.push(group);
    else columns.push({ wide: group.features.length > 11, groups: [group] });
  }
  return {
    groups,
    columns,
    span: columns.reduce((sum, column) => sum + (column.wide ? 2 : 1), 0),
  };
})();

function isActive(pathname: string, href = "") {
  const path = href.split("#")[0] ?? "";
  if (!path.startsWith("/")) return false;
  return path === "/" ? pathname === "/" : pathname.startsWith(path);
}

const isMenuActive = (pathname: string, link: NavLink) =>
  isActive(pathname, link.href) ||
  (link.features === true && isActive(pathname, link.demos?.href)) ||
  (link.items ?? []).some((item) => isActive(pathname, item.href));

// Links to the changelog carry a "New" marker until it's been read.
// In a menu the item carries it, not the menu's trigger.
const isChangelog = (href = "") => href.split("#")[0] === sitemap.changelog;
/** A menu with the changelog among its links. */
const holdsChangelog = (link: NavLink) =>
  (link.items ?? []).some((item) => isChangelog(item.href));

const OPEN_DELAY = 70;
const CLOSE_DELAY = 200;

/** The mark (an orange disc round a square) and the name in Tanker. */
function Brand() {
  return (
    <span className="flex h-[34px] items-center gap-2.5">
      <span
        aria-hidden="true"
        className="grid size-[30px] place-items-center rounded-full bg-(--primary)"
      >
        <span className="size-2.5 bg-(--secondary)" />
      </span>
      <EText
        path="brand"
        className="whitespace-nowrap text-(--off-white) text-[24px] uppercase leading-none tracking-[0.01em] @max-[480px]/page:text-[20px]"
        style={{ fontFamily: "var(--font-display)" }}
      />
    </span>
  );
}

function NewDot({ label = "(new)" }: { label?: string }) {
  return (
    <span
      className="-top-1 -right-2.5 absolute size-1.5 rounded-full bg-(--lime)"
      style={{ boxShadow: "0 0 0 1.5px var(--ink-2)" }}
    >
      <span className="sr-only">{label}</span>
    </span>
  );
}

function NewTag() {
  return (
    <span className="t-tag rounded-[4px] bg-(--primary) px-1.5 py-0.5 text-(--off-white) leading-[1.2]">
      New
    </span>
  );
}

/** The current page's mark beside a drawer row. */
function CurrentMark() {
  return (
    <span
      aria-hidden="true"
      className="size-1.5 shrink-0 rounded-full bg-(--primary)"
    />
  );
}

/** One menu's contents in the desktop panel. */
function MenuContent({
  link,
  index,
  news,
}: {
  link: NavLink;
  index: number;
  news: boolean;
}) {
  const items = link.items ?? [];
  const base = `links.${index}`;
  const feature = link.feature;
  return (
    <div className="grid grid-cols-[260px_minmax(0,1fr)_minmax(0,320px)] gap-8 p-8">
      <div className="nav-rise flex flex-col border-(--stroke) border-r pr-8">
        <EText
          path={`${base}.kicker`}
          as="p"
          placeholder="Label"
          className="t-h4 text-(--neutral)"
        />
        <EText
          path={`${base}.intro`}
          as="p"
          multiline
          placeholder="A line about this section"
          className="t-body mt-3 text-(--dark-text)"
        />
        {(link.more || link.href) && (
          <SiteLink
            href={link.href ?? ""}
            className="group/more t-btn mt-auto inline-flex items-center gap-3 self-start pt-10 text-(--neutral)"
          >
            <EText path={`${base}.more`} placeholder="See all" />
            <span className="grid size-8 place-items-center rounded-full bg-(--neutral) text-(--off-white) transition-colors duration-[400ms] group-hover/more:bg-(--primary)">
              <Glyph
                name="arrowUpRight"
                size={14}
                className="transition-transform duration-300 group-hover/more:rotate-45"
              />
            </span>
          </SiteLink>
        )}
      </div>
      <ul className="grid auto-rows-min grid-cols-2 gap-1 self-start">
        {items.map((item, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: items have no ids
          <li key={i} className="nav-rise" style={{ "--i": i + 1 } as never}>
            <SiteLink
              href={item.href ?? ""}
              className="group/item flex gap-4 rounded-(--radius) p-3.5 transition-colors duration-[400ms] hover:bg-(--card)"
            >
              <span className="grid size-11 shrink-0 place-items-center rounded-(--radius) bg-(--card) text-(--neutral) transition-colors duration-[400ms] group-hover/item:bg-(--primary) group-hover/item:text-(--off-white)">
                <FeatureIconView name={item.icon ?? ""} size={20} />
              </span>
              <span className="min-w-0 pt-0.5">
                <span className="t-h6 flex items-center gap-2 text-(--neutral) leading-[1.35]">
                  <EText path={`${base}.items.${i}.label`} />
                  {news && isChangelog(item.href) && <NewTag />}
                  <Glyph
                    name="arrowUpRight"
                    size={12}
                    className="-translate-x-1 opacity-0 transition-all duration-300 group-hover/item:translate-x-0 group-hover/item:opacity-100"
                  />
                </span>
                <EText
                  path={`${base}.items.${i}.text`}
                  as="span"
                  placeholder="A short description"
                  className="t-sm mt-1 block text-(--dark-text)"
                />
              </span>
            </SiteLink>
          </li>
        ))}
      </ul>
      {feature && (
        <SiteLink
          href={feature.href ?? ""}
          className="nav-rise group/feat relative flex min-h-[300px] flex-col justify-end overflow-hidden rounded-(--radius) bg-(--neutral) p-6 text-(--off-white)"
          style={{ "--i": 2 } as never}
        >
          <span className="absolute inset-0">
            <EImage
              path={`${base}.feature.image`}
              className="h-full w-full"
              imgClassName="transition-transform duration-[900ms] ease-(--ease-out-quad) group-hover/feat:scale-[1.1]"
            />
          </span>
          <span
            aria-hidden="true"
            className="absolute inset-0"
            style={{
              background:
                "linear-gradient(to top, #111111 8%, #111111b3 45%, #11111100 80%)",
            }}
          />
          <span className="absolute top-5 right-5 grid size-9 place-items-center rounded-full bg-(--primary) text-(--off-white) transition-transform duration-500 ease-(--ease-out-quad) group-hover/feat:rotate-45">
            <Glyph name="arrowUpRight" size={16} />
          </span>
          <span className="relative">
            <EText
              path={`${base}.feature.tag`}
              placeholder="Tag"
              className="t-tag inline-block rounded-[4px] bg-[#ffffff1f] px-2 py-1 text-(--primary) backdrop-blur-sm"
            />
            <EText
              path={`${base}.feature.title`}
              as="span"
              placeholder="Featured title"
              className="t-h5 mt-3 block"
            />
            <EText
              path={`${base}.feature.text`}
              as="span"
              placeholder="A line about it"
              className="t-sm mt-2 block text-(--light-text)"
            />
          </span>
        </SiteLink>
      )}
    </div>
  );
}

/**
 * The Features menu in the desktop panel: the groups as columns, each
 * feature's name and a few words, then a row with the intro and the links
 * to every feature and every clip.
 */
function FeaturesMenuContent({
  link,
  index,
  pathname,
}: {
  link: NavLink;
  index: number;
  pathname: string;
}) {
  const base = `links.${index}`;
  let turn = 0;
  return (
    <div className="nav-fm">
      <div
        className="nav-fm-cols"
        style={{ "--cols": featureColumns.span } as never}
      >
        {featureColumns.columns.map((column) => (
          <div
            key={column.groups[0]?.key}
            className="nav-fm-col"
            data-wide={column.wide || undefined}
          >
            {column.groups.map((group) => (
              <div key={group.key} className="nav-fm-group">
                <p
                  className="nav-rise nav-fm-title"
                  id={`${base}-${group.key}`}
                  style={{ "--i": ++turn } as never}
                >
                  {group.name}
                </p>
                <ul aria-labelledby={`${base}-${group.key}`}>
                  {group.features.map((feature) => {
                    const href = featureHref(feature);
                    const current = isActive(pathname, href);
                    return (
                      <li key={feature.key}>
                        <SiteLink
                          href={href}
                          aria-current={current ? "page" : undefined}
                          className="nav-fm-item"
                        >
                          <span className="nav-fm-name">{feature.name}</span>
                          <span className="nav-fm-short">{feature.short}</span>
                        </SiteLink>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
        ))}
      </div>
      <div className="nav-fm-foot">
        <EText
          path={`${base}.intro`}
          as="p"
          placeholder="A line about the features"
          className="t-sm nav-fm-intro"
        />
        <div className="nav-fm-links">
          {link.href && (
            <SiteLink href={link.href} className="nav-fm-link">
              <EText path={`${base}.more`} placeholder="All features" />
              <Glyph name="arrowUpRight" size={14} />
            </SiteLink>
          )}
          {link.demos?.href && (
            <SiteLink href={link.demos.href} className="nav-fm-link">
              <Play aria-hidden="true" size={14} />
              <EText path={`${base}.demos.label`} placeholder="Demos" />
            </SiteLink>
          )}
          {/* Feature spotting: what's built in, on the page behind (PRD 106). */}
          <MenuSpotSwitch className="nav-fm-link nav-fm-spot" />
        </div>
      </div>
    </div>
  );
}

/**
 * The Features menu in the drawer: each group an accordion of its own,
 * then the links to every feature and every clip.
 */
function FeaturesFold({
  link,
  id,
  pathname,
  onSpot,
}: {
  link: NavLink;
  id: string;
  pathname: string;
  /** Feature spotting turned on or off from the drawer. */
  onSpot: () => void;
}) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <div className="pb-4">
      <ul>
        {featureColumns.groups.map((group) => {
          const expanded = open === group.key;
          return (
            <li key={group.key} className="border-[#ffffff14] border-b">
              <button
                type="button"
                aria-expanded={expanded}
                aria-controls={`${id}-group-${group.key}`}
                onClick={() => setOpen(expanded ? null : group.key)}
                className="t-h6 flex min-h-12 w-full items-center gap-3 py-2 text-left"
              >
                <span className="flex-1">{group.name}</span>
                <span className="t-sm text-(--light-text)">
                  {group.features.length}
                </span>
                <ChevronDown
                  aria-hidden="true"
                  size={18}
                  className="shrink-0 transition-transform duration-300"
                  style={{ transform: expanded ? "rotate(180deg)" : undefined }}
                />
              </button>
              <div
                id={`${id}-group-${group.key}`}
                className="grid transition-[grid-template-rows] duration-500 ease-(--ease-out-quad)"
                style={{ gridTemplateRows: expanded ? "1fr" : "0fr" }}
                inert={!expanded}
              >
                <ul className="grid grid-cols-2 gap-x-4 overflow-hidden pb-2 @max-[810px]/page:grid-cols-1">
                  {group.features.map((feature) => {
                    const href = featureHref(feature);
                    return (
                      <li key={feature.key}>
                        <SiteLink
                          href={href}
                          aria-current={
                            isActive(pathname, href) ? "page" : undefined
                          }
                          className="flex min-h-11 flex-col justify-center rounded-(--radius) py-2 transition-colors active:bg-[#ffffff0d]"
                        >
                          <span className="t-body flex items-center gap-2 text-(--off-white) leading-[1.35]">
                            {isActive(pathname, href) && <CurrentMark />}
                            {feature.name}
                          </span>
                          <span className="t-sm mt-0.5 text-(--light-text)">
                            {feature.short}
                          </span>
                        </SiteLink>
                      </li>
                    );
                  })}
                </ul>
              </div>
            </li>
          );
        })}
      </ul>
      <div className="mt-4 flex flex-wrap gap-x-6 gap-y-1">
        {link.href && (
          <SiteLink
            href={link.href}
            className="t-btn inline-flex min-h-11 items-center gap-2 text-(--primary)"
          >
            {link.more || "All features"}
            <Glyph name="arrowUpRight" size={14} />
          </SiteLink>
        )}
        {link.demos?.href && (
          <SiteLink
            href={link.demos.href}
            className="t-btn inline-flex min-h-11 items-center gap-2 text-(--primary)"
          >
            <Play aria-hidden="true" size={14} />
            {link.demos.label || "Watch the demos"}
          </SiteLink>
        )}
        <MenuSpotSwitch
          className="t-btn min-h-11 text-(--off-white)"
          // The drawer would cover the outlines.
          onToggle={onSpot}
        />
      </div>
    </div>
  );
}

function SiteNavView({ links = [], search = false }: NavProps) {
  const editing = useEditing();
  // A link waiting for its feature is hidden, but the editor still shows it.
  const offMenu = (link: NavLink) => !editing && waiting(link);
  const { nav, live } = useSite();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const news = useChangelogNews();
  const id = useId();

  const [hidden, setHidden] = useState(false);
  // The phone and tablet drawer, and which of its menus is unfolded.
  const [open, setOpen] = useState(false);
  const [unfolded, setUnfolded] = useState<number | null>(null);
  // The desktop mega menu that's open, and the menus opened so far: a
  // menu's contents render once it first opens, and stay for its exit.
  const [active, setActive] = useState<number | null>(null);
  const [opened, setOpened] = useState<number[]>([]);
  // The top-level item under the pointer, for the pill that follows it.
  const [hovered, setHovered] = useState<number | null>(null);
  const [panelHeight, setPanelHeight] = useState(0);
  const [pill, setPill] = useState<{ left: number; width: number } | null>(
    null,
  );

  const headerRef = useRef<HTMLElement | null>(null);
  const listRef = useRef<HTMLUListElement | null>(null);
  const itemRefs = useRef<(HTMLLIElement | null)[]>([]);
  const triggerRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const burgerRef = useRef<HTMLButtonElement | null>(null);
  const contentRefs = useRef<(HTMLDivElement | null)[]>([]);
  const openTimer = useRef<number | undefined>(undefined);
  const closeTimer = useRef<number | undefined>(undefined);
  const openedAt = useRef(0);

  const fixed = !editing || !!live;

  useEffect(() => {
    if (editing) return;
    let last = window.scrollY;
    const onScroll = () => {
      const y = window.scrollY;
      if (Math.abs(y - last) < 4) return;
      setHidden(y > last && y > 120);
      last = y;
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [editing]);

  // A new page closes every menu and shows the header again: a page that
  // doesn't scroll (a conversation on a phone) has no scroll up to bring
  // it back.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs on navigation
  useEffect(() => {
    setOpen(false);
    setActive(null);
    setHovered(null);
    setHidden(false);
  }, [pathname]);

  useEffect(
    () => () => {
      window.clearTimeout(openTimer.current);
      window.clearTimeout(closeTimer.current);
    },
    [],
  );

  // The page behind the drawer doesn't scroll.
  useScrollLock(open && fixed);

  // The panel takes the height of the menu on show, and morphs between menus.
  useLayoutEffect(() => {
    if (active === null) return;
    const element = contentRefs.current[active];
    if (!element) return;
    const update = () => setPanelHeight(element.offsetHeight);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, [active]);

  // The pill sits behind the hovered item, or the open menu's trigger.
  const target = hovered ?? active;
  useLayoutEffect(() => {
    if (target === null) return setPill(null);
    const item = itemRefs.current[target];
    if (!item) return;
    setPill({ left: item.offsetLeft, width: item.offsetWidth });
  }, [target]);

  function cancelTimers() {
    window.clearTimeout(openTimer.current);
    window.clearTimeout(closeTimer.current);
  }
  function show(index: number | null) {
    cancelTimers();
    if (index !== null && index !== active) openedAt.current = Date.now();
    if (index !== null)
      setOpened((list) => (list.includes(index) ? list : [...list, index]));
    setActive(index);
  }
  function showSoon(index: number) {
    cancelTimers();
    // Moving between menus is instant; the first one waits for intent.
    if (active !== null) return show(index);
    openTimer.current = window.setTimeout(() => show(index), OPEN_DELAY);
  }
  function hideSoon() {
    window.clearTimeout(openTimer.current);
    window.clearTimeout(closeTimer.current);
    closeTimer.current = window.setTimeout(() => {
      setActive(null);
      setHovered(null);
    }, CLOSE_DELAY);
  }

  // Hover opens and closes menus for visitors. While editing, a click
  // toggles them, so a menu stays open while its text is edited.
  const isMouse = (event: PointerEvent) =>
    !editing && event.pointerType === "mouse";

  function onTriggerClick(index: number) {
    // A hover may have just opened it: the click that follows keeps it open.
    const settled = editing || Date.now() - openedAt.current > 400;
    if (active === index && settled) show(null);
    else show(index);
  }

  function focusFirstItem(index: number) {
    requestAnimationFrame(() =>
      contentRefs.current[index]?.querySelector<HTMLElement>("ul a")?.focus(),
    );
  }

  // Escape closes the open menu or the drawer, wherever focus is, and
  // only that: it's handled before the window's listeners (Feature
  // spotting's Escape), which see it's taken.
  useEffect(() => {
    if (active === null && !open) return;
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      if (active !== null) {
        if (headerRef.current?.contains(document.activeElement))
          triggerRefs.current[active]?.focus();
        setActive(null);
      } else {
        // Focus goes back to the button that opened the drawer.
        if (headerRef.current?.contains(document.activeElement))
          burgerRef.current?.focus();
        setOpen(false);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [active, open]);

  function onBlur(event: FocusEvent<HTMLElement>) {
    if (editing) return;
    const next = event.relatedTarget as Node | null;
    if (next && headerRef.current?.contains(next)) return;
    if (next) show(null);
  }

  const menuOpen = active !== null;

  return (
    <>
      {fixed && (
        <div
          aria-hidden="true"
          className="nav-backdrop fixed inset-0 z-40"
          data-open={menuOpen || open || undefined}
          onPointerDown={() => {
            show(null);
            setOpen(false);
          }}
        />
      )}
      <Block
        as="header"
        className={
          hidden && !open && !menuOpen
            ? "nav-header nav-header-hidden z-50 w-full"
            : "nav-header z-50 w-full"
        }
        style={{
          position: fixed ? "fixed" : "relative",
          // Below a top banner that pushes the page down (overlays).
          top: fixed ? "var(--site-banner-offset, 0px)" : 0,
          left: 0,
        }}
      >
        <div className="site-wrap">
          {/* biome-ignore lint/a11y/noStaticElementInteractions: hover intent for the menus inside */}
          <div
            ref={(element) => {
              headerRef.current = element;
            }}
            className="relative"
            onPointerLeave={(event) => isMouse(event) && hideSoon()}
            onPointerEnter={(event) =>
              isMouse(event) && window.clearTimeout(closeTimer.current)
            }
            onBlur={onBlur}
          >
            <nav aria-label="Main" className="nav-bar">
              <SiteLink
                href="/"
                aria-label="Home"
                className="justify-self-start"
              >
                <Brand />
              </SiteLink>
              <ul
                ref={listRef}
                className="relative flex items-center justify-center gap-1 @max-[1280px]/page:hidden"
                onPointerLeave={(event) => isMouse(event) && setHovered(null)}
              >
                <span
                  aria-hidden="true"
                  className="nav-pill pointer-events-none absolute top-1/2 h-10 rounded-(--radius)"
                  data-show={pill ? true : undefined}
                  style={{ left: pill?.left ?? 0, width: pill?.width ?? 0 }}
                />
                {links.map((link, index) => {
                  if (offMenu(link)) return null;
                  const current = isMenuActive(pathname, link);
                  // Something shipped: on the changelog's link, or on the
                  // menu it's in.
                  const menu = hasMenu(link);
                  const dot =
                    news &&
                    (menu ? holdsChangelog(link) : isChangelog(link.href));
                  const label = (
                    <span className="relative">
                      <EText path={`links.${index}.label`} />
                      {dot && (
                        <NewDot
                          label={menu ? "(something new in it)" : "(new)"}
                        />
                      )}
                    </span>
                  );
                  const itemClass = "nav-link";
                  return (
                    <li
                      // biome-ignore lint/suspicious/noArrayIndexKey: links have no ids
                      key={index}
                      ref={(element) => {
                        itemRefs.current[index] = element;
                      }}
                      onPointerEnter={(event) => {
                        if (!isMouse(event)) return;
                        setHovered(index);
                        if (hasMenu(link)) showSoon(index);
                        else if (active !== null) hideSoon();
                      }}
                    >
                      {hasMenu(link) ? (
                        <button
                          type="button"
                          ref={(element) => {
                            triggerRefs.current[index] = element;
                          }}
                          aria-expanded={active === index}
                          aria-controls={`${id}-menu-${index}`}
                          data-current={current || undefined}
                          className={itemClass}
                          onClick={() => onTriggerClick(index)}
                          onKeyDown={(event) => {
                            if (event.key !== "ArrowDown") return;
                            event.preventDefault();
                            show(index);
                            focusFirstItem(index);
                          }}
                        >
                          {label}
                          <ChevronDown
                            aria-hidden="true"
                            size={20}
                            strokeWidth={1.75}
                            className="nav-chevron"
                          />
                        </button>
                      ) : (
                        <SiteLink
                          href={link.href ?? ""}
                          aria-current={current ? "page" : undefined}
                          data-current={current || undefined}
                          className={itemClass}
                        >
                          {label}
                        </SiteLink>
                      )}
                    </li>
                  );
                })}
              </ul>
              <div className="flex items-center justify-end gap-3.5">
                {search && <NavSearchButton />}
                <NavBellButton />
                <NavCartButton />
                <span className="@max-[992px]/page:hidden">
                  <ELink path="cta" variant="accent" />
                </span>
                <button
                  ref={burgerRef}
                  type="button"
                  aria-label={open ? "Close menu" : "Open menu"}
                  aria-expanded={open}
                  aria-controls={`${id}-drawer`}
                  onClick={() => setOpen(!open)}
                  className="nav-burger hidden @max-[1280px]/page:flex"
                  data-open={open || undefined}
                >
                  <span aria-hidden="true" />
                  <span aria-hidden="true" />
                  <span aria-hidden="true" />
                </button>
              </div>
            </nav>

            {/* The desktop mega menu, a card under the bar. */}
            <div
              className="nav-panel inset-x-0 top-full overflow-hidden rounded-(--radius) bg-white text-(--neutral) @max-[1280px]/page:hidden"
              data-open={menuOpen || undefined}
              // In the editor's canvas it takes room, so the frame shows it.
              style={{
                position: fixed ? "absolute" : "relative",
                height: menuOpen ? panelHeight : 0,
              }}
            >
              {links.map((link, index) =>
                hasMenu(link) && !offMenu(link) ? (
                  <div
                    // biome-ignore lint/suspicious/noArrayIndexKey: links have no ids
                    key={index}
                    id={`${id}-menu-${index}`}
                    ref={(element) => {
                      contentRefs.current[index] = element;
                    }}
                    className="nav-menu absolute inset-x-0 top-0"
                    data-active={active === index || undefined}
                    data-side={
                      active === null || active === index
                        ? undefined
                        : index < active
                          ? "before"
                          : "after"
                    }
                    inert={active !== index}
                  >
                    {link.features ? (
                      (editing || opened.includes(index)) && (
                        <FeaturesMenuContent
                          link={link}
                          index={index}
                          pathname={pathname}
                        />
                      )
                    ) : (
                      <MenuContent link={link} index={index} news={news} />
                    )}
                  </div>
                ) : null,
              )}
            </div>

            {/* The phone and tablet menu: a dark card under the bar. */}
            {open && (
              <div
                id={`${id}-drawer`}
                className="nav-drawer hidden rounded-(--radius) bg-(--secondary) text-(--off-white) @max-[1280px]/page:block"
                style={
                  fixed
                    ? {
                        position: "absolute",
                        insetInline: 0,
                        top: "calc(100% + 8px)",
                        maxHeight: "var(--nav-menu-max)",
                        overflowY: "auto",
                        overscrollBehavior: "contain",
                      }
                    : { marginTop: 8 }
                }
              >
                <div className="flex flex-col px-5 pt-1 pb-6">
                  <ul>
                    {links.map((link, index) => {
                      if (offMenu(link)) return null;
                      const expanded = unfolded === index;
                      const row = "nav-drawer-row border-[#ffffff1a] border-b";
                      const style = { "--i": index } as never;
                      if (!hasMenu(link))
                        return (
                          // biome-ignore lint/suspicious/noArrayIndexKey: links have no ids
                          <li key={index} className={row} style={style}>
                            <SiteLink
                              href={link.href ?? ""}
                              className="t-h4 flex items-center gap-3 py-4"
                            >
                              {isActive(pathname, link.href) && <CurrentMark />}
                              {link.label}
                              {news && isChangelog(link.href) && <NewTag />}
                            </SiteLink>
                          </li>
                        );
                      return (
                        // biome-ignore lint/suspicious/noArrayIndexKey: links have no ids
                        <li key={index} className={row} style={style}>
                          <button
                            type="button"
                            aria-expanded={expanded}
                            aria-controls={`${id}-fold-${index}`}
                            onClick={() => setUnfolded(expanded ? null : index)}
                            className="t-h4 flex w-full items-center gap-3 py-4 text-left"
                          >
                            {isMenuActive(pathname, link) && <CurrentMark />}
                            <span className="flex-1">
                              {link.label}
                              {news && holdsChangelog(link) && (
                                <span className="relative ml-1 inline-block align-top">
                                  <NewDot label="(something new in it)" />
                                </span>
                              )}
                            </span>
                            <span
                              aria-hidden="true"
                              className="grid size-9 place-items-center rounded-full border border-[#ffffff26] transition-[transform,background-color,border-color] duration-[400ms] ease-(--ease-out-quad)"
                              style={{
                                transform: expanded
                                  ? "rotate(45deg)"
                                  : undefined,
                                background: expanded
                                  ? "var(--primary)"
                                  : undefined,
                                borderColor: expanded
                                  ? "var(--primary)"
                                  : undefined,
                              }}
                            >
                              <Plus size={18} />
                            </span>
                          </button>
                          <div
                            id={`${id}-fold-${index}`}
                            className="grid transition-[grid-template-rows] duration-500 ease-(--ease-out-quad)"
                            style={{
                              gridTemplateRows: expanded ? "1fr" : "0fr",
                            }}
                            inert={!expanded}
                          >
                            {link.features ? (
                              <div className="overflow-hidden">
                                <FeaturesFold
                                  link={link}
                                  id={id}
                                  pathname={pathname}
                                  onSpot={() => setOpen(false)}
                                />
                              </div>
                            ) : (
                              <div className="overflow-hidden">
                                {link.intro && (
                                  <p className="t-body max-w-[520px] pb-4 text-(--light-text)">
                                    {link.intro}
                                  </p>
                                )}
                                <ul className="grid grid-cols-2 gap-1 pb-4 @max-[810px]/page:grid-cols-1">
                                  {(link.items ?? []).map((item, i) => (
                                    // biome-ignore lint/suspicious/noArrayIndexKey: items have no ids
                                    <li key={i}>
                                      <SiteLink
                                        href={item.href ?? ""}
                                        className="flex items-center gap-3.5 rounded-(--radius) py-2.5 pr-2 transition-colors active:bg-[#ffffff0d]"
                                      >
                                        <span className="grid size-10 shrink-0 place-items-center rounded-(--radius) bg-[#ffffff0f] text-(--off-white)">
                                          <FeatureIconView
                                            name={item.icon ?? ""}
                                            size={18}
                                          />
                                        </span>
                                        <span className="min-w-0">
                                          <span className="t-h6 flex items-center gap-2 leading-[1.35]">
                                            {item.label}
                                            {news && isChangelog(item.href) && (
                                              <NewTag />
                                            )}
                                          </span>
                                          {item.text && (
                                            <span className="t-sm mt-0.5 block text-(--light-text)">
                                              {item.text}
                                            </span>
                                          )}
                                        </span>
                                      </SiteLink>
                                    </li>
                                  ))}
                                </ul>
                                {link.feature?.title && (
                                  <SiteLink
                                    href={link.feature.href ?? ""}
                                    className="mb-4 flex items-center gap-4 rounded-(--radius) bg-(--neutral) p-2.5 pr-4 text-(--off-white) @min-[810px]/page:max-w-[480px]"
                                  >
                                    {link.feature.image?.src && (
                                      <MediaImg
                                        src={link.feature.image.src}
                                        alt={link.feature.image.alt ?? ""}
                                        sizes="72px"
                                        className="size-[72px] shrink-0 rounded-(--radius) object-cover"
                                      />
                                    )}
                                    <span className="min-w-0 flex-1">
                                      {link.feature.tag && (
                                        <span className="t-tag text-(--primary)">
                                          {link.feature.tag}
                                        </span>
                                      )}
                                      <span className="t-h6 mt-1 block leading-[1.35]">
                                        {link.feature.title}
                                      </span>
                                    </span>
                                    <span className="grid size-8 shrink-0 place-items-center rounded-full bg-(--primary) text-(--off-white)">
                                      <Glyph name="arrowUpRight" size={14} />
                                    </span>
                                  </SiteLink>
                                )}
                                {link.href && link.more && (
                                  <SiteLink
                                    href={link.href}
                                    className="t-btn mb-6 inline-flex min-h-11 items-center gap-2 text-(--primary)"
                                  >
                                    {link.more}
                                    <Glyph name="arrowUpRight" size={14} />
                                  </SiteLink>
                                )}
                              </div>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                  {/* The bar shows the button from 992px up. */}
                  <div
                    className="nav-drawer-row mt-6 @min-[992px]/page:hidden [&>a]:w-full [&>a]:justify-center"
                    style={{ "--i": links.length } as never}
                  >
                    <ELink path="cta" variant="accent" />
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </Block>
      {/* On pages without a dark hero the content starts below the bar. */}
      {fixed && nav === "light" && (
        <div aria-hidden="true" style={{ height: "var(--nav-space)" }} />
      )}
    </>
  );
}

const linkItem: Field[] = [
  { type: "text", key: "label", label: "Label" },
  { type: "href", key: "href", label: "Link to" },
];

// The Features menu lists the catalogue's features, not its own items or
// card, and has a link to the demos: each field shows for the menu it
// changes.
const ownMenu = { when: ["features", ["", "false"]] } satisfies Partial<Field>;
const featuresMenu = { when: ["features", ["true"]] } satisfies Partial<Field>;

export const SiteNav = defineBlock(SiteNavView, {
  label: "Navigation",
  fields: [
    { type: "text", key: "brand", label: "Brand" },
    { type: "link", key: "cta", label: "Button" },
    { type: "toggle", key: "search", label: "Search", fallback: false },
    {
      type: "list",
      key: "links",
      label: "Links",
      title: "label",
      fields: [
        ...linkItem,
        { type: "text", key: "kicker", label: "Menu label", ...ownMenu },
        { type: "text", key: "intro", label: "Menu intro", multiline: true },
        { type: "text", key: "more", label: "See all label" },
        {
          type: "toggle",
          key: "features",
          label: "Menu",
          labels: ["Every feature", "Its items"],
          fallback: false,
        },
        { type: "link", key: "demos", label: "Demos link", ...featuresMenu },
        {
          type: "list",
          key: "items",
          label: "Menu items",
          ...ownMenu,
          title: "label",
          fields: [
            ...linkItem,
            { type: "text", key: "text", label: "Description" },
            { type: "icon", key: "icon", label: "Icon" },
          ],
          make: () => ({
            label: "New item",
            text: "",
            icon: "layers",
            href: "/",
          }),
          max: 8,
        },
        { type: "text", key: "feature.tag", label: "Card tag", ...ownMenu },
        { type: "text", key: "feature.title", label: "Card title", ...ownMenu },
        { type: "text", key: "feature.text", label: "Card text", ...ownMenu },
        {
          type: "image",
          key: "feature.image",
          label: "Card image",
          optional: true,
          ...ownMenu,
        },
        { type: "href", key: "feature.href", label: "Card link", ...ownMenu },
      ],
      make: () => ({ label: "New link", href: "/" }),
      max: 8,
    },
  ],
});
