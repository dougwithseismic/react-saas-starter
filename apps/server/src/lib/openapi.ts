import type { Hook } from "@hono/zod-openapi";
import { errorResponseSchema } from "@repo/contracts";
import type { z } from "zod";

export const json = <T extends z.ZodType>(schema: T) => ({
  "application/json": { schema },
});
export const errorResponse = (description: string) => ({
  description,
  content: json(errorResponseSchema),
});
export const signedIn: Record<string, string[]>[] = [{ sessionCookie: [] }];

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
