/*
 * What the newsletter's blocks share (PRD 100, part A): who wrote a post and
 * when, the signup under a post and on the archive (the audience's own
 * email form, so a signup is confirmed from an email like every other), and
 * the notes the editor shows where a visitor would see something else.
 */
import { authorPath, episodeLength, type PostCard } from "@repo/contracts";
import { useRouterState } from "@tanstack/react-router";
import { Podcast, TriangleAlert } from "lucide-react";
import { Fragment, type ReactNode } from "react";
import { formatDay } from "../../answers/format";
import { EmailForm } from "../../audience/email-form";
import { signup } from "../../site/blocks/audience";
import { cx } from "../../site/blocks/pages/shared";
import { EText, SiteLink, useEditing, useSite } from "../../site/kit/editable";
import { addressLanguage, archivePath } from "./data";
import { AfterSignup } from "./recommended";
import "./newsletter.css";

/** The archive filtered to a topic, in the language given. */
export const topicHref = (slug: string, language: string | null = null) =>
  `${archivePath(language)}?topic=${encodeURIComponent(slug)}`;

/**
 * The page's language when it's one of the site's other ones (part C2),
 * from its address: links stay in it. Null in the default language and in
 * the editor.
 */
export function useAddressLanguage() {
  const { language } = useSite();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  return addressLanguage(pathname, language);
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");

function Avatar({ author }: { author: PostCard["authors"][number] }) {
  return author.photoUrl ? (
    <img
      src={author.photoUrl}
      alt=""
      width={40}
      height={40}
      loading="lazy"
      className="nl-avatar"
    />
  ) : (
    <span className="nl-avatar" data-initials="">
      {initials(author.name)}
    </span>
  );
}

/** "A, B and C", each part drawn by `draw`. */
export function joined<T>(
  items: readonly T[],
  draw: (item: T) => ReactNode,
  last = " and ",
) {
  return items.map((item, index) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: a fixed list, in order
    <Fragment key={index}>
      {index > 0 && (index === items.length - 1 ? last : ", ")}
      {draw(item)}
    </Fragment>
  ));
}

/**
 * The date and reading time: "24 Nov 2026 · 4 min read", or an episode's
 * length (PRD 122): "24 Nov 2026 · Episode, 45 min".
 */
export function PostWhen({ post }: { post: PostCard }) {
  return (
    <>
      <time dateTime={post.publishedAt}>{formatDay(post.publishedAt)}</time>
      <span aria-hidden="true"> · </span>
      <span className="nl-sr">, </span>
      {post.episodeSeconds ? (
        <span className="nl-ep-badge">
          <Podcast size={14} aria-hidden="true" />
          Episode, {episodeLength(post.episodeSeconds)}
        </span>
      ) : (
        `${post.readingMinutes} min read`
      )}
    </>
  );
}

/** Who wrote it, linked to their author pages, and when. */
export function Byline({ post }: { post: PostCard }) {
  const { authors } = post;
  return (
    <div className="nl-byline">
      {authors.length > 0 && (
        <span className="nl-avatars" aria-hidden="true">
          {authors.map((author) => (
            <Avatar key={author.slug} author={author} />
          ))}
        </span>
      )}
      <p className="nl-byline-text t-sm">
        {authors.length > 0 && (
          <span className="nl-byline-names">
            By{" "}
            {joined(authors, (author) => (
              <SiteLink href={authorPath(author.slug)} rel="author">
                {author.name}
              </SiteLink>
            ))}
          </span>
        )}
        <span>
          <PostWhen post={post} />
        </span>
      </p>
    </div>
  );
}

/** In the editor only: what a block stands in for, or why it's empty. */
export function NewsletterNote({
  children,
  warn,
  action = { label: "Open Admin → Newsletter", href: "/admin/newsletter" },
}: {
  children: ReactNode;
  warn?: boolean;
  /** Where the note's link goes in the admin, as StoreNote's. */
  action?: { label: string; href: string };
}) {
  return (
    <p className="nl-note t-sm" data-warn={warn || undefined}>
      {warn && (
        <TriangleAlert
          size={15}
          className="mt-0.5 flex-none"
          aria-hidden="true"
        />
      )}
      <span className="min-w-0 flex-1">{children}</span>
      <a href={action.href} target="_blank" rel="noreferrer">
        {action.label}
      </a>
    </p>
  );
}

/** The line beside the button, stored with each signup as its consent. */
export const newsletterConsent =
  "Send me the newsletter by email. I can unsubscribe in one click, any time.";

/**
 * The signup: the audience's email form in the newsletter card's light
 * tone, its heading (and text) the block's own props, edited in place.
 * `source` tags the signups in Admin → Audience. Once someone subscribes,
 * the first few recommendations (part C2) show under it.
 */
export function SignupCard({
  source,
  heading,
  text,
  className,
}: {
  source: string;
  /** Prop paths of the block's heading and optional text. */
  heading: string;
  text?: string;
  className?: string;
}) {
  const editing = useEditing();
  return (
    <div
      className={cx("mk-news nl-signup", className)}
      data-news="light"
      data-layout="card"
    >
      <EText
        path={heading}
        as="h2"
        multiline
        placeholder="Heading"
        className="t-h3 mk-news-title"
      />
      {text && (
        <EText
          path={text}
          as="p"
          multiline
          placeholder="A line on what they'll get"
          className="t-body mk-news-text"
        />
      )}
      <EmailForm
        tone="light"
        layout="pill"
        editing={editing}
        placeholder="you@example.com"
        buttonText="Subscribe"
        send={signup(source, newsletterConsent)}
        className="mk-news-form mk-news-form-light nl-signup-form"
        note={<p className="t-sm mk-news-note">{newsletterConsent}</p>}
        after={<AfterSignup />}
      />
    </div>
  );
}
