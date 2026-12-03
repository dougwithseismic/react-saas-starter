/*
 * A code component's variants row (PRD 109, part B): Current, then every
 * variant file in the component's `<name>.variants/` folder, drawn live at
 * the view's width and state, each with the agent's one-line rationale.
 * The files come from the bundle (code-variants.ts), so in development a
 * file the agent writes shows without a restart; one an agent attached to
 * a task that this build hasn't got (production, before it's merged) is
 * listed with its path.
 *
 * A card opens its variant in the whole view (`variant` in the URL). Apply
 * asks the agent, in a task of its own, to make it the baseline and remove
 * the rest; Discard marks an attached file for the agent to delete when it
 * next picks the task up, and Keep takes that back. Nothing here writes a
 * file: the agent does, on its branch.
 */
import {
  codeVariantSlug,
  codeVariantsFolder,
  type DesignTask,
  type DesignTaskFile,
  isReadOnly,
} from "@repo/contracts";
import { Badge, Button, cn, toast } from "@repo/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Trash2, Undo2 } from "lucide-react";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { sessionOptions } from "../../auth/queries";
import {
  drawsComponent,
  useCodeVariantFiles,
  variantsIn,
} from "../code-variants";
import { useRoom } from "../frames";
import { fitCards } from "../layout";
import { LiveFrame } from "../live-frame";
import { message } from "../ship/state";
import type { WorkshopEntry } from "../workshop";
import {
  applyCodeVariant,
  changeTaskFile,
  designTasksOptions,
} from "./queries";

const gap = 16;
/** A card in the row, on screen, at least and at most. */
const card = { least: 240, most: 380 };

/** A variant file, as the row shows it. */
export type CodeVariant = {
  path: string;
  /** In this build: drawn live. */
  local: boolean;
  /** The task it's attached to, with what the agent said of it. */
  task?: DesignTask;
  file?: DesignTaskFile;
  discarded: boolean;
};

/** What a variant is called: the name the agent gave it, or its file's. */
export const variantName = (variant: CodeVariant) =>
  variant.file?.name ?? codeVariantSlug(variant.path);

/**
 * A code component's variant files (`file` being where it's declared): the
 * bundle's, and those its tasks attach. A file declaring several
 * components (a card and its header) has one folder, so a file in it that
 * no task here attached is listed only once it's loaded and found to draw
 * this component.
 */
export function useCodeVariants(
  entry: Pick<WorkshopEntry, "id" | "name">,
  file: string | undefined,
): CodeVariant[] {
  const files = useCodeVariantFiles();
  const tasks = useQuery({ ...designTasksOptions(entry.id), enabled: !!file });
  const found = useMemo(() => {
    if (!file) return null;
    const folder = codeVariantsFolder(file);
    const local = new Set(variantsIn(files, folder));
    // Newest task first: a file attached twice shows the latest word on it.
    const attached = new Map<
      string,
      { task: DesignTask; file: DesignTaskFile }
    >();
    for (const task of tasks.data?.tasks ?? [])
      for (const each of task.files)
        if (each.path.startsWith(folder) && !attached.has(each.path))
          attached.set(each.path, { task, file: each });
    return { local, attached };
  }, [file, files, tasks.data]);

  const unclaimed = found
    ? [...found.local].filter((path) => !found.attached.has(path)).sort()
    : [];
  const unclaimedKey = unclaimed.join("\n");
  const [draws, setDraws] = useState<ReadonlyMap<string, boolean>>(new Map());
  // biome-ignore lint/correctness/useExhaustiveDependencies: the list is keyed by its paths, and checked again when the bundle changes
  useEffect(() => {
    if (!unclaimed.length) return;
    let live = true;
    void Promise.all(
      unclaimed.map(
        async (path) => [path, await drawsComponent(path, entry.name)] as const,
      ),
    ).then((checked) => {
      if (live) setDraws(new Map(checked));
    });
    return () => {
      live = false;
    };
  }, [unclaimedKey, entry.name, files]);

  return useMemo(() => {
    if (!found) return [];
    const { local, attached } = found;
    const paths = [...new Set([...local, ...attached.keys()])].sort();
    return paths.flatMap((path): CodeVariant[] => {
      const task = attached.get(path);
      if (!task && !draws.get(path)) return [];
      const discarded = Boolean(task?.task.discarded.includes(path));
      // Discarded and already deleted: nothing left to show.
      if (discarded && !local.has(path)) return [];
      return [
        {
          path,
          local: local.has(path),
          task: task?.task,
          file: task?.file,
          discarded,
        },
      ];
    });
  }, [found, draws]);
}

