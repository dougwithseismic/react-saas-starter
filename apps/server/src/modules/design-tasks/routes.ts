import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  type DesignTask,
  type DesignTaskList,
  designTaskApplySchema,
  designTaskCreateSchema,
  designTaskFileChangeSchema,
  designTaskListQuerySchema,
  designTaskListSchema,
  designTaskSchema,
  designTaskUpdateSchema,
} from "@repo/contracts";
import { bodyLimit } from "hono/body-limit";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import type { AppEnv } from "../../lib/context.js";
import { maskedJson, type Privacy } from "../../lib/demo-privacy.js";
import {
  errorResponse,
  invalidRequest,
  json,
  signedIn,
} from "../../lib/openapi.js";
import { requireAdmin } from "../../middleware/admin.js";
import type { Auth } from "../auth/auth.js";
import { type DesignTasks, designTaskUploadLimit } from "./service.js";

/*
 * Explore's design tasks (PRD 109), under Admin → Design. requireAdmin
 * checks the role on the server: owners and admins ask and close tasks,
 * the read-only demo account (role viewer) can look, everyone else is
 * refused. Every write is audited (audit/actions.ts). A new task is one
 * multipart request (the task's JSON, any image, the view's screenshots),
 * so it's spared the app's 1 MB limit and takes its own.
 */

const tags = ["Design"];
const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("Only admins can open the admin panel"),
};
const params = z.object({ taskId: z.string().regex(/^[0-9a-f]{32}$/) });

export const isDesignTaskUpload = (method: string, path: string) =>
  method === "POST" && path === "/api/admin/design/tasks";

const uploads = bodyLimit({
  maxSize: designTaskUploadLimit,
  onError: (c) =>
    c.json(
      {
        error: {
          code: "PAYLOAD_TOO_LARGE",
          message: "The images are larger than a task takes",
          requestId: c.get("requestId"),
        },
      },
      413,
    ),
});

const invalid = (message: string) =>
  new HTTPException(400, { message, cause: { code: "INVALID_REQUEST" } });

/** The parts of a new task's request, or a 400 that says what's wrong. */
async function readTask(request: Request) {
  if (!request.headers.get("content-type")?.includes("multipart/form-data"))
    throw invalid("Send the task as multipart/form-data");
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    throw invalid("The task's form couldn't be read");
  }
  const raw = form.get("task");
  if (typeof raw !== "string") throw invalid("Send the task's JSON as `task`");
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    throw invalid("The task's JSON couldn't be read");
  }
  const parsed = designTaskCreateSchema.safeParse(json);
  if (!parsed.success)
    throw invalid(parsed.error.issues[0]?.message ?? "Check the task");
  const bytes = async (value: FormDataEntryValue | null) =>
    value instanceof Blob ? new Uint8Array(await value.arrayBuffer()) : null;
  const image = await bytes(form.get("image"));
  const screenshots: Uint8Array[] = [];
  for (const value of form.getAll("screenshot")) {
    const read = await bytes(value);
    if (!read) throw invalid("A screenshot isn't a file");
    screenshots.push(read);
  }
  return { input: parsed.data, image, screenshots };
}

/**
 * A task as the read-only demo account reads it (PRD 114): who asked by
 * their initials. What was asked, the agent's note, its files and the
 * images are the design work and read whole, as an admin's uploads in the
 * media library do. A task made from a note (Fix with agent) is the
 * exception: its text is the note's words, and the agent's word on it (its
 * note, its files' notes) can quote them, so they're hidden, as they are
 * on the note. So is an Open a pull request task's (PRD 112, part B): the
 * admin's note names reviewers and branches, the agent's quotes it, and
 * the pull request's address names its owner on GitHub.
 */
function taskShown(task: DesignTask, privacy: Privacy): DesignTask {
  const shown = privacy.who(task);
  if (task.preset !== "fix" && task.preset !== "ship") return shown;
  return {
    ...shown,
    text: privacy.text(task.text),
    note: privacy.text(task.note),
    files: shown.files.map((file) => ({
      ...file,
      note: privacy.text(file.note),
    })),
    prUrl: privacy.drop(task.prUrl),
  };
}

