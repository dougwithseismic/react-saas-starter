/*
 * Admin → Support → Settings → Import (PRD 143, part B2): past
 * conversations from another help desk, as a CSV with a row per message.
 *
 * The file is read in the browser (refused over the limit before it's
 * sent) and checked at once: the dry run says what importing would add,
 * what's already here, what comes in resolved (one open conversation per
 * customer) and why any row can't be used, and writes nothing. **Import**
 * sends the same file for real. The same file again adds nothing twice.
 * The shape is in packages/contracts/src/support-import.ts and the public
 * docs; the read-only demo sees it, disabled.
 */
import {
  type SupportImportInput,
  type SupportImportResult,
  supportImportLimits,
  supportImportReasonWords,
  supportImportResultSchema,
  supportImportTooLarge,
} from "@repo/contracts";
import {
  Alert,
  Button,
  createDataTableColumnHelper,
  DataTable,
  Field,
  SettingsCard,
  toast,
} from "@repo/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { FileUp } from "lucide-react";
import { useId, useState } from "react";
import { post, problemOf } from "../../../lib/api";
import { plural } from "../../answers/format";
import { inboxKey } from "./queries";
import { reportsKey } from "./reports-queries";

/** The sample file, and where the docs explain the shape. */
export const supportImportSample = "/samples/support-import.csv";
export const supportImportDocs = "/docs/support-chat#import-past-conversations";

export const importSupportConversations = (input: SupportImportInput) =>
  post("/api/admin/support/import", supportImportResultSchema, input);

/**
 * A check's or an import's result in sentences: what's added, who it's
 * for, what's skipped, what comes in resolved and what's left out. Only
 * what's there.
 */
export function importLines(result: SupportImportResult): string[] {
  const check = result.dryRun;
  const lines: string[] = [];
  const conversations = plural(
    result.conversations,
    "conversation",
    "conversations",
  );
  const messages = plural(result.messages, "message", "messages");
  if (result.conversations === 0)
    lines.push(check ? "Nothing new to add" : "Nothing new was added");
  else
    lines.push(
      check
        ? `${conversations} to add, with ${messages}`
        : `Added ${conversations}, with ${messages}`,
    );
  const { created, matched } = result.contacts;
  if (created + matched > 0)
    lines.push(
      [
        matched > 0 &&
          `${plural(matched, "customer", "customers")} found by email`,
        created > 0 &&
          (matched > 0
            ? `${created} new`
            : plural(created, "new customer", "new customers")),
      ]
        .filter(Boolean)
        .join(", "),
    );
  if (result.alreadyImported > 0)
    lines.push(`${result.alreadyImported} already imported, skipped`);
  if (result.resolvedOneOpen > 0)
    lines.push(
      `${result.resolvedOneOpen} ${check ? "come" : "came"} in resolved: the customer already has an open conversation`,
    );
  if (result.leftOut > 0)
    lines.push(
      `${plural(result.leftOut, "conversation", "conversations")} left out for ${check ? "the rows below" : "rows that can't be used"}`,
    );
  return lines;
}

const badRowCol =
  createDataTableColumnHelper<SupportImportResult["bad"][number]>();
const badRowColumns = [
  badRowCol.accessor("line", {
    header: "Line",
    cell: (info) => (
      <span className="text-muted-foreground tabular-nums">
        {info.getValue()}
      </span>
    ),
  }),
  badRowCol.accessor("reason", {
    header: "Why",
    cell: (info) => (
      <span className="whitespace-normal">
        {supportImportReasonWords[info.getValue()]}
      </span>
    ),
  }),
];

function BadRows({ result }: { result: SupportImportResult }) {
  if (result.badRows === 0) return null;
  const more = result.badRows - result.bad.length;
  return (
    <div className="grid gap-1.5">
      <h3 className="font-[550] text-foreground">
        {plural(result.badRows, "row", "rows")} can't be used
      </h3>
      <DataTable
        data={result.bad}
        columns={badRowColumns}
        getRowId={(row) => String(row.line)}
        dense
        pageSize={10}
        hideFooterWhenSinglePage
        ariaLabel="Rows that can't be used"
      />
      {more > 0 && (
        <p className="text-[11px] text-muted-foreground">
          And {plural(more, "more row", "more rows")}, counted above.
        </p>
      )}
    </div>
  );
}

function Lines({
  result,
  testId,
}: {
  result: SupportImportResult;
  testId: string;
}) {
  return (
    <ul className="grid gap-0.5" data-testid={testId}>
      {importLines(result).map((line, at) => (
        <li
          key={line}
          className={at === 0 ? "font-[550] text-foreground" : undefined}
        >
          {line}
        </li>
      ))}
    </ul>
  );
}

