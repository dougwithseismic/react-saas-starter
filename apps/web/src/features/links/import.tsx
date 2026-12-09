/*
 * Admin → Links → Import (PRD 148, part B2): links from a CSV, counted as
 * it's pasted or chosen with the parser the server uses, then made at once.
 * Rows that can't be links (and keys another link has, which only the
 * server knows) are listed with their line and why.
 *
 * Moving from Bitly, Rebrandly, Short.io or Dub (part C): their CSV export
 * is read as it is, or an API key pasted here reads the links into the box.
 * Either way the dialog says plainly which old addresses can keep working
 * (the buyer's own branded domain, once it's the short domain here) and
 * which can't (bit.ly and the other shared domains).
 */
import {
  type LinkImportResult,
  type LinkTool,
  linkCsvHeader,
  linkImportLimits,
  linkImportResultSchema,
  linkImportTooLarge,
  linkMoveSummary,
  linkMoveText,
  linkToolFetchResultSchema,
  linkToolFetchSchema,
  linkToolKeyHelp,
  linkToolLabels,
  linkTools,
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
  Field,
  Input,
  Segmented,
  SegmentedItem,
  Textarea,
  toast,
} from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Download, Upload } from "lucide-react";
import { useDeferredValue, useId, useMemo, useRef, useState } from "react";
import { post } from "../../lib/api";
import { downloadText } from "../experiments/export";
import { count, plural } from "../experiments/queries";
import { refreshLinks, shortDomainOptions } from "./queries";

/** Refused rows the dialog lists before "And N more". */
const listed = 100;

const example = [
  "Key,Destination,Title,Tags,UTM campaign",
  "spring-menu,/menu,Table cards,print,spring",
  ",https://example.com/launch,Launch post,social,launch",
].join("\n");

/** Reading an account's links from a tool with a pasted key. */
function FromTool({ onRead }: { onRead: (csv: string) => void }) {
  const id = useId();
  const [tool, setTool] = useState<LinkTool>("bitly");
  const [apiKey, setApiKey] = useState("");
  const [error, setError] = useState<string>();
  const read = useMutation({
    mutationFn: () =>
      post("/api/admin/links/import/fetch", linkToolFetchResultSchema, {
        tool,
        apiKey: apiKey.trim(),
      }),
    onSuccess: (done) => {
      setApiKey("");
      const name = linkToolLabels[done.tool];
      if (done.links === 0) {
        setError(`${name} has no links on that account.`);
        return;
      }
      toast.success(
        `Read ${plural(done.links, "link")} from ${name}${done.more ? `: the first ${count(linkImportLimits.rows)}. Import them, then export the rest from ${name} as a CSV` : ""}`,
      );
      if (done.note) toast(done.note);
      onRead(done.csv);
    },
    onError: (failure) => setError(failure.message),
  });
  return (
    <form
      noValidate
      className="grid gap-3"
      data-import-from-tool=""
      onSubmit={(event) => {
        event.preventDefault();
        const parsed = linkToolFetchSchema.safeParse({ tool, apiKey });
        if (!parsed.success)
          return setError(parsed.error.issues[0]?.message ?? "Check the key");
        setError(undefined);
        read.mutate();
      }}
    >
      <Segmented
        type="single"
        aria-label="Which tool"
        value={tool}
        onValueChange={(value) => {
          if (!value) return;
          setTool(value as LinkTool);
          setError(undefined);
        }}
      >
        {linkTools.map((each) => (
          <SegmentedItem key={each} value={each} className="flex-1">
            {linkToolLabels[each]}
          </SegmentedItem>
        ))}
      </Segmented>
      <Field
        label={`${linkToolLabels[tool]} API key`}
        htmlFor={`${id}-key`}
        hint={`${linkToolKeyHelp[tool]} It's used to read your links this once, and isn't kept.`}
        error={error}
      >
        <Input
          id={`${id}-key`}
          type="password"
          value={apiKey}
          autoComplete="off"
          spellCheck={false}
          aria-invalid={error ? true : undefined}
          onChange={(event) => {
            setApiKey(event.target.value);
            setError(undefined);
          }}
        />
      </Field>
      <div className="flex justify-end">
        <Button type="submit" variant="secondary" loading={read.isPending}>
          Read my links
        </Button>
      </div>
    </form>
  );
}

