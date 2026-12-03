/*
 * Annotate for agents (PRD 111, part A): the admin's own agent reads the
 * notes pinned on components, replies on one and says when one is fixed.
 * Admins only, never the read-only viewer. The two writers are off until
 * an admin turns them on (or asks for approval), like every tool that
 * writes. There's no tool to resolve or delete a note: a person resolves
 * it, from the panel, once they've reviewed what the agent made. Notes
 * reach the agent without names: a mention reads "@someone".
 */
import {
  type Annotation,
  annotationLabel,
  annotationPath,
  annotationReviewPath,
  commentText,
  listAnnotationsSchema,
  markAnnotationFixedSchema,
  replyToAnnotationSchema,
} from "@repo/contracts";
import type { Annotations } from "../annotations/service.js";
import { type AgentTool, AgentToolFailure, defineTool } from "./registry.js";

const readOnly = { readOnlyHint: true, destructiveHint: false } as const;
const writes = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
} as const;

type Deps = { annotations?: Annotations; origin?: string };

export function annotationTools({ annotations, origin }: Deps): AgentTool[] {
  const service = () => {
    if (!annotations)
      throw new AgentToolFailure(
        "TOOL_ERROR",
        "Notes aren't available here",
        503,
      );
    return annotations;
  };
  const absolute = (url: string) => (origin ? `${origin}${url}` : url);
  const label = (note: Annotation) =>
    annotationLabel(note.pin.element.name, note.componentName);
  const summary = (note: Annotation, me: string) => ({
    id: note.id,
    component: note.component,
    name: note.componentName,
    variant: note.variant,
    pinnedOn: note.pin.element.name,
    state: note.pin.state,
    width: note.pin.width,
    theme: note.pin.theme,
    status: note.status,
    text: commentText(note.comments[0]?.body ?? "", {}),
    replies: note.comments.slice(1).map((comment) => ({
      text: commentText(comment.body, {}),
      yours: comment.author?.id === me,
      at: comment.createdAt,
    })),
    taskId: note.task?.id ?? null,
    fixedAt: note.fixedAt,
    view: absolute(annotationPath(note)),
    ...(note.status === "ready"
      ? { review: absolute(annotationReviewPath(note)) }
      : {}),
    lastActivityAt: note.lastActivityAt,
  });

  return [
    defineTool({
      name: "list_annotations",
      title: "List notes on components",
      description:
        "Lists the notes admins pinned on components in Admin → Design: the component (its view id and name), the element the note was pinned on, the state, width and theme it was pinned at, the note's words and replies, and where it is with you (open, waiting, in_progress, ready, resolved). Without a status, every note that isn't resolved. A design task made from a note (Fix with agent) carries its taskId: send it to find that note. Reply with reply_to_annotation; when you've fixed one, mark_annotation_fixed. Only a person resolves a note.",
      audience: "admin",
      input: listAnnotationsSchema,
      annotations: readOnly,
      viewers: false,
      async handler(input, { session }) {
        const me = session.user.id;
        const found = await service().find({ id: me, canWrite: true }, input);
        return { annotations: found.map((note) => summary(note, me)) };
      },
    }),
    defineTool({
      name: "reply_to_annotation",
      title: "Reply to a note",
      description:
        "Replies on a note pinned on a component, as the admin whose token you have: what you changed, or a question. Plain text. It can't resolve or delete the note: a person does that.",
      audience: "admin",
      input: replyToAnnotationSchema,
      annotations: writes,
      viewers: false,
      async handler(input, { session, auditAlso }) {
        const { user } = session;
        const note = await service().reply(
          { id: user.id, name: user.name },
          input.annotationId,
          input.text,
        );
        auditAlso({
          action: "annotation.replied",
          targetType: "annotation",
          targetId: note.id,
          targetLabel: label(note),
        });
        return { annotation: summary(note, user.id) };
      },
    }),
    defineTool({
      name: "mark_annotation_fixed",
      title: "Mark a note fixed",
      description:
        "Says you've fixed what a note asks for: it shows Ready to review, with a link to compare, and stays open until a person reviews and resolves it. Add a note on what you changed (posted as a reply). You can't resolve or delete a note.",
      audience: "admin",
      input: markAnnotationFixedSchema,
      annotations: writes,
      viewers: false,
      async handler(input, { session, auditAlso }) {
        const { user } = session;
        const note = await service().markFixed(
          { id: user.id, name: user.name },
          input.annotationId,
          input.note,
        );
        auditAlso({
          action: "annotation.marked_fixed",
          targetType: "annotation",
          targetId: note.id,
          targetLabel: label(note),
        });
        return {
          annotation: summary(note, user.id),
          message:
            "Marked fixed: it's ready for a person to review and resolve.",
        };
      },
    }),
  ];
}
