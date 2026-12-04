/*
 * Admin → Docs: the handbook in `docs/handbook`, served by the API. The same
 * Markdown is what coding agents read in the repo, so the page offers it
 * back as Markdown too.
 */
import {
  type HandbookArea,
  type HandbookPage,
  type HandbookPageSummary,
  handbookAreas,
  headingId,
} from "@repo/contracts";
import { Badge, Button, cn } from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import {
  Link,
  useNavigate,
  useParams,
  useSearch,
} from "@tanstack/react-router";
import { Bot, Check, Copy, FileText, Search } from "lucide-react";
import {
  Children,
  type ComponentProps,
  isValidElement,
  type ReactNode,
  useEffect,
  useState,
} from "react";
import Markdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { Loading, QueryError } from "../../components/query-state";
import { DocsTabs } from "./docs-tabs";
import { ListToolbar } from "./list";
import {
  handbookOptions,
  handbookPageOptions,
  handbookSearchOptions,
} from "./queries";

const areaLabels: Record<HandbookArea, string> = {
  Start: "Start",
  Platform: "Platform",
  Product: "Product",
  Operate: "Operate",
  Reference: "Reference",
};

function textOf(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (isValidElement<{ children?: ReactNode }>(node))
    return textOf(node.props.children);
  return "";
}

// A link inside the handbook: `billing`, `./billing`, `20-billing.md` or
// `billing#rules` open another page; `#rules` stays on this one; anything
// with a scheme or a leading slash is an ordinary link.
export function handbookTarget(href: string) {
  if (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith("/")) return null;
  if (href.startsWith("#")) return { slug: null, hash: href.slice(1) };
  const [path = "", hash] = href.split("#");
  const slug = path
    .replace(/^\.\//, "")
    .replace(/^(?:\.\.\/)*(?:docs\/)?(?:handbook\/)?/, "")
    .replace(/\.md$/, "")
    .replace(/^\d+-/, "");
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) return null;
  return { slug, hash: hash || undefined };
}

function useCopy() {
  const [copied, setCopied] = useState<string | null>(null);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(null), 1600);
    return () => clearTimeout(timer);
  }, [copied]);
  const copy = (key: string, text: string | Promise<string>) =>
    void Promise.resolve(text)
      .then((value) => navigator.clipboard?.writeText(value))
      .then(() => setCopied(key))
      .catch(() => setCopied(null));
  return { copied, copy };
}

async function allMarkdown() {
  const response = await fetch("/api/admin/handbook.md", {
    credentials: "include",
  });
  if (!response.ok) throw new Error("The handbook could not be loaded");
  return response.text();
}

// Gives every heading the id the server's headings list uses. It runs once
// per parse, on the tree, so repeated renders can't renumber repeats.
type HastNode = {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
};
const hastText = (node: HastNode): string =>
  node.type === "text"
    ? (node.value ?? "")
    : (node.children ?? []).map(hastText).join("");
function rehypeHeadingIds() {
  return (tree: HastNode) => {
    const seen = new Map<string, number>();
    const walk = (node: HastNode) => {
      if (node.type === "element" && /^h[1-6]$/.test(node.tagName ?? ""))
        node.properties = {
          ...node.properties,
          id: headingId(hastText(node), seen),
        };
      else node.children?.forEach(walk);
    };
    walk(tree);
  };
}

