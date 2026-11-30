/*
 * Admin → Site settings → Redirects (PRD 80): old addresses sent on to new
 * ones, on this site or another, typed in or imported from a CSV, with how
 * often each is followed. Renamed pages' own redirects are listed apart.
 */
import {
  isReadOnly,
  matchRedirect,
  type PageRedirect,
  parseRedirectCsv,
  type RedirectImportResult,
  type RedirectStatus,
  redirectBulkDeleteResultSchema,
  redirectImportResultSchema,
  redirectLimits,
  redirectRules,
  type SiteRedirect,
  type SiteRedirectInput,
  siteRedirectInputSchema,
  siteRedirectSchema,
  toCsv,
} from "@repo/contracts";
import {
  Badge,
  Button,
  Checkbox,
  ConfirmAction,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  Input,
  SearchField,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SettingsCard,
  Textarea,
  toast,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowRight,
  Download,
  ExternalLink,
  Pencil,
  Trash2,
  Upload,
} from "lucide-react";
import {
  type FormEvent,
  memo,
  useCallback,
  useDeferredValue,
  useMemo,
  useRef,
  useState,
} from "react";
import { Loading, QueryError } from "../../components/query-state";
import { post, remove } from "../../lib/api";
import { relativeTime } from "../account/shared";
import { sessionOptions } from "../auth/queries";
import { formatDate } from "../billing/copy";
import { downloadText } from "../experiments/export";
import { count } from "../experiments/queries";
import { redirectRulesOptions, redirectsOptions, siteKey } from "./queries";

type Draft = { from: string; to: string; status: RedirectStatus };
const blank: Draft = { from: "", to: "", status: 301 };
/** Rows the list shows before "Show more". */
const page = 100;

/** "1 redirect", "2,400 redirects". */
const plural = (value: number, one: string, many = `${one}s`) =>
  `${count(value)} ${value === 1 ? one : many}`;

function useRefreshRedirects() {
  const queryClient = useQueryClient();
  return () =>
    void queryClient.invalidateQueries({
      queryKey: redirectRulesOptions.queryKey,
    });
}

/**
 * What's wrong with each field, once there's something to check, and for a
 * prefix where a sample address under it goes.
 */
function check(draft: Draft, tried: boolean) {
  const parsed = siteRedirectInputSchema.safeParse(draft);
  if (!parsed.success) {
    const find = (key: "from" | "to") =>
      parsed.error.issues.find((issue) => issue.path[0] === key)?.message ??
      null;
    return {
      ok: false,
      from: tried || draft.from.trim() ? find("from") : null,
      to: tried || draft.to.trim() ? find("to") : null,
      preview: null,
    } as const;
  }
  const base = parsed.data.from.endsWith("/*")
    ? parsed.data.from.slice(0, -2)
    : null;
  const sample = `${base}/hello`;
  const found =
    base === null
      ? null
      : matchRedirect(redirectRules([parsed.data]), sample)?.location;
  return {
    ok: true,
    from: null,
    to: null,
    preview: found ? { base, sample, location: found } : null,
  } as const;
}

const hitsText = (redirect: SiteRedirect) =>
  redirect.hits === 0
    ? "Not followed yet"
    : `${plural(redirect.hits, "visit")}${redirect.lastHitAt ? `, last ${relativeTime(redirect.lastHitAt)}` : ""}`;

function download(redirects: SiteRedirect[]) {
  downloadText(
    toCsv([
      ["from", "to", "status"],
      ...redirects.map((item) => [item.from, item.to, item.status]),
    ]),
    "redirects.csv",
    "text/csv",
  );
}