export function SupportImport({ readOnly }: { readOnly: boolean }) {
  const client = useQueryClient();
  const fileId = useId();
  const [fileName, setFileName] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);

  // The check holds the file's text (its variables) until it's imported.
  const checking = useMutation({
    mutationFn: (csv: string) =>
      importSupportConversations({ csv, dryRun: true }),
  });
  const importing = useMutation({
    mutationFn: (csv: string) =>
      importSupportConversations({ csv, dryRun: false }),
    onSuccess: (result) => {
      // The import's result replaces the check, and the text goes.
      checking.reset();
      toast.success(
        result.conversations
          ? `Imported ${plural(result.conversations, "conversation", "conversations")}`
          : "Nothing new to import",
      );
      // The inbox and Reports change; settings, the team and replies don't.
      void client.invalidateQueries({ queryKey: inboxKey });
      void client.invalidateQueries({ queryKey: reportsKey });
    },
    onError: (failure) => toast.error(problemOf(failure)),
  });

  async function readFile(file: File | undefined) {
    if (!file) return;
    checking.reset();
    importing.reset();
    if (file.size > supportImportLimits.bytes) {
      setFileError(supportImportTooLarge);
      setFileName(null);
      return;
    }
    setFileError(null);
    setFileName(file.name);
    checking.mutate(await file.text());
  }

  const check = checking.data;
  const done = importing.data;
  const busy = checking.isPending || importing.isPending;
  return (
    <SettingsCard
      title="Import"
      description={
        <>
          Bring past conversations over from another help desk: a CSV with a row
          per message. It's checked first, and nothing is added until you press
          Import.{" "}
          <a
            href={supportImportSample}
            download
            className="font-[550] text-tint underline-offset-2 hover:underline"
          >
            Download the sample file
          </a>{" "}
          or{" "}
          <a
            href={supportImportDocs}
            className="font-[550] text-tint underline-offset-2 hover:underline"
          >
            read the file's shape
          </a>
          .
        </>
      }
    >
      <Field
        label="CSV file"
        htmlFor={fileId}
        error={fileError}
        hint={
          readOnly
            ? "The demo can look around, but importing adds conversations, so it's off here."
            : fileName
              ? `Read ${fileName}.`
              : `Up to ${supportImportLimits.bytes / 1024 / 1024} MB and ${supportImportLimits.rows.toLocaleString("en-GB")} rows.`
        }
      >
        <label
          htmlFor={fileId}
          aria-disabled={readOnly || busy || undefined}
          className="flex min-w-0 cursor-pointer items-center gap-2 rounded-lg border border-(--fr-card-border) border-dashed px-3 py-2.5 text-muted-foreground hover:border-(--fr-text-muted) aria-disabled:cursor-not-allowed aria-disabled:opacity-60"
        >
          <FileUp className="size-4 shrink-0" aria-hidden="true" />
          <span className="truncate">{fileName ?? "Choose a CSV file"}</span>
          <input
            id={fileId}
            type="file"
            accept=".csv,text/csv"
            className="sr-only"
            disabled={readOnly || busy}
            onChange={(event) => {
              const input = event.currentTarget;
              void readFile(input.files?.[0]).finally(() => {
                // The same file again is checked again.
                input.value = "";
              });
            }}
          />
        </label>
      </Field>

      {checking.isPending && (
        <p className="text-muted-foreground" aria-live="polite">
          Checking {fileName}…
        </p>
      )}
      {checking.isError && (
        <Alert tone="warning" title="That file can't be imported">
          {problemOf(checking.error)}
        </Alert>
      )}

      {check && (
        <div className="grid gap-2.5" aria-live="polite">
          <h3 className="font-[550] text-[13px] text-foreground">
            What importing would add
          </h3>
          <p className="text-muted-foreground">
            {plural(check.rows, "row", "rows")} read
            {fileName ? ` from ${fileName}` : ""}. Nothing has been added yet.
          </p>
          <Lines result={check} testId="support-import-check" />
          <BadRows result={check} />
          <div>
            <Button
              disabled={check.conversations === 0 || readOnly}
              loading={importing.isPending}
              onClick={() => importing.mutate(checking.variables ?? "")}
            >
              {check.conversations === 0
                ? "Nothing to import"
                : `Import ${plural(check.conversations, "conversation", "conversations")}`}
            </Button>
          </div>
        </div>
      )}

      {done && (
        <div className="grid gap-2.5" aria-live="polite">
          <h3 className="font-[550] text-[13px] text-foreground">Imported</h3>
          <Lines result={done} testId="support-import-done" />
          <BadRows result={done} />
          {done.conversations > 0 && (
            <p>
              <Link
                to="/admin/support"
                search={{ status: "all" }}
                className="font-[550] text-tint underline-offset-2 hover:underline"
              >
                See every conversation
              </Link>{" "}
              (imported ones are resolved unless the file said otherwise)
            </p>
          )}
        </div>
      )}
    </SettingsCard>
  );
}
