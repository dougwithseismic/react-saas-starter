/*
 * Running an event, part C2 (PRD 147): an event's messages to its
 * attendees (designed on the email canvas, sent through the newsletter's
 * provider), who they'd reach, the "stop these" link, and the answers the
 * after-event email collects.
 */
import {
  type EventFeedbackInput,
  type EventMessageAudience,
  type EventMessageUpdate,
  eventFeedbackLinkSchema,
  eventFeedbackSummarySchema,
  eventMessageListSchema,
  eventMessageReachSchema,
  eventMessageSchema,
  eventMessageStopResultSchema,
  newsletterEmailHtmlSchema,
  testSendResultSchema,
} from "@repo/contracts";
import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";
import { api, post } from "../../../lib/api";
import { adminKey } from "../../admin/queries";

const eventApi = (eventId: string) =>
  `/api/admin/events/${encodeURIComponent(eventId)}`;
export const messagesApi = (eventId: string) => `${eventApi(eventId)}/messages`;
export const messageApi = (eventId: string, messageId: string) =>
  `${messagesApi(eventId)}/${encodeURIComponent(messageId)}`;

export const messagesKey = (eventId: string) =>
  [...adminKey, "event-messages", eventId] as const;

export const messageListOptions = (eventId: string) =>
  queryOptions({
    queryKey: [...messagesKey(eventId), "list"],
    queryFn: ({ signal }) =>
      api(messagesApi(eventId), eventMessageListSchema, signal),
  });

export const messageOptions = (eventId: string, messageId: string) =>
  queryOptions({
    queryKey: [...messagesKey(eventId), "one", messageId],
    queryFn: ({ signal }) =>
      api(messageApi(eventId, messageId), eventMessageSchema, signal),
  });

/** Who a message would go to now, counted on the server. */
export const reachOptions = (eventId: string, audience: EventMessageAudience) =>
  queryOptions({
    queryKey: [...messagesKey(eventId), "reach", audience],
    queryFn: () =>
      post(`${messagesApi(eventId)}/reach`, eventMessageReachSchema, audience),
  });

/** A new message to everyone, its design the event's name, when and where. */
export const createMessage = (eventId: string) =>
  post(messagesApi(eventId), eventMessageSchema);

export const saveMessage = (
  eventId: string,
  messageId: string,
  patch: EventMessageUpdate,
) => post(messageApi(eventId, messageId), eventMessageSchema, patch, "PUT");

export const deleteMessage = (eventId: string, messageId: string) =>
  post(
    messageApi(eventId, messageId),
    z.object({ ok: z.literal(true) }),
    {},
    "DELETE",
  );

export const sendMessage = (
  eventId: string,
  messageId: string,
  baseUpdatedAt: string,
) =>
  post(`${messageApi(eventId, messageId)}/send`, eventMessageSchema, {
    baseUpdatedAt,
  });

export const testMessage = (eventId: string, messageId: string) =>
  post(`${messageApi(eventId, messageId)}/test`, testSendResultSchema);

export const previewMessage = (
  eventId: string,
  draft: { subject: string; preheader: string; design: unknown },
) =>
  post(
    `${messagesApi(eventId)}/preview`,
    newsletterEmailHtmlSchema,
    draft,
  ).then((drawn) => drawn.html);

/** What attendees answered "How was it?". */
export const feedbackSummaryOptions = (eventId: string) =>
  queryOptions({
    queryKey: [...adminKey, "event-feedback", eventId],
    queryFn: ({ signal }) =>
      api(`${eventApi(eventId)}/feedback`, eventFeedbackSummarySchema, signal),
  });

/* Public: an attendee's links ------------------------------------------- */

const feedbackApi = (token: string) =>
  `/api/event-feedback/${encodeURIComponent(token)}`;

export const feedbackLinkOptions = (token: string) =>
  queryOptions({
    queryKey: ["event-feedback", token],
    queryFn: ({ signal }) =>
      api(feedbackApi(token), eventFeedbackLinkSchema, signal),
    retry: false,
  });

export const answerFeedback = (token: string, input: EventFeedbackInput) =>
  post(feedbackApi(token), eventFeedbackLinkSchema, input, "PUT");

export const stopEventMessages = (token: string) =>
  post("/api/event-messages/stop", eventMessageStopResultSchema, { token });
