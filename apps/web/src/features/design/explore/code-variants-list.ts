/*
 * A code component's variant files (PRD 109, part B), listed for its row
 * and for Compare (PRD 110, part C). Kept apart from the row's cards, so
 * Compare doesn't load them.
 */
import {
  codeVariantSlug,
  codeVariantsFolder,
  type DesignTask,
  type DesignTaskFile,
} from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import {
  drawsComponent,
  useCodeVariantFiles,
  variantsIn,
} from "../code-variants";
import type { WorkshopEntry } from "../workshop";
import { designTasksOptions } from "./queries";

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
