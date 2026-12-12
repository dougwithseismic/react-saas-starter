/*
 * fireAppEvent (PRD 105): runs an event's hooks in your own tests, without
 * a server or the outbox. The payload is checked against the event's
 * schema; email and analytics are recorded instead of sent. It resolves
 * with what the hooks did and rejects with the first hook's error.
 *
 *   const { emails } = await fireAppEvent(app, "user.signed_up", payload);
 *   assert.equal(emails[0]?.to, "ada@example.com");
 *
 * callAppTool (part C1): calls one of your agent tools as a fake user,
 * with the checks an agent's call gets (audience, viewers, input). It
 * resolves with `{ ok: true, result }`, or `{ ok: false, code, message,
 * status }` for a refusal or a ToolError, and rejects with anything else
 * the tool throws, so the test shows the real error.
 *
 *   const result = await callAppTool(app, "app_recent_sign_ups", {}, {
 *     user: { role: "admin" },
 *     db,
 *   });
 */
import { randomUUID } from "node:crypto";
import {
  type AgentToolErrorCode,
  type AppEventName,
  type AppEventPayload,
  type CreateNotificationInput,
  type CreditLedgerEntry,
  type CreditLedgerKind,
  type EmailKind,
  entitlementsFor,
  insufficientCreditsCode,
  parseAppEventPayload,
} from "@repo/contracts";
import type { Database } from "@repo/db";
import { HTTPException } from "hono/http-exception";
import pino from "pino";
import type { Session } from "../../lib/context.js";
import { asAgentTool } from "../agent-tools/app-tools.js";
import { AgentToolFailure, admit } from "../agent-tools/registry.js";
import {
  type CreditMutationResult,
  type CreditsClient,
  createCredits,
} from "../credits/service.js";
import type {
  App,
  HookContext,
  HookEmailData,
  ToolContext,
  ToolUser,
} from "./define.js";
import { attemptTask, type Outcome } from "./run.js";

export type FiredEvent = {
  results: ({ hook: string } & Outcome)[];
  emails: {
    template: EmailKind;
    to: string;
    data: HookEmailData;
  }[];
  tracked: {
    event: string;
    properties: Record<string, unknown>;
    userId: string | null;
  }[];
  notifications: CreateNotificationInput[];
};

/** In-memory credit wallet fallback for unit tests that omit `{ db }`. */
function createInMemoryCredits(): CreditsClient {
  const balances = new Map<string, number>();
  const idempotent = new Map<string, CreditMutationResult>();

  const makeEntry = (
    organizationId: string,
    kind: CreditLedgerKind,
    delta: number,
    balanceAfter: number,
    reason: string,
    idempotencyKey?: string,
    actorUserId?: string | null,
    metadata?: Record<string, unknown>,
  ): CreditLedgerEntry => ({
    id: `crd_${randomUUID().replaceAll("-", "")}`,
    organizationId,
    kind,
    delta,
    balanceAfter,
    reason,
    idempotencyKey: idempotencyKey ?? null,
    actorUserId: actorUserId ?? null,
    metadata: metadata ?? null,
    createdAt: new Date().toISOString(),
  });

  const apply = (
    kind: CreditLedgerKind,
    delta: number,
    input: {
      organizationId: string;
      reason: string;
      idempotencyKey?: string;
      actorUserId?: string | null;
      metadata?: Record<string, unknown>;
    },
  ): CreditMutationResult => {
    const key = input.idempotencyKey
      ? `${input.organizationId}:${input.idempotencyKey}`
      : null;
    if (key) {
      const seen = idempotent.get(key);
      if (seen) return { ...seen, deduplicated: true };
    }
    const current = balances.get(input.organizationId) ?? 0;
    const next = current + delta;
    if (next < 0) {
      throw new HTTPException(402, {
        message: `Insufficient credits: ${current} available, ${Math.abs(delta)} required`,
        cause: {
          code: insufficientCreditsCode,
          balance: current,
          required: Math.abs(delta),
        },
      });
    }
    balances.set(input.organizationId, next);
    const result: CreditMutationResult = {
      balance: next,
      entry: makeEntry(
        input.organizationId,
        kind,
        delta,
        next,
        input.reason,
        input.idempotencyKey,
        input.actorUserId,
        input.metadata,
      ),
      deduplicated: false,
    };
    if (key) idempotent.set(key, result);
    return result;
  };

  return {
    async balance(organizationId) {
      return balances.get(organizationId) ?? 0;
    },
    async spend(input) {
      return apply("debit", -input.amount, input);
    },
    async grant(input) {
      return apply(input.kind ?? "grant", input.amount, input);
    },
    async refund(input) {
      return apply("refund", input.amount, input);
    },
  };
}

