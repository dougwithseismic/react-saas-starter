/*
 * Admin → Glossary → Import (PRD 96, part B): terms from a CSV, or from a
 * Framer or Webflow CMS export.
 *
 * The file is read in the browser (refused over the limit before it's
 * sent) and sent whole. Preview says what importing would do, row by row,
 * and writes nothing; "Import N terms" applies it. Running the same file
 * again changes nothing. New terms arrive as drafts unless "Publish new
 * terms" is ticked; terms already here keep their address and status.
 */
import {
  type GlossaryImportAction,
  type GlossaryImportCounts,
  type GlossaryImportInput,
  type GlossaryImportResult,
  type GlossaryImportResultRow,
  type GlossaryImportSource,
  glossaryImportLimits,
  glossaryImportSourceNames,
  glossaryImportSources,
  glossaryImportTooLarge,
  glossaryTermPath,
} from "@repo/contracts";
import {
  Alert,
  Badge,
  Button,
  CheckboxField,
  createDataTableColumnHelper,
  DataTable,
  Field,
  RadioCards,
  SettingsCard,
  toast,
} from "@repo/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { ArrowLeft, FileUp } from "lucide-react";
import { useEffect, useId, useMemo, useState } from "react";
import { plural } from "../../answers/format";
import { useReadOnly } from "../../store/admin/shared";
import { glossaryAdminKey, glossaryImports } from "./queries";

const actionWords: Record<GlossaryImportAction, string> = {
  create: "Add",
  update: "Update",
  unchanged: "Unchanged",
  skip: "Skip",
};
const actionTone: Record<
  GlossaryImportAction,
  "success" | "neutral" | "warning" | "tint"
> = {
  create: "success",
  update: "tint",
  unchanged: "neutral",
  skip: "warning",
};

