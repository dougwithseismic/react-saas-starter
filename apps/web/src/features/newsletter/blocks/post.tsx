/*
 * The Newsletter post block (PRD 100, part A), on the newsletter's Post
 * system page: the post at the address, as the pages API sent it. Its
 * cover, title, subtitle, byline (authors linked to their pages, the date,
 * the reading time), topic chips, the body, then the part below the paywall
 * break: the words for a reader who passes its lock, or, when the server
 * sealed it, the break line and the paywall in place of the rest. The
 * server never sends sealed words, so there are none here to hide. Under
 * it, the signup.
 *
 * A podcast episode (PRD 122, part A) has its player under the cover, locked
 * when the reader doesn't pass a paid episode's lock. A post designed on the
 * canvas (PRD 146, part C) draws its design in place of the body, in the
 * site's styles (designed-post.tsx); it has no break.
 *
 * Glossary terms link in the body (PRD 96) from the terms the page sent;
 * the paid part skips the ones the body already linked. A post's poll
 * (PRD 120) comes after what the reader can read, before a sealed
 * paywall, as it does in the email. An admin looking at a draft or
 * scheduled post sees it marked as a preview. In the editor, with no post
 * at the address, it draws a sample issue with a break.
 *
 * Its parts (the topic chips, the post itself, the comments) are the Post
 * blocks' too (pieces.tsx, PRD 156 part B).
 */
import { useEditor } from "@craftjs/core";
import {
  breakCallToAction,
  markdownLinkedTerms,
  newsletterPath,
  type PublicPost,
  passes,
  paywallBreakLine,
  viewerFor,
} from "@repo/contracts";
import { useRouterState } from "@tanstack/react-router";
import { Lock } from "lucide-react";
import { type MouseEvent, type ReactNode, useMemo } from "react";
import { AnswerMarkdown } from "../../answers/markdown";
import { Comments } from "../../comments/section";
import "../../answers/answers.css";
import { useMarkdownTermLinks, useTermMatcher } from "../../glossary/links";
import { cx, PAD_Y, Section, WRAP } from "../../site/blocks/pages/shared";
import { SiteLink, useEditing, useSite } from "../../site/kit/editable";
import { useMediaImage } from "../../site/kit/media";
import { defineBlock } from "../../site/kit/ui";
import { useEditorViewing, usePagePaywalls } from "../../site/paywall/context";
import { FallbackPaywall, PaywallView } from "../../site/paywall/view";
import { DesignedPost } from "../designed-post";
import { NewsletterPostPoll } from "../poll";
import { newsletterBreakNode } from "./data";
import { EpisodeCard } from "./episode";
import { samplePaidBody, samplePost } from "./sample";
import {
  Byline,
  NewsletterNote,
  SignupCard,
  topicHref,
  useAddressLanguage,
} from "./shared";

export type NewsletterPostProps = {
  showCover?: boolean;
  showByline?: boolean;
  showTopics?: boolean;
  signup?: boolean;
  signupHeading?: string;
  signupText?: string;
};

type Sealed = NonNullable<PublicPost["sealed"]>;

/** The post a block shows, and where it comes from. */
export type ShownPost = {
  post: PublicPost;
  /** A draft or scheduled post only admins see. */
  preview: boolean;
  /** The made-up issue: in the editor only. */
  sample: boolean;
  /** The page's own (the address's, or the one the editor previews). */
  own: boolean;
};

/**
 * The post a block shows: the address's (or the one the editor previews
 * there, PRD 156 part B, the sample among them), else in the editor the
 * sample.
 */
export function usePostShown(): ShownPost | null {
  const { newsletter } = useSite();
  const editing = useEditing();
  if (newsletter?.kind === "post")
    return {
      post: newsletter.post,
      preview: newsletter.preview,
      sample: newsletter.post.id === samplePost.id,
      own: true,
    };
  return editing
    ? { post: samplePost, preview: false, sample: true, own: false }
    : null;
}

function Cover({ src, alt }: { src: string; alt: string }) {
  const attributes = useMediaImage(src, alt, {
    eager: true,
    sizes: "(max-width: 810px) 100vw, 860px",
  });
  return (
    <figure className="nl-cover">
      <img {...attributes} alt={alt} />
    </figure>
  );
}

