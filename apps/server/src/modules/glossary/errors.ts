import { HTTPException } from "hono/http-exception";

/** A newer save than the one the editor or agent read. */
export const conflict = (message: string) =>
  new HTTPException(409, { message, cause: { code: "CONFLICT" } });
/** Another term has the name or alias: the editor marks the field. */
export const nameTaken = (message: string) =>
  new HTTPException(409, { message, cause: { code: "NAME_TAKEN" } });

// Postgres codes: 23505 is a taken unique value, 23503 a missing reference.
export function pgError(error: unknown) {
  const cause = (error as { cause?: { code?: string; constraint?: string } })
    ?.cause;
  return cause ?? (error as { code?: string; constraint?: string });
}
