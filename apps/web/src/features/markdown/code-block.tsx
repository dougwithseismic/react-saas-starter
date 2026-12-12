/*
 * Syntax-highlighted code block with line numbers, one-click copy, and
 * lightweight API reference hover cards (portal-rendered so they never clip
 * inside horizontally scrolling `<pre>` frames and stay SSR-identical).
 */
import { Check, Copy } from "lucide-react";
import {
  Children,
  Fragment,
  isValidElement,
  type ReactElement,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { type CodeApiRef, lookupCodeApiRef } from "./code-api-reference";
import {
  type HighlightToken,
  highlightCode,
  parseCodeMetaTitle,
} from "./code-highlight";
import "./code-block.css";

const OPEN_DELAY = 140;
const CLOSE_DELAY = 130;
const GAP = 8;
const EDGE = 10;

type Placement = { left: number; top: number; width: number; below: boolean };

function placeCard(anchor: DOMRect, height: number): Placement {
  const viewportWidth =
    document.documentElement.clientWidth || window.innerWidth;
  const viewportHeight = window.innerHeight;
  const width = Math.min(340, viewportWidth - EDGE * 2);
  const left = Math.min(
    Math.max(anchor.left + anchor.width / 2 - width / 2, EDGE),
    viewportWidth - width - EDGE,
  );
  // Prefer placing the card *above* the hovered symbol (matching IDE hover
  // cards), flipping below when there isn't enough room near the top edge.
  const roomAbove = anchor.top - GAP - EDGE;
  const roomBelow = viewportHeight - anchor.bottom - GAP - EDGE;
  const below = height > roomAbove && roomBelow > roomAbove;
  const top = below
    ? Math.min(anchor.bottom + GAP, viewportHeight - height - EDGE)
    : Math.max(anchor.top - GAP - height, EDGE);
  return { left, top, width, below };
}

function isDarkCodeSurface(element: HTMLElement): boolean {
  if (element.closest(".site")) return false;
  return Boolean(element.closest(".dark, [data-theme='dark']"));
}

/** Renders inline backtick spans inside a reference summary without pulling in a parser. */
function SummaryText({ text }: { text: string }) {
  const parts = text.split(/(`[^`]+`)/g);
  let cursor = 0;
  return (
    <>
      {parts.map((part) => {
        const key = `${cursor}:${part.length}`;
        cursor += part.length;
        return part.startsWith("`") && part.endsWith("`") && part.length > 2 ? (
          <code key={key}>{part.slice(1, -1)}</code>
        ) : (
          <Fragment key={key}>{part}</Fragment>
        );
      })}
    </>
  );
}

function CodeRefToken({
  token,
  apiRef,
}: {
  token: HighlightToken;
  apiRef: CodeApiRef;
}) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const timerRef = useRef<number | null>(null);
  const [open, setOpen] = useState(false);
  const [dark, setDark] = useState(false);
  const [place, setPlace] = useState<Placement | null>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const scheduleOpen = useCallback(
    (delay: number) => {
      clearTimer();
      if (delay === 0) {
        if (triggerRef.current) setDark(isDarkCodeSurface(triggerRef.current));
        setOpen(true);
        return;
      }
      timerRef.current = window.setTimeout(() => {
        if (triggerRef.current) setDark(isDarkCodeSurface(triggerRef.current));
        setOpen(true);
      }, delay);
    },
    [clearTimer],
  );

  const scheduleClose = useCallback(
    (delay: number) => {
      clearTimer();
      if (delay === 0) {
        setOpen(false);
        return;
      }
      timerRef.current = window.setTimeout(() => setOpen(false), delay);
    },
    [clearTimer],
  );

  useEffect(() => () => clearTimer(), [clearTimer]);

  const position = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const height = cardRef.current?.offsetHeight ?? 140;
    setPlace(placeCard(rect, height));
  }, []);

  useLayoutEffect(() => {
    if (!open) {
      setPlace(null);
      return;
    }
    position();
  }, [open, position]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    const onOutside = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (
        target &&
        (triggerRef.current?.contains(target) ||
          cardRef.current?.contains(target))
      )
        return;
      setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("scroll", position, true);
    window.addEventListener("resize", position);
    document.addEventListener("pointerdown", onOutside);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", position, true);
      window.removeEventListener("resize", position);
      document.removeEventListener("pointerdown", onOutside);
    };
  }, [open, position]);

  const tokenClass =
    token.kind === "plain" ? "code-ref" : `code-tok-${token.kind} code-ref`;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={tokenClass}
        data-open={open || undefined}
        aria-label={`${apiRef.title}: ${apiRef.summary}`}
        onMouseEnter={() => scheduleOpen(OPEN_DELAY)}
        onMouseLeave={() => scheduleClose(CLOSE_DELAY)}
        onFocus={() => scheduleOpen(0)}
        onBlur={(event) => {
          const next = event.relatedTarget as Node | null;
          if (next && cardRef.current?.contains(next)) return;
          scheduleClose(0);
        }}
        onClick={(event) => {
          event.stopPropagation();
          if (open) scheduleClose(0);
          else scheduleOpen(0);
        }}
      >
        {token.text}
      </button>
      {open &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={cardRef}
            role="tooltip"
            className="code-ref-card"
            data-dark={dark || undefined}
            data-below={place?.below || undefined}
            style={
              place
                ? {
                    left: place.left,
                    top: place.top,
                    width: place.width,
                  }
                : { visibility: "hidden", left: 0, top: 0, width: 320 }
            }
            onMouseEnter={clearTimer}
            onMouseLeave={() => scheduleClose(CLOSE_DELAY)}
          >
            <div className="code-ref-head">
              <span className="code-ref-title">{apiRef.title}</span>
              <span className="code-ref-kind">{apiRef.kind}</span>
            </div>
            {apiRef.signature && (
              <div className="code-ref-sig">{apiRef.signature}</div>
            )}
            <p className="code-ref-summary">
              <SummaryText text={apiRef.summary} />
            </p>
            {apiRef.href && (
              <a
                href={apiRef.href}
                className="code-ref-link"
                onClick={() => setOpen(false)}
              >
                {apiRef.hrefLabel ?? "Read docs"} →
              </a>
            )}
          </div>,
          document.body,
        )}
    </>
  );
}

export function CodeBlock({
  code,
  language,
  title,
  compact = false,
  showLineNumbers,
}: {
  code: string;
  language?: string | null;
  title?: string | null;
  compact?: boolean;
  showLineNumbers?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const copyTimer = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
    };
  }, []);

  const highlighted = useMemo(
    () => highlightCode(code, language),
    [code, language],
  );
  const numbered = showLineNumbers ?? highlighted.lines.length > 1;
  const trimmed = code.replace(/\n$/, "");

  const handleCopy = () => {
    void navigator.clipboard?.writeText(trimmed).then(() => {
      setCopied(true);
      if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
      copyTimer.current = window.setTimeout(() => setCopied(false), 1800);
    });
  };

  return (
    <div
      className="code-block"
      data-lang={highlighted.language}
      data-compact={compact || undefined}
    >
      <div className="code-block-header">
        <div className="code-block-meta">
          {title ? (
            <span className="code-block-title">{title}</span>
          ) : (
            <span className="code-block-lang">{highlighted.label}</span>
          )}
          {highlighted.hasRefs && (
            <span className="code-block-hint">
              <span className="code-block-hint-dot" aria-hidden="true" />
              Hover symbols
            </span>
          )}
        </div>
        <button
          type="button"
          className="code-block-copy"
          aria-label={copied ? "Copied" : "Copy code"}
          onClick={handleCopy}
        >
          {copied ? (
            <>
              <Check size={13} aria-hidden="true" />
              Copied
            </>
          ) : (
            <>
              <Copy size={13} aria-hidden="true" />
              Copy
            </>
          )}
        </button>
      </div>
      <pre className="code-block-pre">
        <code className={`code-block-code language-${highlighted.language}`}>
          {highlighted.lines.map((tokens, lineIdx) => {
            const lineNumber = lineIdx + 1;
            let col = 0;
            return (
              <span
                key={`line-${lineNumber}`}
                className={
                  numbered ? "code-line" : "code-line code-line-no-gutter"
                }
              >
                {numbered && (
                  <span className="code-gutter" aria-hidden="true">
                    {lineNumber}
                  </span>
                )}
                <span className="code-line-text">
                  {tokens.length === 0
                    ? " "
                    : tokens.map((token) => {
                        const tokenKey = `${lineNumber}:${col}:${token.text.length}`;
                        col += token.text.length;
                        const apiRef = token.refKey
                          ? lookupCodeApiRef(token.refKey)
                          : undefined;
                        if (apiRef) {
                          return (
                            <CodeRefToken
                              key={tokenKey}
                              token={token}
                              apiRef={apiRef}
                            />
                          );
                        }
                        if (token.kind === "plain") {
                          return (
                            <Fragment key={tokenKey}>{token.text}</Fragment>
                          );
                        }
                        return (
                          <span
                            key={tokenKey}
                            className={`code-tok-${token.kind}`}
                          >
                            {token.text}
                          </span>
                        );
                      })}
                </span>
              </span>
            );
          })}
        </code>
      </pre>
    </div>
  );
}

function extractText(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(extractText).join("");
  if (isValidElement<{ children?: ReactNode }>(node))
    return extractText(node.props.children);
  return "";
}

/**
 * Rehype plugin that forwards fenced code block `meta` strings (such as
 * `title="apps/server/src/app/index.ts"`) onto `data-meta` on the `<code>`
 * element so `MarkdownPre` can display filenames cleanly.
 */
type HastMetaNode = {
  type: string;
  tagName?: string;
  data?: { meta?: unknown };
  properties?: Record<string, unknown>;
  children?: HastMetaNode[];
};

export function rehypeCodeMeta() {
  return (tree: HastMetaNode) => {
    const walk = (node: HastMetaNode) => {
      if (
        node.type === "element" &&
        node.tagName === "code" &&
        typeof node.data?.meta === "string" &&
        node.data.meta.trim()
      ) {
        node.properties = {
          ...node.properties,
          "data-meta": node.data.meta,
        };
      }
      node.children?.forEach(walk);
    };
    walk(tree);
  };
}

/**
 * Drop-in `pre` component for `react-markdown`: extracts the inner `<code>`
 * element's language class, optional `data-meta` title, and raw source text,
 * then renders `<CodeBlock>`.
 */
export function MarkdownPre({
  children,
  compact = false,
}: {
  children?: ReactNode;
  compact?: boolean;
}) {
  const first = Children.toArray(children).find((child) =>
    isValidElement(child),
  ) as
    | ReactElement<{
        className?: string;
        children?: ReactNode;
        "data-meta"?: string;
      }>
    | undefined;

  const className = first?.props?.className ?? "";
  const langMatch = /language-([^\s]+)/.exec(className);
  const language = langMatch?.[1] ?? null;
  const title = parseCodeMetaTitle(first?.props?.["data-meta"]);
  const code = extractText(first ? first.props.children : children);

  return (
    <CodeBlock
      code={code}
      language={language}
      title={title}
      compact={compact}
    />
  );
}
