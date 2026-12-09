/*
 * A shared email (PRD 146, part C): an email as it would arrive, for
 * anyone with the link, signed out, until it expires or is revoked. It's
 * drawn by the server as it is when opened, in a shut frame: no scripts,
 * and its links go nowhere. Never indexed, never tracked.
 */
import { emailPreviewOpenedSchema, previewExpiryCopy } from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { PageLoading } from "../../components/query-state";
import { api } from "../../lib/api";
import { PreviewFailed } from "../site/preview";

export const sharedEmailOptions = (token: string) => ({
  queryKey: ["shared-email", token],
  queryFn: ({ signal }: { signal: AbortSignal }) =>
    api(
      `/api/preview/email/${encodeURIComponent(token)}`,
      emailPreviewOpenedSchema,
      signal,
    ),
  retry: false,
  staleTime: 60_000,
});

// The return type is written out: inferring it reads the router's types,
// which include this page.
export default function SharedEmail({ token }: { token: string }): ReactNode {
  const shared = useQuery(sharedEmailOptions(token));
  if (shared.isPending) return <PageLoading />;
  if (shared.isError)
    return (
      <PreviewFailed error={shared.error} retry={() => void shared.refetch()} />
    );
  const email = shared.data;
  return (
    <main
      id="main-content"
      className="grid h-dvh grid-rows-[auto_1fr] bg-panel text-[13px]"
    >
      <header className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-(--fr-card-border) bg-background px-4 py-2.5">
        <div className="grid min-w-0 flex-1 gap-0.5">
          <h1 className="m-0 truncate font-[600] text-[14px] text-foreground">
            {email.subject || email.name}
          </h1>
          <p className="m-0 truncate text-(--fr-text-muted)">
            {email.preheader || `A preview of “${email.name}”`}
          </p>
        </div>
        <span className="whitespace-nowrap text-(--fr-text-muted)">
          {previewExpiryCopy(email.expiresAt)}
        </span>
      </header>
      <iframe
        title={`The email: ${email.subject || email.name}`}
        srcDoc={email.html}
        sandbox=""
        className="h-full w-full border-0 bg-white"
      />
    </main>
  );
}
