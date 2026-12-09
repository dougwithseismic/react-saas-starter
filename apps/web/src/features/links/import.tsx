/*
 * Admin → Links → Import (PRD 148, part B2): links from a CSV, counted as
 * it's pasted or chosen with the parser the server uses, then made at once.
 * Rows that can't be links (and keys another link has, which only the
 * server knows) are listed with their line and why.
 */
import {
  type LinkImportResult,
  linkCsvHeader,
  linkImportLimits,
  linkImportResultSchema,
  linkImportTooLarge,
  parseLinkCsv,
  toCsv,
} from "@repo/contracts";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  Textarea,
  toast,
} from "@repo/ui";
import { useMutation } from "@tanstack/react-query";
import { Download, Upload } from "lucide-react";
import { useDeferredValue, useMemo, useRef, useState } from "react";
import { post } from "../../lib/api";
import { downloadText } from "../experiments/export";
import { count, plural } from "../experiments/queries";
import { refreshLinks } from "./queries";

/** Refused rows the dialog lists before "And N more". */
const listed = 100;

const example = [
  "Key,Destination,Title,Tags,UTM campaign",
  "spring-menu,/menu,Table cards,print,spring",
  ",https://example.com/launch,Launch post,social,launch",
].join("\n");

export function ImportLinksDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [csv, setCsv] = useState("");
  const [result, setResult] = useState<LinkImportResult | null>(null);
  const file = useRef<HTMLInputElement>(null);
  // Read as typing pauses, so a pasted thousand rows don't stall the box.
  const typed = useDeferredValue(csv);
  const parsed = useMemo(
    () => (typed.trim() ? parseLinkCsv(typed) : null),
    [typed],
  );
  const ready = parsed?.ok ? parsed.rows.length : 0;
  const tooMany = ready > linkImportLimits.rows;
  const close = () => {
    onOpenChange(false);
    setCsv("");
    setResult(null);
  };
  const run = useMutation({
    mutationFn: () =>
      post("/api/admin/links/import", linkImportResultSchema, { csv }),
    onSuccess: (done) => {
      void refreshLinks();
      if (done.refused.length === 0) {
        toast.success(`${plural(done.added, "link")} made`);
        close();
      } else setResult(done);
    },
    onError: (error) => toast.error(error.message),
  });
  const refused = result?.refused ?? (parsed?.ok ? parsed.refused : []);
  return (
    <Dialog open={open} onOpenChange={(next) => (next ? null : close())}>
      <DialogContent className="max-w-xl">
        <DialogTitle>Import links</DialogTitle>
        <DialogDescription>
          A CSV with a header row and a link on each line. Destination (or URL)
          is needed; Key, Title, Tags and the UTM tags are read too. A blank key
          gets a random one. Export has the same columns.
        </DialogDescription>
        {result ? (
          <p>
            {plural(result.added, "link")} made.{" "}
            {result.refused.length === 1
              ? "1 row wasn't"
              : `${count(result.refused.length)} rows weren't`}
            :
          </p>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => file.current?.click()}
              >
                <Upload className="size-3.5" />
                Choose a CSV file
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() =>
                  downloadText(
                    `${toCsv([linkCsvHeader])}\r\n`,
                    "links-template.csv",
                    "text/csv",
                  )
                }
              >
                <Download className="size-3.5" />
                Template
              </Button>
              <span className="text-(--fr-text-muted) text-xs">
                or paste the rows below. Up to {count(linkImportLimits.rows)} at
                a time.
              </span>
              <input
                ref={file}
                type="file"
                accept=".csv,text/csv,text/plain"
                className="hidden"
                onChange={(event) => {
                  const picked = event.target.files?.[0];
                  event.target.value = "";
                  if (!picked) return;
                  if (picked.size > linkImportLimits.csv) {
                    toast.error(linkImportTooLarge);
                    return;
                  }
                  void picked.text().then(setCsv);
                }}
              />
            </div>
            <Textarea
              aria-label="Links as CSV"
              rows={8}
              value={csv}
              spellCheck={false}
              placeholder={example}
              className="font-mono text-[12px] leading-relaxed"
              onChange={(event) => setCsv(event.target.value)}
            />
            {parsed && (
              <p
                className={
                  !parsed.ok || tooMany ? "text-destructive" : undefined
                }
                data-import-count
              >
                {!parsed.ok
                  ? parsed.message
                  : tooMany
                    ? `That's ${plural(ready, "link")}. Import up to ${count(linkImportLimits.rows)} at a time.`
                    : `${plural(ready, "link")} ready${parsed.refused.length ? `, ${plural(parsed.refused.length, "row")} can't be used:` : "."}`}
              </p>
            )}
          </>
        )}
        {refused.length > 0 && (
          <ul className="m-0 grid max-h-48 list-none gap-1 overflow-y-auto rounded-[10px] border border-(--fr-card-border) bg-(--fr-input) p-2.5 text-xs">
            {refused.slice(0, listed).map((row) => (
              <li key={`${row.line}-${row.text}`} className="grid gap-0.5">
                <span className="truncate font-mono">
                  Line {row.line}: {row.text}
                </span>
                <span className="text-(--fr-text-muted)">{row.reason}</span>
              </li>
            ))}
            {refused.length > listed && (
              <li className="text-(--fr-text-muted)">
                And {count(refused.length - listed)} more.
              </li>
            )}
          </ul>
        )}
        <DialogFooter>
          {result ? (
            <Button onClick={close}>Done</Button>
          ) : (
            <>
              <Button variant="ghost" onClick={close}>
                Cancel
              </Button>
              <Button
                disabled={ready === 0 || tooMany || typed !== csv}
                loading={run.isPending}
                onClick={() => run.mutate()}
              >
                Import {ready > 0 && plural(ready, "link")}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
