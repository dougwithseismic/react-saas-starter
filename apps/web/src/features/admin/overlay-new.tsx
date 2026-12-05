/*
 * New overlay (PRD 88, part A; PRD 95): a gallery of starting points,
 * grouped by what they're for, each drawn with the site's own styles over
 * a sketch of a page, at its kind's place and size. Words a starter leaves
 * for the admin to fill in ({code}, a paywall's {plan}) show samples here
 * only. Hovering or focusing a card plays its entrance. Search and the
 * filters for what it's for, how it shows and where it fits live in the
 * URL. One click on "Use this" makes the draft (and its draft form, for
 * those that ask for something) and opens it in the editor over a real
 * page.
 */
import {
  isReadOnly,
  type OverlayFit,
  type OverlayKind,
  type OverlayStarter,
  type OverlayStarterInfo,
  overlayFitLabels,
  overlayFits,
  overlayGoalLabels,
  overlayKindLabels,
  overlayKinds,
  overlayStarterContent,
  overlayStarterForm,
  overlayStarterList,
  overlayStarterSettings,
  overlaySummarySchema,
  overlayTriggerSummary,
  withOverlaySamples,
} from "@repo/contracts";
import { Button, SearchField, Spinner, toast } from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import {
  memo,
  type RefObject,
  startTransition,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { post } from "../../lib/api";
import { sessionOptions } from "../auth/queries";
import { plural } from "../experiments/queries";
import { replayOverlayEntrance } from "../site/overlays/shell";
import { OverlayPreview } from "./overlay-preview";
import { adminKey } from "./queries";
import { type OverlayGallerySearch, overlayGalleryGoals } from "./search";
import "../site/kit/site.css";
import "../site/overlays/overlays.css";

type GalleryGoal = (typeof overlayGalleryGoals)[number];

const goalLabels: Record<GalleryGoal, string> = {
  ...overlayGoalLabels,
  ask: "Ask your visitors",
  blank: "Start blank",
};
const goalNotes: Record<GalleryGoal, string> = {
  list: "Emails for a newsletter, a download, a waitlist or an event.",
  ask: "A question or two, with the score that matters in their results.",
  convert: "Towards signing up, booking a call or buying, and paywalls.",
  announce: "Something new, an event, or a notice for everyone.",
  engage: "Referrals, and following along elsewhere.",
  shop: "Free delivery, a first-order code, a saved cart and back in stock.",
  blank: "One of each kind, to make your own.",
};

const goalOf = (starter: OverlayStarterInfo): GalleryGoal =>
  starter.goal ?? "blank";

/** What each card says it starts with: its kind, then what opens it. */
const startsWith = new Map(
  overlayStarterList.map((starter) => [
    starter.id,
    overlayTriggerSummary(overlayStarterSettings(starter.id)),
  ]),
);

/** Everything a card can be found by, in lower case. */
const searchText = new Map(
  overlayStarterList.map((starter) => [
    starter.id,
    [
      starter.label,
      starter.name,
      starter.description,
      goalLabels[goalOf(starter)],
      overlayKindLabels[starter.kind],
      startsWith.get(starter.id) ?? "",
      ...starter.fit.map((fit) => overlayFitLabels[fit]),
      starter.form ? "form" : "",
    ]
      .join(" ")
      .toLowerCase(),
  ]),
);

/**
 * A starter as visitors would meet it, scaled down to its card. Memoised:
 * its id is all it takes, so typing in the search doesn't redraw it.
 */
const StarterPreview = memo(function StarterPreview({
  starter,
}: {
  starter: OverlayStarter;
}) {
  const { content, sample } = useMemo(
    () => ({
      // Samples in place of words to fill in: the draft keeps them.
      content: withOverlaySamples(overlayStarterContent(starter)),
      sample: overlayStarterForm(starter) ?? undefined,
    }),
    [starter],
  );
  return <OverlayPreview content={content} sample={sample} samples />;
});

/** One observer per scrolling box, telling each card it watches when it's near. */
const nearWatchers = new Map<
  Element | null,
  {
    observer: IntersectionObserver;
    cards: Map<Element, (near: boolean) => void>;
  }
>();

function watchNear(
  root: Element | null,
  element: Element,
  onChange: (near: boolean) => void,
) {
  let watcher = nearWatchers.get(root);
  if (!watcher) {
    const cards = new Map<Element, (near: boolean) => void>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries)
          cards.get(entry.target)?.(entry.isIntersecting);
      },
      { root, rootMargin: "100% 0px" },
    );
    watcher = { observer, cards };
    nearWatchers.set(root, watcher);
  }
  const { observer, cards } = watcher;
  cards.set(element, onChange);
  observer.observe(element);
  return () => {
    observer.unobserve(element);
    cards.delete(element);
    if (cards.size) return;
    observer.disconnect();
    nearWatchers.delete(root);
  };
}

