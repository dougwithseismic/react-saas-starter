/*
 * The Newsletter archive block (PRD 100, part A), on the newsletter's
 * Archive system page at /newsletter: its heading and intro, a search box
 * and topic chips (kept in the address as `q` and `topic`, so a filtered
 * archive can be shared and survives a reload), the published posts newest
 * first as cards, Load more, the RSS feed's link and the signup.
 *
 * On the archive's own address the first page comes with the page; a
 * search, a topic or the block on another page is fetched (the loader does
 * it first, for the server render). In the editor, with nothing published
 * yet, it shows sample posts so the design can be seen.
 */
import {
  type Archive,
  newsletterFeedPath,
  type PostCard,
  postPath,
} from "@repo/contracts";
import { keepPreviousData, useInfiniteQuery } from "@tanstack/react-query";
import { useRouter, useRouterState } from "@tanstack/react-router";
import { Rss, Search, X } from "lucide-react";
import {
  type FormEvent,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { cx, PAD_Y, Section, WRAP } from "../../site/blocks/pages/shared";
import { EText, SiteLink, useEditing, useSite } from "../../site/kit/editable";
import { useMediaImage } from "../../site/kit/media";
import { defineBlock } from "../../site/kit/ui";
import {
  type ArchiveFilters,
  archiveFilters,
  archivePagesOptions,
  filtered as isFiltered,
  loadedPosts,
} from "./data";
import { sampleArchive } from "./sample";
import {
  joined,
  NewsletterNote,
  PostWhen,
  SignupCard,
  useAddressLanguage,
} from "./shared";

export type NewsletterArchiveProps = {
  heading?: string;
  intro?: string;
  /** The search box; on unless turned off. */
  search?: boolean;
  /** The topic chips; on unless turned off. */
  topics?: boolean;
  signup?: boolean;
  signupHeading?: string;
  signupText?: string;
};

const filterKeys = ["q", "topic"] as const;

/** Only the filters that are set, so equal filters share a cache entry. */
const tidy = ({ q, topic }: ArchiveFilters): ArchiveFilters =>
  archiveFilters(
    new URLSearchParams({
      ...(q ? { q } : {}),
      ...(topic ? { topic } : {}),
    }).toString(),
  );

/**
 * The archive's search and topic: in the address on the site; in the
 * editor, kept on the canvas. Off (neither search nor topics shown), none.
 */
function useFilters(on: boolean) {
  const editing = useEditing();
  const router = useRouter();
  const search = useRouterState({ select: (s) => s.location.searchStr });
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const [local, setLocal] = useState<ArchiveFilters>({});
  const fromUrl = useMemo(() => archiveFilters(search), [search]);
  const filters: ArchiveFilters = !on ? {} : editing ? local : fromUrl;
  /** The address with these filters, keeping any other parameters. */
  const hrefFor = (next: ArchiveFilters) => {
    const params = new URLSearchParams(search);
    for (const key of filterKeys) params.delete(key);
    const { q, topic } = tidy(next);
    if (q) params.set("q", q);
    if (topic) params.set("topic", topic);
    const query = params.toString();
    return `${pathname}${query ? `?${query}` : ""}`;
  };
  const set = (next: ArchiveFilters) => {
    if (editing) return setLocal(tidy(next));
    void router.navigate({
      href: hrefFor(next),
      replace: true,
      resetScroll: false,
      viewTransition: false,
    });
  };
  return { filters, set, hrefFor };
}

/** The sample archive, searched and filtered as the server would. */
function sampleFor(filters: ArchiveFilters): Archive {
  const q = filters.q?.toLowerCase();
  const posts = sampleArchive.posts.filter(
    (post) =>
      (!filters.topic ||
        post.topics.some((topic) => topic.slug === filters.topic)) &&
      (!q || `${post.title} ${post.subtitle}`.toLowerCase().includes(q)),
  );
  return { ...sampleArchive, posts, matching: posts.length };
}

function CardCover({ cover }: { cover: NonNullable<PostCard["cover"]> }) {
  const attributes = useMediaImage(cover.src, cover.alt, {
    sizes: "(max-width: 480px) 100vw, (max-width: 810px) 50vw, 400px",
  });
  return (
    <div className="nl-card-cover">
      <img {...attributes} alt={cover.alt} />
    </div>
  );
}

function PostTile({
  post,
  heading: Heading,
}: {
  post: PostCard;
  heading: "h2" | "h3";
}) {
  return (
    <article className="nl-card">
      {post.cover && <CardCover cover={post.cover} />}
      <div className="nl-card-text">
        {post.paid && <span className="nl-badge t-sm">Paid</span>}
        <Heading className="t-h5 nl-card-title">
          <SiteLink
            href={post.path ?? postPath(post.slug)}
            className="nl-card-link"
          >
            {post.title}
          </SiteLink>
        </Heading>
        {post.subtitle && (
          <p className="t-sm nl-card-subtitle">{post.subtitle}</p>
        )}
        <p className="t-sm nl-card-meta">
          {post.authors.length > 0 && (
            <>
              <span>{joined(post.authors, (author) => author.name)}</span>
              <span aria-hidden="true"> · </span>
              <span className="nl-sr">, </span>
            </>
          )}
          <PostWhen post={post} />
        </p>
      </div>
    </article>
  );
}

function SearchBox({
  value,
  onSearch,
}: {
  value: string;
  onSearch: (q: string) => void;
}) {
  const id = useId();
  const [text, setText] = useState(value);
  // A new address (back, a shared link, Clear) shows its own search.
  useEffect(() => setText(value), [value]);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onSearch(text);
  };
  return (
    <search>
      <form className="nl-search" onSubmit={submit}>
        <label htmlFor={id} className="nl-sr">
          Search the newsletter
        </label>
        <Search size={16} aria-hidden="true" className="nl-search-icon" />
        <input
          id={id}
          type="search"
          name="q"
          value={text}
          maxLength={100}
          placeholder="Search posts"
          autoComplete="off"
          onChange={(event) => setText(event.target.value)}
        />
        {value && (
          <button
            type="button"
            className="nl-search-clear"
            aria-label="Clear the search"
            onClick={() => onSearch("")}
          >
            <X size={14} aria-hidden="true" />
          </button>
        )}
        <button type="submit" className="nl-search-go">
          Search
        </button>
      </form>
    </search>
  );
}

