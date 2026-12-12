/*
 * Admin → Newsletter → Import (PRD 100, part C1): posts, or subscribers,
 * from Substack, beehiiv, Ghost or Kit.
 *
 * The export is read in the browser (a zip unpacked here, keeping only the
 * files the import reads) and sent as text. Check is the dry run: it says
 * what importing would add, row by row, and writes nothing. Import applies
 * it; running the same export again adds only what's missing. Posts arrive
 * with their own dates and are never emailed. Subscribers need the admin's
 * word that they subscribed there, and get no email either.
 *
 * Paying subscribers' Stripe subscriptions move with them (part C3): the
 * check reads Stripe and says which move and why the rest can't, and each
 * that moves links to the workspace of whoever signs in with the address,
 * at the price they pay now.
 */
import {
  type NewsletterImport,
  type NewsletterImportCheck,
  type NewsletterImportCounts,
  type NewsletterImportDone,
  type NewsletterImportFile,
  type NewsletterImportInput,
  type NewsletterImportKind,
  type NewsletterImportPlatform,
  type NewsletterImportRow,
  newsletterImportLimits,
  newsletterImportPlatformNames,
  newsletterImportPlatforms,
  newsletterImportTooLarge,
  type SubscriptionClaimCounts,
} from "@repo/contracts";
import {
  Alert,
  Badge,
  Button,
  CheckboxField,
  createDataTableColumnHelper,
  DataTable,
  Field,
  Input,
  RadioCards,
  SettingsCard,
  toast,
} from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { FileText, FileUp, Users } from "lucide-react";
import { useId, useState } from "react";
import { queryClient } from "../../../lib/query-client";
import { ListToolbar } from "../../admin/list";
import { audienceKey } from "../../audience/queries";
import {
  newsletterImports,
  newsletterImportsOptions,
  refreshNewsletter,
} from "../queries";
import { count, NewsletterTabs, useReadOnly } from "./shared";

const countWords: [keyof NewsletterImportCounts, string, string][] = [
  ["posts", "post", "posts"],
  ["drafts", "draft", "drafts"],
  ["paidPosts", "for paid subscribers", "for paid subscribers"],
  ["subscribers", "subscriber", "subscribers"],
  ["paid", "paying there", "paying there"],
  ["subscriptions", "paid subscription moves", "paid subscriptions move"],
  [
    "unmatched",
    "paid subscription can't move",
    "paid subscriptions can't move",
  ],
  ["unsubscribed", "unsubscribed there", "unsubscribed there"],
  ["suppressed", "bounced or complained", "bounced or complained"],
  ["unchanged", "already here", "already here"],
  ["skipped", "skipped", "skipped"],
];

/** "12 posts · 2 drafts · 1 skipped": only the counts above nought. */
function countList<K extends string>(
  counts: Record<K, number>,
  words: readonly (readonly [K, string, string?])[],
) {
  return words
    .filter(([key]) => counts[key] > 0)
    .map(
      ([key, one, many = one]) =>
        `${count(counts[key])} ${counts[key] === 1 ? one : many}`,
    )
    .join(" · ");
}

const importCounts = (counts: NewsletterImportCounts) =>
  countList(counts, countWords) || "Nothing new";

const actionWords: Record<NewsletterImportRow["action"], string> = {
  create: "Adds",
  unchanged: "Already here",
  skip: "Skipped",
};
const actionTone: Record<
  NewsletterImportRow["action"],
  "success" | "neutral" | "warning"
> = {
  create: "success",
  unchanged: "neutral",
  skip: "warning",
};