/**
 * Whether the element is within a screen of view. The gallery scrolls in
 * its own box, so that's what it watches: some fifty cards each draw real
 * blocks, and only those near the screen need to, so a card's preview
 * goes again once it's scrolled well away. They draw as a transition,
 * which yields to taps: drawn at once, a dozen previews held the page for
 * half a second after each filter.
 */
function useNear(ref: RefObject<HTMLElement | null>) {
  const [near, setNear] = useState(false);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    if (typeof IntersectionObserver === "undefined") return setNear(true);
    return watchNear(element.closest("[data-gallery]"), element, (now) =>
      startTransition(() => setNear(now)),
    );
  }, [ref]);
  return near;
}

function StarterCard({
  starter,
  readOnly,
  pending,
  disabled,
  onUse,
}: {
  starter: OverlayStarterInfo;
  readOnly: boolean;
  pending: boolean;
  disabled: boolean;
  onUse: () => void;
}) {
  const preview = useRef<HTMLDivElement>(null);
  const near = useNear(preview);
  const play = () => replayOverlayEntrance(preview.current);
  return (
    // The preview holds real blocks, so the card is a list item with one
    // button stretched over it rather than a button around them.
    <li
      className="group relative grid min-w-0 overflow-hidden rounded-(--fr-radius-lg,12px) border border-(--fr-card-border) bg-panel shadow-card transition-[border-color,box-shadow,transform] duration-200 hover:-translate-y-0.5 hover:border-tint/60 has-focus-visible:border-tint has-focus-visible:ring-2 has-focus-visible:ring-ring motion-reduce:transition-none motion-reduce:hover:translate-y-0"
      onPointerEnter={play}
      onFocus={play}
      data-starter={starter.id}
    >
      <div
        ref={preview}
        aria-hidden="true"
        inert
        className="pointer-events-none relative aspect-[1080/675] overflow-hidden border-(--fr-card-border) border-b bg-white"
      >
        {near && <StarterPreview starter={starter.id} />}
        {pending && (
          <div className="absolute inset-0 grid place-items-center bg-panel/70">
            <Spinner />
          </div>
        )}
      </div>
      <div className="grid min-w-0 gap-1 px-3 pt-2.5 pb-3">
        <div className="flex min-w-0 items-center gap-2">
          <h4 className="min-w-0 flex-1 truncate font-[550] text-foreground">
            {starter.label}
          </h4>
          {!readOnly && (
            // Stretched over the card, the button is hovered with it: its
            // own hover colour has to be the primary too, or the variant's
            // (the stronger rule) leaves white text on light grey.
            <Button
              size="sm"
              variant="secondary"
              onClick={onUse}
              disabled={disabled}
              aria-label={`Use this: ${starter.label}`}
              aria-busy={pending || undefined}
              className="static shrink-0 after:absolute after:inset-0 after:content-[''] hover:bg-primary group-hover:bg-primary group-hover:text-primary-foreground group-has-focus-visible:bg-primary group-has-focus-visible:text-primary-foreground disabled:cursor-wait"
            >
              Use this
            </Button>
          )}
        </div>
        <span className="line-clamp-2 text-muted-foreground leading-[1.5]">
          {starter.description}
        </span>
        <span className="truncate text-(--fr-text-muted)">
          {overlayKindLabels[starter.kind]}
          {` · ${startsWith.get(starter.id)}`}
          {starter.form ? " · Makes a form" : ""}
        </span>
      </div>
    </li>
  );
}

