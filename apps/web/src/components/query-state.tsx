import { Button, cn } from "@repo/ui";
export function QueryError({
  error,
  retry,
}: {
  error: Error;
  retry: () => void;
}) {
  return (
    <div className="feedback error" role="alert">
      <p>{error.message}</p>
      <Button variant="secondary" onClick={retry}>
        Try again
      </Button>
    </div>
  );
}
/**
 * A thin animated bar in place of "Loading…" text. It fades in after a short
 * delay, so quick loads show nothing at all.
 */
export function Loading({ page = false }: { page?: boolean }) {
  return (
    <div
      role="status"
      aria-label="Loading"
      className={cn("loading-bar", page && "loading-bar-page")}
    />
  );
}

/** For a whole screen: the bar pinned across the top of the window. */
export function PageLoading() {
  return <Loading page />;
}
