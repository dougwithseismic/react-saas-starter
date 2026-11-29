/*
 * One tool at /tools/<slug>. The URL's search params are the inputs (the
 * route validated them with the tool's schema); the result is computed on
 * every render and is the biggest thing on the page, said again in one
 * sentence; the next step depends on it. Inputs write back to the URL with
 * replace, so typing never stacks history and a copied link is the result.
 */
import type { ToolSlug } from "@repo/contracts";
import { Link, useMatch, useNavigate, useSearch } from "@tanstack/react-router";
import { ArrowUp } from "lucide-react";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { analytics } from "../../lib/analytics";
import { ButtonArrow } from "../site/kit/glyph";
import {
  EmailResultButton,
  EmailResultForm,
  useEmailResult,
} from "./email-result";
import { CopyLink } from "./kit";
import { ToolsLayout } from "./layout";
import { type Tool, toolBySlug, toolPath, viewOf } from "./registry";

/** True while the element is on screen; false before it has been measured. */
function useOnScreen<T extends Element>() {
  const ref = useRef<T>(null);
  const [onScreen, setOnScreen] = useState(false);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new IntersectionObserver(([entry]) =>
      setOnScreen(Boolean(entry?.isIntersecting)),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, onScreen] as const;
}

/** The value once it has stopped changing for `delay` ms. */
function useSettled<T>(value: T, delay = 700) {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return settled;
}

function Kicker({ children }: { children: ReactNode }) {
  return <p className="site-kicker t-body text-(--muted)">{children}</p>;
}

/** The route's component: every tool route renders this, for its own tool. */
export default function ToolRoute() {
  // This component's own match, so it's right even mid-navigation.
  const routeId: string = useMatch({ strict: false }).routeId ?? "";
  const tool = toolBySlug(routeId.split("/").at(-1) ?? "");
  if (!tool) throw new Error(`No tool for ${routeId}`);
  return <ToolPage tool={tool} />;
}

