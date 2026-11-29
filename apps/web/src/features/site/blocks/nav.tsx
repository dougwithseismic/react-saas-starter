/*
 * The header every public page shares, kept in the "site-header" page. A
 * 98px bar (80px on phones) with the logo in a 340px block, centred links and
 * the call to action on the right; it hides while scrolling down and comes
 * back, on white, while scrolling up.
 *
 * A link with items opens a mega menu under the bar: an intro with a link to
 * the section's index page, a grid of items with icons and a featured card.
 * Menus open on hover (with a short intent delay), on click and from the
 * keyboard, slide between each other, and close on Escape, on leaving the
 * header or on navigation. Below 1280px the links become a full-height
 * drawer where each menu is an accordion.
 */
import { sitemap } from "@repo/contracts";
import { useRouterState } from "@tanstack/react-router";
import { ChevronDown, Menu, Plus, X } from "lucide-react";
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
import { Block, defineBlock } from "../kit/ui";
import "./nav.css";

type MenuItem = LinkValue & { text?: string; icon?: string };
type NavLink = LinkValue & {
  kicker?: string;
  intro?: string;
  /** The label of the link to the section's own page (href). */
  more?: string;
  items?: MenuItem[];
  feature?: {
    tag?: string;
    title?: string;
    text?: string;
    image?: ImageValue;
    href?: string;
  };
};
type NavProps = { brand?: string; links?: NavLink[]; cta?: LinkValue };

const hasMenu = (link: NavLink) => (link.items?.length ?? 0) > 0;

function isActive(pathname: string, href = "") {
  const path = href.split("#")[0] ?? "";
  if (!path.startsWith("/")) return false;
  return path === "/" ? pathname === "/" : pathname.startsWith(path);
}

const isMenuActive = (pathname: string, link: NavLink) =>
  isActive(pathname, link.href) ||
  (link.items ?? []).some((item) => isActive(pathname, item.href));

// Links to the changelog carry a "New" marker until it's been read.
// In a menu the item carries it, not the menu's trigger.
const isChangelog = (href = "") => href.split("#")[0] === sitemap.changelog;

const OPEN_DELAY = 70;
const CLOSE_DELAY = 200;

function Brand({ light }: { light: boolean }) {
  return (
    <span className="flex items-center gap-2.5">
      <span
        aria-hidden="true"
        className="grid size-8 place-items-center rounded-full transition-colors duration-300"
        style={{ background: light ? "#fff" : "var(--ink-2)" }}
      >
        <span
          className="size-2.5 transition-colors duration-300"
          style={{ background: light ? "var(--ink-2)" : "var(--lime)" }}
        />
      </span>
      <EText
        path="brand"
        className="whitespace-nowrap font-medium text-[20px] tracking-[-0.04em]"
        style={{ fontFamily: "var(--font-display)" }}
      />
    </span>
  );
}

function NewDot() {
  return (
    <span
      className="-top-1 -right-2.5 absolute size-1.5 rounded-full bg-(--lime)"
      style={{ boxShadow: "0 0 0 1.5px var(--ink-2)" }}
    >
      <span className="sr-only">(new)</span>
    </span>
  );
}

function NewTag() {
  return (
    <span className="t-tag rounded-[2px] bg-(--lime) px-1.5 py-0.5 font-medium text-(--ink) leading-[1.2]">
      New
    </span>
  );
}

