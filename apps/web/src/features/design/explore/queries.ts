/*
 * Explore's remote data (PRD 109): the design tasks asked of the admin's
 * agent, a reusable component's draft as its view and frames draw it, and
 * the writes. Tasks change as the agent works, so a list with an open task
 * asks again every few seconds; a component with an open task does too, so
 * the variants an agent saves show up in the row.
 */
import {
  type ComponentVariantPatch,
  type DesignTask,
  type DesignTaskCreate,
  type DesignTaskList,
  type DesignTaskUpdate,
  designTaskListSchema,
  designTaskSchema,
  isOpenDesignTask,
  type SiteComponent,
  siteComponentSchema,
} from "@repo/contracts";
import { type QueryClient, queryOptions } from "@tanstack/react-query";
import { api, post, postForm } from "../../../lib/api";
import { adminKey } from "../../admin/queries";
import {
  componentsKey,
  keepComponent,
  updateComponent,
} from "../../editor/components/queries";

export const designTasksKey = [...adminKey, "design", "tasks"] as const;
/** How often a list with an open task, or its component, asks again. */
export const waitingPoll = 4000;

const anyOpen = (list: DesignTaskList | undefined) =>
  Boolean(list?.tasks.some((task) => isOpenDesignTask(task.status)));

/** The newest tasks, or one component view's (`target`). */
export const designTasksOptions = (target?: string) =>
  queryOptions({
    queryKey: [...designTasksKey, target ?? "all"],
    queryFn: ({ signal }) =>
      api(
        target
          ? `/api/admin/design/tasks?target=${encodeURIComponent(target)}`
          : "/api/admin/design/tasks",
        designTaskListSchema,
        signal,
      ),
    refetchInterval: (query) =>
      anyOpen(query.state.data) ? waitingPoll : false,
  });

/** A reusable component's draft (PRD 78), as Explore's view and frames draw it. */
export const componentOptions = (id: string) =>
  queryOptions({
    queryKey: [...componentsKey, "one", id],
    queryFn: ({ signal }) =>
      api(
        `/api/admin/components/${encodeURIComponent(id)}`,
        siteComponentSchema,
        signal,
      ),
  });

/** The view's screenshots, each with what it shows. */
export type TaskScreenshot = { label: string; width: number; image: Blob };

/** Asks the admin's agent: the task, any image to match, the screenshots. */
export async function createDesignTask(
  queryClient: QueryClient,
  task: Omit<DesignTaskCreate, "screenshots">,
  files: { image: File | null; screenshots: TaskScreenshot[] },
): Promise<DesignTask> {
  const form = new FormData();
  form.set(
    "task",
    JSON.stringify({
      ...task,
      screenshots: files.screenshots.map(({ label, width }) => ({
        label,
        width,
      })),
    } satisfies DesignTaskCreate),
  );
  if (files.image) form.set("image", files.image, files.image.name);
  for (const [index, shot] of files.screenshots.entries())
    form.append("screenshot", shot.image, `shot-${index + 1}.webp`);
  const created = await postForm(
    "/api/admin/design/tasks",
    designTaskSchema,
    form,
  );
  await queryClient.invalidateQueries({ queryKey: designTasksKey });
  return created;
}

/** Closes a task (done, cancelled), or asks the agent again (open). */
export async function setDesignTaskStatus(
  queryClient: QueryClient,
  id: string,
  status: DesignTaskUpdate["status"],
) {
  const saved = await post(
    `/api/admin/design/tasks/${encodeURIComponent(id)}`,
    designTaskSchema,
    { status } satisfies DesignTaskUpdate,
    "PATCH",
  );
  await queryClient.invalidateQueries({ queryKey: designTasksKey });
  return saved;
}

/** The component as saved, in its own query and in the list. */
export function keepSiteComponent(
  queryClient: QueryClient,
  saved: SiteComponent,
) {
  queryClient.setQueryData(componentOptions(saved.id).queryKey, saved);
  keepComponent(queryClient, saved);
}

/**
 * One variant's change (Discard removes it; Undo puts it back), against the
 * draft as the view has it: a draft changed since is refused.
 */
export async function changeComponentVariant(
  queryClient: QueryClient,
  component: Pick<SiteComponent, "id" | "updatedAt">,
  variant: ComponentVariantPatch,
) {
  const saved = await updateComponent(queryClient, component.id, {
    variant,
    baseUpdatedAt: component.updatedAt,
  });
  keepSiteComponent(queryClient, saved);
  return saved;
}

/**
 * Apply: the variant becomes the draft's main. Live pages change only
 * when the component is published.
 */
export async function applyComponentVariant(
  queryClient: QueryClient,
  component: Pick<SiteComponent, "id" | "updatedAt">,
  variantId: string,
) {
  const saved = await post(
    `/api/admin/components/${encodeURIComponent(component.id)}/variants/${encodeURIComponent(variantId)}/apply`,
    siteComponentSchema,
    { baseUpdatedAt: component.updatedAt },
  );
  keepSiteComponent(queryClient, saved);
  return saved;
}