function components(): Components {
  const heading =
    (Tag: "h1" | "h2" | "h3" | "h4", className: string) =>
    ({ children, id = "" }: { children?: ReactNode; id?: string }) => {
      return (
        <Tag id={id} className={cn("group scroll-mt-4", className)}>
          {children}
          <a
            href={`#${id}`}
            aria-label="Link to this section"
            className="ml-1.5 text-(--fr-text-muted) no-underline opacity-0 hover:no-underline group-hover:opacity-100"
          >
            #
          </a>
        </Tag>
      );
    };
  return {
    h1: heading("h2", "mt-8 mb-2 font-[600] text-[17px] text-foreground"),
    h2: heading(
      "h2",
      "mt-8 mb-2 border-border border-t pt-6 font-[600] text-[15px] text-foreground first:mt-0 first:border-t-0 first:pt-0",
    ),
    h3: heading("h3", "mt-6 mb-1.5 font-[600] text-[13px] text-foreground"),
    h4: heading("h4", "mt-4 mb-1 font-[550] text-foreground"),
    p: ({ children }) => <p className="my-2.5">{children}</p>,
    ul: ({ children }) => (
      <ul className="my-2.5 list-disc space-y-1 pl-5 marker:text-(--fr-text-muted)">
        {children}
      </ul>
    ),
    ol: ({ children }) => (
      <ol className="my-2.5 list-decimal space-y-1 pl-5 marker:text-(--fr-text-muted)">
        {children}
      </ol>
    ),
    li: ({ children }) => <li className="pl-0.5">{children}</li>,
    strong: ({ children }) => (
      <strong className="font-[600] text-foreground">{children}</strong>
    ),
    blockquote: ({ children }) => (
      <blockquote className="my-3 rounded-(--fr-radius) border-tint border-l-2 bg-(--fr-input) px-3 py-0.5">
        {children}
      </blockquote>
    ),
    hr: () => <hr className="my-6 border-border" />,
    a: ({ href = "", children }) => {
      const target = handbookTarget(href);
      if (target?.slug)
        return (
          <Link
            to="/admin/docs/$slug"
            params={{ slug: target.slug }}
            hash={target.hash}
            className="text-tint"
          >
            {children}
          </Link>
        );
      if (target)
        return (
          <a href={`#${target.hash}`} className="text-tint">
            {children}
          </a>
        );
      const external = /^https?:/i.test(href);
      return (
        <a
          href={href}
          className="text-tint"
          {...(external ? { target: "_blank", rel: "noreferrer" } : {})}
        >
          {children}
        </a>
      );
    },
    code: ({ className, children }: ComponentProps<"code">) =>
      className?.startsWith("language-") ? (
        <code className={className}>{children}</code>
      ) : (
        <code className="rounded-[4px] bg-(--fr-input) px-1 py-px font-mono text-[11.5px] text-foreground">
          {children}
        </code>
      ),
    pre: ({ children }) => <CodeBlock>{children}</CodeBlock>,
    table: ({ children }) => (
      <div className="my-3 overflow-x-auto rounded-(--fr-radius) border border-border">
        <table className="w-full border-collapse text-left">{children}</table>
      </div>
    ),
    th: ({ children }) => (
      <th className="border-border border-b bg-(--fr-input) px-2.5 py-1.5 font-[550] text-foreground">
        {children}
      </th>
    ),
    td: ({ children }) => (
      <td className="border-border border-b px-2.5 py-1.5 align-top [tr:last-child>&]:border-b-0">
        {children}
      </td>
    ),
  };
}

function CodeBlock({ children }: { children?: ReactNode }) {
  const { copied, copy } = useCopy();
  const code = Children.toArray(children).map(textOf).join("");
  return (
    <div className="group relative my-3">
      <pre className="overflow-x-auto rounded-(--fr-radius) bg-(--fr-input) px-3 py-2.5 font-mono text-[11.5px] text-foreground leading-[1.6]">
        {children}
      </pre>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={copied ? "Copied" : "Copy code"}
        className="absolute top-1.5 right-1.5 opacity-0 focus-visible:opacity-100 group-hover:opacity-100"
        onClick={() => copy("code", code.replace(/\n$/, ""))}
      >
        {copied ? <Check /> : <Copy />}
      </Button>
    </div>
  );
}

function Sidebar({
  pages,
  current,
}: {
  pages: HandbookPageSummary[];
  current: string | undefined;
}) {
  return (
    <nav
      aria-label="Handbook pages"
      className="grid content-start gap-4 overflow-y-auto border-border border-r p-2.5 max-md:hidden"
    >
      {handbookAreas.map((area) => {
        const inArea = pages.filter((page) => page.area === area);
        if (inArea.length === 0) return null;
        return (
          <div key={area} className="grid gap-0.5">
            <span className="px-2 pb-1 text-(--fr-text-muted)">
              {areaLabels[area]}
            </span>
            {inArea.map((page) => (
              <Link
                key={page.slug}
                to="/admin/docs/$slug"
                params={{ slug: page.slug }}
                aria-current={page.slug === current ? "page" : undefined}
                className={cn(
                  "truncate rounded-sm px-2 py-1 text-muted-foreground no-underline hover:bg-button hover:text-foreground hover:no-underline",
                  page.slug === current && "bg-button text-foreground",
                )}
              >
                {page.title}
              </Link>
            ))}
          </div>
        );
      })}
    </nav>
  );
}

function MobilePicker({
  pages,
  current,
}: {
  pages: HandbookPageSummary[];
  current: string | undefined;
}) {
  const navigate = useNavigate();
  return (
    <label className="flex items-center gap-2 border-border border-b px-5 py-2 md:hidden">
      <span className="text-(--fr-text-muted)">Page</span>
      <select
        className="h-7 min-w-0 flex-1 rounded-sm bg-(--fr-input) px-2 text-foreground"
        value={current ?? ""}
        onChange={(event) =>
          void navigate({
            to: "/admin/docs/$slug",
            params: { slug: event.target.value },
          })
        }
      >
        {handbookAreas.map((area) => (
          <optgroup key={area} label={areaLabels[area]}>
            {pages
              .filter((page) => page.area === area)
              .map((page) => (
                <option key={page.slug} value={page.slug}>
                  {page.title}
                </option>
              ))}
          </optgroup>
        ))}
      </select>
    </label>
  );
}