/** "Paid subscribers only below this line", and what opens the rest. */
function BreakLine({ rule }: { rule?: Sealed["rule"] }) {
  return (
    <div className="nl-break">
      <p className="nl-break-line t-sm">
        <Lock size={14} aria-hidden="true" />
        {paywallBreakLine}
      </p>
      {rule && <p className="nl-break-cta t-h5">{breakCallToAction(rule)}</p>}
    </div>
  );
}

/**
 * The paywall the server chose for the break, from the page's paywalls (an
 * empty id is the fallback). It draws over the page when it's set to and
 * no other lock on the page already does.
 */
function SealedPaywall({ sealed, title }: { sealed: Sealed; title: string }) {
  const found = usePagePaywalls();
  const { query } = useEditor();
  const fill = useEditor((state) => ({
    fill: (state.nodes.ROOT?.data.props as { background?: string } | undefined)
      ?.background,
  })).fill;
  const { preview } = useSite();
  const editing = useEditing();
  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  });
  const lock = {
    node: newsletterBreakNode,
    rule: sealed.rule,
    paywall: sealed.paywall,
    lock: "block" as const,
    pageTitle: title,
    path: found?.path ?? pathname,
    preview: !!preview || editing,
  };
  const shown = sealed.paywall
    ? found?.paywalls.find((paywall) => paywall.id === sealed.paywall)
    : undefined;
  return (
    <div className="nl-sealed" data-sealed="">
      {shown ? (
        <PaywallView
          paywall={shown}
          lock={lock}
          resolver={query.getOptions().resolver}
          fadeTo={fill}
          overPage={!found?.dialog || found.dialog === newsletterBreakNode}
          home={found?.home}
        />
      ) : (
        <FallbackPaywall lock={lock} />
      )}
    </div>
  );
}

/** In the editor: the paywall as Viewing as draws it, else the fallback's preview. */
function EditorPaywall({ sealed, title }: { sealed: Sealed; title: string }) {
  const viewing = useEditorViewing();
  if (viewing)
    return (
      <div className="nl-sealed" data-sealed="">
        {viewing.paywall({
          rule: sealed.rule,
          paywall: sealed.paywall || null,
        })}
      </div>
    );
  return <SealedPaywall sealed={sealed} title={title} />;
}

/** In the editor, links in the post stay put. */
const stayInEditor = (event: MouseEvent) => {
  if ((event.target as HTMLElement).closest("a")) event.preventDefault();
};

/**
 * The post itself: the episode's player, the body (or its design), then
 * the part below the break, as the reader may see it: the paid words, or
 * the break line and the paywall in place of them. The poll comes after
 * what the reader can read. Newsletter post and the Post body block (PRD
 * 156, part B) both draw it.
 */
export function PostBodyParts({ shown }: { shown: ShownPost }) {
  const { post } = shown;
  const editing = useEditing();
  const viewing = useEditorViewing();
  // The sample's break opens as Viewing as says; a real post's is the
  // server's to open.
  const sampleOpens =
    shown.sample &&
    !!viewing &&
    passes(samplePost.sealed?.rule, viewerFor(viewing.viewing));
  const paidBody = shown.sample
    ? sampleOpens
      ? samplePaidBody
      : null
    : post.paidBody;
  const sealed = sampleOpens ? null : post.sealed;
  // Glossary terms (PRD 96): the first mention in the post links; the paid
  // part leaves out what the body already linked.
  const matcher = useTermMatcher();
  const body = post.body;
  const bodyLinks = useMarkdownTermLinks({});
  const linkedAbove = useMemo(
    () => (matcher && paidBody ? [...markdownLinkedTerms(body, matcher)] : []),
    [matcher, body, paidBody],
  );
  const paidLinks = useMarkdownTermLinks({ skip: linkedAbove });
  return (
    <>
      {post.episode && (
        <EpisodeCard
          episode={post.episode}
          title={post.title}
          editing={editing}
        />
      )}
      {post.design ? (
        <DesignedPost
          design={post.design}
          cards={post.cards}
          socials={post.socials}
        />
      ) : (
        <div className="nl-body">
          <AnswerMarkdown body={body} termLinks={bodyLinks} />
        </div>
      )}
      {paidBody !== null && (
        <>
          <BreakLine />
          <div className="nl-body nl-paid">
            <AnswerMarkdown body={paidBody} termLinks={paidLinks} />
          </div>
        </>
      )}
      {post.poll && (
        <NewsletterPostPoll
          postId={post.id}
          poll={post.poll}
          live={!editing && !shown.sample}
        />
      )}
      {paidBody === null && sealed ? (
        <>
          <BreakLine rule={sealed.rule} />
          {editing ? (
            <EditorPaywall sealed={sealed} title={post.title} />
          ) : (
            <SealedPaywall sealed={sealed} title={post.title} />
          )}
        </>
      ) : null}
    </>
  );
}

