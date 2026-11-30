/*
 * New overlay (PRD 88, part A): a gallery of starting points, each drawn
 * with the site's own styles over a sketch of a page, at its kind's place
 * and size. Hovering or focusing a card plays its entrance. Filters for
 * what it's for and how it shows live in the URL. One click on "Use this"
 * makes the draft (and its draft form, for those that ask for something)
 * and opens it in the editor over a real page.
 */
import { Editor, Frame } from "@craftjs/core";
import {
  isReadOnly,
  type OverlayKind,
  type OverlaySettings,
  type OverlayStarter,
  type OverlayStarterInfo,
  overlayGoalLabels,
  overlayKindLabels,
  overlayKinds,
  overlayStarterContent,
  overlayStarterForm,
  overlayStarterList,
  overlaySummarySchema,
} from "@repo/contracts";
import { Button, Spinner, toast } from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { post } from "../../lib/api";
import { sessionOptions } from "../auth/queries";
import { SiteContext } from "../site/kit/editable";
import {
  type OverlayFrameProps,
  OverlayShell,
  replayOverlayEntrance,
} from "../site/overlays/shell";
import { upgradeContent } from "../site/primitives";
import { resolver } from "../site/resolver";
import { adminKey } from "./queries";
import { type OverlayGallerySearch, overlayGalleryGoals } from "./search";
import "../site/kit/site.css";
import "../site/overlays/overlays.css";

/** The screen each card draws: a small laptop's, scaled to the card. */
const screen = { width: 1080, height: 675 };

const goalLabels: Record<(typeof overlayGalleryGoals)[number], string> = {
  ...overlayGoalLabels,
  blank: "Start blank",
};

const goalOf = (starter: OverlayStarterInfo) => starter.goal ?? "blank";

/** A page sketched in the site's colours, for the overlay to sit over. */
function SketchPage() {
  const bar = "rounded-full bg-[#00000014]";
  return (
    <div className="site absolute inset-0 bg-white" aria-hidden="true">
      <div className="flex h-18 items-center justify-between border-[#0000000d] border-b px-14">
        <div className="h-6 w-28 rounded-md bg-(--ink-2)" />
        <div className="flex items-center gap-7">
          <div className={`${bar} h-3 w-16`} />
          <div className={`${bar} h-3 w-20`} />
          <div className={`${bar} h-3 w-14`} />
          <div className="h-10 w-32 rounded-full bg-(--lime)" />
        </div>
      </div>
      <div className="grid gap-5 px-14 pt-20">
        <div className="h-16 w-[70%] rounded-xl bg-[#0000001f]" />
        <div className="h-16 w-[52%] rounded-xl bg-[#0000001f]" />
        <div className={`${bar} mt-4 h-4 w-[46%]`} />
        <div className={`${bar} h-4 w-[38%]`} />
        <div className="mt-6 flex gap-4">
          <div className="h-12 w-40 rounded-full bg-(--lime)" />
          <div className="h-12 w-36 rounded-full border-2 border-[#00000026]" />
        </div>
      </div>
      <div className="mt-16 grid grid-cols-3 gap-6 px-14">
        <div className="h-56 rounded-2xl bg-(--sky)" />
        <div className="h-56 rounded-2xl bg-(--peach)" />
        <div className="h-56 rounded-2xl bg-(--mint)" />
      </div>
    </div>
  );
}

