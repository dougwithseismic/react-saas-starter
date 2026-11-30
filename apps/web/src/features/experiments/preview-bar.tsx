/*
 * The test preview bar on the live site (PRD 84). An admin looking at a page
 * with tests on it gets a bar at the bottom: the test, its variants as a
 * switch, and arrows between tests when there are several. Choosing a
 * variant shows it in place through the preview address (`?experiment=&
 * variant=`, so it can be shared and survives a reload), outlines the blocks
 * it adds, changes or moves, and scrolls to the first; "Next change" steps
 * through them. Escape, or the close button, goes back to what visitors see.
 * Loaded only for admins; previewing never assigns or counts anyone.
 */
import {
  controlKey,
  type PageContent,
  type PageExperiment,
  pageVersionDiff,
} from "@repo/contracts";
import { Badge, Button, cn, Segmented, SegmentedItem } from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { useRouter, useRouterState } from "@tanstack/react-router";
import {
  ChevronLeft,
  ChevronRight,
  FlaskConical,
  LocateFixed,
  X,
} from "lucide-react";
import {
  type KeyboardEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { prefersReducedMotion } from "../site/kit/motion";
import type { PreviewMark, PreviewMarkMap } from "../site/kit/preview-marks";
import { pageExperimentsOptions } from "./queries";
import "./preview-bar.css";

type Contents = { page: PageContent; parts: PageContent[] };

/** The node of a section test's arm for this variant, in any content shown. */
function armOf(contents: Contents, experimentId: string, key: string) {
  for (const content of [contents.page, ...contents.parts])
    for (const node of Object.values(content)) {
      const candidate = node as {
        type?: { resolvedName?: string };
        props?: { experimentId?: unknown };
        linkedNodes?: Record<string, string>;
      } | null;
      if (
        candidate?.type?.resolvedName === "SplitTest" &&
        candidate.props?.experimentId === experimentId
      )
        return candidate.linkedNodes?.[`arm-${key}`] ?? null;
    }
  return null;
}

/**
 * What a variant changes on the page: its added, changed and moved blocks
 * (and how many it removes, which can't be outlined). The control marks
 * what the other variants change, so it shows where the test is.
 */
function marksFor(test: PageExperiment, key: string, contents: Contents) {
  const marks = new Map<string, PreviewMark>();
  let removed = 0;
  if (test.kind === "block") {
    const arm = armOf(contents, test.id, key);
    if (arm) marks.set(arm, key === controlKey ? "tested" : "changed");
    return { marks, removed };
  }
  const control = { content: contents.page };
  const diffOf = (content: PageContent) =>
    pageVersionDiff(control, { content }).blocks.filter(
      (block) => block.id !== "ROOT",
    );
  if (key === controlKey) {
    for (const variant of test.variants)
      if (variant.content)
        for (const block of diffOf(variant.content))
          if (block.change !== "added") marks.set(block.id, "tested");
    return { marks, removed };
  }
  const content = test.variants.find((variant) => variant.key === key)?.content;
  if (content)
    for (const block of diffOf(content)) {
      if (block.change === "removed") removed += 1;
      else marks.set(block.id, block.change);
    }
  return { marks, removed };
}

/** The marked blocks on screen, in reading order. */
function markedBlocks() {
  return [
    ...document.querySelectorAll<HTMLElement>("[data-preview-change]"),
  ].filter((element) => element.getClientRects().length > 0);
}

const flashFor = 2400;

const statusLabel: Partial<Record<PageExperiment["status"], string>> = {
  draft: "Draft",
  paused: "Paused",
};

export default function ExperimentPreviewBar({
  slug,
  contents,
  preview,
  shown,
  raised,
  onMarks,
}: {
  slug: string;
  contents: Contents;
  /** The test and variant the address previews, if any. */
  preview: { experimentId: string; key: string } | null;
  /** Whether the previewed variant is on the page yet. */
  shown: boolean;
  /** The live editor's toolbar is at the bottom too, so sit above it. */
  raised: boolean;
  onMarks: (marks: PreviewMarkMap | null) => void;
}) {
  const router = useRouter();
  const location = useRouterState({ select: (state) => state.location });
  const list = useQuery(pageExperimentsOptions(slug));
  // A section test shows only where its block is published.
  const tests = useMemo(
    () =>
      (list.data?.experiments ?? []).filter(
        (test) =>
          test.kind === "page" || armOf(contents, test.id, controlKey) !== null,
      ),
    [list.data, contents],
  );
  const [chosen, setChosen] = useState<string | null>(null);
  const currentId = preview?.experimentId ?? chosen;
  const index = Math.max(
    0,
    tests.findIndex((test) => test.id === currentId),
  );
  const test = tests[index];
  const selected =
    test && preview?.experimentId === test.id ? preview.key : null;

  const found = useMemo(
    () => (test && selected ? marksFor(test, selected, contents) : null),
    [test, selected, contents],
  );
  useEffect(() => {
    onMarks(found?.marks.size ? found.marks : null);
  }, [found, onMarks]);
  useEffect(() => () => onMarks(null), [onMarks]);

  /** Shows a test's variant, or (null) what visitors see. */
  const show = useCallback(
    (next: { experimentId: string; key: string } | null) => {
      const params = new URLSearchParams(location.searchStr);
      if (next) {
        params.set("experiment", next.experimentId);
        params.set("variant", next.key);
      } else {
        params.delete("experiment");
        params.delete("variant");
      }
      const query = params.toString();
      void router.navigate({
        href: `${location.pathname}${query ? `?${query}` : ""}${location.hash ? `#${location.hash}` : ""}`,
        replace: true,
      });
    },
    [router, location],
  );

  // Outlines every marked block for a moment.
  const flashTimer = useRef(0);
  const flash = useCallback(() => {
    const root = document.documentElement;
    delete root.dataset.previewFlash;
    window.clearTimeout(flashTimer.current);
    requestAnimationFrame(() => {
      root.dataset.previewFlash = "";
      flashTimer.current = window.setTimeout(() => {
        delete root.dataset.previewFlash;
      }, flashFor);
    });
  }, []);
  useEffect(
    () => () => {
      window.clearTimeout(flashTimer.current);
      delete document.documentElement.dataset.previewFlash;
    },
    [],
  );

  // Scrolls to one marked block and outlines it.
  const [step, setStep] = useState(-1);
  const [count, setCount] = useState(0);
  const focusTimer = useRef(0);
  const focusOn = useCallback((target: number) => {
    const blocks = markedBlocks();
    setCount(blocks.length);
    const block = blocks[target];
    if (!block) return;
    setStep(target);
    for (const element of document.querySelectorAll<HTMLElement>(
      "[data-preview-focus]",
    ))
      delete element.dataset.previewFocus;
    window.clearTimeout(focusTimer.current);
    block.scrollIntoView({
      block: "center",
      behavior: prefersReducedMotion() ? "auto" : "smooth",
    });
    requestAnimationFrame(() => {
      block.dataset.previewFocus = "";
      focusTimer.current = window.setTimeout(() => {
        delete block.dataset.previewFocus;
      }, flashFor);
    });
  }, []);
  useEffect(() => () => window.clearTimeout(focusTimer.current), []);

  // Once the variant is on the page and its blocks are marked, show the
  // first change. The marks reach the page a render later, so look again
  // for a few frames before deciding nothing on screen changed.
  useEffect(() => {
    setStep(-1);
    setCount(0);
    if (!found?.marks.size || !shown) return;
    let frame = 0;
    let tries = 0;
    const look = () => {
      const blocks = markedBlocks();
      if (!blocks.length && tries++ < 30) {
        frame = requestAnimationFrame(look);
        return;
      }
      setCount(blocks.length);
      if (!blocks.length) return;
      flash();
      focusOn(0);
    };
    frame = requestAnimationFrame(look);
    return () => cancelAnimationFrame(frame);
  }, [found, shown, flash, focusOn]);

  const [announcement, setAnnouncement] = useState("");
  const variantName = test?.variants.find((v) => v.key === selected)?.name;
  useEffect(() => {
    if (!test || !selected || !shown) {
      setAnnouncement("");
      return;
    }
    const parts = [`Showing ${variantName ?? selected} of ${test.name}`];
    if (selected !== controlKey)
      parts.push(
        found?.marks.size
          ? `${found.marks.size} block${found.marks.size === 1 ? "" : "s"} changed`
          : "nothing changed",
      );
    setAnnouncement(parts.join(": "));
  }, [test, selected, shown, variantName, found]);

  const variants = useRef<HTMLDivElement>(null);
  if (!test) return null;

  const choose = (key: string) => show({ experimentId: test.id, key });
  const moveTest = (by: number) => {
    const next = tests[(index + by + tests.length) % tests.length];
    if (!next) return;
    setChosen(next.id);
    // Previewing carries on in the next test, from its control.
    if (preview) show({ experimentId: next.id, key: controlKey });
  };
  // Arrow keys move between variants, as in any radio group.
  const onVariantKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const keys = test.variants.map((variant) => variant.key);
    const at = selected ? keys.indexOf(selected) : -1;
    const target =
      event.key === "ArrowRight" || event.key === "ArrowDown"
        ? (at + 1) % keys.length
        : event.key === "ArrowLeft" || event.key === "ArrowUp"
          ? (at - 1 + keys.length) % keys.length
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? keys.length - 1
              : null;
    if (target === null) return;
    event.preventDefault();
    const key = keys[target];
    if (!key) return;
    choose(key);
    variants.current
      ?.querySelector<HTMLButtonElement>(`[data-variant="${key}"]`)
      ?.focus();
  };
  const changes =
    selected === null
      ? null
      : selected === controlKey
        ? count
          ? `Tested blocks ${step + 1}/${count}`
          : "Where it's tested"
        : count
          ? `Change ${step + 1}/${count}`
          : found?.removed
            ? `${found.removed} removed`
            : "Same as control";
  const label = statusLabel[test.status];

  return (
    <>
      <div
        role="toolbar"
        aria-label="Tests on this page"
        onKeyDown={(event) => {
          if (event.key === "Escape" && preview) {
            event.preventDefault();
            show(null);
          }
        }}
        className={cn(
          // Two groups, so a narrow screen puts the variants on a second row.
          "-translate-x-1/2 fixed left-1/2 z-[60] flex w-max max-w-[calc(100vw-1.5rem)] flex-wrap items-center justify-center gap-1.25 overflow-x-auto rounded-[calc(var(--fr-radius)+5px)] bg-panel p-1.25 text-foreground text-xs shadow-toolbar",
          raised ? "bottom-20" : "bottom-5",
        )}
      >
        <div className="flex min-w-0 max-w-full items-center gap-1.25">
          <FlaskConical
            aria-hidden="true"
            className="mx-1 size-3.5 shrink-0 text-(--fr-component)"
          />
          {tests.length > 1 && (
            <Button
              variant="ghost"
              size="icon"
              aria-label="Previous test"
              onClick={() => moveTest(-1)}
            >
              <ChevronLeft />
            </Button>
          )}
          <span className="flex min-w-0 items-center gap-1.5 px-1">
            <span className="max-w-40 truncate font-medium" title={test.name}>
              {test.name}
            </span>
            {label && <Badge variant="neutral">{label}</Badge>}
            {tests.length > 1 && (
              <span className="whitespace-nowrap text-(--fr-text-muted)">
                {index + 1} of {tests.length}
              </span>
            )}
          </span>
          {tests.length > 1 && (
            <Button
              variant="ghost"
              size="icon"
              aria-label="Next test"
              onClick={() => moveTest(1)}
            >
              <ChevronRight />
            </Button>
          )}
        </div>
        <div className="flex items-center gap-1.25">
          <Segmented
            ref={variants}
            type="single"
            aria-label={`Variants of ${test.name}`}
            value={selected ?? ""}
            onValueChange={(key) => {
              if (key) choose(key);
            }}
            onKeyDown={onVariantKey}
            className="h-7 w-auto shrink-0"
          >
            {test.variants.map((variant) => (
              <SegmentedItem
                key={variant.key}
                value={variant.key}
                data-variant={variant.key}
                className="h-6 flex-none whitespace-nowrap px-2"
              >
                {variant.name}
              </SegmentedItem>
            ))}
          </Segmented>
          {changes !== null && (
            <Button
              variant="ghost"
              disabled={!count}
              onClick={() => focusOn((step + 1) % count)}
              title={count ? "Next change" : undefined}
              className="whitespace-nowrap"
            >
              <LocateFixed />
              {changes}
            </Button>
          )}
          {preview && (
            <Button
              variant="ghost"
              size="icon"
              aria-label="Back to what visitors see"
              title="Back to what visitors see (Esc)"
              onClick={() => show(null)}
            >
              <X />
            </Button>
          )}
        </div>
      </div>
      <p role="status" className="sr-only">
        {announcement}
      </p>
    </>
  );
}
