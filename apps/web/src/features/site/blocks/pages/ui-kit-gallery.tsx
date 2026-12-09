/*
 * The UI kit, live (PRD 108, part C2): every UI kit component with a
 * workshop, in groups of its files, each on a card that draws one of its
 * states in the UI kit's public frame (/ui-kit-frame), which is the
 * workshop's own. A state's button draws that state; Light and Dark redraw
 * every frame without loading it again. Frames load as they near the
 * screen, a few at a time, and let go once they're far from it
 * (design/frames.ts). Loaded only by the UiKit block (ui-kit.tsx).
 */
import type { Workshop } from "@repo/ui/workshop";
import { uiWorkshopFiles } from "@repo/ui/workshops";
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { plural } from "../../../design/layout";
import { LiveFrame } from "../../../design/live-frame";
import { uiKitFramePath } from "../../../design/search";
import { cx } from "./shared";

/**
 * The page's groups, in order, each of some workshop files (the UI kit's
 * component files, `index` being its patterns). A file in none comes last,
 * as a group of its own under its name. `after` moves a card to follow
 * another's.
 */
type KitGroup = {
  id: string;
  title: string;
  files: string[];
  after?: Record<string, string>;
};
const groupFiles: KitGroup[] = [
  {
    id: "basics",
    title: "Basics",
    files: ["button", "badge", "avatar", "alert", "separator", "brand"],
  },
  { id: "forms", title: "Forms", files: ["form"] },
  {
    id: "menus",
    title: "Menus and overlays",
    files: ["menu", "dialog", "overlay", "toast"],
    // The toaster's card follows the popover's, as when they shared a file.
    after: { Toaster: "PopoverContent" },
  },
  {
    id: "navigation",
    title: "Navigation",
    files: ["tabs", "steps", "coachmark"],
  },
  { id: "data", title: "Data", files: ["table", "chart", "card"] },
  { id: "feedback", title: "Feedback", files: ["feedback"] },
  { id: "chrome", title: "App chrome", files: ["chrome"] },
  { id: "patterns", title: "Patterns", files: ["index"] },
];

const grouped = new Set(groupFiles.flatMap((group) => group.files));
const kitGroups = [
  ...groupFiles,
  ...Object.keys(uiWorkshopFiles)
    .filter((file) => !grouped.has(file))
    .map(
      (file): KitGroup => ({
        id: file,
        title: file.charAt(0).toUpperCase() + file.slice(1),
        files: [file],
      }),
    ),
]
  .map(({ id, title, files, after = {} }) => {
    const entries = files.flatMap((file) =>
      Object.entries(uiWorkshopFiles[file] ?? {}),
    );
    for (const [name, anchor] of Object.entries(after)) {
      const from = entries.findIndex(([entry]) => entry === name);
      const to = entries.findIndex(([entry]) => entry === anchor);
      if (from < 0 || to < 0) continue;
      entries.splice(to + (from > to ? 1 : 0), 0, ...entries.splice(from, 1));
    }
    return { id, title, entries };
  })
  .filter((group) => group.entries.length > 0);

/** What the card calls an export: a menu's or dialog's content is the menu or dialog. */
const shownName = (name: string) => name.replace(/(.)Content$/, "$1");

const chip =
  "t-sm cursor-pointer rounded-[4px] border border-(--stroke) bg-white px-2.5 py-1 text-(--neutral) hover:border-(--neutral) aria-pressed:border-(--neutral) aria-pressed:bg-(--neutral) aria-pressed:text-(--off-white) focus-visible:outline-2 focus-visible:outline-(--primary) focus-visible:outline-offset-2";

/** A row of chips, one of them pressed: a card's states, or the theme. */
function Chips<T extends string>({
  legend,
  options,
  value,
  onChange,
  label = (option) => option,
  className,
}: {
  legend: string;
  options: readonly T[];
  value: T;
  onChange: (option: T) => void;
  label?: (option: T) => ReactNode;
  className?: string;
}) {
  return (
    <fieldset className={cx("m-0 flex min-w-0 gap-2 border-0 p-0", className)}>
      <legend className="sr-only">{legend}</legend>
      {options.map((option) => (
        <button
          key={option}
          type="button"
          className={chip}
          aria-pressed={option === value}
          onClick={() => onChange(option)}
        >
          {label(option)}
        </button>
      ))}
    </fieldset>
  );
}

