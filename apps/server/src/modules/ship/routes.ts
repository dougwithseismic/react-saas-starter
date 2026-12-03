import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  type ReviewBoard,
  type ReviewBoardList,
  reviewBoardCreateSchema,
  reviewBoardIdSchema,
  reviewBoardListSchema,
  reviewBoardSchema,
  reviewBoardUpdateSchema,
  reviewChangeIndexes,
  reviewChangesRequestSchema,
  reviewDecisionCreateSchema,
  reviewShotsMetaSchema,
  type ShipChangeSet,
  shipChangeSetSchema,
  shipLimits,
  shipPublishResultSchema,
  shipPublishSchema,
  shipPullRequestCreateSchema,
  shipPullRequestResultSchema,
  shipSettingsSchema,
  shipSettingsUpdateSchema,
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
import type { ScheduleCleared } from "../pages/service.js";
import { reviewShotsUploadLimit, type Ship } from "./service.js";

/*
 * Ship (PRD 112), under Admin → Design. requireAdmin checks the role on the
 * server: admins send changes for review, decide, publish, ask their agent
 * for a pull request and set whether publishing needs an approval;
 * the read-only demo account (role viewer) can look, with people's names
 * and words masked; everyone else is refused. Every write is audited
 * (audit/actions.ts). One change's screenshots are one multipart request,
 * so it's spared the app's 1 MB limit and takes its own.
 */

const tags = ["Design"];
const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("Only admins can open the admin panel"),
};
const params = z.object({ boardId: reviewBoardIdSchema });
const boardResponse = { content: json(reviewBoardSchema) };

/** Board writes change nothing visitors see, so rendered pages stay. */
export const reviewBoardPaths = /^\/api\/admin\/design\/boards(\/|$)/;

const shotsPath = new RegExp(
  `^/api/admin/design/boards/[0-9a-f]{32}/changes/(?:${reviewChangeIndexes})/shots$`,
);
export const isReviewShotsUpload = (method: string, path: string) =>
  method === "POST" && shotsPath.test(path);

const uploads = bodyLimit({
  maxSize: reviewShotsUploadLimit,
  onError: (c) =>
    c.json(
      {
        error: {
          code: "PAYLOAD_TOO_LARGE",
          message: "The screenshots are larger than a board takes",
          requestId: c.get("requestId"),
        },
      },
      413,
    ),
});

const invalid = (message: string) =>
  new HTTPException(400, { message, cause: { code: "INVALID_REQUEST" } });

/** One change's screenshots: what each is (`shots`), then the files (`shot`). */
async function readShots(request: Request) {
  if (!request.headers.get("content-type")?.includes("multipart/form-data"))
    throw invalid("Send the screenshots as multipart/form-data");
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    throw invalid("The screenshots' form couldn't be read");
  }
  const raw = form.get("shots");
  if (typeof raw !== "string")
    throw invalid("Say what each screenshot is as JSON in `shots`");
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(raw);
  } catch {
    throw invalid("The screenshots' JSON couldn't be read");
  }
  const meta = reviewShotsMetaSchema.safeParse(parsedJson);
  if (!meta.success)
    throw invalid(meta.error.issues[0]?.message ?? "Check the screenshots");
  const files: Uint8Array[] = [];
  for (const value of form.getAll("shot")) {
    if (!(value instanceof Blob)) throw invalid("A screenshot isn't a file");
    files.push(new Uint8Array(await value.arrayBuffer()));
  }
  return { meta: meta.data, files };
}

/*
 * What the read-only demo account reads of Ship (PRD 114), as notes and
 * design tasks read: who submitted, decided and published by their
 * initials, and what a real person wrote (a decision's comment, a note's
 * words) hidden. The title, brief, changes and screenshots are the design
 * work and read whole, as a design task's ask does; a task made from a
 * note (`fix`) hides its files' notes, which can quote it.
 */
