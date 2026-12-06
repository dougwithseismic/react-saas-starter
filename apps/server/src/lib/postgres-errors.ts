/** Postgres's error code, on the error or the `cause` a wrapper puts it under. */
function codeOf(error: unknown) {
  const cause =
    typeof error === "object" && error && "cause" in error
      ? error.cause
      : error;
  return typeof cause === "object" && cause !== null && "code" in cause
    ? cause.code
    : undefined;
}

/** Whether Postgres refused a duplicate (unique_violation, 23505). */
export function isUniqueViolation(error: unknown) {
  return codeOf(error) === "23505";
}

/** Whether a row pointed at one that's gone (foreign_key_violation, 23503). */
export function isForeignKeyViolation(error: unknown) {
  return codeOf(error) === "23503";
}

/**
 * Whether Postgres undid this transaction to break a deadlock (40P01): two
 * saves each held a row the other wanted. Nothing of this one was kept.
 */
export function isDeadlock(error: unknown) {
  return codeOf(error) === "40P01";
}