export function designTaskRoutes(auth: Auth, tasks: DesignTasks) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/admin/design/tasks", requireAdmin(auth));
  app.use("/admin/design/tasks/*", requireAdmin(auth));
  app.on("POST", "/admin/design/tasks", uploads);
  app.use(
    "/admin/design/tasks",
    maskedJson((list: DesignTaskList, privacy) => ({
      tasks: list.tasks.map((task) => taskShown(task, privacy)),
    })),
  );
  app.use(
    "/admin/design/tasks/:taskId",
    maskedJson((task: DesignTask, privacy) => taskShown(task, privacy)),
  );
  // What a task holds is the admins' own, and changes as the agent works.
  app.use("/admin/design/tasks/*", async (c, next) => {
    await next();
    c.header("Cache-Control", "private, no-store");
  });
  const actor = (c: { get(key: "session"): AppEnv["Variables"]["session"] }) =>
    c.get("session").user.id;
  const task = { content: json(designTaskSchema) };
  return app
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/design/tasks",
        tags,
        security: signedIn,
        request: { query: designTaskListQuerySchema },
        responses: {
          200: {
            description:
              "The newest design tasks (up to 100), or one component's with `target`",
            content: json(designTaskListSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => {
        c.header("Cache-Control", "private, no-store");
        return c.json(await tasks.list(c.req.valid("query").target), 200);
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/design/tasks",
        tags,
        security: signedIn,
        request: {
          body: {
            required: true,
            content: {
              "multipart/form-data": {
                schema: {
                  type: "object" as const,
                  required: ["task"],
                  properties: {
                    task: {
                      type: "string" as const,
                      description:
                        "The task as JSON (designTaskCreateSchema): target, preset, count, text, the view and what each screenshot shows",
                    },
                    image: {
                      type: "string" as const,
                      format: "binary",
                      description:
                        "The reference to match: a JPEG, PNG, WebP, AVIF or GIF, up to the media library's image limit. No SVG.",
                    },
                    screenshot: {
                      type: "array" as const,
                      items: { type: "string" as const, format: "binary" },
                      description:
                        "The view's screenshots, one per entry in the task's `screenshots`, up to 4 MB each",
                    },
                  },
                },
              },
            },
          },
        },
        responses: {
          201: {
            description:
              "The task, open for the admin's agent (list_design_tasks). Images are kept as WebP without their metadata, in private storage.",
            ...task,
          },
          400: errorResponse("The task or its parts aren't valid"),
          404: errorResponse("There's no such component"),
          409: errorResponse("Too many open tasks"),
          413: errorResponse("An image is too large"),
          415: errorResponse("An image isn't a raster image a task takes"),
          422: errorResponse("An image couldn't be read"),
          503: errorResponse("Media storage isn't set up to keep images"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const { input, image, screenshots } = await readTask(c.req.raw);
        const created = await tasks.create(actor(c), input, {
          image,
          screenshots,
        });
        c.set("auditDetails", {
          target: created.target,
          preset: created.preset,
          count: created.count,
          image: Boolean(created.image),
          screenshots: created.screenshots.length,
        });
        return c.json(created, 201);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/design/tasks/{taskId}",
        tags,
        security: signedIn,
        request: { params },
        responses: {
          200: { description: "One design task", ...task },
          404: errorResponse("No such task"),
          ...adminErrors,
        },
      }),
      async (c) => c.json(await tasks.get(c.req.valid("param").taskId), 200),
    )
    .openapi(
      createRoute({
        method: "patch",
        path: "/admin/design/tasks/{taskId}",
        tags,
        security: signedIn,
        request: {
          params,
          body: { required: true, content: json(designTaskUpdateSchema) },
        },
        responses: {
          200: {
            description:
              "The task closed (done, cancelled) or open again for the agent",
            ...task,
          },
          404: errorResponse("No such task"),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          await tasks.setStatus(
            actor(c),
            c.req.valid("param").taskId,
            c.req.valid("json").status,
          ),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/design/tasks/apply",
        tags,
        security: signedIn,
        request: {
          body: { required: true, content: json(designTaskApplySchema) },
        },
        responses: {
          201: {
            description:
              "Apply on a code variant: a task for the agent to make the variant the component's baseline and remove the other variants",
            ...task,
          },
          400: errorResponse(
            "The file isn't in the component's variants folder",
          ),
          404: errorResponse("There's no such component"),
          409: errorResponse("Too many open tasks"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const created = await tasks.apply(actor(c), c.req.valid("json"));
        c.set("auditDetails", {
          target: created.target,
          preset: created.preset,
          applyFrom: created.applyFrom,
        });
        return c.json(created, 201);
      },
    )
    .openapi(
      createRoute({
        method: "patch",
        path: "/admin/design/tasks/{taskId}/files",
        tags,
        security: signedIn,
        request: {
          params,
          body: { required: true, content: json(designTaskFileChangeSchema) },
        },
        responses: {
          200: {
            description:
              "A variant file the agent attached, discarded (the agent deletes it when it next picks the task up; a closed task stays closed) or kept",
            ...task,
          },
          404: errorResponse("No such task, or the file isn't attached to it"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const { path, discarded } = c.req.valid("json");
        const saved = await tasks.changeFile(
          actor(c),
          c.req.valid("param").taskId,
          path,
          discarded,
        );
        c.set("auditDetails", { path, discarded });
        return c.json(saved, 200);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/design/tasks/{taskId}/files/{file}",
        tags,
        security: signedIn,
        request: {
          params: params.extend({ file: z.string().max(20) }),
        },
        responses: {
          200: {
            description:
              "One of the task's images, as WebP: image.webp (the reference) or shot-<n>.webp. Never cached, and can't run anything opened on its own.",
            content: {
              "image/webp": {
                schema: { type: "string" as const, format: "binary" },
              },
            },
          },
          404: errorResponse("No such task or file"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const { taskId, file } = c.req.valid("param");
        // Only a task's own file names are read (tasks.file checks).
        const stream = await tasks.file(taskId, file);
        if (!stream)
          throw new HTTPException(404, {
            message: "File not found",
            cause: { code: "NOT_FOUND" },
          });
        return c.body(stream, 200, {
          "Content-Type": "image/webp",
          "Cache-Control": "private, no-store",
          "X-Content-Type-Options": "nosniff",
          "Content-Security-Policy": "default-src 'none'; sandbox",
        });
      },
    );
}