/** Marked for an admin looking at a draft or scheduled post. */
/**
 * The post's column (Newsletter post's and Post body's): links in it stay
 * in the editor, and a draft is marked as a preview.
 */
export function PostColumn({
  shown,
  as: Tag = "div",
  children,
}: {
  shown: ShownPost;
  as?: "div" | "article";
  children: ReactNode;
}) {
  const editing = useEditing();
  return (
    <Tag
      className="nl-post"
      onClickCapture={editing ? stayInEditor : undefined}
    >
      {shown.preview && (
        <p className="nl-preview" role="note">
          <strong>Preview: not published.</strong> Only admins see this post;
          everyone else gets “not found” until it's published.
        </p>
      )}
      {children}
    </Tag>
  );
}

/** Members' comments (PRD 101, part B), on a published post on the site. */
export function PostComments({ shown }: { shown: ShownPost }) {
  const editing = useEditing();
  if (shown.sample || shown.preview || editing) return null;
  return (
    <div className="nl-post-comments">
      <Comments kind="post" id={shown.post.id} />
    </div>
  );
}

/** The post's topics, each linked to the archive showing it. */
export function TopicChips({ topics }: { topics: PublicPost["topics"] }) {
  const language = useAddressLanguage();
  return (
    <ul className="nl-chips" aria-label="Topics">
      {topics.map((topic) => (
        <li key={topic.slug}>
          <SiteLink href={topicHref(topic.slug, language)} className="nl-chip">
            {topic.name}
          </SiteLink>
        </li>
      ))}
    </ul>
  );
}

function NewsletterPostView({
  showCover = true,
  showByline = true,
  showTopics = true,
  signup = true,
}: NewsletterPostProps) {
  const shown = usePostShown();
  const editing = useEditing();
  if (!shown) return null;
  const { post } = shown;
  return (
    <Section className="bg-white">
      <div className={cx(WRAP, PAD_Y)}>
        <PostColumn shown={shown} as="article">
          {shown.sample && editing && (
            <NewsletterNote>
              Each post's page shows its own post here, at {newsletterPath}
              /&lt;post&gt;. This is a sample issue, with a paywall break.
            </NewsletterNote>
          )}
          <header className="nl-head">
            {showTopics && post.topics.length > 0 && (
              <TopicChips topics={post.topics} />
            )}
            <h1 className="t-h2 nl-title">{post.title}</h1>
            {post.subtitle && (
              <p className="t-lg nl-subtitle">{post.subtitle}</p>
            )}
            {showByline && <Byline post={post} />}
          </header>
          {showCover && post.cover && (
            <Cover src={post.cover.src} alt={post.cover.alt} />
          )}
          <PostBodyParts shown={shown} />
        </PostColumn>
        {signup && (
          <SignupCard
            source="newsletter-post"
            heading="signupHeading"
            text="signupText"
            className="nl-post-signup"
          />
        )}
        <PostComments shown={shown} />
      </div>
    </Section>
  );
}

export const NewsletterPost = defineBlock(NewsletterPostView, {
  label: "Newsletter post",
  fields: [
    { type: "toggle", key: "showCover", label: "Cover", fallback: true },
    { type: "toggle", key: "showByline", label: "Byline", fallback: true },
    { type: "toggle", key: "showTopics", label: "Topics", fallback: true },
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
