/*
 * Site search (PRD 80, part F): a dialog over the page that finds the site's
 * pages, answers, guides and tools as you type, in the page's language.
 * Arrow keys move through the results, Enter opens one, Escape closes. On
 * phones it fills the screen.
 */
import {
  type SearchSegment,
  type SiteSearchResult,
  siteSearchKinds,
} from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { useRouter, useRouterState } from "@tanstack/react-router";
import { CornerDownLeft, Search } from "lucide-react";
import {
  Fragment,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { analytics } from "../../../lib/analytics";
import { useEditing, useSite } from "../kit/editable";
import { wrapTab } from "../kit/focus";
import { useScrollLock } from "../scroll-lock";
import { siteSearchOptions } from "./queries";
import {
  closeSearch,
  leaveSearch,
  openSearch,
  useSearchHost,
  useSearchKeys,
  useSearchOpen,
} from "./store";
import "../kit/site.css";
import "./search.css";

/** How long typing pauses before the query is sent. */
const pause = 150;

function Marked({ segments }: { segments: SearchSegment[] }) {
  return segments.map((segment, index) =>
    segment.match ? (
      // biome-ignore lint/suspicious/noArrayIndexKey: segments are fixed per result
      <mark key={index}>{segment.text}</mark>
    ) : (
      // biome-ignore lint/suspicious/noArrayIndexKey: segments are fixed per result
      <Fragment key={index}>{segment.text}</Fragment>
    ),
  );
}

function SearchDialog({ language }: { language?: string }) {
  const router = useRouter();
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [sent, setSent] = useState("");
  useEffect(() => {
    const next = query.trim();
    const timer = window.setTimeout(() => setSent(next), next ? pause : 0);
    return () => window.clearTimeout(timer);
  }, [query]);
  const search = useQuery(siteSearchOptions(sent, language));
  const shown = sent ? search.data : undefined;
  const results = shown?.results ?? [];
  // Track each settled site search once (PRD 162).
  const lastTrackedQuery = useRef("");
  useEffect(() => {
    if (!shown?.query || shown.query === lastTrackedQuery.current) return;
    lastTrackedQuery.current = shown.query;
    analytics.track("site_searched", {
      q: shown.query,
      results: shown.results.length,
    });
  }, [shown]);
  // The highlighted result, reset to the first whenever the results change.
  const [pick, setPick] = useState({ query: "", index: 0 });
  const active =
    pick.query === shown?.query
      ? Math.min(pick.index, Math.max(results.length - 1, 0))
      : 0;
  const choose = (index: number) =>
    setPick({ query: shown?.query ?? "", index });

  useEffect(() => input.current?.focus(), []);
  // The page behind doesn't scroll, and going to another page (Back, say)
  // closes search.
  useScrollLock(true);
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const openedOn = useRef(pathname);
  useEffect(() => {
    if (pathname !== openedOn.current) leaveSearch();
  }, [pathname]);
  const listId = `${id}-results`;
  const optionId = (index: number) => `${id}-result-${index}`;
  const activeId = results.length ? optionId(active) : undefined;
  useEffect(() => {
    if (activeId)
      document.getElementById(activeId)?.scrollIntoView({ block: "nearest" });
  }, [activeId]);

  const go = (path: string) => {
    leaveSearch();
    void router.navigate({ href: path });
  };
  const onInputKey = (event: KeyboardEvent<HTMLInputElement>) => {
    // Confirming a Japanese or Chinese word with Enter isn't choosing a
    // result; Safari reports that Enter as key code 229 after composing ends.
    if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229)
      return;
    const count = results.length;
    if (event.key === "ArrowDown" && count) {
      event.preventDefault();
      choose((active + 1) % count);
    } else if (event.key === "ArrowUp" && count) {
      event.preventDefault();
      choose((active - 1 + count) % count);
    } else if (event.key === "Enter") {
      const result = results[active];
      if (!result) return;
      event.preventDefault();
      go(result.path);
    }
  };
  // Escape closes; Tab stays inside, between the field and the close button.
  const onKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeSearch();
    } else if (event.key === "Tab") {
      wrapTab(event, event.currentTarget, "input, button:not([disabled])");
    }
  };
  const onResultClick = (event: MouseEvent, path: string) => {
    // A new tab or window keeps the dialog as it is.
    if (
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    event.preventDefault();
    go(path);
  };

  let body: ReactNode;
  let status = "";
  if (!sent)
    body = (
      <p className="site-search-note">
        Find pages, answers and guides on this site.
      </p>
    );
  else if (search.isError) {
    status = "Search isn't working right now.";
    body = (
      <p className="site-search-note">
        Search isn't working right now. Try again in a moment.
      </p>
    );
  } else if (!shown) {
    body = <p className="site-search-note">Searching…</p>;
  } else if (!results.length) {
    status = `No results for ${shown.query}.`;
    body = (
      <div className="site-search-note">
        <p className="site-search-empty">
          No results for “<strong>{shown.query}</strong>”
        </p>
        <p>Check the spelling, or try fewer words.</p>
      </div>
    );
  } else {
    status = `${results.length} ${results.length === 1 ? "result" : "results"}.`;
    body = (
      <div
        id={listId}
        role="listbox"
        aria-label="Results"
        className="site-search-results"
        data-busy={search.isFetching || undefined}
      >
        {results.map((result: SiteSearchResult, index) => (
          <a
            key={result.path}
            id={optionId(index)}
            href={result.path}
            role="option"
            aria-selected={index === active}
            tabIndex={-1}
            className="site-search-result"
            onClick={(event) => onResultClick(event, result.path)}
            onMouseMove={() => index !== active && choose(index)}
          >
            <span className="site-search-result-top">
              <span className="site-search-result-title">
                <Marked segments={result.title} />
              </span>
              <span className="site-search-kind">
                {siteSearchKinds[result.kind] ?? "Page"}
              </span>
            </span>
            {result.snippet.length > 0 && (
              <span className="site-search-snippet">
                <Marked segments={result.snippet} />
              </span>
            )}
            <CornerDownLeft
              size={16}
              aria-hidden="true"
              className="site-search-enter"
            />
          </a>
        ))}
      </div>
    );
  }

  return (
    <div className="site site-search-root">
      <div
        className="site-search-backdrop"
        aria-hidden="true"
        onClick={closeSearch}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Search the site"
        className="site-search"
        // A click on the dialog's blank space keeps focus in it, so Escape
        // and Tab still work.
        tabIndex={-1}
        onKeyDown={onKey}
      >
        <div className="site-search-bar">
          <Search size={20} aria-hidden="true" className="site-search-icon" />
          <input
            ref={input}
            type="text"
            role="combobox"
            aria-label="Search the site"
            aria-expanded={results.length > 0}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={activeId}
            placeholder="Search the site"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="search"
            maxLength={100}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={onInputKey}
            className="site-search-input"
          />
          <button
            type="button"
            className="site-search-close"
            onClick={closeSearch}
            aria-label="Close search"
          >
            <kbd className="site-search-close-key">Esc</kbd>
            <span className="site-search-close-text">Cancel</span>
          </button>
        </div>
        <div className="site-search-body">{body}</div>
        <p className="site-search-keys" aria-hidden="true">
          <span>
            <kbd>↑</kbd>
            <kbd>↓</kbd> to choose
          </span>
          <span>
            <kbd>↵</kbd> to open
          </span>
          <span>
            <kbd>esc</kbd> to close
          </span>
        </p>
        <p className="sr-only" role="status">
          {status}
        </p>
      </div>
    </div>
  );
}

