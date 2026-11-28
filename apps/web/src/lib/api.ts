import { z } from "zod";
import { ApiError } from "./auth-client";
import { stepUpFetch } from "./step-up";

async function request<T extends z.ZodType>(
  path: string,
  schema: T,
  init: RequestInit,
): Promise<z.infer<T>> {
  const response = await stepUpFetch(path, {
    ...init,
    credentials: "include",
    headers: { Accept: "application/json", ...init.headers },
  });
  const data: unknown = response.status === 204 ? null : await response.json();
  if (!response.ok) {
    const error = data as { error?: { message?: string; code?: string } };
    throw new ApiError(
      error.error?.message ?? "The request could not be completed",
      response.status,
      error.error?.code,
    );
  }
  return schema.parse(data);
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
  method: "POST" | "PATCH" | "PUT" = "POST",
): Promise<z.infer<T>> {
  return request(path, schema, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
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
