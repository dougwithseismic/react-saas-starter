import type { Hook } from "@hono/zod-openapi";
import { errorResponseSchema } from "@repo/contracts";
import type { MiddlewareHandler } from "hono";
import type { z } from "zod";

export const json = <T extends z.ZodType>(schema: T) => ({
  "application/json": { schema },
});
export const errorResponse = (description: string) => ({
  description,
  content: json(errorResponseSchema),
});
export const signedIn: Record<string, string[]>[] = [{ sessionCookie: [] }];

/**
 * For a route whose JSON body is optional and came later: a request that
 * says JSON but sends nothing reads as `{}`, as it did before the route
 * took a body. Run before the route's validator.
 */
export const emptyBodyAsJson: MiddlewareHandler = async (c, next) => {
  // Hono keeps each read of the body as a promise, which its JSON reads.
  const cache = c.req.bodyCache as { text?: Promise<string> };
  if ((await c.req.text()).trim() === "") cache.text = Promise.resolve("{}");
  await next();
};

// Answers a request that fails validation with the first problem found.
export function invalidRequest<
  E extends { Variables: { requestId: string } },
>(): Hook<unknown, E, string, unknown> {
  return (result, c) => {
    if (!result.success)
      return c.json(
        {
          error: {
            code: "INVALID_REQUEST",
            message: result.error.issues[0]?.message ?? "Check the request",
            requestId: c.get("requestId"),
          },
        },
        400,
      );
  };
}
