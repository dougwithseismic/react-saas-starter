import assert from "node:assert/strict";
import test from "node:test";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import type { AppEnv } from "../../src/lib/context.js";
import type { Logger } from "../../src/lib/logger.js";
import { errorHandler } from "../../src/middleware/error-handler.js";

// What a request answers when its handler throws. A deadlock is the one
// database error with an answer of its own: Postgres undid the request to
// let another save through, so it says to try again (PRD 131: the other
// side of a Replace everywhere meeting a publish). Not a 409, which editors
// read as "changed elsewhere, reload".

function appThrowing(error: unknown) {
  const logged: string[] = [];
  const logger = {
    error: (_: unknown, message: string) => logged.push(`error: ${message}`),
    warn: (_: unknown, message: string) => logged.push(`warn: ${message}`),
  } as unknown as Logger;
  const app = new Hono<AppEnv>();
  app.onError(errorHandler(logger));
  app.get("/", () => {
    throw error;
  });
  return { app, logged };
}

test("a deadlock says to try again, not that the request failed", async () => {
  // As the driver wraps it: the code is on the cause.
  const wrapped = Object.assign(new Error("Failed query"), {
    cause: Object.assign(new Error("deadlock detected"), { code: "40P01" }),
  });
  for (const error of [
    wrapped,
    Object.assign(new Error("deadlock detected"), { code: "40P01" }),
  ]) {
    const { app, logged } = appThrowing(error);
    const response = await app.request("/");
    assert.equal(response.status, 503);
    assert.equal(response.headers.get("retry-after"), "1");
    const body = (await response.json()) as {
      error: { code: string; message: string };
    };
    assert.equal(body.error.code, "TRY_AGAIN");
    assert.match(body.error.message, /nothing was changed/);
    assert.deepEqual(logged, ["warn: deadlock: the request was undone"]);
  }
});

test("any other error is still a failure, and a service's own answer is kept", async () => {
  const failed = appThrowing(
    Object.assign(new Error("Failed query"), { cause: { code: "23505" } }),
  );
  const response = await failed.app.request("/");
  assert.equal(response.status, 500);
  assert.deepEqual(failed.logged, ["error: request failed"]);
  const refused = appThrowing(
    new HTTPException(409, { message: "Taken", cause: { code: "CONFLICT" } }),
  );
  const answer = await refused.app.request("/");
  assert.equal(answer.status, 409);
  assert.equal(
    ((await answer.json()) as { error: { message: string } }).error.message,
    "Taken",
  );
});
