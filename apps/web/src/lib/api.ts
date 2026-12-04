import { z } from "zod";
import { ApiError } from "./auth-client";
import { ssrContext } from "./ssr";
import { ResponseShapeError } from "./stale-build";
import { stepUpFetch } from "./step-up";

async function request<T extends z.ZodType>(
  path: string,
  schema: T,
  init: RequestInit,
): Promise<z.infer<T>> {
  const options: RequestInit = {
    ...init,
    credentials: "include",
    headers: { Accept: "application/json", ...init.headers },
  };
  // A server render answers `/api/...` in-process (see lib/ssr.ts).
  const server = ssrContext();
  const response = server
    ? await server.fetch(path, options)
    : await stepUpFetch(path, options);
  // A proxy's error page isn't JSON; its status still says what went wrong.
  const data: unknown =
    response.status === 204
      ? null
      : await response.json().catch((error: unknown) => {
          if (response.ok) throw error;
          return null;
        });
  if (!response.ok) {
    const error = data as {
      error?: { message?: string; code?: string };
    } | null;
    throw new ApiError(
      error?.error?.message ?? "The request could not be completed",
      response.status,
      error?.error?.code,
    );
  }
  const parsed = schema.safeParse(data);
  if (parsed.success) return parsed.data;
  // In a browser this is almost always a tab on the build before a deploy,
  // reading an answer from the new one; the error view reloads it. On the
  // server the build and the API are the same, so it's a real bug.
  if (server) throw parsed.error;
  throw new ResponseShapeError(path);
}
export function api<T extends z.ZodType>(
  path: string,
  schema: T,
  signal?: AbortSignal,
): Promise<z.infer<T>> {
  return request(path, schema, { signal });
}
export function post<T extends z.ZodType>(
  path: string,
  schema: T,
  body: unknown = {},
  // DELETE too, for one that says which to remove in its body.
  method: "POST" | "PATCH" | "PUT" | "DELETE" = "POST",
): Promise<z.infer<T>> {
  return request(path, schema, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}
// A file as the request's whole body (an organisation's logo).
export function upload<T extends z.ZodType>(
  path: string,
  schema: T,
  body: Blob,
  method: "POST" | "PUT" = "PUT",
): Promise<z.infer<T>> {
  return request(path, schema, {
    method,
    headers: { "Content-Type": "application/octet-stream" },
    body,
  });
}
// A form with files (a design task's images): the browser sets the boundary.
export function postForm<T extends z.ZodType>(
  path: string,
  schema: T,
  body: FormData,
): Promise<z.infer<T>> {
  return request(path, schema, { method: "POST", body });
}
// DELETE answers 204 with no body, or with what it changed when a schema
// is given (such as the list that's left).
export function remove(path: string): Promise<null>;
export function remove<T extends z.ZodType>(
  path: string,
  schema: T,
): Promise<z.infer<T>>;
export function remove(path: string, schema: z.ZodType = z.null()) {
  return request(path, schema, { method: "DELETE" });
}

/** A request's error as one sentence for the screen. */
export function problemOf(error: unknown) {
  return error instanceof Error && error.message
    ? error.message
    : "That didn't work. Check your connection and try again.";
}
