/**
 * Whether Postgres refused a duplicate (unique_violation, 23505), on the
 * error itself or on the `cause` a query wrapper puts it under.
 */
export function isUniqueViolation(error: unknown) {
  const cause =
    typeof error === "object" && error && "cause" in error
      ? error.cause
      : error;
  return (
    typeof cause === "object" &&
    cause !== null &&
    "code" in cause &&
    cause.code === "23505"
  );
}