function OnThisPage({ page }: { page: HandbookPage }) {
  const [active, setActive] = useState<string | null>(null);
  useEffect(() => {
    const targets = page.headings
      .map((heading) => document.getElementById(heading.id))
      .filter((element): element is HTMLElement => element !== null);
    if (targets.length === 0 || !("IntersectionObserver" in window)) return;
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.find((entry) => entry.isIntersecting);
        if (visible) setActive(visible.target.id);
      },
      { rootMargin: "0px 0px -70% 0px" },
    );
    for (const target of targets) observer.observe(target);
    return () => observer.disconnect();
  }, [page]);
  if (page.headings.length < 2) return null;
  return (
    <nav
      aria-label="On this page"
      className="sticky top-0 grid content-start gap-0.5 self-start p-5 pl-0 max-xl:hidden"
    >
      <span className="pb-1 text-(--fr-text-muted)">On this page</span>
      {page.headings.map((heading) => (
        <a
          key={heading.id}
          href={`#${heading.id}`}
          className={cn(
            "truncate py-0.5 text-muted-foreground no-underline hover:text-foreground hover:no-underline",
            heading.depth === 3 && "pl-3",
            active === heading.id && "text-foreground",
          )}
        >
          {heading.text}
        </a>
      ))}
    </nav>
  );
}

function Article({ slug }: { slug: string }) {
  const query = useQuery(handbookPageOptions(slug));
  const { copied, copy } = useCopy();
  const page = query.data;
  // Opening a link with #section scrolls there once the page has rendered.
  useEffect(() => {
    if (!page) return;
    const id = decodeURIComponent(window.location.hash.slice(1));
    if (id) document.getElementById(id)?.scrollIntoView();
  }, [page]);
  if (query.isError)
    return (
      <div className="p-5">
        <QueryError error={query.error} retry={() => query.refetch()} />
      </div>
    );
  if (!page)
    return (
      <div className="p-5">
        <Loading />
      </div>
    );
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_200px] gap-8 max-xl:grid-cols-1">
      <article className="min-w-0 max-w-[720px] px-8 py-6 text-muted-foreground leading-[1.7] max-sm:px-5">
        <header className="mb-6 grid gap-1.5">
          <span className="flex items-center gap-2 text-(--fr-text-muted)">
            {areaLabels[page.area]}
            {page.generated && <Badge variant="label">Generated</Badge>}
          </span>
          <h1 className="font-[600] text-[22px] text-foreground leading-tight">
            {page.title}
          </h1>
          {page.summary && <p className="text-[13px]">{page.summary}</p>}
          <div className="flex flex-wrap items-center gap-2 pt-1.5">
            <Button
              variant="secondary"
              size="sm"
              onClick={() =>
                copy(
                  "page",
                  `# ${page.title}\n\n${page.summary ? `${page.summary}\n\n` : ""}${page.markdown}\n`,
                )
              }
            >
              {copied === "page" ? <Check /> : <Copy />}
              {copied === "page" ? "Copied" : "Copy as Markdown"}
            </Button>
            <span className="text-(--fr-text-muted)">
              {page.source ? (
                <>
                  Agents read this page at{" "}
                  <code className="font-mono text-[11px]">{page.source}</code>
                </>
              ) : (
                "Built from the code each time it's opened."
              )}
            </span>
          </div>
        </header>
        <Markdown
          remarkPlugins={[remarkGfm]}
          rehypePlugins={[rehypeHeadingIds]}
          components={components()}
        >
          {page.markdown}
        </Markdown>
      </article>
      <OnThisPage page={page} />
    </div>
  );
}

