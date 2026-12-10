/*
 * Previewing a post (PRD 156, part B): which post the page editor draws the
 * newsletter's Post page with, in a bar over the canvas, as the store's
 * pages are drawn with a product (PRD 156, part A1). Every post with a page
 * on the web is listed, drafts and scheduled ones too, with a made-up one
 * to design with. Nothing is saved: the choice is the address's `?post=`.
 * The canvas never gets a post's paid part: below the break it draws the
 * paywall a reader without it gets.
 */
import {
  newsletterPageSlugs,
  type Page,
  type PostPagePreview,
  postDay,
  postPath,
  postStatusLabels,
  type SiteNewsletter,
} from "@repo/contracts";
import { Tooltip } from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { Newspaper, Pencil, RotateCw } from "lucide-react";
import { useMemo } from "react";
import { samplePost, sampleSiteNewsletter } from "../newsletter/blocks/sample";
import { postPagePreviewOptions } from "../newsletter/queries";
import { linkClass, PreviewingBar, sampleChoice } from "./previewing-bar";
import { patchEditorSearch } from "./search";

const isPostPage = (page: Page) => page.slug === newsletterPageSlugs.post;

function usePreview(on: boolean) {
  const chosen = useSearch({
    strict: false,
    select: (search: { post?: string }) => search.post,
  });
  const sample = chosen === sampleChoice;
  const preview = useQuery({
    ...postPagePreviewOptions(sample ? undefined : chosen),
    enabled: on && !sample,
  });
  // The one chosen; none for the made-up one.
  const shown = sample ? undefined : (preview.data?.shown ?? undefined);
  return { shown, preview };
}

/**
 * What the editor's canvas gets as the Post page's post: the chosen one,
 * the made-up one (when chosen, or with none to show: no posts yet, the
 * demo viewer), and nothing on any other page.
 */
export function usePostPreview(page: Page): SiteNewsletter | undefined {
  const on = isPostPage(page);
  const { shown } = usePreview(on);
  return useMemo(
    () =>
      on
        ? shown
          ? { kind: "post", ...shown }
          : sampleSiteNewsletter
        : undefined,
    [on, shown],
  );
}

type Item = PostPagePreview["items"][number];

/**
 * The bar over the Post page's canvas: which post fills its fields in, to
 * change it, and links to its page and to edit it.
 */
export function PostPreviewBar({ page }: { page: Page }) {
  const navigate = useNavigate();
  const on = isPostPage(page);
  const { shown, preview } = usePreview(on);
  if (!on) return null;
  const items = preview.data?.items ?? [];
  const post = shown?.post ?? samplePost;
  const real = !!shown;
  // The posts didn't load: the canvas keeps the sample, and the bar says
  // so, with a way to try again.
  const failed = preview.isError && !real;
  const listed = real && items.find((item) => item.id === post.id);
  const detail = real
    ? [postDay(post.publishedAt), listed ? postStatusLabels[listed.status] : ""]
        .filter(Boolean)
        .join(" · ")
    : failed
      ? "Couldn't load your posts"
      : `${postDay(post.publishedAt)} · made up, to design with`;
  const choice = (item: Item) => ({
    value: item.slug,
    title: item.title,
    detail: postStatusLabels[item.status],
  });
  const published = items.filter((item) => item.status === "published");
  const others = items.filter((item) => item.status !== "published");
  return (
    <PreviewingBar
      source="post"
      value={real ? post.slug : sampleChoice}
      label={real ? post.title : "Sample post"}
      detail={detail}
      image={post.cover?.src}
      icon={<Newspaper aria-hidden className="size-4" />}
      tooltip="The post this page is filled in with: blue words on the canvas come from it and its first author. Nothing is saved."
      noun="posts"
      groups={[
        {
          choices: [
            {
              value: sampleChoice,
              title: "Sample post",
              detail: "Made up, to design with",
            },
          ],
        },
        { heading: "Published", choices: published.map(choice) },
        {
          heading: "Drafts, scheduled and archived",
          choices: others.map(choice),
        },
      ]}
      footer={
        failed
          ? "Couldn't load your posts. Try again from the bar."
          : preview.isSuccess && items.length === 0
            ? "No posts yet: write one in Admin → Newsletter."
            : undefined
      }
      onChoose={(next) => patchEditorSearch(navigate, { post: next })}
      open={
        real
          ? { href: postPath(post.slug), label: "Open this post's page" }
          : undefined
      }
      edit={
        failed ? (
          <Tooltip content="Try loading your posts again" side="bottom">
            <button
              type="button"
              aria-label="Try loading your posts again"
              className={linkClass}
              onClick={() => preview.refetch()}
            >
              <RotateCw aria-hidden className="size-3.5" />
            </button>
          </Tooltip>
        ) : real ? (
          <Tooltip content="Edit this post" side="bottom">
            <Link
              to="/admin/newsletter/$postId"
              params={{ postId: post.id }}
              target="_blank"
              aria-label="Edit this post"
              className={linkClass}
            >
              <Pencil aria-hidden className="size-3.5" />
            </Link>
          </Tooltip>
        ) : undefined
      }
    />
  );
}