export function ImportLinksDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [csv, setCsv] = useState("");
  const [from, setFrom] = useState<"csv" | "tool">("csv");
  const [result, setResult] = useState<LinkImportResult | null>(null);
  const file = useRef<HTMLInputElement>(null);
  // The short domain set here, live or waiting, for what moved links say.
  const domain = useQuery({ ...shortDomainOptions, enabled: open });
  const shortDomain = domain.data?.domain?.host ?? null;
  // Read as typing pauses, so a pasted thousand rows don't stall the box.
  const typed = useDeferredValue(csv);
  const parsed = useMemo(
    () => (typed.trim() ? parseLinkCsv(typed) : null),
    [typed],
  );
  const ready = parsed?.ok ? parsed.rows.length : 0;
  const tooMany = ready > linkImportLimits.rows;
  const moved = useMemo(
    () =>
      parsed?.ok
        ? linkMoveSummary(parsed.rows.flatMap((row) => row.move ?? []))
        : null,
    [parsed],
  );
  const close = () => {
    onOpenChange(false);
    setCsv("");
    setFrom("csv");
    setResult(null);
  };
  const run = useMutation({
    mutationFn: () =>
      post("/api/admin/links/import", linkImportResultSchema, { csv }),
    onSuccess: (done) => {
      void refreshLinks();
      if (done.refused.length === 0 && !done.newKeys) {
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
          <div className="grid gap-1">
            <p>{plural(result.added, "link")} made.</p>
            {result.newKeys ? (
              <p data-import-new-keys="">
                {result.newKeys === 1
                  ? "1 moved link got a new key: its old one was taken here."
                  : `${count(result.newKeys)} moved links got new keys: their old ones were taken here.`}
              </p>
            ) : null}
            {result.refused.length > 0 && (
              <p>
                {result.refused.length === 1
                  ? "1 row wasn't"
                  : `${count(result.refused.length)} rows weren't`}
                :
              </p>
            )}
          </div>
        ) : (
          <>
            <Segmented
              type="single"
              aria-label="Import from"
              value={from}
              onValueChange={(value) =>
                value && setFrom(value === "tool" ? "tool" : "csv")
              }
            >
              <SegmentedItem value="csv" className="flex-1">
                A CSV file
              </SegmentedItem>
              <SegmentedItem value="tool" className="flex-1">
                With an API key
              </SegmentedItem>
            </Segmented>
            <p className="text-(--fr-text-muted) text-xs" data-move-rule="">
              Moving from another link tool? Its CSV export works as it is, or
              paste an API key. Links on bit.ly or another shared domain can't
              keep working after the move: only links on your own branded domain
              can, once it's your short domain here.
            </p>
            {from === "tool" ? (
              <FromTool
                onRead={(read) => {
                  setCsv(read);
                  setFrom("csv");
                }}
              />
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
                    or paste the rows below. Up to{" "}
                    {count(linkImportLimits.rows)} at a time.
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
                {moved && moved.domains.length > 0 && (
                  <ul
                    data-import-moves=""
                    className="m-0 grid list-none gap-1.5 rounded-[10px] border border-(--fr-card-border) p-2.5 text-xs [overflow-wrap:anywhere]"
                  >
                    {moved.domains.map((entry) => (
                      <li
                        key={entry.domain}
                        data-move-domain={entry.domain}
                        data-move-shared={entry.sharedBy ? "" : undefined}
                      >
                        {linkMoveText(entry, shortDomain)}
                      </li>
                    ))}
                    {moved.newKeys > 0 && (
                      <li>
                        {moved.newKeys === 1
                          ? "1 link gets a new key: its old one can't be used here, or is in the file twice."
                          : `${count(moved.newKeys)} links get new keys: their old ones can't be used here, or are in the file twice.`}
                      </li>
                    )}
                    {moved.upgraded > 0 && (
                      <li>
                        {moved.upgraded === 1
                          ? "1 destination starting http:// now opens over https://."
                          : `${count(moved.upgraded)} destinations starting http:// now open over https://.`}
                      </li>
                    )}
                  </ul>
                )}
              </>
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
                disabled={
                  from === "tool" || ready === 0 || tooMany || typed !== csv
                }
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