/** The add form, and a row's edit form with Cancel. */
function RedirectForm({
  initial = blank,
  label,
  submitLabel,
  save,
  onCancel,
}: {
  initial?: Draft;
  label: string;
  submitLabel: string;
  save: (input: SiteRedirectInput) => Promise<unknown>;
  onCancel?: () => void;
}) {
  const [draft, setDraft] = useState(initial);
  const [tried, setTried] = useState(Boolean(onCancel));
  const [saving, setSaving] = useState(false);
  const errors = check(draft, tried);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setTried(true);
    if (!errors.ok) return;
    setSaving(true);
    save(draft)
      .then(() => {
        setDraft(initial);
        setTried(Boolean(onCancel));
      })
      .catch((error: Error) => toast.error(error.message))
      .finally(() => setSaving(false));
  };
  const fields = (
    <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)_8.5rem] sm:items-start">
      <div className="grid gap-1">
        <Input
          aria-label="Old address"
          aria-invalid={errors.from ? true : undefined}
          placeholder="/old-page or /blog/*"
          value={draft.from}
          autoFocus={Boolean(onCancel)}
          spellCheck={false}
          className="font-mono text-[12px]"
          onChange={(event) => setDraft({ ...draft, from: event.target.value })}
        />
        {errors.from && (
          <span className="text-destructive text-xs">{errors.from}</span>
        )}
      </div>
      <ArrowRight
        aria-hidden
        className="mt-2 hidden size-3.5 text-(--fr-text-muted) sm:block"
      />
      <div className="grid gap-1">
        <Input
          aria-label="New address"
          aria-invalid={errors.to ? true : undefined}
          placeholder="/new-page or https://…"
          value={draft.to}
          spellCheck={false}
          className="font-mono text-[12px]"
          onChange={(event) => setDraft({ ...draft, to: event.target.value })}
        />
        {errors.to && (
          <span className="text-destructive text-xs">{errors.to}</span>
        )}
      </div>
      <Select
        value={String(draft.status)}
        onValueChange={(status) =>
          setDraft({ ...draft, status: status === "302" ? 302 : 301 })
        }
      >
        <SelectTrigger aria-label="Kind of redirect">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="301">Permanent (301)</SelectItem>
          <SelectItem value="302">Temporary (302)</SelectItem>
        </SelectContent>
      </Select>
    </div>
  );
  const preview = errors.preview ? (
    <>
      Covers {errors.preview.base} and everything under it:{" "}
      <span className="font-mono">{errors.preview.sample}</span> goes to{" "}
      <span className="font-mono">{errors.preview.location}</span>.
    </>
  ) : null;
  return (
    <form
      className="grid gap-2"
      aria-label={label}
      onSubmit={submit}
      onKeyDown={(event) => {
        if (event.key === "Escape") onCancel?.();
      }}
    >
      {onCancel ? (
        <>
          {fields}
          <div className="flex items-center justify-end gap-2">
            {preview && (
              <p className="mr-auto text-(--fr-text-muted) text-xs">
                {preview}
              </p>
            )}
            <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
              Cancel
            </Button>
            <Button type="submit" size="sm" loading={saving}>
              {submitLabel}
            </Button>
          </div>
        </>
      ) : (
        <>
          <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
            {fields}
            <Button type="submit" loading={saving}>
              {submitLabel}
            </Button>
          </div>
          <p className="text-(--fr-text-muted) text-xs">
            {preview ??
              "End the old address with /* to cover everything under it, and the new one with /* to keep the rest of the path."}
          </p>
        </>
      )}
    </form>
  );
}

function AddRedirect() {
  const refresh = useRefreshRedirects();
  return (
    <RedirectForm
      label="Add a redirect"
      submitLabel="Add redirect"
      save={(input) =>
        post("/api/admin/site/redirect-rules", siteRedirectSchema, input).then(
          (redirect) => {
            refresh();
            toast.success(`${redirect.from} now redirects`);
          },
        )
      }
    />
  );
}