type Labels = { light: string; dark: string; jump: string; drawing: string };

function KitCard({
  name,
  workshop,
  theme,
  editing,
  drawing,
}: {
  name: string;
  workshop: Workshop;
  theme: "light" | "dark";
  editing: boolean;
  drawing: string;
}) {
  const [state, setState] = useState("default");
  const box = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState(0);
  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    const observer = new ResizeObserver(([item]) =>
      setRoom(Math.floor(item?.contentRect.width ?? 0)),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  // Drawn at least at its workshop's first width (a phone's), scaled down
  // to fit the card.
  const width = Math.max(room, workshop.widths[0] ?? room);
  const states = workshop.stateNames;
  const title = shownName(name);
  const heading = `kit-card-${name}`;
  return (
    <article
      aria-labelledby={heading}
      className="flex min-w-0 flex-col gap-4 rounded-[4px] border border-(--stroke) bg-white p-4"
      data-kit-card={name}
    >
      <div className="flex items-baseline justify-between gap-3">
        <h3 id={heading} className="t-h6 min-w-0 break-words text-(--neutral)">
          {title}
        </h3>
        <span className="t-sm shrink-0 text-(--grey)">
          {plural(states.length, "state")}
        </span>
      </div>
      <div
        ref={box}
        // The app's own page colour behind the frame: white, or its dark #111.
        className={cx(
          "overflow-hidden rounded-[4px] border border-(--line-soft)",
          theme === "dark" ? "bg-(--neutral)" : "bg-white",
        )}
      >
        {editing ? (
          <p className="t-sm p-4">{drawing}</p>
        ) : (
          room > 0 && (
            <LiveFrame
              // A state is a page of its own: a new frame draws it.
              key={state}
              path={uiKitFramePath}
              id={`ui:${name}`}
              state={state}
              width={width}
              scale={room / width}
              theme={theme}
              minHeight={workshop.minHeight ?? 120}
              maxHeight={520}
              title={`${title}, ${state}`}
              keepLoaded={false}
            />
          )
        )}
      </div>
      {states.length > 1 && (
        <Chips
          legend={`${title}'s states`}
          options={states}
          value={state}
          onChange={setState}
          className="mt-auto flex-wrap"
        />
      )}
    </article>
  );
}

export default function UiKitGallery({
  labels,
  editing,
}: {
  labels: Labels;
  editing: boolean;
}) {
  const [theme, setTheme] = useState<"light" | "dark">("light");
  return (
    <div className="flex flex-col gap-(--title-gap)">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <nav
          aria-label={labels.jump}
          className="flex min-w-0 flex-wrap items-center gap-2"
        >
          <span className="t-sm text-(--grey)">{labels.jump}</span>
          {kitGroups.map((group) => (
            <a
              key={group.id}
              href={`#kit-${group.id}`}
              className={cx(chip, "no-underline")}
            >
              {group.title}
            </a>
          ))}
        </nav>
        <Chips
          legend="Theme"
          options={["light", "dark"] as const}
          value={theme}
          onChange={setTheme}
          label={(option) => labels[option]}
          className="shrink-0"
        />
      </div>
      {kitGroups.map((group) => (
        <section
          key={group.id}
          id={`kit-${group.id}`}
          aria-labelledby={`kit-${group.id}-title`}
          className="scroll-mt-[calc(var(--nav-space)+24px)] border-(--stroke) border-t pt-8"
        >
          <div className="mb-6 flex items-baseline justify-between gap-4">
            <h2 id={`kit-${group.id}-title`} className="t-h4 text-(--neutral)">
              {group.title}
            </h2>
            <span className="t-body shrink-0">
              {plural(group.entries.length, "component")}
            </span>
          </div>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,300px),1fr))] gap-5">
            {group.entries.map(([name, workshop]) => (
              <KitCard
                key={name}
                name={name}
                workshop={workshop}
                theme={theme}
                editing={editing}
                drawing={labels.drawing}
              />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