/** A starter as visitors would meet it, scaled down to its card. */
function StarterPreview({ starter }: { starter: OverlayStarter }) {
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0);
  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    const measure = () => setScale(element.clientWidth / screen.width);
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    measure();
    return () => observer.disconnect();
  }, []);
  const { content, data, sample } = useMemo(() => {
    const content = overlayStarterContent(starter);
    return {
      content,
      data: JSON.stringify(upgradeContent(content)),
      sample: overlayStarterForm(starter) ?? undefined,
    };
  }, [starter]);
  const root = content.ROOT?.props ?? {};
  const settings = root.overlay as OverlaySettings;
  return (
    <div ref={box} className="absolute inset-0">
      {scale > 0 && (
        <div
          className="relative origin-top-left overflow-hidden"
          style={{
            width: screen.width,
            height: screen.height,
            transform: `scale(${scale})`,
          }}
        >
          <SketchPage />
          <OverlayShell
            stage
            settings={settings}
            title=""
            phone={false}
            frame={root as OverlayFrameProps}
          >
            <SiteContext.Provider
              value={{
                nav: "light",
                part: true,
                overlay: true,
                formSample: sample,
              }}
            >
              <Editor resolver={resolver} enabled={false}>
                <Frame data={data} />
              </Editor>
            </SiteContext.Provider>
          </OverlayShell>
        </div>
      )}
    </div>
  );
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
  const play = () => replayOverlayEntrance(preview.current);
  const goal = starter.goal ? overlayGoalLabels[starter.goal] : null;
  return (
    // The preview holds real blocks, so the card is a list item with one
    // button stretched over it rather than a button around them.
    <li
      className="group relative grid overflow-hidden rounded-(--fr-radius-lg,12px) border border-(--fr-card-border) bg-panel shadow-card transition-[border-color,box-shadow,transform] duration-200 hover:-translate-y-0.5 hover:border-tint/60 has-focus-visible:border-tint has-focus-visible:ring-2 has-focus-visible:ring-ring motion-reduce:transition-none motion-reduce:hover:translate-y-0"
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
        <StarterPreview starter={starter.id} />
        {pending && (
          <div className="absolute inset-0 grid place-items-center bg-panel/70">
            <Spinner />
          </div>
        )}
      </div>
      <div className="grid gap-1 px-3 pt-2.5 pb-3">
        <div className="flex items-center gap-2">
          <h3 className="min-w-0 flex-1 truncate font-[550] text-foreground">
            {starter.label}
          </h3>
          {!readOnly && (
            <Button
              size="sm"
              variant="secondary"
              onClick={onUse}
              disabled={disabled}
              aria-label={`Use this: ${starter.label}`}
              aria-busy={pending || undefined}
              className="static shrink-0 after:absolute after:inset-0 after:content-[''] group-hover:bg-primary group-hover:text-primary-foreground group-has-focus-visible:bg-primary group-has-focus-visible:text-primary-foreground disabled:cursor-wait"
            >
              Use this
            </Button>
          )}
        </div>
        <span className="line-clamp-2 text-muted-foreground leading-[1.5]">
          {starter.description}
        </span>
        <span className="text-(--fr-text-muted)">
          {overlayKindLabels[starter.kind]}
          {goal ? ` · ${goal}` : ""}
          {starter.form ? " · Makes a form" : ""}
        </span>
      </div>
    </li>
  );
}

/** A row of filters, each a link that keeps the other filter. */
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
      <span className="w-20 shrink-0 text-(--fr-text-muted) max-sm:hidden">
        {label}
      </span>
      <ul className="-mx-5 sm:mx-0 flex min-w-0 gap-1.5 overflow-x-auto px-5 sm:flex-wrap sm:overflow-visible sm:px-0">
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
  const matches = (
    goal: OverlayGallerySearch["goal"],
    kind: OverlayKind | undefined,
  ) =>
    overlayStarterList.filter(
      (starter) =>
        (!goal || goalOf(starter) === goal) && (!kind || starter.kind === kind),
    );
  const shown = matches(search.goal, search.kind);
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex h-12.75 shrink-0 items-center gap-2 border-border border-b px-2.5">
        <Button asChild variant="ghost" size="icon" aria-label="All overlays">
          <Link to="/admin/overlays">
            <ArrowLeft />
          </Link>
        </Button>
        <h1 className="font-[550] text-[12px] text-foreground">New overlay</h1>
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        <div className="mx-auto grid max-w-[1180px] grid-cols-[minmax(0,1fr)] gap-5 p-5">
          <div className="grid gap-1">
            <h2 className="font-[550] text-[14px] text-foreground">
              Pick a starting point
            </h2>
            <p className="text-muted-foreground">
              {readOnly
                ? "Your role can look at these, but not make overlays."
                : "Each one opens in the editor over your site, ready to change. Visitors see nothing until you publish."}
            </p>
          </div>
          <div className="grid grid-cols-[minmax(0,1fr)] gap-2">
            <Filters
              label="For"
              values={overlayGalleryGoals}
              labels={goalLabels}
              counts={(goal) => matches(goal, search.kind).length}
              to={(goal) => ({ goal })}
            />
            <Filters
              label="Shows as"
              values={overlayKinds}
              labels={overlayKindLabels}
              counts={(kind) => matches(search.goal, kind).length}
              to={(kind) => ({ kind })}
            />
          </div>
          {shown.length > 0 ? (
            <ul
              aria-label="Starting points"
              className="grid grid-cols-[repeat(auto-fill,minmax(min(300px,100%),1fr))] gap-4"
            >
              {shown.map((starter) => (
                <StarterCard
                  key={starter.id}
                  starter={starter}
                  readOnly={readOnly}
                  pending={create.isPending && create.variables === starter.id}
                  disabled={create.isPending}
                  onUse={() => create.mutate(starter.id)}
                />
              ))}
            </ul>
          ) : (
            <div className="grid justify-items-center gap-3 rounded-xl border border-(--fr-card-border) border-dashed px-5 py-12 text-center">
              <p className="text-muted-foreground">
                No starting point is both “
                {search.goal ? goalLabels[search.goal] : ""}” and a{" "}
                {search.kind
                  ? overlayKindLabels[search.kind].toLowerCase()
                  : ""}
                .
              </p>
              <Button asChild variant="secondary" size="sm">
                <Link
                  to="."
                  search={{ goal: undefined, kind: undefined }}
                  replace
                  viewTransition={false}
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
