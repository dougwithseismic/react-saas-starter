/*
 * Admin → Site settings → Response headers (PRD 80, part E): headers added
 * to the live site's pages and files by address, for everyone, a section or
 * one page. A preview shows what an address will send, defaults included.
 */
import {
  defaultSiteHeaders,
  headerPresets,
  headersFor,
  isReadOnly,
  type SiteHeader,
  type SiteHeaderInput,
  siteFileLimits,
  siteHeaderSchema,
  siteHeadersInputSchema,
  siteHeadersSchema,
} from "@repo/contracts";
import { Alert, Badge, Button, Input, SettingsCard, toast } from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2 } from "lucide-react";
import { useId, useMemo, useState } from "react";
import { Loading, QueryError } from "../../components/query-state";
import { post } from "../../lib/api";
import { sessionOptions } from "../auth/queries";
import { siteHeadersOptions } from "./queries";

type Row = SiteHeaderInput & { key: string };
type Problems = Partial<Record<keyof SiteHeaderInput, string>>;

let next = 0;
const row = (header: SiteHeaderInput): Row => ({
  ...header,
  key: `row-${next++}`,
});
const same = (a: SiteHeaderInput[], b: SiteHeaderInput[]) =>
  a.length === b.length &&
  a.every(
    (header, index) =>
      header.path === b[index]?.path &&
      header.name === b[index]?.name &&
      header.value === b[index]?.value,
  );

/** What's wrong with each field of each row, by the same rules as saving. */
function problems(rows: Row[]): Problems[] {
  const found = rows.map((current): Problems => {
    // A row is checked once it names a header or gives a value.
    if (!current.name && !current.value) return {};
    const parsed = siteHeaderSchema.safeParse(current);
    if (parsed.success) return {};
    const out: Problems = {};
    for (const issue of parsed.error.issues) {
      const field = issue.path[0] as keyof SiteHeaderInput;
      out[field] ??= issue.message;
    }
    return out;
  });
  // As a list (the same header twice), over the rows that would be saved.
  const filled = rows.flatMap((r, index) => (r.name || r.value ? [index] : []));
  const parsed = siteHeadersInputSchema.safeParse({
    headers: filled.map((index) => rows[index]),
  });
  if (!parsed.success)
    for (const issue of parsed.error.issues) {
      const [, at, field] = issue.path as [string, number, string];
      const index = filled[at];
      if (field === "name" && index !== undefined && !found[index]?.name)
        found[index] = { ...found[index], name: issue.message };
    }
  return found;
}

/** A policy that blocks inline scripts stops the site's pages working. */
function blocksInline(header: SiteHeaderInput) {
  if (header.name.trim().toLowerCase() !== "content-security-policy")
    return false;
  return /(^|;)\s*(script-src|default-src)\b(?![^;]*'unsafe-inline')/i.test(
    header.value,
  );
}