/**
 * A way into search, for a button or block: it opens the dialog, and the
 * first on the page draws it and listens for ⌘K and "/". Inert while the
 * page is being edited.
 */
export function useSearchEntry() {
  const editing = useEditing();
  const { language } = useSite();
  const host = useSearchHost(!editing);
  useSearchKeys(host);
  const open = useSearchOpen();
  return {
    open: (event: MouseEvent<HTMLElement>) => {
      if (!editing) openSearch(event.currentTarget);
    },
    dialog:
      host && open
        ? createPortal(<SearchDialog language={language} />, document.body)
        : null,
  };
}

/** "⌘K" on a Mac, "Ctrl K" elsewhere, nothing on a touch screen; after hydration. */
export function useSearchShortcut() {
  const [label, setLabel] = useState<string | null>(null);
  useEffect(() => {
    if (window.matchMedia("(pointer: coarse)").matches) return;
    setLabel(/Mac|iP(hone|ad)/.test(navigator.userAgent) ? "⌘K" : "Ctrl K");
  }, []);
  return label;
}

/** The header's search button: a magnifier beside the menu (PRD 80, part F). */
export function NavSearchButton() {
  const { open, dialog } = useSearchEntry();
  const shortcut = useSearchShortcut();
  return (
    <>
      <button
        type="button"
        className="nav-search"
        data-spot="site-search"
        aria-label="Search"
        aria-haspopup="dialog"
        title={shortcut ? `Search (${shortcut})` : "Search"}
        onClick={open}
      >
        <Search size={20} aria-hidden="true" />
      </button>
      {dialog}
    </>
  );
}
