import type { ErrorHandler } from "hono";
import { HTTPException } from "hono/http-exception";
import type { AppEnv } from "../lib/context.js";
import type { Logger } from "../lib/logger.js";
import { isDeadlock } from "../lib/postgres-errors.js";

/** A code a service gave its error: `new HTTPException(409, { cause: { code: "CONFLICT" } })`. */
function codeOf(cause: unknown) {
  const code = (cause as { code?: unknown } | undefined)?.code;
  return typeof code === "string" && /^[A-Z_]+$/.test(code) ? code : null;
}

export function errorHandler(logger: Logger): ErrorHandler<AppEnv> {
  return (error, c) => {
    const requestId = c.get("requestId");
    if (error instanceof HTTPException) {
      const cause =
        typeof error.cause === "object" && error.cause !== null
          ? (error.cause as Record<string, unknown>)
          : null;
      const creditDetails =
        cause &&
        typeof cause.balance === "number" &&
        typeof cause.required === "number"
          ? { balance: cause.balance, required: cause.required }
          : {};
      return c.json(
        {
          error: {
            code:
              error.status === 401
                ? "UNAUTHORIZED"
                : (codeOf(error.cause) ?? "REQUEST_ERROR"),
            message: error.message,
            requestId,
            ...creditDetails,
          },
        },
        error.status,
      );
    }
    // Two saves each held a row the other wanted, and Postgres undid this
    // one. Nothing was changed, so it says to try again rather than that it
    // failed. Not a 409: editors read that as "changed elsewhere, reload",
    // and here the same save goes through a moment later.
    if (isDeadlock(error)) {
      logger.warn({ requestId }, "deadlock: the request was undone");
      c.header("Retry-After", "1");
      return c.json(
        {
          error: {
            code: "TRY_AGAIN",
            message:
              "Something else was being saved at the same moment, so nothing was changed. Try again.",
            requestId,
          },
        },
        503,
      );
    }
    logger.error({ requestId, errorName: error.name }, "request failed");
    return c.json(
      {
        error: {
          code: "INTERNAL_ERROR",
          message: "The request could not be completed",
          requestId,
        },
      },
      500,
    );
  };
}