/** "3 to add · 1 skipped", or what was done: only what's there. */
export function importSummary(counts: GlossaryImportCounts, applied: boolean) {
  const parts = [
    counts.create &&
      (applied ? `${counts.create} added` : `${counts.create} to add`),
    counts.update &&
      (applied ? `${counts.update} updated` : `${counts.update} to update`),
    counts.unchanged && `${counts.unchanged} unchanged`,
    counts.skip && `${counts.skip} skipped`,
    counts.published &&
      (applied
        ? `${counts.published} published`
        : `${counts.published} go live`),
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : "Nothing to import";
}

/** A row's note: why it's skipped, what changes, or where it goes. */
function detailOf(row: GlossaryImportResultRow) {
  if (row.reason) return row.reason;
  if (row.changes?.length) return `Changes the ${row.changes.join(", ")}`;
  if (row.action === "create") return glossaryTermPath(row.slug);
  return "";
}

const importRowCol = createDataTableColumnHelper<GlossaryImportResultRow>();

function Rows({
  rows,
  label,
}: {
  rows: GlossaryImportResultRow[];
  label: string;
}) {
  const columns = useMemo(
    () => [
      importRowCol.accessor("line", {
        header: "Line",
        cell: (info) => (
          <span className="text-muted-foreground tabular-nums">
            {info.getValue()}
          </span>
        ),
      }),
      importRowCol.accessor("name", {
        header: "Term",
        cell: ({ row }) => {
          const item = row.original;
          const detail = detailOf(item);
          return (
            <div className="min-w-0 max-w-64">
              <span
                className="block truncate font-[550] text-foreground"
                title={item.name || undefined}
              >
                {item.name || "(no name)"}
              </span>
              {detail && (
                <span className="block truncate text-[11px] text-muted-foreground sm:hidden">
                  {detail}
                </span>
              )}
            </div>
          );
        },
      }),
      importRowCol.accessor("action", {
        header: "What happens",
        cell: (info) => (
          <Badge variant={actionTone[info.getValue()]}>
            {actionWords[info.getValue()]}
          </Badge>
        ),
      }),
      importRowCol.accessor((row) => detailOf(row), {
        id: "detail",
        header: "Detail",
        cell: (info) => {
          const detail = info.getValue();
          return (
            <span
              className="block max-w-80 truncate text-muted-foreground"
              title={detail}
            >
              {detail || "—"}
            </span>
          );
        },
      }),
    ],
    [],
  );

  if (!rows.length) return null;
  return (
    <DataTable
      data={rows}
      columns={columns}
      getRowId={(row) => String(row.line)}
      ariaLabel={label}
      pageSize={10}
      hideFooterWhenSinglePage
      dense
    />
  );
}

function More({ count }: { count: number }) {
  return count > 0 ? (
    <p className="text-muted-foreground text-[11px]">
      And {plural(count, "more row", "more rows")}, counted above.
    </p>
  ) : null;
}

const exportHints: Record<GlossaryImportSource, string> = {
  csv: "A sheet with a Name column, and any of Slug, Aliases, Short definition, Body, Topics and Status. The glossary's own Export CSV is one.",
  framer:
    "In Framer, open the glossary's CMS collection and export it as CSV from its menu. Title becomes the term's name; Slug, the fields and rich text come over.",
  webflow:
    "In Webflow, open the glossary's CMS collection and choose Export. Archived items are left out, and drafts arrive as drafts.",
};

export default function AdminGlossaryImportPage() {
  const search = useSearch({ from: "/admin/glossary/import" });
  const navigate = useNavigate({ from: "/admin/glossary/import" });
  const queryClient = useQueryClient();
  const readOnly = useReadOnly();
  const source = search.source ?? "csv";
  const fileId = useId();
  const [text, setText] = useState("");
  const [fileName, setFileName] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [publish, setPublish] = useState(false);
  const [preview, setPreview] = useState<GlossaryImportResult | null>(null);
  const [result, setResult] = useState<GlossaryImportResult | null>(null);

  // Another source, file or choice starts the preview again.
  // biome-ignore lint/correctness/useExhaustiveDependencies: these reset it
  useEffect(() => {
    setPreview(null);
  }, [source, text, publish]);

  const input = (): GlossaryImportInput => ({
    source,
    text,
    publish,
    ...(fileName ? { fileName } : {}),
  });
  const previewing = useMutation({
    mutationFn: () => glossaryImports.preview(input()),
    onSuccess: (found) => {
      setPreview(found);
      setResult(null);
    },
  });
  const applying = useMutation({
    mutationFn: () => glossaryImports.apply(input()),
    onSuccess: (done) => {
      setResult(done);
      setPreview(null);
      void queryClient.invalidateQueries({ queryKey: glossaryAdminKey });
      toast.success("Imported");
    },
    onError: (error) => toast.error(error.message),
  });

  async function readFile(file: File | undefined) {
    if (!file) return;
    if (file.size > glossaryImportLimits.bytes) {
      setFileError(glossaryImportTooLarge);
      setFileName(null);
      setText("");
      return;
    }
    setFileError(null);
    setResult(null);
    setFileName(file.name);
    setText(await file.text());
  }

  const toImport = preview ? preview.counts.create + preview.counts.update : 0;
  const toLook = result?.rows.filter(
    (row) => row.action === "skip" || row.reason,
  );
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex h-12.75 shrink-0 items-center gap-2 border-border border-b px-2.5">
        <Button asChild variant="ghost" size="icon" aria-label="All terms">
          <Link to="/admin/glossary">
            <ArrowLeft />
          </Link>
        </Button>
        <h1 className="truncate font-[550] text-[12px] text-foreground">
          Import terms
        </h1>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto grid w-full min-w-0 max-w-215 gap-6 px-5 pt-6 pb-10">
          {readOnly && (
            <Alert tone="info" title="Importing is for the site's admins">
              The demo can look around, but importing writes terms, so it's off
              here.
            </Alert>
          )}
          <SettingsCard title="From">
            <RadioCards
              aria-label="Where the terms come from"
              value={source}
              onValueChange={(value) =>
                void navigate({
                  search: (prev) => ({
                    ...prev,
                    source: value as GlossaryImportSource,
                  }),
                  replace: true,
                })
              }
              options={glossaryImportSources.map((value) => ({
                value,
                label: glossaryImportSourceNames[value],
              }))}
            />
          </SettingsCard>

          <SettingsCard title="The file" description={exportHints[source]}>
            <Field
              label="CSV file"
              htmlFor={fileId}
              error={fileError}
              hint={
                fileName
                  ? `Read ${fileName}.`
                  : `Up to ${glossaryImportLimits.bytes / 1024 / 1024} MB and ${glossaryImportLimits.rows.toLocaleString("en-GB")} terms.`
              }
            >
              <label
                htmlFor={fileId}
                className="flex min-w-0 cursor-pointer items-center gap-2 rounded-lg border border-(--fr-card-border) border-dashed px-3 py-2.5 text-muted-foreground hover:border-(--fr-text-muted)"
              >
                <FileUp className="size-4 shrink-0" aria-hidden="true" />
                <span className="truncate">
                  {fileName ?? "Choose a CSV file"}
                </span>
                <input
                  id={fileId}
                  type="file"
                  accept=".csv,.tsv,.txt,text/csv,text/plain"
                  className="sr-only"
                  onChange={(event) =>
                    void readFile(event.currentTarget.files?.[0])
                  }
                />
              </label>
            </Field>
            <CheckboxField
              checked={publish}
              onCheckedChange={(on) => setPublish(on === true)}
              label="Publish new terms"
              description="Off: every new term arrives as a draft. On: new terms with a short definition go live, and drafts in the file stay drafts. Terms already here keep their status."
            />
            <div className="flex flex-wrap gap-2">
              <Button
                variant={preview ? "secondary" : "primary"}
                disabled={!text.trim() || readOnly}
                loading={previewing.isPending}
                onClick={() => previewing.mutate()}
              >
                Preview
              </Button>
            </div>
          </SettingsCard>

          {previewing.error && !preview && (
            <Alert tone="warning" title="That file can't be imported">
              {previewing.error.message}
            </Alert>
          )}

          {preview && (
            <SettingsCard
              title="What importing would do"
              description={`${plural(preview.total, "row", "rows")} read${fileName ? ` from ${fileName}` : ""}. Nothing has been written yet.`}
            >
              <p
                className="font-[550] text-foreground"
                data-testid="import-summary"
              >
                {importSummary(preview.counts, false)}
              </p>
              <Rows rows={preview.rows} label="Preview" />
              <More count={preview.moreRows} />
              <div className="flex flex-wrap gap-2">
                <Button
                  disabled={toImport === 0 || readOnly}
                  loading={applying.isPending}
                  onClick={() => applying.mutate()}
                >
                  {toImport === 0
                    ? "Nothing to import"
                    : `Import ${plural(toImport, "term", "terms")}`}
                </Button>
              </div>
            </SettingsCard>
          )}

          {result && (
            <SettingsCard title="Imported">
              <div aria-live="polite" className="grid gap-2">
                <p
                  className="font-[550] text-foreground"
                  data-testid="import-result"
                >
                  {importSummary(result.counts, true)}
                </p>
                <p>
                  <Link
                    to="/admin/glossary"
                    className="font-[550] text-tint underline-offset-2 hover:underline"
                  >
                    Back to the glossary
                  </Link>
                  {result.counts.create > result.counts.published &&
                    " (new drafts are there to finish and publish)"}
                </p>
              </div>
              {toLook && toLook.length > 0 && (
                <>
                  <h3 className="font-[550] text-foreground">
                    Rows to look at
                  </h3>
                  <Rows rows={toLook} label="Rows to look at" />
                </>
              )}
            </SettingsCard>
          )}
        </div>
      </div>
    </div>
  );
}