function ToolPage({ tool }: { tool: Tool }) {
  // The route keeps the keys the address has; the schema fills in the rest.
  const present = useSearch({ strict: false });
  const search = useMemo(
    () => tool.search.parse(present) as Record<string, number>,
    [tool, present],
  );
  // A dragged slider changes many times a second; the result follows each
  // change from here, and the URL gets one write once the drag pauses
  // (browsers throttle, and Safari refuses, rapid history writes).
  const [pending, setPending] = useState<Record<string, number> | null>(null);
  const input = useMemo(
    () => (pending ? { ...search, ...pending } : search),
    [search, pending],
  );
  const result = useMemo(() => tool.compute(input), [tool, input]);
  const headline = tool.headline(input, result);
  const summary = tool.summary(input, result);
  const next = tool.next(input, result);
  // Screen readers hear the sentence once a drag or a number settles, not every step.
  const announced = useSettled(summary);
  const { Inputs, Details } = viewOf(tool);

  const navigate = useNavigate();
  const used = useRef(false);
  const set = useCallback(
    (patch: Record<string, number>) => {
      if (!used.current) {
        used.current = true;
        analytics.track("tool_used", { slug: tool.slug });
      }
      setPending((current) => ({ ...current, ...patch }));
    },
    [tool.slug],
  );
  // One write at a time, in order, so a slow write can't land after a newer
  // one and take the address (and the inputs) back a step.
  const writing = useRef<Promise<unknown>>(Promise.resolve());
  useEffect(() => {
    if (!pending) return;
    const timer = setTimeout(() => {
      writing.current = writing.current
        .then(() =>
          navigate({
            to: ".",
            search: ((previous: Record<string, unknown>) => ({
              ...previous,
              ...pending,
            })) as never,
            replace: true,
            resetScroll: false,
          }),
        )
        .then(
          () => setPending((current) => (current === pending ? null : current)),
          () => undefined,
        );
    }, 150);
    return () => clearTimeout(timer);
  }, [pending, navigate]);

  // The booking block reads the sentence when it's clicked, so typing
  // doesn't re-render it.
  const summaryRef = useRef(summary);
  summaryRef.current = summary;
  const booking = useMemo(
    () => ({
      slug: tool.slug,
      notes: () => `${tool.title}: ${summaryRef.current}`,
    }),
    [tool],
  );

  // On phones the result follows the visitor down the inputs as a bar.
  const [heroRef, heroOnScreen] = useOnScreen<HTMLDivElement>();
  const [inputsRef, inputsOnScreen] = useOnScreen<HTMLDivElement>();
  const barShown = inputsOnScreen && !heroOnScreen;

  // In the tool's own key order, so a result always has the same link.
  const query = () =>
    new URLSearchParams(
      Object.keys(tool.search.parse({})).map((key) => [
        key,
        String(input[key]),
      ]),
    ).toString();
  const link = () => `${window.location.origin}${toolPath(tool)}?${query()}`;
  const emailing = useEmailResult();
  const props = { input, result, set };

  return (
    <ToolsLayout
      booking={booking}
      after={
        <div
          className="tools-bar"
          data-shown={barShown || undefined}
          aria-hidden={!barShown}
        >
          <span className="flex min-w-0 flex-col">
            <span className="truncate font-(family-name:--font-display) text-[22px] leading-[1.1] tracking-[-0.03em] tabular-nums">
              {headline.value}
            </span>
            <span className="truncate text-[13px] opacity-70">
              {headline.label}
            </span>
          </span>
          <button
            type="button"
            tabIndex={barShown ? 0 : -1}
            className="inline-flex items-center gap-1.5"
            onClick={() =>
              heroRef.current?.scrollIntoView({
                behavior: "smooth",
                block: "center",
              })
            }
          >
            <ArrowUp aria-hidden size={14} /> Result
          </button>
        </div>
      }
    >
      <section className="site-wrap pt-16 pb-14 @max-[1280px]/page:pt-12 @max-[810px]/page:pt-8 @max-[810px]/page:pb-8">
        <nav
          aria-label="Breadcrumb"
          className="t-sm mb-8 text-(--muted) @max-[810px]/page:mb-5"
        >
          <Link to="/tools" className="transition-colors hover:text-(--ink)">
            Free tools
          </Link>
          <span aria-hidden className="mx-2">
            /
          </span>
          <span aria-current="page">{tool.name}</span>
        </nav>
        <h1 className="t-h1 max-w-[980px]">{tool.title}</h1>
        <p className="t-lg mt-6 max-w-[680px] text-(--muted) @max-[810px]/page:mt-4">
          {tool.description}
        </p>
      </section>

      <section className="site-wrap tools-layout">
        <div ref={inputsRef} className="tools-layout-inputs">
          <div className="tools-panel">
            <div className="tools-panel-inner">
              <Inputs {...props} />
            </div>
          </div>
          <p className="t-sm mt-4 px-1 text-(--muted)">
            Nothing you enter is stored. The result lives in the page's address,
            so the link is the result.
          </p>
        </div>

        <div ref={heroRef} className="tools-layout-result">
          <div className="flex flex-col gap-3">
            <span className="tools-headline">{headline.value}</span>
            <span className="tools-headline-label">{headline.label}</span>
          </div>
          <p className="sr-only" aria-live="polite">
            {announced}
          </p>
          <p className="t-lg mt-8 max-w-[640px] @max-[810px]/page:mt-5">
            {summary}
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-3 @max-[810px]/page:mt-6">
            <CopyLink href={link} />
            <EmailResultButton
              open={emailing.open}
              controls={emailing.id}
              onToggle={emailing.toggle}
            />
          </div>
          {emailing.open && (
            <EmailResultForm
              id={emailing.id}
              slug={tool.slug as ToolSlug}
              query={query}
            />
          )}
        </div>

        <div className="tools-layout-details">
          <Details {...props} />
        </div>
      </section>

      <section className="site-wrap pt-[132px] pb-16 @max-[1280px]/page:pt-24 @max-[810px]/page:pt-16 @max-[810px]/page:pb-10">
        <div className="tools-next">
          <div className="flex max-w-[820px] flex-col gap-5">
            <Kicker>Next step</Kicker>
            <h2 className="t-h3">{next.title}</h2>
            <p className="t-lg">{next.text}</p>
          </div>
          <div className="flex flex-col items-stretch gap-3">
            {[next.primary, next.secondary].map((link, index) => (
              <Link
                key={link.href}
                to={link.href}
                className="site-btn t-btn justify-center"
                data-variant={index === 0 ? "dark" : "outline-dark"}
              >
                {link.label}
                <ButtonArrow />
              </Link>
            ))}
          </div>
        </div>
      </section>
    </ToolsLayout>
  );
}
