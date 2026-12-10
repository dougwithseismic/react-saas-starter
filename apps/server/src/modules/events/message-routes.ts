/*
 * Running an event, part C2 (PRD 147): its messages to attendees
 * (/api/admin/events/{eventId}/messages), the feedback its after-event
 * email asked for (/api/admin/events/{eventId}/feedback), and the public
 * links in those emails: a score and comment (/api/event-feedback/{token})
 * and stopping an event's messages (/api/event-messages/stop). Admin
 * routes check the role on the server; the read-only demo login reads
 * messages and feedback with people masked, and can't test or send.
 */
import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  type EventFeedbackSummary,
  type EventMessage,
  eventFeedbackInputSchema,
  eventFeedbackLinkSchema,
  eventFeedbackSummarySchema,
  eventMessageAudienceSchema,
  eventMessageListSchema,
  eventMessagePreviewSchema,
  eventMessageReachSchema,
  eventMessageSchema,
  eventMessageSendSchema,
  eventMessageStopResultSchema,
  eventMessageStopSchema,
  eventMessageUpdateSchema,
  newsletterEmailHtmlSchema,
  testSendResultSchema,
} from "@repo/contracts";
import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import type { AppEnv } from "../../lib/context.js";
import { hiddenInDemo, privacyOf } from "../../lib/demo-privacy.js";
import {
  errorResponse,
  invalidRequest,
  json,
  signedIn,
} from "../../lib/openapi.js";
import { requireAdmin } from "../../middleware/admin.js";
import { rateLimit } from "../../middleware/rate-limit.js";
import type { Auth } from "../auth/auth.js";
import { spendEmailPreview } from "../email/preview-limit.js";
import type { Events } from "./service.js";

const tags = ["Events"];
const eventParams = z.object({ eventId: z.string().min(1).max(100) });
const messageParams = eventParams.extend({
  messageId: z.string().min(1).max(100),
});
const tokenParams = z.object({ token: z.string().min(16).max(600) });
const tokenQuery = z.object({ token: z.string().trim().min(16).max(600) });
const ok = z.object({ ok: z.literal(true) });
const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("Admins only"),
  404: errorResponse("That event or message isn't here any more"),
};
const badLink = () =>
  new HTTPException(404, { message: "That link isn't valid any more" });

/** Who saved and sent a message, as a read-only account sees them. */
function maskedMessage<T extends Pick<EventMessage, "sentBy" | "updatedBy">>(
  c: Context<AppEnv>,
  message: T,
): T {
  const privacy = privacyOf(c);
  if (!privacy.masks) return message;
  return {
    ...message,
    sentBy: message.sentBy && privacy.name(message.sentBy),
    updatedBy: message.updatedBy && privacy.name(message.updatedBy),
  };
}

/** Attendees' feedback as a read-only account sees it: no names or words. */
function maskedFeedback(
  c: Context<AppEnv>,
  summary: EventFeedbackSummary,
): EventFeedbackSummary {
  const privacy = privacyOf(c);
  if (!privacy.masks) return summary;
  return {
    ...summary,
    answers: summary.answers.map((answer) => ({
      ...answer,
      name: privacy.name(answer.name),
      comment: hiddenInDemo,
    })),
  };
}

