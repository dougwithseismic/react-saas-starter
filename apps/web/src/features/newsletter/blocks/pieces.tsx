/*
 * The Post blocks (PRD 156, part B): a post's parts as blocks of their own,
 * for designing the newsletter's Post page with its fields, as the event's
 * and the product's blocks are for theirs. Authors (every author, as a
 * byline or as cards with their bios), Topics (the chips, each linked to
 * the archive showing it), Post body (the post itself: the free part,
 * then the paid part or the paywall, as Newsletter post draws it) and
 * Comments (members' comments on it, under the signup as Newsletter post
 * has them).
 *
 * Each shows the page's post (the address's, or the one the editor
 * previews), else, in the editor, the sample with a note. On the site a
 * block whose post lacks what it shows isn't drawn; in the editor it shows
 * faded with the reason, as a layer bound to an empty field does.
 */
import { authorPath, hiddenNote, type PublicPost } from "@repo/contracts";
import type { ReactNode } from "react";
import { SiteLink, useEditing } from "../../site/kit/editable";
import { PiecePlaced } from "../../site/kit/piece-placed";
import { defineBlock } from "../../site/kit/ui";
import {
  CommentsOnPost,
  PostBodyParts,
  PostColumn,
  type ShownPost,
  TopicChips,
  usePostShown,
} from "./post";
import { Avatar, Byline, NewsletterNote } from "./shared";

/**
 * A Post block: its post's part, drawn by `children`, or nothing on the
 * site when there's no post or `hides` gives a reason ("has no topics").
 */
function PostPiece({
  hides,
  narrow,
  children,
}: {
  hides?: (post: PublicPost) => string | null;
  narrow?: boolean;
  children: (shown: ShownPost) => ReactNode;
}) {
  const editing = useEditing();
  const shown = usePostShown();
  if (!shown) return null;
  const reason = hides?.(shown.post) ?? null;
  if (reason && !editing) return null;
  return (
    <PiecePlaced
      className="nl-piece"
      narrow={narrow}
      note={
        shown.own ? null : (
          <NewsletterNote>
            This shows a sample post. On the Post page, it shows each post's
            own.
          </NewsletterNote>
        )
      }
      hidden={reason ? hiddenNote([reason], "post") : undefined}
    >
      {children(shown)}
    </PiecePlaced>
  );
}

/** Each author as a card: their photo, name (to their page), role and bio. */
function AuthorCards({ authors }: { authors: PublicPost["authors"] }) {
  return (
    <ul className="nl-authors">
      {authors.map((author) => (
        <li key={author.slug} className="nl-author">
          <Avatar author={author} />
          <span className="min-w-0">
            <p className="nl-author-name">
              <SiteLink href={authorPath(author.slug)} rel="author">
                {author.name}
              </SiteLink>
            </p>
            {author.role && (
              <p className="nl-author-role t-sm">{author.role}</p>
            )}
            {author.bio && <p className="nl-author-bio t-sm">{author.bio}</p>}
          </span>
        </li>
      ))}
    </ul>
  );
}

export type PostAuthorsProps = { look?: "byline" | "cards" };

function PostAuthorsView({ look = "byline" }: PostAuthorsProps) {
  return (
    <PostPiece
      narrow={look === "byline"}
      // The byline keeps the date and reading time without an author.
      hides={(post) =>
        look === "cards" && !post.authors.length ? "has no authors" : null
      }
    >
      {({ post }) =>
        look === "cards" ? (
          <AuthorCards authors={post.authors} />
        ) : (
          <Byline post={post} />
        )
      }
    </PostPiece>
  );
}

export const PostAuthors = defineBlock(PostAuthorsView, {
  label: "Authors",
  fields: [
    {
      type: "choice",
      key: "look",
      label: "Look",
      options: [
        ["byline", "Byline, with the date"],
        ["cards", "Cards, with bios"],
      ],
    },
  ],
});

function PostTopicsView() {
  return (
    <PostPiece
      narrow
      hides={(post) => (post.topics.length ? null : "has no topics")}
    >
      {({ post }) => <TopicChips topics={post.topics} />}
    </PostPiece>
  );
}

export const PostTopics = defineBlock(PostTopicsView, {
  label: "Topics",
  fields: [],
});

/** The post itself, with its preview mark for a draft. */
function PostBodyView() {
  return (
    <PostPiece narrow>
      {(shown) => (
        <PostColumn shown={shown}>
          <PostBodyParts shown={shown} />
        </PostColumn>
      )}
    </PostPiece>
  );
}

export const PostBody = defineBlock(PostBodyView, {
  label: "Post body",
  fields: [],
});

/**
 * Members' comments on the post: on the site, its published post's; in
 * the editor, which doesn't load them, a note where they go. A draft's
 * preview has none.
 */
function PostCommentsView() {
  const editing = useEditing();
  const shown = usePostShown();
  if (!editing && shown?.preview) return null;
  return (
    <PostPiece narrow>
      {(shown) =>
        editing ? (
          <NewsletterNote>
            Members' comments on the post show here on the site.
          </NewsletterNote>
        ) : (
          <CommentsOnPost shown={shown} />
        )
      }
    </PostPiece>
  );
}

export const PostComments = defineBlock(PostCommentsView, {
  label: "Comments",
  fields: [],
});
