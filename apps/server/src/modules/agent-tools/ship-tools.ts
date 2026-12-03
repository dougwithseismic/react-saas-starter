/*
 * Ship for agents (PRD 112, part B): Open a pull request makes a `ship`
 * design task; the admin's own agent reads the review bundle, opens the
 * pull request from its branch with its own tools (the site holds no
 * GitHub token) and reports the address with update_design_task. It can
 * also write a board's brief. Admins only: viewers, members and signed-out
 * callers are refused. write_review_brief writes, so it's off until an
 * admin turns it on, like every tool that writes.
 */
import {
  designTaskIdSchema,
  designTaskPresetLabels,
  type ReviewBoard,
  reviewBoardIdSchema,
  reviewBoardPath,
  reviewBoardStateLabels,
  reviewShotFile,
  type ShipCodeChange,
  type ShipNote,
  shipChangeLinks,
  shipKindLabels,
  shipLimits,
  snippetOf,
} from "@repo/contracts";
import { z } from "zod";
import type { DesignTasks } from "../design-tasks/service.js";
import type { Ship } from "../ship/service.js";
import { type AgentTool, AgentToolFailure, defineTool } from "./registry.js";
import { inlineBudget, type ToolImage, withImages } from "./tool-images.js";

const readOnly = { readOnlyHint: true, destructiveHint: false } as const;
const writes = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
} as const;

/** Inline screenshots are the laptop width's: the widest view of a change. */
const inlineWidth = 1280;

const bundleInputSchema = z
  .object({
    taskId: designTaskIdSchema
      .optional()
      .describe("An Open a pull request task's id, from list_design_tasks"),
    board: reviewBoardIdSchema
      .optional()
      .describe("A review board's id, without a task"),
  })
  .strict()
  .refine(
    (input) => Boolean(input.taskId) !== Boolean(input.board),
    "Send a taskId, or a board",
  );

const briefInputSchema = z
  .object({
    board: reviewBoardIdSchema,
    brief: z
      .string()
      .trim()
      .min(1, "Write the brief")
      .max(shipLimits.brief)
      .describe(
        "What changed and why, for the reviewers: a few short paragraphs or a list, plain text",
      ),
    version: z
      .number()
      .int()
      .min(1)
      .optional()
      .describe(
        "The board's version you read: refused if it has moved on since",
      ),
  })
  .strict();

type Deps = {
  ship?: Pick<Ship, "get" | "sinceLastShip" | "shot" | "update">;
  tasks?: Pick<DesignTasks, "get">;
  origin?: string;
};

/** A pull request's description, as markdown. */
function pullRequestBody(parts: {
  board: ReviewBoard | null;
  code: readonly ShipCodeChange[];
  notes: readonly ShipNote[];
  ask: string;
  absolute: (url: string) => string;
}) {
  const { board, code, notes, ask, absolute } = parts;
  const lines: string[] = [];
  if (board?.brief) lines.push(board.brief, "");
  if (ask) lines.push(`> ${ask.replace(/\n/g, "\n> ")}`, "");
  if (board)
    lines.push(
      `**Review board:** [${board.title}](${absolute(reviewBoardPath(board.id))}) (${reviewBoardStateLabels[board.state]}, version ${board.version}). Its before-and-after screenshots at 390, 768 and 1280 px are there, for the site's admins.`,
      "",
    );
  if (code.length) {
    lines.push("### Code changes", "");
    for (const change of code) {
      lines.push(
        `- **${change.targetName || "New component"}** (${designTaskPresetLabels[change.preset]})`,
      );
      for (const file of change.files)
        lines.push(`  - \`${file.path}\`${file.note ? `: ${file.note}` : ""}`);
    }
    lines.push("");
  }
  if (board?.changes.length) {
    lines.push("### Content on the board", "");
    for (const change of board.changes)
      lines.push(
        `- ${shipKindLabels[change.kind]}: ${change.label}${change.detail ? ` (${change.detail})` : ""}. Goes live with the site's Publish, not this pull request.`,
      );
    lines.push("");
  }
  if (notes.length) {
    lines.push("### Notes resolved", "");
    for (const note of notes)
      lines.push(
        `- [${note.componentName}${note.part ? ` › ${note.part}` : ""}](${absolute(note.path)}): ${snippetOf(note.text, 200)}`,
      );
    lines.push("");
  }
  return lines.join("\n").trim();
}