/** What one address sends: the defaults, then the rules over them. */
function Preview({ rules }: { rules: SiteHeader[] }) {
  const id = useId();
  const [address, setAddress] = useState("/");
  const path = `/${address.trim().replace(/^\/+|\/+$/g, "")}`;
  const added = headersFor(rules, path);
  const replaced = new Set(added.map((header) => header.name.toLowerCase()));
  const kept = defaultSiteHeaders.filter(
    (header) => !replaced.has(header.name.toLowerCase()),
  );
  return (
    <div className="grid gap-2 rounded-[10px] border border-(--fr-card-border) bg-(--fr-input) p-3">
      <label htmlFor={id} className="flex flex-wrap items-center gap-2">
        <span className="font-[550]">Check an address</span>
        <Input
          id={id}
          value={address}
          onChange={(event) => setAddress(event.target.value)}
          className="h-7 w-56 font-mono text-[12px]"
          spellCheck={false}
          autoCapitalize="off"
        />
      </label>
      <ul className="m-0 grid list-none gap-1 p-0 font-mono text-[12px]">
        {added.map((header) => (
          <li key={header.name} className="flex min-w-0 gap-2">
            <span className="shrink-0 text-foreground">{header.name}:</span>
            <span className="truncate">{header.value}</span>
            <Badge variant="tint" className="ml-auto shrink-0">
              yours
            </Badge>
          </li>
        ))}
        {kept.map((header) => (
          <li
            key={header.name}
            className="flex min-w-0 gap-2 text-(--fr-text-muted)"
          >
            <span className="shrink-0">{header.name}:</span>
            <span className="truncate">{header.value}</span>
            <span className="ml-auto shrink-0 font-sans text-xs">default</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function HeadersForm({
  saved,
  readOnly,
}: {
  saved: SiteHeader[];
  readOnly: boolean;
}) {
  const queryClient = useQueryClient();
  const [rows, setRows] = useState<Row[]>(() => saved.map(row));
  const filled = rows.filter((r) => r.name || r.value);
  const found = useMemo(() => problems(rows), [rows]);
  const invalid = found.some((p) => Object.keys(p).length > 0);
  const changed = !same(filled, saved);
  const tooMany = filled.length > siteFileLimits.headers;
  // The rules as they'd be saved, for the preview.
  const rules = useMemo(
    () =>
      filled.flatMap((r) => {
        const parsed = siteHeaderSchema.safeParse(r);
        return parsed.success ? [parsed.data] : [];
      }),
    [filled],
  );
  const save = useMutation({
    mutationFn: (headers: SiteHeaderInput[]) =>
      post("/api/admin/site/headers", siteHeadersSchema, { headers }, "PUT"),
    onSuccess: (saved) => {
      queryClient.setQueryData(siteHeadersOptions.queryKey, saved);
      setRows(saved.headers.map(row));
      toast.success("Headers saved. Pages send them within ten seconds.");
    },
    onError: (error) => toast.error(error.message),
  });
  const update = (key: string, change: Partial<SiteHeaderInput>) =>
    setRows((current) =>
      current.map((r) => (r.key === key ? { ...r, ...change } : r)),
    );
  // A preset replaces a rule for the same header at the same address.
  const apply = (headers: SiteHeaderInput[]) =>
    setRows((current) => {
      const out = [...current];
      for (const header of headers) {
        const at = out.findIndex(
          (r) =>
            r.path === header.path &&
            r.name.toLowerCase() === header.name.toLowerCase(),
        );
        if (at >= 0) out[at] = { ...out[at], ...header } as Row;
        else out.push(row(header));
      }
      return out.filter((r) => r.name || r.value);
    });
  return (
    <form
      className="grid gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (changed && !invalid && !tooMany)
          save.mutate(
            filled.map(({ path, name, value }) => ({ path, name, value })),
          );
      }}
    >
      {!readOnly && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-(--fr-text-muted) text-xs">Start from</span>
          {headerPresets.map((preset) => (
            <Button
              key={preset.label}
              type="button"
              size="sm"
              variant="outline"
              title={preset.hint}
              onClick={() => apply(preset.headers)}
            >
              {preset.label}
            </Button>
          ))}
        </div>
      )}
      {rows.length > 0 ? (
        <ul className="m-0 grid list-none gap-2 p-0">
          <li
            aria-hidden
            className="hidden gap-2 text-(--fr-text-muted) text-xs sm:grid sm:grid-cols-[10rem_minmax(0,13rem)_minmax(0,1fr)_2rem]"
          >
            <span>Addresses</span>
            <span>Header</span>
            <span>Value</span>
          </li>
          {rows.map((r, index) => {
            const p = found[index] ?? {};
            const warn = !p.value && blocksInline(r);
            return (
              <li key={r.key} className="grid gap-1">
                <div className="grid gap-2 sm:grid-cols-[10rem_minmax(0,13rem)_minmax(0,1fr)_2rem] sm:items-center">
                  <Input
                    aria-label="Addresses"
                    value={r.path}
                    placeholder="/*"
                    readOnly={readOnly}
                    aria-invalid={!!p.path}
                    className="font-mono text-[12px]"
                    spellCheck={false}
                    autoCapitalize="off"
                    onChange={(event) =>
                      update(r.key, { path: event.target.value })
                    }
                  />
                  <Input
                    aria-label="Header"
                    value={r.name}
                    placeholder="X-Robots-Tag"
                    readOnly={readOnly}
                    aria-invalid={!!p.name}
                    className="font-mono text-[12px]"
                    spellCheck={false}
                    autoCapitalize="off"
                    list="site-header-names"
                    onChange={(event) =>
                      update(r.key, { name: event.target.value })
                    }
                  />
                  <Input
                    aria-label="Value"
                    value={r.value}
                    placeholder="noindex"
                    readOnly={readOnly}
                    aria-invalid={!!p.value}
                    className="font-mono text-[12px]"
                    spellCheck={false}
                    autoCapitalize="off"
                    onChange={(event) =>
                      update(r.key, { value: event.target.value })
                    }
                  />
                  {!readOnly && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      aria-label={`Remove ${r.name || "this header"}`}
                      onClick={() =>
                        setRows((current) =>
                          current.filter((other) => other.key !== r.key),
                        )
                      }
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  )}
                </div>
                {(p.path || p.name || p.value) && (
                  <span className="text-destructive text-xs">
                    {p.path ?? p.name ?? p.value}
                  </span>
                )}
                {warn && (
                  <span className="text-warning text-xs">
                    This blocks the site's own inline scripts, so pages stop
                    working. Add 'unsafe-inline' to script-src, or try it as
                    Content-Security-Policy-Report-Only first.
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-muted-foreground">
          No headers of your own yet. Pages send the secure defaults below.
        </p>
      )}
      <datalist id="site-header-names">
        {[
          "Content-Security-Policy",
          "Content-Security-Policy-Report-Only",
          "Referrer-Policy",
          "Permissions-Policy",
          "Strict-Transport-Security",
          "X-Frame-Options",
          "X-Robots-Tag",
          "Link",
          "Cross-Origin-Opener-Policy",
          "Cross-Origin-Resource-Policy",
        ].map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
      {!readOnly && (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={rows.length >= siteFileLimits.headers}
            onClick={() =>
              setRows((current) => [
                ...current,
                row({ path: "/*", name: "", value: "" }),
              ])
            }
          >
            <Plus className="size-3.5" />
            Add a header
          </Button>
          <span className="flex-1" />
          {changed && (
            <Button
              type="button"
              variant="ghost"
              onClick={() => setRows(saved.map(row))}
            >
              Discard
            </Button>
          )}
          <Button
            type="submit"
            disabled={!changed || invalid || tooMany}
            loading={save.isPending}
          >
            Save headers
          </Button>
        </div>
      )}
      <Preview rules={rules} />
      <p className="text-(--fr-text-muted) text-xs">
        "/*" is every address, "/blog/*" a section, "/pricing" one page. The
        more specific rule wins. Headers go on the site's pages, redirects and
        files, not the app's own screens. A policy stays in force when you go
        from the site into the app without reloading, so if one gets in your
        way, reload the admin and change it here.
      </p>
    </form>
  );
}

export function HeadersCard() {
  const headers = useQuery(siteHeadersOptions);
  const session = useQuery(sessionOptions);
  const readOnly = isReadOnly(session.data?.user.role);
  return (
    <div id="headers" className="scroll-mt-4">
      <SettingsCard
        find="headers"
        title="Response headers"
        description="Add headers to your live site's answers: a security policy, a search instruction for a section, or a link partners can see you sent them."
      >
        {headers.isPending ? (
          <Loading />
        ) : headers.isError ? (
          <QueryError error={headers.error} retry={() => headers.refetch()} />
        ) : (
          <HeadersForm saved={headers.data.headers} readOnly={readOnly} />
        )}
        <Alert tone="info" title="Check a policy before relying on it">
          A Content-Security-Policy is strict by design: try it as
          Content-Security-Policy-Report-Only, open the live site, then switch.
        </Alert>
      </SettingsCard>
    </div>
  );
}