type Shown = Pick<ShipChangeSet, "code" | "notes">;
function workShown<T extends Shown>(work: T, privacy: Privacy): T {
  return {
    ...work,
    code: work.code.map((change) =>
      change.preset === "fix"
        ? {
            ...change,
            files: change.files.map((file) => ({
              ...file,
              note: privacy.text(file.note, change.taskId),
            })),
          }
        : change,
    ),
    notes: work.notes.map((note) => ({
      ...note,
      text: privacy.text(note.text, note.id),
    })),
  };
}
function boardShown(board: ReviewBoard, privacy: Privacy): ReviewBoard {
  return {
    ...workShown(board, privacy),
    decisions: board.decisions.map((each) => ({
      ...each,
      comment: privacy.text(each.comment, each.id, each.by?.id),
      by: privacy.person(each.by),
    })),
    published: board.published && {
      ...board.published,
      by: privacy.person(board.published.by),
    },
    // The agent's words and the pull request's address (its owner's name)
    // are hidden, as a design task's are.
    pullRequest: board.pullRequest && {
      ...board.pullRequest,
      url: privacy.drop(board.pullRequest.url, board.pullRequest.taskId),
      note: privacy.text(board.pullRequest.note, board.pullRequest.taskId),
    },
    createdBy: privacy.person(board.createdBy),
  };
}

