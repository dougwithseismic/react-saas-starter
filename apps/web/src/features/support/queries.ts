/*
 * The support bubble's remote data (PRD 140): `GET /api/support/me` is the
 * whole state (the site's switches, who they are to support, and their
 * latest conversation), and sending or leaving an email answers with it
 * again, so the cache is simply replaced. Keyed by who's signed in: signing
 * in moves a visitor's conversation to their account on the server, and
 * the new key asks again.
 */
import {
  type SupportContactInput,
  type SupportMe,
  type SupportSend,
  supportMeSchema,
} from "@repo/contracts";
import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";
import { api, post } from "../../lib/api";

export const supportKey = ["support"] as const;
export const supportMeKey = (userId: string | null) =>
  [...supportKey, "me", userId ?? "visitor"] as const;

export const supportMeOptions = (userId: string | null) =>
  queryOptions({
    queryKey: supportMeKey(userId),
    queryFn: ({ signal }) => api("/api/support/me", supportMeSchema, signal),
    // Live events and the polling fallback keep it current.
    staleTime: 30_000,
  });

export const sendSupportMessage = (input: SupportSend): Promise<SupportMe> =>
  post("/api/support/messages", supportMeSchema, input);

/** Marks their latest conversation read (no body; 204). */
export const readSupport = () => post("/api/support/read", z.null());

export const saveSupportContact = (
  input: SupportContactInput,
): Promise<SupportMe> =>
  post("/api/support/contact", supportMeSchema, input, "PUT");