function SearchResults({ q }: { q: string }) {
  const query = useQuery(handbookSearchOptions(q));
  if (q.trim().length < 2)
    return (
      <p className="p-8 text-(--fr-text-muted)">
        Type at least two characters to search.
      </p>
    );
  if (query.isError)
    return (
      <div className="p-5">
        <QueryError error={query.error} retry={() => query.refetch()} />
      </div>
    );
  if (!query.data)
    return (
      <div className="p-5">
        <Loading />
      </div>
    );
  const results = query.data.results;
  return (
    <section
      aria-label="Search results"
      className="grid max-w-[720px] content-start gap-3 px-8 py-6 max-sm:px-5"
    >
      <h2 className="font-[550] text-foreground">
        {results.length === 0
          ? `Nothing in the handbook mentions “${q}”`
          : results.length === 1
            ? `1 page mentions “${q}”`
            : `${results.length} pages mention “${q}”`}
      </h2>
      <ul className="grid overflow-hidden rounded-(--fr-radius) border border-border empty:hidden">
        {results.map((result) => (
          <li
            key={result.slug}
            className="border-border border-b last:border-b-0"
          >
            <Link
              to="/admin/docs/$slug"
              params={{ slug: result.slug }}
              hash={result.heading?.id}
              search={{}}
              className="grid gap-0.5 px-3 py-2.5 text-foreground no-underline hover:bg-button hover:no-underline"
            >
              <span className="flex items-baseline gap-2">
                <FileText
                  aria-hidden
                  className="size-3 shrink-0 self-center text-(--fr-text-muted)"
                />
                <strong className="font-[550]">{result.title}</strong>
                {result.heading && (
                  <span className="truncate text-muted-foreground">
                    › {result.heading.text}
                  </span>
                )}
                <span className="flex-1" />
                <span className="shrink-0 text-(--fr-text-muted) tabular-nums">
                  {result.matches} match{result.matches === 1 ? "" : "es"}
                </span>
              </span>
              <span className="line-clamp-2 pl-5 text-muted-foreground">
                {result.excerpt}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

function EmptyHandbook() {
  return (
    <div className="grid max-w-[520px] gap-2 p-8 text-muted-foreground leading-[1.6]">
      <h2 className="font-[550] text-foreground">No handbook pages yet</h2>
      <p>
        Add Markdown files to <code className="font-mono">docs/handbook</code>{" "}
        named like <code className="font-mono">20-billing.md</code>, with a{" "}
        <code className="font-mono">title</code>,{" "}
        <code className="font-mono">summary</code>,{" "}
        <code className="font-mono">area</code> and{" "}
        <code className="font-mono">order</code> in the frontmatter.
      </p>
    </div>
  );
}

export default function AdminDocsPage() {
  const params = useParams({ strict: false }) as { slug?: string };
  const search = useSearch({ strict: false }) as { q?: string };
  const navigate = useNavigate();
  const list = useQuery(handbookOptions);
  const { copied, copy } = useCopy();
  const pages = list.data?.pages ?? [];
  const slug = params.slug ?? pages[0]?.slug;
  const q = search.q ?? "";
  const known = !params.slug || pages.some((page) => page.slug === params.slug);
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <ListToolbar
        title="Docs"
        titleOnPhones={false}
        total={list.data ? pages.length : undefined}
        search={q}
        searchLabel="Search the handbook"
        onSearch={(value) =>
          void navigate({
            to: params.slug ? "/admin/docs/$slug" : "/admin/docs",
            params: params.slug ? { slug: params.slug } : {},
            search: value ? { q: value } : {},
          })
        }
      >
        <DocsTabs current="handbook" />
        <Button
          variant="secondary"
          onClick={() => copy("all", allMarkdown())}
          title="Every page as one Markdown document, for a coding agent's context"
        >
          {copied === "all" ? <Check /> : <Bot />}
          {/* Icon only on phones, where the tabs need the room. */}
          <span className="max-sm:sr-only">
            {copied === "all" ? "Copied" : "Copy all for an agent"}
          </span>
        </Button>
      </ListToolbar>
      {list.isError ? (
        <div className="p-5">
          <QueryError error={list.error} retry={() => list.refetch()} />
        </div>
      ) : list.isPending ? (
        <div className="p-5">
          <Loading />
        </div>
      ) : pages.length === 0 ? (
        <EmptyHandbook />
      ) : (
        <div className="grid min-h-0 flex-1 grid-cols-[220px_minmax(0,1fr)] max-md:grid-cols-1">
          <Sidebar pages={pages} current={q ? undefined : slug} />
          <div className="flex min-h-0 flex-col">
            <MobilePicker pages={pages} current={slug} />
            <div className="min-h-0 flex-1 overflow-y-auto">
              {q ? (
                <SearchResults q={q} />
              ) : !known ? (
                <div className="grid gap-2 p-8 text-muted-foreground">
                  <h2 className="flex items-center gap-2 font-[550] text-foreground">
                    <Search className="size-3.5" aria-hidden />
                    There's no page called “{params.slug}”
                  </h2>
                  <p>Pick a page from the list, or search the handbook.</p>
                </div>
              ) : slug ? (
                <Article key={slug} slug={slug} />
              ) : null}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