function NewsletterArchiveView({
  heading,
  search: showSearch = true,
  topics: showTopics = true,
  signup = true,
}: NewsletterArchiveProps) {
  const editing = useEditing();
  const { newsletter } = useSite();
  const language = useAddressLanguage();
  const archive = newsletter?.kind === "archive" ? newsletter.archive : null;
  const { filters, set, hrefFor } = useFilters(showSearch || showTopics);
  const filtered = isFiltered(filters);
  // In the editor, nothing published yet: the sample stands in.
  const base = useInfiniteQuery({
    ...archivePagesOptions({}),
    enabled: editing && !archive,
  });
  const sample = editing && !archive && base.data?.pages[0]?.matching === 0;
  const paged = useInfiniteQuery({
    ...archivePagesOptions(filters, language),
    enabled: !sample,
    placeholderData: keepPreviousData,
    initialData:
      archive && !filtered ? { pages: [archive], pageParams: [0] } : undefined,
  });
  const pages: Archive[] = sample
    ? [sampleFor(filters)]
    : (paged.data?.pages ?? []);
  const first = pages[0];
  const posts = pages.flatMap((page) => page.posts);
  const matching = first?.matching ?? 0;
  const topicList = (sample ? sampleArchive : (archive ?? first))?.topics ?? [];
  const pending = !sample && (paged.isPending || (editing && base.isPending));
  // Focus moves to the first new card after Load more, for keyboards.
  const list = useRef<HTMLUListElement>(null);
  const before = useRef<number | null>(null);
  useEffect(() => {
    if (before.current === null || posts.length <= before.current) return;
    const links = list.current?.querySelectorAll<HTMLElement>(".nl-card-link");
    links?.[before.current]?.focus();
    before.current = null;
  }, [posts.length]);
  // Off its own page, an archive with nothing in it isn't shown.
  if (!editing && !archive && !pending && posts.length === 0 && !filtered)
    return null;
  const cardHeading = heading || editing ? "h3" : "h2";
  return (
    <Section className="bg-white">
      <div className={cx(WRAP, PAD_Y)}>
        <header className="nl-archive-head">
          <EText
            path="heading"
            as={archive ? "h1" : "h2"}
            multiline
            placeholder="Heading"
            className="t-h2"
          />
          <EText
            path="intro"
            as="p"
            multiline
            placeholder="A line on what the newsletter is about"
            className="t-lg nl-archive-intro"
          />
          <a
            href={newsletterFeedPath}
            className="nl-rss t-sm"
            onClick={editing ? (event) => event.preventDefault() : undefined}
          >
            <Rss size={14} aria-hidden="true" />
            RSS feed
          </a>
        </header>
        {editing && sample && (
          <NewsletterNote>
            No posts are published yet, so this shows sample posts. Visitors see
            the published ones, newest first.
          </NewsletterNote>
        )}
        {(showSearch || (showTopics && topicList.length > 0)) && (
          <div className="nl-tools">
            {showSearch && (
              <SearchBox
                value={filters.q ?? ""}
                onSearch={(q) => set({ ...filters, q })}
              />
            )}
            {showTopics && topicList.length > 0 && (
              <ul className="nl-chips" aria-label="Topics">
                <li>
                  <SiteLink
                    href={hrefFor({ q: filters.q })}
                    className="nl-chip"
                    aria-current={!filters.topic ? "true" : undefined}
                    onClick={(event) => {
                      event.preventDefault();
                      set({ q: filters.q });
                    }}
                  >
                    All
                  </SiteLink>
                </li>
                {topicList.map((topic) => (
                  <li key={topic.slug}>
                    <SiteLink
                      href={hrefFor({ ...filters, topic: topic.slug })}
                      className="nl-chip"
                      aria-current={
                        filters.topic === topic.slug ? "true" : undefined
                      }
                      onClick={(event) => {
                        event.preventDefault();
                        set({ ...filters, topic: topic.slug });
                      }}
                    >
                      {topic.name}
                      <span className="nl-chip-count">
                        <span className="nl-sr">, </span>
                        {topic.count}
                        <span className="nl-sr">
                          {topic.count === 1 ? " post" : " posts"}
                        </span>
                      </span>
                    </SiteLink>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        {!pending && (posts.length > 0 || filtered) && (
          <p className="nl-count t-sm" aria-live="polite">
            {filtered
              ? matching === 1
                ? "1 post matches"
                : `${matching} posts match`
              : matching === 1
                ? "1 post"
                : `${matching} posts`}
          </p>
        )}
        {posts.length > 0 ? (
          <ul ref={list} className="nl-grid">
            {posts.map((post) => (
              <li key={post.slug} className="flex min-w-0">
                <PostTile post={post} heading={cardHeading} />
              </li>
            ))}
          </ul>
        ) : pending ? (
          editing ? (
            <NewsletterNote>Loading posts…</NewsletterNote>
          ) : null
        ) : paged.isError && !sample ? (
          <div className="nl-empty">
            <p className="t-body">The posts didn't load. Try again.</p>
            <button
              type="button"
              className="site-btn"
              data-variant="outline-dark"
              onClick={() => void paged.refetch()}
            >
              Try again
            </button>
          </div>
        ) : filtered ? (
          <div className="nl-empty">
            <p className="t-body">No posts match.</p>
            <button type="button" className="nl-clear" onClick={() => set({})}>
              Clear the search and topic
            </button>
          </div>
        ) : (
          <div className="nl-empty">
            <p className="t-body">
              No issues yet. Subscribe to get the first one by email.
            </p>
          </div>
        )}
        {!sample && posts.length > 0 && paged.hasNextPage && (
          <div className="nl-more">
            <p className="t-sm" aria-live="polite">
              Showing {loadedPosts(pages)} of {matching}
            </p>
            <button
              type="button"
              className="site-btn"
              data-variant="outline-dark"
              disabled={paged.isFetchingNextPage}
              onClick={() => {
                before.current = posts.length;
                void paged.fetchNextPage();
              }}
            >
              {paged.isFetchingNextPage ? "Loading…" : "Load more"}
            </button>
          </div>
        )}
        {signup && (
          <SignupCard
            source="newsletter"
            heading="signupHeading"
            text="signupText"
            className="nl-archive-signup"
          />
        )}
      </div>
    </Section>
  );
}

export const NewsletterArchive = defineBlock(NewsletterArchiveView, {
  label: "Newsletter archive",
  fields: [
    { type: "text", key: "heading", label: "Heading", multiline: true },
    { type: "text", key: "intro", label: "Intro", multiline: true },
    { type: "toggle", key: "search", label: "Search", fallback: true },
    { type: "toggle", key: "topics", label: "Topics", fallback: true },
    { type: "toggle", key: "signup", label: "Signup", fallback: true },
    {
      type: "text",
      key: "signupHeading",
      label: "Signup heading",
      multiline: true,
    },
    {
      type: "text",
      key: "signupText",
      label: "Signup text",
      multiline: true,
    },
  ],
});