const RedirectRow = memo(function RedirectRow({
  redirect,
  readOnly,
  selected,
  onSelect,
}: {
  redirect: SiteRedirect;
  readOnly: boolean;
  selected: boolean;
  onSelect: (id: string, selected: boolean) => void;
}) {
  const refresh = useRefreshRedirects();
  const [editing, setEditing] = useState(false);
  const address = `/api/admin/site/redirect-rules/${encodeURIComponent(redirect.id)}`;
  const restore = useMutation({
    mutationFn: () =>
      post("/api/admin/site/redirect-rules", siteRedirectSchema, {
        from: redirect.from,
        to: redirect.to,
        status: redirect.status,
      }),
    onSuccess: refresh,
    onError: (error) => toast.error(error.message),
  });
  const drop = useMutation({
    mutationFn: () => remove(address),
    onSuccess: () => {
      refresh();
      toast.success(`${redirect.from} no longer redirects`, {
        action: { label: "Undo", onClick: () => restore.mutate() },
      });
    },
    onError: (error) => toast.error(error.message),
  });
  if (editing)
    return (
      <li className="border-(--fr-card-border) border-b px-3.25 py-2.5 last:border-b-0">
        <RedirectForm
          initial={{
            from: redirect.from,
            to: redirect.to,
            status: redirect.status,
          }}
          label={`Edit the redirect from ${redirect.from}`}
          submitLabel="Save"
          onCancel={() => setEditing(false)}
          save={(input) =>
            post(address, siteRedirectSchema, input, "PUT").then(() => {
              setEditing(false);
              refresh();
              toast.success("Redirect saved");
            })
          }
        />
      </li>
    );
  const exact = !redirect.from.endsWith("/*");
  return (
    <li className="flex items-center gap-3 border-(--fr-card-border) border-b px-3.25 py-2.5 last:border-b-0">
      {!readOnly && (
        <Checkbox
          checked={selected}
          onCheckedChange={(checked) => onSelect(redirect.id, checked === true)}
          aria-label={`Select ${redirect.from}`}
        />
      )}
      <span className="grid min-w-0 flex-1 gap-0.5">
        <span className="flex min-w-0 items-center gap-2 font-mono text-[12px]">
          {exact ? (
            <a
              href={redirect.from}
              target="_blank"
              rel="noreferrer"
              title="Open the old address to try it"
              className="truncate text-muted-foreground hover:text-foreground"
            >
              {redirect.from}
            </a>
          ) : (
            <span className="truncate text-muted-foreground">
              {redirect.from}
            </span>
          )}
          <ArrowRight className="size-3 shrink-0 text-(--fr-text-muted)" />
          <a
            href={redirect.to}
            target="_blank"
            rel="noreferrer"
            className="inline-flex min-w-0 items-center gap-1 truncate"
          >
            {redirect.to}
            <ExternalLink className="size-3 shrink-0" />
          </a>
        </span>
        <span className="text-(--fr-text-muted)">{hitsText(redirect)}</span>
      </span>
      <Badge variant={redirect.status === 301 ? "neutral" : "warning"}>
        {redirect.status === 301 ? "301" : "302 temporary"}
      </Badge>
      {!readOnly && (
        <span className="flex shrink-0 gap-0.5">
          <Button
            size="sm"
            variant="ghost"
            aria-label={`Edit the redirect from ${redirect.from}`}
            onClick={() => setEditing(true)}
          >
            <Pencil className="size-3.5" />
          </Button>
          <Button
            size="sm"
            variant="ghost"
            aria-label={`Delete the redirect from ${redirect.from}`}
            loading={drop.isPending}
            onClick={() => drop.mutate()}
          >
            <Trash2 className="size-3.5" />
          </Button>
        </span>
      )}
    </li>
  );
});

function ImportDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const refresh = useRefreshRedirects();
  const [csv, setCsv] = useState("");
  const [result, setResult] = useState<RedirectImportResult | null>(null);
  const file = useRef<HTMLInputElement>(null);
  // Parsed as typing pauses, so a pasted thousand lines don't stall the box.
  const typed = useDeferredValue(csv);
  const parsed = useMemo(() => parseRedirectCsv(typed), [typed]);
  const ready = parsed.rows.length;
  const tooMany = ready > redirectLimits.importRows;
  const close = () => {
    onOpenChange(false);
    setCsv("");
    setResult(null);
  };
  const run = useMutation({
    mutationFn: () =>
      post(
        "/api/admin/site/redirect-rules/import",
        redirectImportResultSchema,
        { csv },
      ),
    onSuccess: (done) => {
      refresh();
      if (done.refused.length === 0) {
        toast.success(
          `Redirects imported: ${count(done.added)} added, ${count(done.updated)} updated`,
        );
        close();
      } else setResult(done);
    },
    onError: (error) => toast.error(error.message),
  });
  const refused = result?.refused ?? parsed.refused;
  return (
    <Dialog open={open} onOpenChange={(next) => (next ? null : close())}>
      <DialogContent className="max-w-xl">
        <DialogTitle>Import redirects</DialogTitle>
        <DialogDescription>
          A CSV with the old address, the new one and, if you like, 301 or 302
          on each line. A header row is skipped, and an address that's already
          redirected is updated.
        </DialogDescription>
        {result ? (
          <p>
            {count(result.added)} added and {count(result.updated)} updated.{" "}
            {result.refused.length === 1
              ? "1 line wasn't"
              : `${count(result.refused.length)} lines weren't`}{" "}
            used:
          </p>
        ) : (
          <>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => file.current?.click()}
              >
                <Upload className="size-3.5" />
                Choose a CSV file
              </Button>
              <span className="text-(--fr-text-muted) text-xs">
                or paste the lines below. Up to{" "}
                {count(redirectLimits.importRows)} at a time.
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
                  if (picked.size > redirectLimits.csv) {
                    toast.error(
                      "That file is too big. Split it into files of 1,000 lines.",
                    );
                    return;
                  }
                  void picked.text().then(setCsv);
                }}
              />
            </div>
            <Textarea
              aria-label="Redirect lines"
              rows={8}
              value={csv}
              spellCheck={false}
              placeholder={
                "/old-pricing,/pricing\n/blog/*,/articles/*\n/team,https://example.com/about,302"
              }
              className="font-mono text-[12px] leading-relaxed"
              onChange={(event) => setCsv(event.target.value)}
            />
            {typed.trim() && (
              <p className={tooMany ? "text-destructive" : undefined}>
                {tooMany
                  ? `That's ${plural(ready, "redirect")}. Import up to ${count(redirectLimits.importRows)} at a time.`
                  : `${plural(ready, "redirect")} ready${parsed.refused.length ? `, ${plural(parsed.refused.length, "line")} can't be used:` : "."}`}
              </p>
            )}
          </>
        )}
        {refused.length > 0 && (
          <ul className="m-0 grid max-h-48 list-none gap-1 overflow-y-auto rounded-[10px] border border-(--fr-card-border) bg-(--fr-input) p-2.5 text-xs">
            {refused.slice(0, page).map((line) => (
              <li key={`${line.line}-${line.text}`} className="grid gap-0.5">
                <span className="truncate font-mono">
                  Line {line.line}: {line.text}
                </span>
                <span className="text-(--fr-text-muted)">{line.reason}</span>
              </li>
            ))}
            {refused.length > page && (
              <li className="text-(--fr-text-muted)">
                And {count(refused.length - page)} more.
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
                Import {ready > 0 && plural(ready, "redirect")}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function RedirectsCard() {
  const refresh = useRefreshRedirects();
  const list = useQuery(redirectRulesOptions);
  const session = useQuery(sessionOptions);
  const readOnly = isReadOnly(session.data?.user.role);
  const [filter, setFilter] = useState("");
  const [limit, setLimit] = useState(page);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [importing, setImporting] = useState(false);
  const all = list.data?.redirects ?? [];
  const term = filter.trim().toLowerCase();
  const matching = term
    ? all.filter(
        (item) =>
          item.from.toLowerCase().includes(term) ||
          item.to.toLowerCase().includes(term),
      )
    : all;
  const shown = matching.slice(0, limit);
  const picked = shown.filter((item) => selected.has(item.id));
  // Stable, so a row only draws again when its own redirect or tick changes.
  const select = useCallback(
    (id: string, on: boolean) =>
      setSelected((current) => {
        const next = new Set(current);
        if (on) next.add(id);
        else next.delete(id);
        return next;
      }),
    [],
  );
  const dropMany = useMutation({
    mutationFn: (ids: string[]) =>
      post(
        "/api/admin/site/redirect-rules/delete",
        redirectBulkDeleteResultSchema,
        { ids },
      ),
    onSuccess: ({ deleted }) => {
      setSelected(new Set());
      refresh();
      toast.success(`${plural(deleted, "redirect")} deleted`);
    },
    onError: (error) => toast.error(error.message),
  });
  return (
    <div id="redirects" className="scroll-mt-4">
      <SettingsCard
        title="Redirects"
        description="Send old addresses to new ones, on this site or another, so links and search rankings carry over. A published page always wins over a redirect."
        className="gap-0 p-0"
      >
        {!readOnly && (
          <div className="border-(--fr-card-border) border-b p-3.25">
            <AddRedirect />
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2 border-(--fr-card-border) border-b px-3.25 py-2">
          {!readOnly && shown.length > 0 && (
            <Checkbox
              aria-label="Select every redirect shown"
              checked={
                picked.length === 0
                  ? false
                  : picked.length === shown.length
                    ? true
                    : "indeterminate"
              }
              onCheckedChange={(checked) =>
                setSelected(
                  checked === true
                    ? new Set(shown.map((item) => item.id))
                    : new Set(),
                )
              }
            />
          )}
          {picked.length > 0 ? (
            <>
              <span className="font-[550]">
                {count(picked.length)} selected
              </span>
              <ConfirmAction
                size="sm"
                title={`Delete ${plural(picked.length, "redirect")}?`}
                description="Their old addresses show the not-found page from now on. Export them first if you might want them back."
                confirmLabel="Delete"
                onConfirm={() => dropMany.mutate(picked.map((item) => item.id))}
              >
                <Trash2 className="size-3.5" />
                Delete
              </ConfirmAction>
            </>
          ) : (
            <span className="text-(--fr-text-muted)">
              {all.length === 0
                ? "No redirects yet"
                : plural(all.length, "redirect")}
            </span>
          )}
          <span className="flex-1" />
          {all.length > 8 && (
            <SearchField
              aria-label="Find a redirect"
              placeholder="Find"
              value={filter}
              className="w-40"
              onChange={(event) => {
                setFilter(event.target.value);
                setLimit(page);
              }}
            />
          )}
          {!readOnly && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setImporting(true)}
            >
              <Upload className="size-3.5" />
              Import CSV
            </Button>
          )}
          <Button
            size="sm"
            variant="ghost"
            disabled={all.length === 0}
            onClick={() => download(all)}
          >
            <Download className="size-3.5" />
            Export
          </Button>
        </div>
        {list.isPending ? (
          <div className="p-3.25">
            <Loading />
          </div>
        ) : list.isError ? (
          <div className="p-3.25">
            <QueryError error={list.error} retry={() => list.refetch()} />
          </div>
        ) : all.length === 0 ? (
          <p className="p-3.25 text-muted-foreground">
            Moving from another site? Import its old addresses as a CSV, or add
            them one at a time above.
          </p>
        ) : shown.length === 0 ? (
          <p className="p-3.25 text-muted-foreground">
            No redirect matches “{filter.trim()}”.
          </p>
        ) : (
          <ul className="m-0 grid max-h-[32rem] list-none overflow-y-auto p-0">
            {shown.map((redirect) => (
              <RedirectRow
                key={`${redirect.id}-${redirect.updatedAt}`}
                redirect={redirect}
                readOnly={readOnly}
                selected={selected.has(redirect.id)}
                onSelect={select}
              />
            ))}
            {matching.length > shown.length && (
              <li className="px-3.25 py-2">
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setLimit((current) => current + page)}
                >
                  Show {count(Math.min(page, matching.length - shown.length))}{" "}
                  more of {count(matching.length - shown.length)}
                </Button>
              </li>
            )}
          </ul>
        )}
        <ImportDialog open={importing} onOpenChange={setImporting} />
      </SettingsCard>
    </div>
  );
}

/** Old addresses of renamed pages (PRD 33), each sent to the page. */
export function RenamedPagesCard() {
  const queryClient = useQueryClient();
  const list = useQuery(redirectsOptions);
  const session = useQuery(sessionOptions);
  const readOnly = isReadOnly(session.data?.user.role);
  const drop = useMutation({
    mutationFn: (redirect: PageRedirect) =>
      remove(
        `/api/admin/site/redirects?from=${encodeURIComponent(redirect.from)}`,
      ),
    onSuccess: (_, redirect) => {
      void queryClient.invalidateQueries({ queryKey: siteKey });
      toast.success(`${redirect.from} no longer redirects`);
    },
    onError: (error) => toast.error(error.message),
  });
  return (
    <SettingsCard
      title="Renamed pages"
      description="When you change a published page's address, its old address sends visitors and search engines to the new one, so links keep working."
      className="gap-0 p-0"
    >
      {list.isPending ? (
        <div className="p-3.25">
          <Loading />
        </div>
      ) : list.isError ? (
        <div className="p-3.25">
          <QueryError error={list.error} retry={() => list.refetch()} />
        </div>
      ) : list.data.length === 0 ? (
        <p className="p-3.25 text-muted-foreground">
          None yet. Rename a published page in the editor and its old address
          appears here.
        </p>
      ) : (
        <ul className="m-0 grid list-none p-0">
          {list.data.map((redirect) => (
            <li
              key={redirect.from}
              className="flex items-center gap-3 border-(--fr-card-border) border-b px-3.25 py-2.5 last:border-b-0"
            >
              <span className="grid min-w-0 flex-1 gap-0.5">
                <span className="flex min-w-0 items-center gap-2 font-mono text-[12px]">
                  <span className="truncate text-muted-foreground line-through decoration-(--fr-text-muted)">
                    {redirect.from}
                  </span>
                  <ArrowRight className="size-3 shrink-0 text-(--fr-text-muted)" />
                  <a
                    href={redirect.to}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex min-w-0 items-center gap-1 truncate"
                  >
                    {redirect.to}
                    <ExternalLink className="size-3 shrink-0" />
                  </a>
                </span>
                <span className="text-(--fr-text-muted)">
                  {redirect.title} · since {formatDate(redirect.createdAt)}
                </span>
              </span>
              {!readOnly && (
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={`Stop redirecting ${redirect.from}`}
                  loading={
                    drop.isPending && drop.variables?.from === redirect.from
                  }
                  onClick={() => drop.mutate(redirect)}
                >
                  <Trash2 className="size-3.5" />
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </SettingsCard>
  );
}