/** The current page's mark beside a drawer row. */
function CurrentMark() {
  return <span aria-hidden="true" className="size-1.5 shrink-0 bg-(--lime)" />;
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
    <div className="site-wrap grid grid-cols-[300px_minmax(0,1fr)_minmax(0,380px)] gap-10 py-10">
      <div className="nav-rise flex flex-col border-(--line) border-r pr-10">
        <EText
          path={`${base}.kicker`}
          as="p"
          placeholder="Label"
          className="site-kicker t-sm text-(--muted)"
        />
        <EText
          path={`${base}.intro`}
          as="p"
          multiline
          placeholder="A line about this section"
          className="t-h5 mt-5 text-(--ink-2)"
        />
        {(link.more || link.href) && (
          <SiteLink
            href={link.href ?? ""}
            className="group/more t-btn mt-auto inline-flex items-center gap-3 self-start pt-10 text-(--ink-2)"
          >
            <EText path={`${base}.more`} placeholder="See all" />
            <span className="grid size-8 place-items-center rounded-full bg-(--ink-2) text-white transition-colors duration-300 group-hover/more:bg-(--lime) group-hover/more:text-(--ink-2)">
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
              className="group/item flex gap-4 rounded-[6px] p-4 transition-colors duration-300 hover:bg-(--paper)"
            >
              <span className="grid size-11 shrink-0 place-items-center rounded-[4px] border border-(--line) bg-white text-(--ink-2) transition-colors duration-300 group-hover/item:border-(--lime) group-hover/item:bg-(--lime)">
                <FeatureIconView name={item.icon ?? ""} size={20} />
              </span>
              <span className="min-w-0 pt-0.5">
                <span className="flex items-center gap-2 font-medium text-(--ink-2) text-[16px] leading-[1.2]">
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
                  className="t-sm mt-1.5 block text-(--muted)"
                />
              </span>
            </SiteLink>
          </li>
        ))}
      </ul>
      {feature && (
        <SiteLink
          href={feature.href ?? ""}
          className="nav-rise group/feat relative flex min-h-[300px] flex-col justify-end overflow-hidden rounded-[6px] bg-(--deep) p-6 text-white"
          style={{ "--i": 2 } as never}
        >
          <span className="absolute inset-0">
            <EImage
              path={`${base}.feature.image`}
              className="h-full w-full"
              imgClassName="transition-transform duration-[900ms] ease-(--ease-out-soft) group-hover/feat:scale-[1.06]"
            />
          </span>
          <span
            aria-hidden="true"
            className="absolute inset-0"
            style={{
              background:
                "linear-gradient(to top, var(--deep) 8%, #001c21b3 45%, #001c2100 80%)",
            }}
          />
          <span className="absolute top-5 right-5 grid size-9 place-items-center rounded-full bg-(--lime) text-(--ink-2) transition-transform duration-500 ease-(--ease-tween) group-hover/feat:rotate-45">
            <Glyph name="arrowUpRight" size={16} />
          </span>
          <span className="relative">
            <EText
              path={`${base}.feature.tag`}
              placeholder="Tag"
              className="t-tag inline-block rounded-[2px] bg-[#ffffff1f] px-2 py-1 font-medium text-(--lime) backdrop-blur-sm"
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
              className="t-sm mt-2 block text-[#ffffffb3]"
            />
          </span>
        </SiteLink>
      )}
    </div>
  );
}