export function shipTools({ ship, tasks, origin }: Deps): AgentTool[] {
  const service = () => {
    if (!ship || !tasks)
      throw new AgentToolFailure(
        "TOOL_ERROR",
        "Ship isn't available here",
        503,
      );
    return { ship, tasks };
  };
  const absolute = (url: string) => (origin ? `${origin}${url}` : url);

  return [
    defineTool({
      name: "get_review_bundle",
      title: "Get a review bundle",
      description:
        "Everything for a pull request from Admin → Design → Ship, for an Open a pull request task (taskId) or a review board (board): the board's brief, its link and state, its changes with their screenshots (the 1280 px before and after inline as images over MCP, every width as admin-only URLs), the code changes (each design task's files on your branch), the notes resolved, and a title and markdown description for the pull request. A task without a board bundles the code changes and notes since the last ship. Then commit the files, open the pull request with your own tools (the site holds no GitHub token) and report its address with update_design_task (prUrl).",
      audience: "admin",
      input: bundleInputSchema,
      annotations: readOnly,
      viewers: false,
      async handler(input) {
        const { ship: boards, tasks: list } = service();
        const task = input.taskId ? await list.get(input.taskId) : null;
        if (task && task.preset !== "ship")
          throw new AgentToolFailure(
            "INVALID_INPUT",
            "That task isn't an Open a pull request task: read it with get_component_context",
            400,
          );
        const boardId = task ? task.board : (input.board ?? null);
        const board = boardId ? await boards.get(boardId) : null;
        const since = board ? null : await boards.sinceLastShip();
        const code = board?.code ?? since?.code ?? [];
        const notes = board?.notes ?? since?.notes ?? [];
        const title = board
          ? board.title
          : code.length === 1
            ? `Design changes: ${code[0]?.targetName || "a new component"}`
            : `Design changes: ${code.length} components`;
        const result = {
          ...(task
            ? {
                task: {
                  id: task.id,
                  status: task.status,
                  text: task.text,
                  prUrl: task.prUrl,
                },
              }
            : {}),
          board: board && {
            id: board.id,
            title: board.title,
            brief: board.brief,
            state: board.state,
            stateLabel: reviewBoardStateLabels[board.state],
            version: board.version,
            link: absolute(reviewBoardPath(board.id)),
            changes: board.changes.map((change) => {
              const links = shipChangeLinks(change);
              return {
                kind: change.kind,
                label: change.label,
                detail: change.detail,
                status: change.status,
                open: links.open && absolute(links.open),
                compare: links.compare && absolute(links.compare),
                screenshots: change.shots.map((shot) => ({
                  side: shot.side,
                  width: shot.width,
                  url: absolute(shot.url),
                })),
              };
            }),
            pullRequest: board.pullRequest,
          },
          ...(since ? { since: since.since } : {}),
          code: code.map((change) => ({
            taskId: change.taskId,
            component: change.targetName || "New component",
            target: change.target,
            asked: designTaskPresetLabels[change.preset],
            status: change.status,
            files: change.files,
          })),
          notes: notes.map((note) => ({
            component: note.componentName,
            part: note.part,
            text: note.text,
            resolvedAt: note.resolvedAt,
            link: absolute(note.path),
          })),
          pullRequest: {
            title,
            body: pullRequestBody({
              board,
              code,
              notes,
              ask: task?.text ?? "",
              absolute,
            }),
          },
          next: code.length
            ? `Commit the code changes' files on your branch, push it and open the pull request with this title and body (for example gh pr create --title … --body-file …). The screenshots are admin-only: attach the inline ones if your tools can, or leave the board's link. Then call update_design_task${task ? ` with taskId "${task.id}"` : ""}, status done and prUrl.`
            : "There are no code changes here, so there's nothing to commit: content goes live with the site's Publish. Say so with update_design_task (needs_input) rather than opening an empty pull request.",
        };
        if (!board) return result;
        // The laptop width's before and after, change by change, until the
        // budget's spent: what the agent can attach to the pull request.
        const wanted = board.changes.flatMap((change, index) =>
          change.shots
            .filter((shot) => shot.width === inlineWidth)
            .map((shot) => reviewShotFile(index, shot.side, shot.width)),
        );
        // One at a time, so none past the budget is read.
        const images: ToolImage[] = [];
        let used = 0;
        for (const file of wanted) {
          const stream = await boards.shot(board.id, file);
          if (!stream) continue;
          const data = Buffer.from(await new Response(stream).arrayBuffer());
          if (used + data.length > inlineBudget) break;
          used += data.length;
          images.push({
            data: data.toString("base64"),
            mimeType: "image/webp",
          });
        }
        return images.length ? withImages(result, images) : result;
      },
    }),
    defineTool({
      name: "write_review_brief",
      title: "Write a review brief",
      description:
        "Writes a review board's brief in Admin → Design → Ship: what changed and why, for the reviewers. Read the board first with get_review_bundle. It makes a new version of the board, which needs approving again; the screenshots of drafts that haven't moved since stay. Refused once the board is published, or if it has moved past the version you send.",
      audience: "admin",
      input: briefInputSchema,
      annotations: writes,
      async handler(input, { session, auditAlso }) {
        const { ship: boards } = service();
        const board = await boards.update(
          session.user.id,
          input.board,
          { brief: input.brief },
          input.version,
        );
        auditAlso({
          action: "review_board.updated",
          targetType: "review_board",
          targetId: board.id,
          targetLabel: board.title,
          details: { version: board.version, brief: true },
        });
        return {
          board: {
            id: board.id,
            title: board.title,
            version: board.version,
            state: board.state,
            link: absolute(reviewBoardPath(board.id)),
          },
          message: `Wrote the brief: the board is at version ${board.version} now, which needs approving again.`,
        };
      },
    }),
  ];
}