export function eventMessageRoutes(
  auth: Auth,
  events: Pick<Events, "messages" | "followUp">,
) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/admin/events/:eventId/messages", requireAdmin(auth));
  app.use("/admin/events/:eventId/messages/*", requireAdmin(auth));
  app.use("/admin/events/:eventId/feedback", requireAdmin(auth));
  // A score on a click, then a comment: plenty.
  app.use("/event-feedback/*", rateLimit({ limit: 60, windowMs: 60 * 1000 }));
  // The stop page's button only. The one-click stop is left unlimited, as
  // the audience's and automations' are: mail providers send those from a
  // few shared addresses, often all at once after a big send.
  app.use(
    "/event-messages/stop",
    rateLimit({ limit: 60, windowMs: 60 * 1000 }),
  );

  return app
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/events/{eventId}/messages",
        tags,
        security: signedIn,
        request: { params: eventParams },
        responses: {
          200: {
            description:
              "An event's messages to its attendees, the newest first: drafts, and sent ones with how many went.",
            content: json(eventMessageListSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => {
        const messages = await events.messages.list(
          c.req.valid("param").eventId,
        );
        return c.json(
          { messages: messages.map((message) => maskedMessage(c, message)) },
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/events/{eventId}/messages",
        tags,
        security: signedIn,
        request: { params: eventParams },
        responses: {
          200: {
            description:
              "A new message to everyone with a ticket or a place: its subject the event's title, its design the event's name, when and where.",
            content: json(eventMessageSchema),
          },
          ...adminErrors,
          409: errorResponse("The event has as many messages as it can"),
        },
      }),
      async (c) => {
        const made = await events.messages.create(
          c.req.valid("param").eventId,
          c.get("session").user.id,
        );
        c.set("auditDetails", { message: made.id });
        return c.json(made, 200);
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/events/{eventId}/messages/reach",
        tags,
        security: signedIn,
        request: {
          params: eventParams,
          body: { content: json(eventMessageAudienceSchema), required: true },
        },
        responses: {
          200: {
            description:
              "How many people a message to this audience would reach now, how many it would leave out (suppressed, or stopped this event's messages), and the event's tiers. Only reads.",
            content: json(eventMessageReachSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          await events.messages.reach(
            c.req.valid("param").eventId,
            c.req.valid("json"),
          ),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/events/{eventId}/messages/preview",
        tags,
        security: signedIn,
        request: {
          params: eventParams,
          body: { content: json(eventMessagePreviewSchema), required: true },
        },
        responses: {
          200: {
            description:
              "A message's design drawn as it would arrive, in the email brand, with its footer. Only draws.",
            content: json(newsletterEmailHtmlSchema),
          },
          ...adminErrors,
          429: errorResponse("Too many previews at once"),
        },
      }),
      async (c) => {
        spendEmailPreview(c, c.get("session").user.id);
        const { eventId } = c.req.valid("param");
        // A read-only demo account doesn't see a real event's fields, as
        // the events admin hides its title (PRD 155, part E).
        const privacy = privacyOf(c);
        return c.json(
          await events.messages.preview(eventId, c.req.valid("json"), {
            hidden: privacy.masks && !privacy.shows(eventId),
          }),
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/events/{eventId}/messages/{messageId}",
        tags,
        security: signedIn,
        request: { params: messageParams },
        responses: {
          200: { description: "A message.", content: json(eventMessageSchema) },
          ...adminErrors,
        },
      }),
      async (c) => {
        const { eventId, messageId } = c.req.valid("param");
        return c.json(
          maskedMessage(c, await events.messages.read(eventId, messageId)),
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "put",
        path: "/admin/events/{eventId}/messages/{messageId}",
        tags,
        security: signedIn,
        request: {
          params: messageParams,
          body: { content: json(eventMessageUpdateSchema), required: true },
        },
        responses: {
          200: {
            description:
              "Saves what changed on a draft: its subject, preview text, design and who it's for.",
            content: json(eventMessageSchema),
          },
          400: errorResponse("A tier that isn't this event's"),
          ...adminErrors,
          409: errorResponse("It changed elsewhere, or it's been sent"),
        },
      }),
      async (c) => {
        const { eventId, messageId } = c.req.valid("param");
        const saved = await events.messages.update(
          eventId,
          messageId,
          c.req.valid("json"),
          c.get("session").user.id,
        );
        c.set("auditDetails", { message: messageId });
        return c.json(saved, 200);
      },
    )
    .openapi(
      createRoute({
        method: "delete",
        path: "/admin/events/{eventId}/messages/{messageId}",
        tags,
        security: signedIn,
        request: { params: messageParams },
        responses: {
          200: { description: "Deletes a draft.", content: json(ok) },
          ...adminErrors,
          409: errorResponse("A sent message stays"),
        },
      }),
      async (c) => {
        const { eventId, messageId } = c.req.valid("param");
        await events.messages.remove(eventId, messageId);
        c.set("auditDetails", { message: messageId });
        return c.json({ ok: true as const }, 200);
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/events/{eventId}/messages/{messageId}/test",
        tags,
        security: signedIn,
        request: { params: messageParams },
        responses: {
          200: {
            description:
              "Sends the saved message to the admin, marked as a test, through the newsletter's provider.",
            content: json(testSendResultSchema),
          },
          ...adminErrors,
          409: errorResponse("The newsletter can't send now"),
        },
      }),
      async (c) => {
        const { eventId, messageId } = c.req.valid("param");
        const { user } = c.get("session");
        return c.json(
          await events.messages.test(eventId, messageId, {
            email: user.email,
            name: user.name,
          }),
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/events/{eventId}/messages/{messageId}/send",
        tags,
        security: signedIn,
        request: {
          params: messageParams,
          body: { content: json(eventMessageSendSchema), required: true },
        },
        responses: {
          200: {
            description:
              "Sends it, from the copy the admin saw: lists who it's for once, leaves out suppressed addresses and anyone who stopped this event's messages, and sends the rest through the newsletter's provider over the next minutes.",
            content: json(eventMessageSchema),
          },
          400: errorResponse("No subject, or the design has an error"),
          ...adminErrors,
          409: errorResponse(
            "It changed elsewhere, it's been sent, nobody's left to send to, or the newsletter can't send now",
          ),
        },
      }),
      async (c) => {
        const { eventId, messageId } = c.req.valid("param");
        const sent = await events.messages.send(
          eventId,
          messageId,
          c.req.valid("json").baseUpdatedAt,
          c.get("session").user.id,
        );
        c.set("auditDetails", {
          message: messageId,
          recipients: sent.recipients,
        });
        return c.json(sent, 200);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/events/{eventId}/feedback",
        tags,
        security: signedIn,
        request: { params: eventParams },
        responses: {
          200: {
            description:
              'What attendees answered the after-event email\'s "How was it?": how many gave each score, the average, and the comments, newest first.',
            content: json(eventFeedbackSummarySchema),
          },
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          maskedFeedback(
            c,
            await events.followUp.summary(c.req.valid("param").eventId),
          ),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/event-feedback/{token}",
        tags,
        request: { params: tokenParams },
        responses: {
          200: {
            description:
              "What an after-event email's feedback link is for: the event, and the score and comment already given. Public.",
            content: json(eventFeedbackLinkSchema),
          },
          404: errorResponse("That link isn't valid any more"),
        },
      }),
      async (c) => {
        const found = await events.followUp.link(c.req.valid("param").token);
        if (!found) throw badLink();
        return c.json(found, 200);
      },
    )
    .openapi(
      createRoute({
        method: "put",
        path: "/event-feedback/{token}",
        tags,
        request: {
          params: tokenParams,
          body: { content: json(eventFeedbackInputSchema), required: true },
        },
        responses: {
          200: {
            description:
              "Records a score from 1 to 5, and a comment when one's given; answering again changes it. Public.",
            content: json(eventFeedbackLinkSchema),
          },
          404: errorResponse("That link isn't valid any more"),
        },
      }),
      async (c) => {
        const saved = await events.followUp.answer(
          c.req.valid("param").token,
          c.req.valid("json"),
        );
        if (!saved) throw badLink();
        c.set("auditSkip", true);
        return c.json(saved, 200);
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/event-messages/stop",
        tags,
        request: {
          body: { content: json(eventMessageStopSchema), required: true },
        },
        responses: {
          200: {
            description:
              "Stops an event's messages to the address a message's link was for, without signing in. Its tickets, reminders and the after-event email still come. Public.",
            content: json(eventMessageStopResultSchema),
          },
          404: errorResponse("That link isn't valid any more"),
        },
      }),
      async (c) => {
        const done = await events.messages.stop(c.req.valid("json").token);
        if (!done) throw badLink();
        c.set("auditSkip", true);
        return c.json(done, 200);
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/event-messages/stop/one-click",
        tags,
        request: { query: tokenQuery },
        responses: {
          200: {
            description:
              "RFC 8058 one-click stop, for a message's `List-Unsubscribe-Post` header with the token in the query. The body is ignored. Public.",
            content: json(ok),
          },
          404: errorResponse("That link isn't valid any more"),
        },
      }),
      async (c) => {
        const done = await events.messages.stop(c.req.valid("query").token);
        if (!done) throw badLink();
        c.set("auditSkip", true);
        return c.json({ ok: true as const }, 200);
      },
    );
}