export function shipRoutes(auth: Auth, ship: Ship) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  for (const path of [
    "/admin/design/ship/*",
    "/admin/design/boards",
    "/admin/design/boards/*",
  ]) {
    app.use(path, requireAdmin(auth));
    // Boards change as people review them, and are the admins' own.
    app.use(path, async (c, next) => {
      await next();
      c.header("Cache-Control", "private, no-store");
    });
  }
  app.on("POST", "/admin/design/boards/:boardId/changes/:index/shots", uploads);
  // Only GETs are masked: every write is an admin's, refused to the viewer.
  app.use(
    "/admin/design/ship/changes",
    maskedJson((set: ShipChangeSet, privacy) => workShown(set, privacy)),
  );
  app.use(
    "/admin/design/boards",
    maskedJson((list: ReviewBoardList, privacy) => ({
      boards: list.boards.map((board) => ({
        ...board,
        createdBy: privacy.person(board.createdBy),
      })),
    })),
  );
  app.use(
    "/admin/design/boards/:boardId",
    maskedJson((board: ReviewBoard, privacy) => boardShown(board, privacy)),
  );
  type Context = { get(key: "session"): AppEnv["Variables"]["session"] };
  const actor = (c: Context) => c.get("session").user.id;

  return app
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/design/ship/changes",
        tags,
        security: signedIn,
        responses: {
          200: {
            description:
              "What's changed since the last ship: content whose draft differs from what's live (components, the site's styles, pages, in the order they publish), the design tasks an agent attached code to, and the notes resolved since",
            content: json(shipChangeSetSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => c.json(await ship.changeSet(), 200),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/design/ship/settings",
        tags,
        security: signedIn,
        responses: {
          200: {
            description:
              "Ship's site settings: whether publishing needs a board approved at the version it's at",
            content: json(shipSettingsSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => c.json(await ship.settings(), 200),
    )
    .openapi(
      createRoute({
        method: "put",
        path: "/admin/design/ship/settings",
        tags,
        security: signedIn,
        request: {
          body: { required: true, content: json(shipSettingsUpdateSchema) },
        },
        responses: {
          200: {
            description:
              "Saved. With requireApproval on, Ship publishes only a board approved at the version it's at, with no draft moved since; a publish without a board is refused.",
            content: json(shipSettingsSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => {
        const saved = await ship.saveSettings(actor(c), c.req.valid("json"));
        c.set("auditDetails", saved);
        return c.json(saved, 200);
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/design/ship/pull-request",
        tags,
        security: signedIn,
        request: {
          body: { required: true, content: json(shipPullRequestCreateSchema) },
        },
        responses: {
          200: {
            description:
              "A ship design task for the admin's own agent, which reads the review bundle over MCP (get_review_bundle), opens the pull request from its branch with its own tools and reports its address (update_design_task). The site holds no GitHub token. While one for the same board (or for none) is still open, that one is returned and `created` is false.",
            content: json(shipPullRequestResultSchema),
          },
          404: errorResponse("No such board"),
          409: errorResponse(
            "There are no code changes for a pull request, or the agent's queue is full",
          ),
          ...adminErrors,
        },
      }),
      async (c) => {
        const input = c.req.valid("json");
        const result = await ship.openPullRequest(actor(c), input);
        c.set("auditDetails", {
          board: input.board ?? null,
          created: result.created,
        });
        return c.json(result, 200);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/design/boards",
        tags,
        security: signedIn,
        responses: {
          200: {
            description: `The newest review boards (up to ${shipLimits.boards}), with up to three screenshots each`,
            content: json(reviewBoardListSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => c.json({ boards: await ship.list() }, 200),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/design/boards",
        tags,
        security: signedIn,
        request: {
          body: { required: true, content: json(reviewBoardCreateSchema) },
        },
        responses: {
          201: {
            description:
              "Version 1 of a new board, with the code changes and resolved notes since the last ship. Its screenshots are added next, one change at a time.",
            ...boardResponse,
          },
          409: errorResponse("A change picked has nothing left to publish"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const board = await ship.create(actor(c), c.req.valid("json"));
        c.set("auditDetails", {
          version: board.version,
          changes: board.changes.map((each) => each.ref),
        });
        return c.json(board, 201);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/design/boards/{boardId}",
        tags,
        security: signedIn,
        request: { params },
        responses: {
          200: {
            description:
              "One board: each change against its draft today, with its screenshots, the brief, code changes, resolved notes and every decision",
            ...boardResponse,
          },
          404: errorResponse("No such board"),
          ...adminErrors,
        },
      }),
      async (c) => c.json(await ship.get(c.req.valid("param").boardId), 200),
    )
    .openapi(
      createRoute({
        method: "patch",
        path: "/admin/design/boards/{boardId}",
        tags,
        security: signedIn,
        request: {
          params,
          body: { required: true, content: json(reviewBoardUpdateSchema) },
        },
        responses: {
          200: {
            description:
              "A new version of the board: a new title, brief or changes, or (sent empty) the drafts as they are now. It needs approving again; screenshots of drafts that moved are let go.",
            ...boardResponse,
          },
          404: errorResponse("No such board"),
          409: errorResponse(
            "The board is published, or a change has nothing left to publish",
          ),
          ...adminErrors,
        },
      }),
      async (c) => {
        const board = await ship.update(
          actor(c),
          c.req.valid("param").boardId,
          c.req.valid("json"),
        );
        c.set("auditDetails", {
          version: board.version,
          changes: board.changes.map((each) => each.ref),
        });
        return c.json(board, 200);
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/design/boards/{boardId}/changes/{index}/shots",
        tags,
        security: signedIn,
        request: {
          params: params.extend({
            index: z.string().regex(new RegExp(`^(?:${reviewChangeIndexes})$`)),
          }),
          query: z.object({ version: z.coerce.number().int().min(1) }),
          body: {
            required: true,
            content: {
              "multipart/form-data": {
                schema: {
                  type: "object" as const,
                  required: ["shots", "shot"],
                  properties: {
                    shots: {
                      type: "string" as const,
                      description:
                        "What each screenshot is, as JSON: [{ side: before | after, width: 390 | 768 | 1280 }]",
                    },
                    shot: {
                      type: "array" as const,
                      items: { type: "string" as const, format: "binary" },
                      description:
                        "The screenshots, one per entry in `shots`, up to 4 MB each",
                    },
                  },
                },
              },
            },
          },
        },
        responses: {
          200: {
            description:
              "The board with the change's screenshots kept, as WebP without metadata, in private storage. A side and width sent again replaces the one before.",
            ...boardResponse,
          },
          400: errorResponse("The screenshots or what they are aren't valid"),
          404: errorResponse("No such board or change"),
          409: errorResponse(
            "The board is at another version, is published, or the change's draft moved",
          ),
          413: errorResponse("A screenshot is too large"),
          415: errorResponse("A screenshot isn't a raster image"),
          422: errorResponse("A screenshot couldn't be read"),
          503: errorResponse("Media storage isn't set up to keep images"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const { boardId, index } = c.req.valid("param");
        const { version } = c.req.valid("query");
        const { meta, files } = await readShots(c.req.raw);
        const board = await ship.addShots(
          boardId,
          Number(index),
          version,
          meta,
          files,
        );
        c.set("auditDetails", {
          version,
          change: board.changes[Number(index)]?.ref ?? null,
          shots: meta.map((each) => `${each.side}-${each.width}`),
        });
        return c.json(board, 200);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/design/boards/{boardId}/shots/{file}",
        tags,
        security: signedIn,
        request: { params: params.extend({ file: z.string().max(24) }) },
        responses: {
          200: {
            description:
              "One of the board's screenshots, as WebP: <change>-<before|after>-<width>.webp. Never cached, and can't run anything opened on its own.",
            content: {
              "image/webp": {
                schema: { type: "string" as const, format: "binary" },
              },
            },
          },
          404: errorResponse("No such board or screenshot"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const { boardId, file } = c.req.valid("param");
        // Only a board's own file names are read (ship.shot checks).
        const stream = await ship.shot(boardId, file);
        if (!stream)
          throw new HTTPException(404, {
            message: "Screenshot not found",
            cause: { code: "NOT_FOUND" },
          });
        return c.body(stream, 200, {
          "Content-Type": "image/webp",
          "Cache-Control": "private, no-store",
          "X-Content-Type-Options": "nosniff",
          "Content-Security-Policy": "default-src 'none'; sandbox",
        });
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/design/boards/{boardId}/approve",
        tags,
        security: signedIn,
        request: {
          params,
          body: { required: true, content: json(reviewDecisionCreateSchema) },
        },
        responses: {
          200: {
            description:
              "The version approved. It covers that version only: a later change to the board or to a change's draft shows Changed since approval.",
            ...boardResponse,
          },
          404: errorResponse("No such board"),
          409: errorResponse(
            "The board is at another version or published, or a change's draft moved since this version",
          ),
          ...adminErrors,
        },
      }),
      async (c) => {
        const input = c.req.valid("json");
        const board = await ship.decide(
          actor(c),
          c.req.valid("param").boardId,
          "approved",
          input,
        );
        c.set("auditDetails", { version: input.version });
        return c.json(board, 200);
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/design/boards/{boardId}/request-changes",
        tags,
        security: signedIn,
        request: {
          params,
          body: { required: true, content: json(reviewChangesRequestSchema) },
        },
        responses: {
          200: {
            description:
              "Changes asked for on that version, with what should change",
            ...boardResponse,
          },
          404: errorResponse("No such board"),
          409: errorResponse("The board is at another version or published"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const input = c.req.valid("json");
        const board = await ship.decide(
          actor(c),
          c.req.valid("param").boardId,
          "changes_requested",
          input,
        );
        c.set("auditDetails", { version: input.version });
        return c.json(board, 200);
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/design/ship/publish",
        tags,
        security: signedIn,
        request: {
          body: { required: true, content: json(shipPublishSchema) },
        },
        responses: {
          200: {
            description:
              "Each change published through its own publish (components, then site styles, then pages), each kept as a version, a page's scheduled publish replaced; a component goes live with the draft variants the pages published with it show. The board says what went live and why any didn't; one sent without a board is kept as one. One publish runs at a time.",
            content: json(shipPublishResultSchema),
          },
          404: errorResponse("No such board"),
          409: errorResponse(
            "The board is published already or at another version, or nothing could be published",
          ),
          ...adminErrors,
        },
      }),
      async (c) => {
        const cleared: Parameters<ScheduleCleared>[0][] = [];
        const outcome = await ship.publish(actor(c), c.req.valid("json"), {
          cleared: (schedule) => cleared.push(schedule),
        });
        const { board, skipped, done, moved } = outcome;
        c.set("auditDetails", {
          published: done.map((each) => each.ref),
          failed: board.published?.failed.map((each) => each.ref) ?? [],
          // Drafts that moved after the board's version, published as they
          // are now.
          ...(moved.length ? { moved } : {}),
          skipped,
          ...(cleared.length
            ? {
                schedulesCleared: cleared.map(
                  ({ pageId, action, at, failed }) => ({
                    pageId,
                    action,
                    at,
                    ...(failed ? { failed } : {}),
                  }),
                ),
              }
            : {}),
        });
        // Each part's own entry, as its Publish would have written.
        c.set(
          "auditAlso",
          done.map((each) =>
            each.kind === "styles"
              ? {
                  action: "site.styles_published" as const,
                  targetType: null,
                  targetId: null,
                  details: { fromBoard: board.id },
                }
              : each.kind === "component"
                ? {
                    action: "component.published" as const,
                    targetType: "component" as const,
                    targetId: each.id,
                    targetLabel: each.label,
                    details: { fromBoard: board.id },
                  }
                : {
                    action: "page.published" as const,
                    targetType: "page" as const,
                    targetId: each.id,
                    targetLabel: each.label,
                    details: { fromBoard: board.id },
                  },
          ),
        );
        return c.json({ board, skipped }, 200);
      },
    );
}
