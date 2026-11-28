import { z } from "zod";
import { ApiError } from "./auth-client";

async function request<T extends z.ZodType>(
  path: string,
  schema: T,
  init: RequestInit,
): Promise<z.infer<T>> {
  const response = await fetch(path, {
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
// DELETE answers 204 with no body.
export async function remove(path: string): Promise<void> {
  await request(path, z.null(), { method: "DELETE" });
}
// A DELETE that answers with what's left, such as the remaining list.
export function removeReturning<T extends z.ZodType>(
  path: string,
  schema: T,
): Promise<z.infer<T>> {
  return request(path, schema, { method: "DELETE" });
}