type RowProps = {
  entry: WorkshopEntry;
  /** The state the cards draw. */
  state: string;
  width: number;
  theme: "light" | "dark";
  bg?: string;
  /** The variant the view draws, by slug, or undefined for Current. */
  selected: string | undefined;
  onSelect: (slug: string | undefined) => void;
  variants: CodeVariant[];
};

/** The row, when the component has variants; nothing when it hasn't. */
export function CodeVariantsRow(props: RowProps): ReactNode {
  if (!props.variants.length) return null;
  return <Row {...props} />;
}

function Row({
  entry,
  variants,
  state,
  width,
  selected,
  onSelect,
  ...look
}: RowProps) {
  const session = useQuery(sessionOptions);
  const readOnly = isReadOnly(session.data?.user.role);
  const row = useRef<HTMLUListElement>(null);
  const room = useRoom(row);
  // One row that scrolls sideways, so the component's own frames stay
  // close under it: when not every card fits, the next one peeks in.
  const count = variants.length + 1;
  const fit = fitCards(room, { ...card, gap, count });
  const cardWidth =
    fit.columns < count && room > 0
      ? Math.max(
          card.least,
          Math.floor((room - gap * fit.columns) / (fit.columns + 0.2)),
        )
      : fit.width;
  // The card's padding either side of its frame.
  const scale = Math.min(1, Math.max(0, cardWidth - 16) / width);
  const shown: (CodeVariant | null)[] = [null, ...variants];
  return (
    <section aria-label="Variants" className="grid min-w-0 gap-2.5">
      <p className="text-[12px] text-muted-foreground">
        Variants an agent wrote beside {entry.name}, at {width} px in its{" "}
        {state} state. Open one to see it in every state; Apply asks your agent
        to make it the baseline.
      </p>
      <ul
        ref={row}
        aria-label="Variants of the component"
        className="flex min-w-0 snap-x snap-mandatory items-start gap-4 overflow-x-auto pb-1"
      >
        {shown.map((variant, number) => (
          <VariantCard
            key={variant?.path ?? "current"}
            entry={entry}
            variant={variant}
            number={number}
            state={state}
            width={width}
            cardWidth={cardWidth}
            scale={scale}
            {...look}
            selected={
              (variant ? codeVariantSlug(variant.path) : undefined) === selected
            }
            onSelect={() =>
              onSelect(variant ? codeVariantSlug(variant.path) : undefined)
            }
            readOnly={readOnly}
          />
        ))}
      </ul>
    </section>
  );
}

