/*
 * Explore's remote data (PRD 109): the design tasks asked of the admin's
 * agent, and the writes. Tasks change as the agent works, so a list with an
 * open task asks again every few seconds; the variants view reloads its
 * component when a task says the agent saved more. A component's own query
 * is the editor's (componentOptions).
 */
import {
  type ComponentVariantPatch,
  type DesignTask,
  type DesignTaskApply,
  type DesignTaskCreate,
  type DesignTaskFileChange,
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
  keepComponent,
  updateComponent,
} from "../../editor/components/queries";

export const designTasksKey = [...adminKey, "design", "tasks"] as const;
/** How often a list with an open task asks again. */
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

/**
 * Apply on a code variant (PRD 109, part B): a task for the agent to make
 * the file the component's baseline and remove the other variants.
 */
export async function applyCodeVariant(
  queryClient: QueryClient,
  apply: DesignTaskApply,
) {
  const created = await post(
    "/api/admin/design/tasks/apply",
    designTaskSchema,
    apply,
  );
  await queryClient.invalidateQueries({ queryKey: designTasksKey });
  return created;
}

/**
 * Discard on a code variant the agent attached (the agent deletes it when
 * it next picks the task up), or Keep to take it back.
 */
export async function changeTaskFile(
  queryClient: QueryClient,
  taskId: string,
  change: DesignTaskFileChange,
) {
  const saved = await post(
    `/api/admin/design/tasks/${encodeURIComponent(taskId)}/files`,
    designTaskSchema,
    change,
    "PATCH",
  );
  await queryClient.invalidateQueries({ queryKey: designTasksKey });
  return saved;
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
  return updateComponent(queryClient, component.id, {
    variant,
    baseUpdatedAt: component.updatedAt,
  });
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
  keepComponent(queryClient, saved);
  return saved;
}