const importRowCol = createDataTableColumnHelper<NewsletterImportRow>();
const importRowColumns = [
  importRowCol.accessor("line", {
    header: "Line",
    cell: (info) => (
      <span className="text-muted-foreground tabular-nums">
        {info.getValue() || "–"}
      </span>
    ),
  }),
  importRowCol.accessor("label", {
    header: "Row",
    cell: ({ row }) => (
      <span className="block max-w-60 truncate">
        {row.original.label}
        <span className="block truncate text-[11px] text-muted-foreground sm:hidden">
          {row.original.detail}
        </span>
      </span>
    ),
  }),
  importRowCol.accessor("action", {
    header: "What happens",
    cell: (info) => (
      <Badge variant={actionTone[info.getValue()]}>
        {actionWords[info.getValue()]}
      </Badge>
    ),
  }),
  importRowCol.accessor("detail", {
    header: "Detail",
    cell: (info) => (
      <span
        className="block max-w-72 truncate text-muted-foreground"
        title={info.getValue()}
      >
        {info.getValue()}
      </span>
    ),
  }),
];

function Rows({ rows, label }: { rows: NewsletterImportRow[]; label: string }) {
  if (!rows.length) return null;
  return (
    <DataTable
      data={rows}
      columns={importRowColumns}
      getRowId={(row, index) =>
        `${row.line}-${row.label}-${row.detail}-${index}`
      }
      dense
      pageSize={10}
      hideFooterWhenSinglePage
      ariaLabel={label}
    />
  );
}

/** Rows skipped or brought over with a note, by line, and how many more. */
function Problems({
  problems,
  more,
}: {
  problems: NewsletterImportDone["problems"];
  more: number;
}) {
  if (!problems.length) return null;
  const rows = problems.map((problem) => ({
    line: problem.line,
    label: problem.line ? `Line ${problem.line}` : "The export",
    action: problem.skipped ? ("skip" as const) : ("create" as const),
    detail: problem.message,
  }));
  return (
    <>
      <h3 className="font-[550] text-foreground">
        Rows to look at ({rows.length + more})
      </h3>
      <Rows rows={rows} label="Rows to look at" />
      {more > 0 && (
        <p className="text-muted-foreground text-[11px]">And {more} more.</p>
      )}
    </>
  );
}

/** What the import couldn't do for everyone, said once. */
function Notes({ notes }: { notes: string[] }) {
  return notes.map((note) => (
    <p key={note} className="text-muted-foreground">
      {note}
    </p>
  ));
}

function CheckResult({ check }: { check: NewsletterImportCheck }) {
  return (
    <SettingsCard
      title="What importing would do"
      description={`${check.rows} ${check.rows === 1 ? "row" : "rows"} read. Nothing has been written yet.`}
    >
      <p className="font-[550] text-foreground" data-testid="import-summary">
        {importCounts(check.counts)}
      </p>
      {check.counts.subscriptions > 0 && (
        <p className="text-muted-foreground">
          Each paid subscription that moves joins the workspace of whoever signs
          in here with that address, at the price they pay now. Stripe charges
          nobody again and nobody checks out twice.
        </p>
      )}
      <Notes notes={check.notes} />
      <Rows rows={check.sample} label="The first rows" />
      {check.rows > check.sample.length && check.sample.length > 0 && (
        <p className="text-muted-foreground text-[11px]">
          The first {check.sample.length} of {check.rows}.
        </p>
      )}
      <Problems problems={check.problems} more={check.moreProblems} />
    </SettingsCard>
  );
}

function Report({ done }: { done: NewsletterImportDone }) {
  return (
    <SettingsCard title="Imported">
      <p
        aria-live="polite"
        className="font-[550] text-foreground"
        data-testid="import-report"
      >
        {importCounts(done.counts)}
      </p>
      <Notes notes={done.notes} />
      <p>
        {done.kind === "posts" ? (
          <Link
            to="/admin/newsletter"
            className="font-[550] text-tint underline-offset-2 hover:underline"
          >
            Open the posts
          </Link>
        ) : (
          <Link
            to="/admin/audience"
            search={{ tab: "subscribers", source: `import:${done.platform}` }}
            className="font-[550] text-tint underline-offset-2 hover:underline"
          >
            Open the subscribers
          </Link>
        )}
      </p>
      <Problems problems={done.problems} more={done.moreProblems} />
    </SettingsCard>
  );
}