function SiteNavView({ links = [] }: NavProps) {
  const editing = useEditing();
  const { nav, live } = useSite();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const news = useChangelogNews();
  const id = useId();

  const [hidden, setHidden] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  // The phone and tablet drawer, and which of its menus is unfolded.
  const [open, setOpen] = useState(false);
  const [unfolded, setUnfolded] = useState<number | null>(null);
  // The desktop mega menu that's open.
  const [active, setActive] = useState<number | null>(null);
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
      setScrolled(y > 10);
      if (Math.abs(y - last) < 4) return;
      setHidden(y > last && y > 120);
      last = y;
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [editing]);

  // A new page closes every menu.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs on navigation
  useEffect(() => {
    setOpen(false);
    setActive(null);
    setHovered(null);
  }, [pathname]);

  useEffect(
    () => () => {
      window.clearTimeout(openTimer.current);
      window.clearTimeout(closeTimer.current);
    },
    [],
  );

  // The page behind the drawer doesn't scroll.
  useEffect(() => {
    if (!open || !fixed) return;
    const root = document.documentElement;
    const before = root.style.overflow;
    root.style.overflow = "hidden";
    return () => {
      root.style.overflow = before;
    };
  }, [open, fixed]);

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

  // Escape closes the open menu or the drawer, wherever focus is.
  useEffect(() => {
    if (active === null && !open) return;
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (active !== null) {
        if (headerRef.current?.contains(document.activeElement))
          triggerRefs.current[active]?.focus();
        setActive(null);
      } else setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, open]);

  function onBlur(event: FocusEvent<HTMLElement>) {
    if (editing) return;
    const next = event.relatedTarget as Node | null;
    if (next && headerRef.current?.contains(next)) return;
    if (next) show(null);
  }

  const menuOpen = active !== null;
  // White text over a dark hero at the top; dark on white everywhere else.
  const light = nav === "transparent" && !scrolled && !open && !menuOpen;
  const pillColor = light ? "#ffffff1f" : "#0d272c0d";

  return (
    <>
      {fixed && (
        <div
          aria-hidden="true"
          className="nav-backdrop fixed inset-0 z-40"
          data-open={menuOpen || undefined}
          onPointerDown={() => show(null)}
        />
      )}
      <Block
        as="header"
        className="z-50 w-full"
        style={{
          position: fixed ? "fixed" : "relative",
          top: 0,
          left: 0,
          transform:
            hidden && !open && !menuOpen ? "translateY(-100%)" : "none",
          transition:
            "transform 0.45s var(--ease-tween), background-color 0.3s var(--ease-tween), color 0.3s var(--ease-tween)",
          background: light ? "transparent" : "#fff",
          color: light ? "#fff" : "var(--ink-2)",
        }}
      >
        {/* biome-ignore lint/a11y/noStaticElementInteractions: hover intent for the menus inside */}
        <div
          ref={(element) => {
            headerRef.current = element;
          }}
          onPointerLeave={(event) => isMouse(event) && hideSoon()}
          onPointerEnter={(event) =>
            isMouse(event) && window.clearTimeout(closeTimer.current)
          }
          onBlur={onBlur}
        >
          <nav
            aria-label="Main"
            className="site-wrap grid h-[98px] grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center @max-[1280px]/page:flex @max-[1280px]/page:justify-between @max-[810px]/page:h-20"
            style={{
              boxShadow: light
                ? "inset 0 -1px 0 var(--line-soft)"
                : "inset 0 -1px 0 var(--line)",
            }}
          >
            <SiteLink href="/" aria-label="Home" className="justify-self-start">
              <Brand light={light} />
            </SiteLink>
            <ul
              ref={listRef}
              className="relative flex items-center justify-center gap-1 @max-[1280px]/page:hidden"
              onPointerLeave={(event) => isMouse(event) && setHovered(null)}
            >
              <span
                aria-hidden="true"
                className="nav-pill pointer-events-none absolute top-1/2 h-10 rounded-full"
                data-show={pill ? true : undefined}
                style={{
                  left: pill?.left ?? 0,
                  width: pill?.width ?? 0,
                  background: pillColor,
                }}
              />
              {links.map((link, index) => {
                const current = isMenuActive(pathname, link);
                const dot = news && !hasMenu(link) && isChangelog(link.href);
                const label = (
                  <>
                    <span
                      aria-hidden="true"
                      className="size-1 bg-(--lime) transition-opacity duration-300"
                      style={{ opacity: current ? 1 : 0 }}
                    />
                    <span className="relative">
                      <EText path={`links.${index}.label`} />
                      {dot && <NewDot />}
                    </span>
                  </>
                );
                const itemClass =
                  "relative flex h-10 items-center gap-1.5 rounded-full px-4 font-medium text-[16px] leading-[1.1]";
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
                          size={15}
                          strokeWidth={2}
                          className="transition-transform duration-300 ease-(--ease-tween)"
                          style={{
                            transform:
                              active === index ? "rotate(180deg)" : undefined,
                            opacity: 0.6,
                          }}
                        />
                      </button>
                    ) : (
                      <SiteLink
                        href={link.href ?? ""}
                        aria-current={current ? "page" : undefined}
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
              <span className="@max-[810px]/page:hidden">
                <ELink path="cta" variant={light ? "light" : "dark"} />
              </span>
              <button
                type="button"
                aria-label={open ? "Close menu" : "Open menu"}
                aria-expanded={open}
                aria-controls={`${id}-drawer`}
                onClick={() => setOpen(!open)}
                className="hidden size-10 place-items-center rounded-full transition-colors duration-300 hover:bg-[#0d272c0d] @max-[1280px]/page:grid"
              >
                <span className="nav-burger" data-open={open || undefined}>
                  {open ? <X size={24} /> : <Menu size={24} />}
                </span>
              </button>
            </div>
          </nav>

          {/* The desktop mega menu. */}
          <div
            className="nav-panel inset-x-0 top-full overflow-hidden bg-white text-(--ink-2) @max-[1280px]/page:hidden"
            data-open={menuOpen || undefined}
            // In the editor's canvas it takes room, so the frame shows it.
            style={{
              position: fixed ? "absolute" : "relative",
              height: menuOpen ? panelHeight : 0,
            }}
          >
            {links.map((link, index) =>
              hasMenu(link) ? (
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
                  <MenuContent link={link} index={index} news={news} />
                </div>
              ) : null,
            )}
          </div>

          {/* The phone and tablet drawer. */}
          {open && (
            <div
              id={`${id}-drawer`}
              className="nav-drawer hidden bg-white text-(--ink-2) @max-[1280px]/page:block"
              style={
                fixed
                  ? {
                      position: "fixed",
                      inset: "var(--nav-h) 0 0 0",
                      overflowY: "auto",
                      overscrollBehavior: "contain",
                    }
                  : undefined
              }
            >
              <div className="site-wrap flex min-h-full flex-col pt-2 pb-10">
                <ul>
                  {links.map((link, index) => {
                    const expanded = unfolded === index;
                    const row = "nav-drawer-row border-(--line) border-b";
                    const style = { "--i": index } as never;
                    if (!hasMenu(link))
                      return (
                        // biome-ignore lint/suspicious/noArrayIndexKey: links have no ids
                        <li key={index} className={row} style={style}>
                          <SiteLink
                            href={link.href ?? ""}
                            className="t-h3 flex items-center gap-3 py-5"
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
                          className="t-h3 flex w-full items-center gap-3 py-5 text-left"
                        >
                          {isMenuActive(pathname, link) && <CurrentMark />}
                          <span className="flex-1">{link.label}</span>
                          <span
                            aria-hidden="true"
                            className="grid size-9 place-items-center rounded-full border border-(--line) transition-[transform,background-color,border-color] duration-400 ease-(--ease-tween)"
                            style={{
                              transform: expanded ? "rotate(45deg)" : undefined,
                              background: expanded ? "var(--lime)" : undefined,
                              borderColor: expanded ? "var(--lime)" : undefined,
                            }}
                          >
                            <Plus size={18} />
                          </span>
                        </button>
                        <div
                          id={`${id}-fold-${index}`}
                          className="grid transition-[grid-template-rows] duration-500 ease-(--ease-tween)"
                          style={{ gridTemplateRows: expanded ? "1fr" : "0fr" }}
                          inert={!expanded}
                        >
                          <div className="overflow-hidden">
                            {link.intro && (
                              <p className="t-body max-w-[520px] pb-4 text-(--muted)">
                                {link.intro}
                              </p>
                            )}
                            <ul className="grid grid-cols-2 gap-1 pb-4 @max-[810px]/page:grid-cols-1">
                              {(link.items ?? []).map((item, i) => (
                                // biome-ignore lint/suspicious/noArrayIndexKey: items have no ids
                                <li key={i}>
                                  <SiteLink
                                    href={item.href ?? ""}
                                    className="flex items-center gap-3.5 rounded-[6px] py-2.5 pr-2 transition-colors active:bg-(--paper)"
                                  >
                                    <span className="grid size-10 shrink-0 place-items-center rounded-[4px] bg-(--paper)">
                                      <FeatureIconView
                                        name={item.icon ?? ""}
                                        size={18}
                                      />
                                    </span>
                                    <span className="min-w-0">
                                      <span className="flex items-center gap-2 font-medium text-[16px] leading-[1.2]">
                                        {item.label}
                                        {news && isChangelog(item.href) && (
                                          <NewTag />
                                        )}
                                      </span>
                                      {item.text && (
                                        <span className="t-sm mt-0.5 block text-(--muted)">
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
                                className="mb-4 flex items-center gap-4 rounded-[6px] bg-(--deep) p-2.5 pr-4 text-white @min-[810px]/page:max-w-[480px]"
                              >
                                {link.feature.image?.src && (
                                  <img
                                    src={link.feature.image.src}
                                    alt={link.feature.image.alt ?? ""}
                                    loading="lazy"
                                    className="size-[72px] shrink-0 rounded-[4px] object-cover"
                                  />
                                )}
                                <span className="min-w-0 flex-1">
                                  {link.feature.tag && (
                                    <span className="t-tag font-medium text-(--lime)">
                                      {link.feature.tag}
                                    </span>
                                  )}
                                  <span className="mt-1 block font-medium text-[16px] leading-[1.2]">
                                    {link.feature.title}
                                  </span>
                                </span>
                                <span className="grid size-8 shrink-0 place-items-center rounded-full bg-(--lime) text-(--ink-2)">
                                  <Glyph name="arrowUpRight" size={14} />
                                </span>
                              </SiteLink>
                            )}
                            {link.href && link.more && (
                              <SiteLink
                                href={link.href}
                                className="t-btn mb-6 inline-flex items-center gap-2"
                              >
                                {link.more}
                                <Glyph name="arrowUpRight" size={14} />
                              </SiteLink>
                            )}
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
                {/* The bar shows the button from 810px up. */}
                <div
                  className="nav-drawer-row mt-auto pt-10 @min-[810px]/page:hidden [&>a]:w-full [&>a]:justify-center"
                  style={{ "--i": links.length } as never}
                >
                  <ELink path="cta" variant="dark" />
                </div>
              </div>
            </div>
          )}
        </div>
      </Block>
      {/* On pages without a dark hero the content starts below the bar. */}
      {fixed && nav === "light" && (
        <div aria-hidden="true" className="h-[98px] @max-[810px]/page:h-20" />
      )}
    </>
  );
}

const linkItem: Field[] = [
  { type: "text", key: "label", label: "Label" },
  { type: "href", key: "href", label: "Link to" },
];

export const SiteNav = defineBlock(SiteNavView, {
  label: "Navigation",
  fields: [
    { type: "text", key: "brand", label: "Brand" },
    { type: "link", key: "cta", label: "Button" },
    {
      type: "list",
      key: "links",
      label: "Links",
      title: "label",
      fields: [
        ...linkItem,
        { type: "text", key: "kicker", label: "Menu label" },
        { type: "text", key: "intro", label: "Menu intro", multiline: true },
        { type: "text", key: "more", label: "See all label" },
        {
          type: "list",
          key: "items",
          label: "Menu items",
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
        { type: "text", key: "feature.tag", label: "Card tag" },
        { type: "text", key: "feature.title", label: "Card title" },
        { type: "text", key: "feature.text", label: "Card text" },
        {
          type: "image",
          key: "feature.image",
          label: "Card image",
          optional: true,
        },
        { type: "href", key: "feature.href", label: "Card link" },
      ],
      make: () => ({ label: "New link", href: "/" }),
      max: 8,
    },
  ],
});