function VariantCard({
  entry,
  variant,
  number,
  state,
  width,
  cardWidth,
  scale,
  theme,
  bg,
  selected,
  onSelect,
  readOnly,
}: {
  entry: WorkshopEntry;
  /** Null for Current, the component as it is. */
  variant: CodeVariant | null;
  number: number;
  state: string;
  width: number;
  cardWidth: number;
  scale: number;
  theme: "light" | "dark";
  bg?: string;
  selected: boolean;
  onSelect: () => void;
  readOnly: boolean;
}) {
  const name = variant ? variantName(variant) : "Current";
  const note = !variant
    ? `${entry.name} as it is.`
    : variant.file?.note || "Written without a task, so there's no rationale.";
  return (
    <li
      aria-label={name}
      aria-current={selected || undefined}
      className={cn(
        "grid shrink-0 snap-start content-start gap-2 rounded-lg bg-panel p-2 shadow-card ring-1",
        selected ? "ring-2 ring-tint" : "ring-(--fr-card-border)",
      )}
      style={{ width: cardWidth }}
    >
      <button
        type="button"
        onClick={onSelect}
        aria-pressed={selected}
        aria-label={`Show ${name} in every state`}
        className="flex min-w-0 items-center gap-1.5 rounded-sm text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="grid size-5 shrink-0 place-content-center rounded-sm bg-button font-[550] text-[10px] text-foreground tabular-nums">
          {variant ? number : <Check className="size-3" />}
        </span>
        <span className="min-w-0 truncate font-[550] text-foreground">
          {name}
        </span>
        {variant?.task && !variant.discarded && (
          <Badge variant="tint">Agent</Badge>
        )}
        {variant?.discarded && <Badge variant="neutral">Discarded</Badge>}
      </button>
      {!variant || variant.local ? (
        <LiveFrame
          id={entry.id}
          state={state}
          variant={variant?.path}
          width={width}
          scale={scale}
          theme={theme}
          bg={bg}
          minHeight={entry.minHeight}
          maxHeight={2400}
          title={`${entry.name}, ${name} at ${width} px`}
          interactive={false}
          className={cn(
            "rounded-md ring-1 ring-(--fr-card-border)",
            variant?.discarded && "opacity-50",
          )}
        />
      ) : (
        <div className="grid min-h-24 content-center gap-1 rounded-md bg-input p-3 text-[11px] text-muted-foreground">
          <span>Not in this build yet: it's drawn once it's merged.</span>
          <span className="break-all font-mono text-(--fr-text-muted)">
            {variant.path}
          </span>
        </div>
      )}
      <p className="line-clamp-2 min-h-[2lh] text-[11px] text-muted-foreground leading-[1.5]">
        {variant?.discarded
          ? "Discarded: your agent deletes it when it next picks the task up."
          : note}
      </p>
      {variant && (
        <VariantActions
          entry={entry}
          variant={variant}
          name={name}
          readOnly={readOnly}
        />
      )}
    </li>
  );
}

/** Apply, and Discard or Keep for a file a task attached. */
function VariantActions({
  entry,
  variant,
  name,
  readOnly,
}: {
  entry: WorkshopEntry;
  variant: CodeVariant;
  name: string;
  readOnly: boolean;
}) {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const run = async (work: () => Promise<unknown>, failed: string) => {
    setBusy(true);
    try {
      await work();
    } catch (cause) {
      toast.error(message(cause, failed), { id: "code-variant" });
    } finally {
      setBusy(false);
    }
  };
  const apply = () =>
    run(async () => {
      await applyCodeVariant(queryClient, {
        target: entry.id,
        path: variant.path,
      });
      toast.success(`Asked your agent to make ${name} the baseline`, {
        id: "code-variant",
        description:
          "It replaces the component with it on its branch and removes the other variants.",
      });
    }, "Your agent wasn't asked");
  const { task } = variant;
  // Discarded, it offers Keep; otherwise Discard.
  const keep = variant.discarded;
  const toggle = (taskId: string) =>
    run(
      async () => {
        await changeTaskFile(queryClient, taskId, {
          path: variant.path,
          discarded: !keep,
        });
        toast.success(
          keep ? `Kept ${name}` : `Discarded ${name}`,
          keep
            ? { id: "code-variant" }
            : {
                id: "code-variant",
                description:
                  "Your agent deletes the file when it next picks the task up.",
              },
        );
      },
      keep ? "It wasn't kept" : "It wasn't discarded",
    );
  return (
    <div className="flex flex-wrap items-center gap-1">
      {!keep && (
        <Button
          size="sm"
          disabled={busy || readOnly}
          onClick={() => void apply()}
        >
          Apply
        </Button>
      )}
      {task && (
        <Button
          size="sm"
          variant={keep ? "secondary" : "ghost"}
          disabled={busy || readOnly}
          aria-label={`${keep ? "Keep" : "Discard"} ${name}`}
          onClick={() => void toggle(task.id)}
        >
          {keep ? <Undo2 /> : <Trash2 />}
          {keep ? "Keep" : "Discard"}
        </Button>
      )}
    </div>
  );
}