export async function fireAppEvent<N extends AppEventName>(
  app: App,
  name: N,
  payload: AppEventPayload<N>,
  {
    db,
    entitlements = async () => entitlementsFor("free"),
    credits,
    attempt = 1,
    test = true,
  }: {
    /** Your test database, for hooks that read or write it. */
    db?: Database;
    entitlements?: HookContext["entitlements"];
    credits?: CreditsClient;
    attempt?: number;
    test?: boolean;
  } = {},
): Promise<FiredEvent> {
  const parsed = parseAppEventPayload(name, payload);
  if (!parsed.success)
    throw new Error(
      `That payload isn't a ${name}: ${parsed.error.issues
        .map((issue) => `${issue.path.join(".") || "payload"} ${issue.message}`)
        .join("; ")}`,
    );
  const fired: FiredEvent = {
    results: [],
    emails: [],
    tracked: [],
    notifications: [],
  };
  const creditsClient =
    credits ?? (db ? createCredits(db).client : createInMemoryCredits());
  const event = { id: `aev_${randomUUID()}`, name, occurredAt: new Date() };
  for (const hook of app.forEvent(name)) {
    const result = await attemptTask(
      (signal) =>
        hook.run(parsed.data, {
          db: db ?? (missingDb as unknown as Database),
          logger: pino({ enabled: false }),
          email: {
            async send(template, to, data = {}) {
              fired.emails.push({ template, to, data });
            },
          },
          track(tracked, properties = {}, userId = null) {
            fired.tracked.push({ event: tracked, properties, userId });
          },
          async notify(input) {
            fired.notifications.push(input);
            return { notification: null, emailed: false };
          },
          credits: creditsClient,
          entitlements,
          event: { ...event, attempt, test, replay: false },
          signal,
        }),
      hook.timeoutMs,
    );
    const { outcome, durationMs, error, stack, thrown } = result;
    fired.results.push({ hook: hook.name, outcome, durationMs, error, stack });
    if (outcome !== "succeeded") throw thrown;
  }
  return fired;
}

/** A hook that reads the database needs `db` passed in. */
const missingDb = new Proxy(
  {},
  {
    get() {
      throw new Error(
        "Pass { db } to fireAppEvent or callAppTool for code that uses ctx.db",
      );
    },
  },
);

export type ToolCall =
  | { ok: true; result: unknown }
  | {
      ok: false;
      code: AgentToolErrorCode;
      message: string;
      status: number;
    };

/**
 * callAppTool (PRD 105, part C1): calls one of your agent tools in your own
 * tests, as `user`, without a server. It makes the checks a real call
 * makes (the audience, viewers kept to reads, the input against its
 * schema), runs the tool within its time limit, and resolves with what an
 * agent would get: the result, or a refusal's code and message. Anything
 * else the tool throws rejects with the real error, so your test shows it
 * (an agent gets INTERNAL_ERROR with no message). It doesn't check whether
 * an admin has turned the tool on in Admin → Agents, or the rate limits.
 *
 *   const call = await callAppTool(app, "app_sign_ups_this_week", {}, {
 *     user: { role: "admin" },
 *     db,
 *   });
 *   assert.equal(call.ok, true);
 *
 * `user` is merged over a member (role "user"); null calls it signed out.
 */
export async function callAppTool(
  app: App,
  name: string,
  input: unknown = {},
  {
    user = {},
    organizationId = null,
    db,
    entitlements = async () => entitlementsFor("free"),
    credits,
  }: {
    user?: Partial<ToolUser> | null;
    /**
     * The caller's active organisation. With `db` it counts as in
     * production, only while the user is a member there (else their first
     * membership, else none); without `db`, ctx.organizationId is this.
     */
    organizationId?: string | null;
    /** Your test database, for tools that read or write it. */
    db?: Database;
    entitlements?: ToolContext["entitlements"];
    credits?: CreditsClient;
  } = {},
): Promise<ToolCall> {
  const registered = app.tool(name);
  if (!registered)
    throw new Error(
      `No tool is called "${name}" in this app: list it under \`tools\` in defineApp`,
    );
  const creditsClient =
    credits ?? (db ? createCredits(db).client : createInMemoryCredits());
  const tool = asAgentTool(registered, {
    db: db ?? (missingDb as unknown as Database),
    entitlements,
    credits: creditsClient,
    organization: db ? undefined : async () => organizationId,
  });
  const session = user === null ? null : testSession(user, organizationId);
  const admitted = admit(tool, session, input);
  if (!admitted.ok) return admitted;
  try {
    const result = await tool.handler(admitted.input, {
      session: session as Session,
      headers: new Headers(),
      auditAlso() {},
    });
    return { ok: true, result: result ?? null };
  } catch (error) {
    // What the tool threw itself (the agent gets INTERNAL_ERROR), as it is.
    if (
      error instanceof AgentToolFailure &&
      error.code === "INTERNAL_ERROR" &&
      error.cause !== undefined
    )
      throw error.cause;
    if (error instanceof AgentToolFailure)
      return {
        ok: false,
        code: error.code,
        message: error.message,
        status: error.status,
      };
    throw error;
  }
}

/** A signed-in session for `user`, filled in as a member. */
function testSession(
  user: Partial<ToolUser>,
  organizationId: string | null,
): Session {
  const at = new Date();
  const id = user.id ?? "user_test";
  return {
    user: {
      id,
      name: "Test user",
      email: "test@example.com",
      emailVerified: true,
      image: null,
      role: "user",
      banned: false,
      banReason: null,
      banExpires: null,
      createdAt: at,
      updatedAt: at,
      ...user,
    },
    session: {
      id: "session_test",
      token: "session_test",
      userId: id,
      activeOrganizationId: organizationId,
      expiresAt: new Date(at.getTime() + 60 * 60_000),
      ipAddress: null,
      userAgent: null,
      createdAt: at,
      updatedAt: at,
    },
  } as unknown as Session;
}