const claimWords: [keyof SubscriptionClaimCounts, string][] = [
  ["linked", "linked"],
  ["requested", "moving now"],
  ["waiting", "waiting for their person to sign in"],
  ["failed", "refused by Stripe"],
];

const historyCol = createDataTableColumnHelper<NewsletterImport>();
const historyColumns = [
  historyCol.accessor("createdAt", {
    header: "When",
    cell: (info) => (
      <span className="whitespace-nowrap text-muted-foreground tabular-nums">
        {new Date(info.getValue()).toLocaleString()}
      </span>
    ),
  }),
  historyCol.accessor("platform", {
    header: "What",
    cell: ({ row }) => (
      <span className="block max-w-52 truncate">
        {newsletterImportPlatformNames[row.original.platform]}{" "}
        {row.original.kind}
      </span>
    ),
  }),
  historyCol.accessor((row) => importCounts(row.counts), {
    id: "result",
    header: "Result",
    cell: (info) => (
      <span className="block max-w-72 truncate text-muted-foreground">
        {info.getValue()}
      </span>
    ),
  }),
];

function History() {
  const query = useQuery(newsletterImportsOptions);
  const imports = query.data?.imports ?? [];
  const moved = query.data
    ? countList(query.data.subscriptions, claimWords)
    : "";
  if (!imports.length) return null;
  return (
    <SettingsCard
      title="Earlier imports"
      description={
        moved ? `Paid subscriptions brought over: ${moved}.` : undefined
      }
    >
      <DataTable
        data={imports}
        columns={historyColumns}
        getRowId={(row) => row.id}
        dense
        pageSize={10}
        hideFooterWhenSinglePage
        ariaLabel="Earlier imports"
      />
    </SettingsCard>
  );
}

const exportHints: Record<
  NewsletterImportPlatform,
  Record<NewsletterImportKind, string>
> = {
  substack: {
    posts:
      "The zip from Settings → Exports → Create new export: its posts.csv and a file per post. Paid posts keep their paywall break.",
    subscribers:
      "The same zip (its email_list CSV), or the list from Subscribers → Export.",
  },
  beehiiv: {
    posts:
      "The posts CSV from Settings → Export data → Export posts, or your publication's RSS feed saved as a file.",
    subscribers: "The CSV from Settings → Export data → Export subscribers.",
  },
  ghost: {
    posts:
      "The JSON from Settings → Advanced → Import/Export → Export content. Members-only and paid posts keep their public preview.",
    subscribers:
      "The members CSV from Members → Export (or the same Import/Export page).",
  },
  kit: {
    posts:
      "Kit's exports have no posts: save your public posts' RSS feed as a file and choose that.",
    subscribers:
      "Subscribers → select all → Export. Anyone who never confirmed stays behind.",
  },
};

/** Files the import reads: lists, exports, feeds and posts' pages. */
const readable = /\.(csv|tsv|txt|json|xml|rss|atom|html?)$/i;
/** Substack's per-post delivery and open logs: large, and not needed. */
const logs = /\.(delivers|opens)\.csv$/i;

