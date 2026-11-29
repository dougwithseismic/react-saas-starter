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
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { analytics } from "../../lib/analytics";
import {
  EmailResultButton,
  EmailResultForm,
  useEmailResult,
} from "./email-result";
import { CopyLink } from "./kit";
import { Roll, ToolsHero, ToolsLayout } from "./layout";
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
            <span className="tools-bar-value truncate">{headline.value}</span>
            <span className="tools-bar-label truncate">{headline.label}</span>
          </span>
          <button
            type="button"
            tabIndex={barShown ? 0 : -1}
            className="tools-bar-btn"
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
      <ToolsHero
        trail={[{ name: "Free tools", to: "/tools" }]}
        current={tool.name}
        title={tool.title}
        titleClass="t-h2"
        lead={tool.description}
      />

      <section className="mk-section site-wrap tools-layout">
        <div ref={inputsRef} className="tools-layout-inputs">
          <div className="tools-panel">
            <Inputs {...props} />
          </div>
          <p className="t-sm tools-panel-note">
            Nothing you enter is stored. The result lives in the page's address,
            so the link is the result.
          </p>
        </div>

        <div ref={heroRef} className="tools-layout-result">
          <span className="site-kicker t-body tools-result-kicker">
            Your result
          </span>
          <div className="tools-result-head">
            <span className="tools-headline">{headline.value}</span>
            <span className="tools-headline-label">{headline.label}</span>
          </div>
          <p className="sr-only" aria-live="polite">
            {announced}
          </p>
          <p className="t-lg tools-summary">{summary}</p>
          <div className="tools-actions">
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

      <section className="site-wrap tools-next-section">
        <div className="tools-next">
          <div className="tools-next-text">
            <p className="site-kicker t-body">Next step</p>
            <h2 className="t-h3">{next.title}</h2>
            <p className="t-lg">{next.text}</p>
          </div>
          <div className="tools-next-actions">
            {[next.primary, next.secondary].map((link, index) => (
              <Link
                key={link.href}
                to={link.href}
                className="site-btn mk-btn tools-next-btn"
                data-variant={index === 0 ? "accent" : "outline-light"}
              >
                <Roll>{link.label}</Roll>
              </Link>
            ))}
          </div>
        </div>
      </section>
    </ToolsLayout>
  );
}