/** A row of filters, each a link that keeps the others. */
function Filters<Value extends string>({
  label,
  values,
  labels,
  counts,
  to,
}: {
  label: string;
  values: readonly Value[];
  labels: Record<Value, string>;
  counts: (value: Value | undefined) => number;
  to: (value: Value | undefined) => Partial<OverlayGallerySearch>;
}) {
  const chip =
    "inline-flex h-7.5 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-(--fr-card-border) px-3 text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring aria-[current=page]:border-transparent aria-[current=page]:bg-foreground aria-[current=page]:text-background";
  const options: (Value | undefined)[] = [undefined, ...values];
  return (
    <nav aria-label={label} className="flex min-w-0 items-center gap-3">
      {/* On a phone too: three rows that each start with "All" need it. */}
      <span className="w-20 shrink-0 text-(--fr-text-muted) max-sm:w-14 max-sm:text-[12px]">
        {label}
      </span>
      {/* No scrollbar on the swipeable row: a scrollbar shown after it
          scrolls covers the chips' lower half and takes the press. */}
      <ul className="-mr-5 sm:mr-0 flex min-w-0 flex-1 gap-1.5 overflow-x-auto pr-5 [scrollbar-width:none] sm:flex-wrap sm:overflow-visible sm:pr-0 [&::-webkit-scrollbar]:hidden">
        {options.map((value) => (
          <li key={value ?? "all"}>
            <Link
              to="."
              search={(prev: OverlayGallerySearch) => ({
                ...prev,
                ...to(value),
              })}
              replace
              // A filter, not a new page: no page transition, which would
              // also swallow a click on the next chip while it plays.
              viewTransition={false}
              // Current only when the whole search matches: the router
              // marks it so (aria-current="page").
              activeOptions={{ exact: true, includeSearch: true }}
              className={chip}
            >
              {value ? labels[value] : "All"}
              <span className="text-[11px] opacity-60">{counts(value)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

type Filter = {
  words: string[];
  goal?: GalleryGoal;
  kind?: OverlayKind;
  fit?: OverlayFit;
};

const matching = ({ words, goal, kind, fit }: Filter) =>
  overlayStarterList.filter((starter) => {
    const text = searchText.get(starter.id) ?? "";
    return (
      (!goal || goalOf(starter) === goal) &&
      (!kind || starter.kind === kind) &&
      (!fit || starter.fit.includes(fit)) &&
      words.every((word) => text.includes(word))
    );
  });

const wordsOf = (query: string) =>
  query.trim().toLowerCase().split(/\s+/).filter(Boolean);

/** Why nothing shows, in words, from what's chosen. */
function emptyMessage(query: string, search: OverlayGallerySearch) {
  const chosen = !!(search.goal || search.kind || search.fit);
  if (query.trim())
    return `No starting point matches “${query.trim()}”${chosen ? " with these filters" : ""}.`;
  if (search.goal && search.kind && !search.fit)
    return `No starting point is both “${goalLabels[search.goal]}” and a ${overlayKindLabels[search.kind].toLowerCase()}.`;
  return "No starting point matches these filters.";
}

export default function NewOverlayPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const search = useSearch({ from: "/admin/overlays/new" });
  const session = useQuery(sessionOptions);
  const readOnly = isReadOnly(session.data?.user.role);
  const create = useMutation({
    mutationFn: (starter: OverlayStarter) =>
      post("/api/admin/overlays", overlaySummarySchema, { starter }),
    onSuccess: (overlay) => {
      void queryClient.invalidateQueries({ queryKey: adminKey });
      void navigate({
        to: "/admin/pages/$pageId/edit",
        params: { pageId: overlay.id },
      });
    },
    onError: (failure) => toast.error(failure.message),
  });
  // What's typed filters at once; the URL follows after a pause.
  const [query, setQuery] = useState(search.q ?? "");
  // The URL changed by itself (back, Show them all): what's typed follows,
  // keeping a space still being typed.
  useEffect(
    () =>
      setQuery((typed) =>
        typed.trim() === (search.q ?? "") ? typed : (search.q ?? ""),
      ),
    [search.q],
  );
  useEffect(() => {
    if (query.trim() === (search.q ?? "")) return;
    const timer = setTimeout(
      () =>
        void navigate({
          to: ".",
          search: (prev: OverlayGallerySearch) => ({
            ...prev,
            q: query.trim() || undefined,
          }),
          replace: true,
          viewTransition: false,
        }),
      250,
    );
    return () => clearTimeout(timer);
  }, [query, search.q, navigate]);
  const words = wordsOf(query);
  const filter: Filter = {
    words,
    goal: search.goal,
    kind: search.kind,
    fit: search.fit,
  };
  const shown = matching(filter);
  const groups = overlayGalleryGoals
    .map((goal) => ({
      goal,
      starters: shown.filter((starter) => goalOf(starter) === goal),
    }))
    .filter((group) => group.starters.length > 0);
  const filtered = !!(words.length || search.goal || search.kind || search.fit);
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex h-12.75 shrink-0 items-center gap-2 border-border border-b px-2.5">
        <Button asChild variant="ghost" size="icon" aria-label="All overlays">
          <Link to="/admin/overlays">
            <ArrowLeft />
          </Link>
        </Button>
        <h1 className="font-[550] text-[12px] text-foreground max-sm:sr-only">
          New overlay
        </h1>
        <div className="flex-1" />
        <SearchField
          aria-label="Search starting points"
          placeholder="Search…"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          className="w-56 max-sm:w-auto max-sm:min-w-0 max-sm:flex-1"
        />
      </div>
      <div data-gallery className="min-h-0 flex-1 overflow-auto">
        <div className="mx-auto grid max-w-[1180px] grid-cols-[minmax(0,1fr)] gap-5 p-5">
          <div className="grid gap-1">
            <h2 className="font-[550] text-[14px] text-foreground">
              Pick a starting point
            </h2>
            <p className="text-muted-foreground">
              {readOnly
                ? "Your role can look at these, but not make overlays."
                : "Each one opens in the editor over your site with its form, pages and timing set, ready to change. Visitors see nothing until you publish."}
            </p>
          </div>
          <div className="grid grid-cols-[minmax(0,1fr)] gap-2">
            <Filters
              label="For"
              values={overlayGalleryGoals}
              labels={goalLabels}
              counts={(goal) => matching({ ...filter, goal }).length}
              to={(goal) => ({ goal })}
            />
            <Filters
              label="Shows as"
              values={overlayKinds}
              labels={overlayKindLabels}
              counts={(kind) => matching({ ...filter, kind }).length}
              to={(kind) => ({ kind })}
            />
            <Filters
              label="Fits"
              values={overlayFits}
              labels={overlayFitLabels}
              counts={(fit) => matching({ ...filter, fit }).length}
              to={(fit) => ({ fit })}
            />
          </div>
          <p className="sr-only" aria-live="polite">
            {filtered ? plural(shown.length, "starting point") : ""}
          </p>
          {groups.length > 0 ? (
            <section
              aria-label="Starting points"
              className="grid grid-cols-[minmax(0,1fr)] gap-8"
            >
              {groups.map(({ goal, starters }) => (
                <section
                  key={goal}
                  aria-labelledby={`starters-${goal}`}
                  className="grid grid-cols-[minmax(0,1fr)] gap-3"
                >
                  <div className="flex min-w-0 flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                    <h3
                      id={`starters-${goal}`}
                      className="font-[550] text-[13px] text-foreground"
                    >
                      {goalLabels[goal]}
                    </h3>
                    <span className="text-(--fr-text-muted) text-[11px]">
                      {starters.length}
                    </span>
                    <p className="min-w-0 basis-full text-muted-foreground sm:basis-auto">
                      {goalNotes[goal]}
                    </p>
                  </div>
                  <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(300px,100%),1fr))] gap-4">
                    {starters.map((starter) => (
                      <StarterCard
                        key={starter.id}
                        starter={starter}
                        readOnly={readOnly}
                        pending={
                          create.isPending && create.variables === starter.id
                        }
                        disabled={create.isPending}
                        onUse={() => create.mutate(starter.id)}
                      />
                    ))}
                  </ul>
                </section>
              ))}
            </section>
          ) : (
            <div className="grid justify-items-center gap-3 rounded-xl border border-(--fr-card-border) border-dashed px-5 py-12 text-center">
              <p className="text-muted-foreground">
                {emptyMessage(query, search)}
              </p>
              <Button asChild variant="secondary" size="sm">
                <Link
                  to="."
                  search={{}}
                  replace
                  viewTransition={false}
                  onClick={() => setQuery("")}
                >
                  Show them all
                </Link>
              </Button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