/** What to keep from an export, for posts or for subscribers. */
function wanted(name: string, kind: NewsletterImportKind) {
  if (!readable.test(name) || logs.test(name) || /(^|\/)__MACOSX\//.test(name))
    return false;
  const base = name.split("/").pop()?.toLowerCase() ?? "";
  return kind === "subscribers"
    ? /\.(csv|tsv|txt)$/i.test(base) && base !== "posts.csv"
    : !/^email_list/.test(base);
}

/** The export's files as text: a zip unpacked here, other files read. */
async function readExport(
  chosen: File[],
  kind: NewsletterImportKind,
): Promise<NewsletterImportFile[]> {
  const files: NewsletterImportFile[] = [];
  for (const file of chosen) {
    if (/\.zip$/i.test(file.name)) {
      const { unzipSync, strFromU8 } = await import("fflate");
      const entries = unzipSync(new Uint8Array(await file.arrayBuffer()), {
        filter: (entry) => wanted(entry.name, kind),
      });
      for (const [name, bytes] of Object.entries(entries))
        if (bytes.length) files.push({ name, text: strFromU8(bytes) });
    } else if (wanted(file.name, kind)) {
      files.push({ name: file.name, text: await file.text() });
    }
  }
  return files;
}

export default function AdminNewsletterImportPage() {
  const search = useSearch({ from: "/admin/newsletter/import" });
  const navigate = useNavigate({ from: "/admin/newsletter/import" });
  const readOnly = useReadOnly();
  const platform = search.platform ?? "substack";
  const kind = search.kind ?? "posts";
  const ids = { file: useId(), site: useId() };
  const [files, setFiles] = useState<NewsletterImportFile[]>([]);
  const [chosen, setChosen] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const [siteUrl, setSiteUrl] = useState("");
  const [consent, setConsent] = useState(false);
  const name = newsletterImportPlatformNames[platform];

  const input = (): NewsletterImportInput => ({
    platform,
    kind,
    files,
    consent: kind === "subscribers" && consent,
    ...(kind === "posts" && platform === "ghost" && siteUrl.trim()
      ? { siteUrl: siteUrl.trim() }
      : {}),
  });
  const checking = useMutation({
    mutationFn: () => newsletterImports.check(input()),
    onError: (error) => toast.error(error.message),
  });
  const applying = useMutation({
    mutationFn: () => newsletterImports.apply(input()),
    onSuccess: (result) => {
      checking.reset();
      // The posts, or the list, and the earlier imports read again.
      refreshNewsletter();
      if (result.kind === "subscribers")
        void queryClient.invalidateQueries({ queryKey: audienceKey });
      toast.success("Imported");
    },
    onError: (error) => toast.error(error.message),
  });

  const check = checking.data;
  const done = applying.data;
  /** A new platform, kind, export or address starts the dry run again. */
  function startOver() {
    checking.reset();
    applying.reset();
  }
  function choosePlatform(value: NewsletterImportPlatform) {
    startOver();
    setConsent(false);
    void navigate({
      search: (prev) => ({ ...prev, platform: value }),
      replace: true,
    });
  }
  /** Each kind needs its own files, and each list its own word. */
  function chooseKind(value: NewsletterImportKind) {
    startOver();
    setConsent(false);
    setFiles([]);
    setChosen(null);
    void navigate({
      search: (prev) => ({ ...prev, kind: value }),
      replace: true,
    });
  }

  async function choose(list: FileList | null) {
    const picked = [...(list ?? [])];
    if (!picked.length) return;
    setReading(true);
    try {
      const read = await readExport(picked, kind);
      const size = read.reduce((sum, file) => sum + file.text.length, 0);
      if (size > newsletterImportLimits.bytes) {
        toast.error(newsletterImportTooLarge);
        return;
      }
      if (!read.length) {
        toast.error(
          `Nothing in ${picked.length === 1 ? "that file" : "those files"} to import: choose ${name}'s export`,
        );
        return;
      }
      startOver();
      setConsent(false);
      setFiles(read);
      setChosen(
        picked.length === 1
          ? (picked[0]?.name ?? null)
          : `${picked.length} files`,
      );
    } catch {
      toast.error("That file can't be read: choose the export as it came");
    } finally {
      setReading(false);
    }
  }

  const ready = files.length > 0;
  const canImport = !!check && (kind === "posts" || consent);
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <ListToolbar title="Newsletter" titleOnPhones={false}>
        <NewsletterTabs current="/admin/newsletter/import" />
      </ListToolbar>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto grid w-full max-w-215 gap-6 px-5 pt-6 pb-10">
          {readOnly && (
            <Alert tone="info" title="Importing is for the site's admins">
              The demo can look around, but importing writes posts and
              subscribers, so it's off here.
            </Alert>
          )}
          <SettingsCard
            title="Bring your newsletter over"
            description="Posts keep their dates and paywalls and are never emailed. Subscribers keep where they stood: nobody hears from you until your next post."
          >
            <RadioCards
              aria-label="Platform"
              value={platform}
              onValueChange={(value) =>
                choosePlatform(value as NewsletterImportPlatform)
              }
              options={newsletterImportPlatforms.map((value) => ({
                value,
                label: newsletterImportPlatformNames[value],
              }))}
            />
            <RadioCards
              aria-label="What to import"
              value={kind}
              onValueChange={(value) =>
                chooseKind(value as NewsletterImportKind)
              }
              options={[
                {
                  value: "posts",
                  label: "Posts",
                  description:
                    "Your archive, published with its own dates (or as drafts). Nothing is sent.",
                  icon: <FileText />,
                },
                {
                  value: "subscribers",
                  label: "Subscribers",
                  description:
                    "Your list, as it stands there: unsubscribes and bounces stay off it.",
                  icon: <Users />,
                },
              ]}
            />
          </SettingsCard>

          <SettingsCard
            title={`The export from ${name}`}
            description={exportHints[platform][kind]}
          >
            <Field
              label="Export (zip, CSV, JSON or feed)"
              htmlFor={ids.file}
              hint={
                chosen
                  ? `Read ${chosen}: ${files.length} ${files.length === 1 ? "file" : "files"} to import.`
                  : `Up to ${newsletterImportLimits.bytes / 1024 / 1024} MB of text.`
              }
            >
              <label
                htmlFor={ids.file}
                className="flex cursor-pointer items-center gap-2 rounded-lg border border-(--fr-card-border) border-dashed px-3 py-2.5 text-muted-foreground hover:border-(--fr-text-muted)"
              >
                <FileUp className="size-4 shrink-0" aria-hidden="true" />
                <span className="truncate">
                  {reading ? "Reading…" : (chosen ?? "Choose the export")}
                </span>
                <input
                  id={ids.file}
                  type="file"
                  multiple
                  accept=".zip,.csv,.tsv,.txt,.json,.xml,.rss,.html,application/zip,text/csv,application/json,application/xml,text/xml"
                  className="sr-only"
                  onChange={(event) => {
                    void choose(event.currentTarget.files);
                    event.currentTarget.value = "";
                  }}
                />
              </label>
            </Field>
            {kind === "posts" && platform === "ghost" && (
              <Field
                label="Your Ghost site's address"
                htmlFor={ids.site}
                hint="Ghost's export points its images at the site: with its address they come over too."
                optional
              >
                <Input
                  id={ids.site}
                  type="url"
                  value={siteUrl}
                  maxLength={300}
                  placeholder="https://yourname.ghost.io"
                  onChange={(event) => {
                    startOver();
                    setSiteUrl(event.currentTarget.value);
                  }}
                />
              </Field>
            )}
            {kind === "subscribers" && (
              <CheckboxField
                checked={consent}
                onCheckedChange={(on) => setConsent(on === true)}
                label={`These people subscribed to my newsletter on ${name}`}
                description="Only people who signed up for it there can join the list without confirming again. Nobody imported gets an email now: they get your next post like everyone else."
              />
            )}
            <div className="flex flex-wrap gap-2">
              <Button
                variant={check ? "secondary" : "primary"}
                disabled={!ready || readOnly || reading}
                loading={checking.isPending}
                onClick={() => checking.mutate()}
              >
                Check
              </Button>
              <Button
                disabled={!canImport || readOnly}
                loading={applying.isPending}
                onClick={() => applying.mutate()}
              >
                Import
              </Button>
            </div>
          </SettingsCard>

          {checking.error && !check && (
            <Alert tone="warning" title="That export can't be imported">
              {checking.error.message}
            </Alert>
          )}
          {check && <CheckResult check={check} />}
          {done && <Report done={done} />}
          <History />
        </div>
      </div>
    </div>
  );
}
