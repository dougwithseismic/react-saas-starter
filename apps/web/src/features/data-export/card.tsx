/*
 * Export your data (PRD 71): ask for a zip, watch it build, download it.
 * The same card is Account → Privacy's "Download my data" and an
 * organisation owner's export on its General tab.
 */
import {
  type DataExportState,
  dataExportBuilding,
  dataExportLimits,
  formatBytes,
} from "@repo/contracts";
import {
  Alert,
  Button,
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  Skeleton,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { Download, FileArchive, LoaderCircle } from "lucide-react";
import type { ReactNode } from "react";
import { QueryError } from "../../components/query-state";
import { relativeTime } from "../account/shared";
import { dataExportOptions, useRequestDataExport } from "./queries";

const until = (date: string) =>
  new Date(date).toLocaleString(undefined, {
    weekday: "short",
    hour: "numeric",
    minute: "2-digit",
  });

/** What the latest export is doing, in a sentence. */
export function dataExportStatus(state: DataExportState) {
  const current = state.export;
  if (!current) return null;
  // Asked for, and waiting for the worker to start it.
  if (current.status === "pending")
    return state.emails
      ? "Queued. We'll email you when your zip is ready, or it shows here in a minute."
      : "Queued. Your zip shows here in a minute.";
  if (dataExportBuilding(current))
    return state.emails
      ? "Building your zip. We'll email you when it's ready, or it shows here in a minute."
      : "Building your zip. It shows here in a minute.";
  if (current.status === "failed") return current.error;
  return `Ready ${relativeTime(current.readyAt ?? current.createdAt)}. Download it by ${until(current.expiresAt)}, when it's deleted.`;
}

export function DataExportCard({
  path,
  title,
  description,
  askLabel,
  disabled = false,
  refused = false,
  statusOf = dataExportStatus,
}: {
  path: string;
  title: string;
  description: ReactNode;
  askLabel: string;
  disabled?: boolean;
  /** The server refuses this account even the state: nothing is read. */
  refused?: boolean;
  /** What the latest export is doing, when it isn't the asker's own. */
  statusOf?: (state: DataExportState) => string | null;
}) {
  const state = useQuery({ ...dataExportOptions(path), enabled: !refused });
  const request = useRequestDataExport(path);
  const current = state.data?.export ?? null;
  const building = dataExportBuilding(current);
  const ready = current?.status === "ready" ? current : null;
  const remaining = state.data?.remaining ?? 0;
  const status = refused ? null : state.isPending ? (
    <Skeleton className="h-9" />
  ) : state.isError ? (
    <QueryError error={state.error} retry={() => state.refetch()} />
  ) : current ? (
    <Alert
      tone={
        current.status === "failed" ? "danger" : ready ? "success" : "neutral"
      }
      icon={building ? <LoaderCircle className="animate-spin" /> : undefined}
      aria-live="polite"
    >
      {statusOf(state.data)}
    </Alert>
  ) : null;
  return (
    <Card role="region" aria-label={title}>
      <CardHeader
        icon={<FileArchive />}
        title={title}
        description={description}
      />
      {(status || request.error) && (
        <CardContent className="pt-0">
          {status}
          {request.error && (
            <Alert tone="danger" role="alert">
              {request.error.message}
            </Alert>
          )}
        </CardContent>
      )}
      <CardFooter
        hint={
          state.data && remaining === 0
            ? `That's ${dataExportLimits.perDay} today. You can ask again tomorrow.`
            : `Up to ${dataExportLimits.perDay} a day. Each is kept for ${dataExportLimits.hours} hours, then deleted.`
        }
      >
        {ready?.downloadUrl && (
          <Button asChild>
            <a href={ready.downloadUrl} download={ready.fileName ?? undefined}>
              <Download />
              Download
              {ready.bytes !== null && ` (${formatBytes(ready.bytes)})`}
            </a>
          </Button>
        )}
        <Button
          variant={ready ? "secondary" : "primary"}
          onClick={() => request.mutate()}
          loading={request.isPending}
          disabled={disabled || !state.data || building || remaining === 0}
        >
          {current ? "Ask for a new one" : askLabel}
        </Button>
      </CardFooter>
    </Card>
  );
}
