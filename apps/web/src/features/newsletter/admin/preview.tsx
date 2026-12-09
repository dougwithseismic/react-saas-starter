/*
 * The post editor's preview (PRD 100, part A): the email as subscribers get
 * it, drawn by the server in the email brand (PRD 145), with its free copy
 * when there's a paywall break; and the post as its page shows it. Both
 * follow the editor as it's typed, a moment behind. A post designed on the
 * canvas (PRD 146, part C) previews its design in both.
 */
import {
  type EmailCopy,
  type EmailTree,
  emailCardLookupResultSchema,
  emailSocialNetworks,
  emailTreeCards,
  episodeLength,
  fromAddress,
  hasPaidPart,
  type NewsletterEmailPreview,
  type NewsletterSettings,
  newsletterEmailHtmlSchema,
  type PostInput,
  paidEpisode,
  paywallBreakLine,
  plainEmailMarkdown,
  postPath,
  showsOnWeb,
  subjectOf,
} from "@repo/contracts";
import { Alert, Button, Segmented, SegmentedItem } from "@repo/ui";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ExternalLink, LockKeyhole, Podcast } from "lucide-react";
import { QueryError } from "../../../components/query-state";
import { post } from "../../../lib/api";
import { AnswerMarkdown } from "../../answers/markdown";
import { emailDesignOptions } from "../../email/queries";
import { DesignedPost } from "../designed-post";
import { newsletterApi, newsletterKey } from "../queries";
import { useSettled } from "./shared";
import "../../site/kit/site.css";
import "../../answers/answers.css";
import "../blocks/newsletter.css";

/** What the preview reads from the editor's draft. */
export type PreviewDraft = Pick<
  PostInput,
  | "title"
  | "subtitle"
  | "cover"
  | "body"
  | "paidBody"
  | "access"
  | "subject"
  | "preheader"
  | "slug"
  | "delivery"
  | "episode"
  | "poll"
  | "design"
>;

/** What the server draws the email from: the draft as it sends it. */
function previewRequest(
  draft: PreviewDraft,
  authors: string[],
  copy: EmailCopy,
): NewsletterEmailPreview {
  const paid = hasPaidPart(draft);
  return {
    post: {
      title: draft.title,
      subtitle: draft.subtitle,
      cover: draft.cover?.src.trim() ? draft.cover : null,
      body: draft.body,
      paidBody: paid ? draft.paidBody : "",
      access: paid ? draft.access : null,
      preheader: draft.preheader,
      authors,
      episode: draft.episode && {
        duration: draft.episode.duration,
        paid: paidEpisode(draft),
      },
      poll: draft.poll && {
        question: draft.poll.question,
        answers: draft.poll.answers.map((answer) => ({ label: answer.label })),
        multiple: draft.poll.multiple,
        closesAt: draft.poll.closesAt,
        results: draft.poll.results,
      },
      design: draft.design ?? null,
    },
    webPath: showsOnWeb(draft.delivery) ? postPath(draft.slug) : null,
    copy: paid ? copy : "full",
  };
}

/** The email in a sandboxed frame, under the inbox line it arrives with. */
export function EmailPreview({
  draft,
  authors,
  settings,
  siteName,
  copy,
  onCopyChange,
}: {
  draft: PreviewDraft;
  authors: string[];
  settings: NewsletterSettings | undefined;
  siteName: string;
  copy: EmailCopy;
  onCopyChange: (copy: EmailCopy) => void;
}) {
  const settled = useSettled(draft);
  const paid = hasPaidPart(settled);
  // Drawn by the server in the email brand (PRD 145), as the test send
  // fills it; the last one stays up while the next is drawn.
  const request = previewRequest(settled, authors, copy);
  const email = useQuery({
    queryKey: [...newsletterKey, "email-preview", request],
    queryFn: () =>
      post(
        `${newsletterApi}/email-preview`,
        newsletterEmailHtmlSchema,
        request,
      ),
    placeholderData: keepPreviousData,
    staleTime: 60_000,
  });
  // Links open in a new tab, out of the preview's sandbox.
  const html = email.data?.html.replace(
    "<head>",
    '<head><base target="_blank">',
  );
  const from = settings?.domain
    ? fromAddress(settings, siteName)
    : `${settings?.fromName || siteName} (set your sending domain in Sending)`;
  const preview =
    settled.preheader.trim() ||
    settled.subtitle.trim() ||
    "The inbox shows the post's first words.";
  return (
    <div className="grid gap-3">
      {paid && (
        <Segmented
          type="single"
          aria-label="Which copy"
          value={copy}
          onValueChange={(value) => value && onCopyChange(value as EmailCopy)}
        >
          <SegmentedItem value="full">Paid subscribers</SegmentedItem>
          <SegmentedItem value="free">Free subscribers</SegmentedItem>
        </Segmented>
      )}
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 rounded-md bg-(--fr-input) px-3 py-2.5">
        <dt className="text-muted-foreground">From</dt>
        <dd className="truncate text-foreground">{from}</dd>
        <dt className="text-muted-foreground">Subject</dt>
        <dd className="truncate font-[550] text-foreground">
          {subjectOf(settled) || "Untitled"}
        </dd>
        <dt className="text-muted-foreground">Preview</dt>
        <dd className="truncate text-foreground">{preview}</dd>
      </dl>
      {email.isError && !html ? (
        <QueryError error={email.error} retry={() => email.refetch()} />
      ) : (
        <iframe
          title={
            paid && copy === "free"
              ? "The email free subscribers get"
              : "The email subscribers get"
          }
          srcDoc={html ?? ""}
          aria-busy={email.isFetching}
          sandbox="allow-popups allow-popups-to-escape-sandbox"
          className="h-[640px] w-full rounded-md border border-(--fr-card-border) bg-white"
        />
      )}
      <p className="text-muted-foreground leading-[1.5]">
        {paid && copy === "free"
          ? "Free subscribers get everything above the break, then the call to upgrade. The words below it aren't in their email."
          : "Links are swapped for tracked ones when it sends. Unsubscribe and Manage go to each subscriber's own page."}
      </p>
    </div>
  );
}

/** A design as its page draws it, with its cards and the brand's links. */
function DesignedPreview({ design }: { design: EmailTree }) {
  const wanted = emailTreeCards(design).map(({ kind, ref }) => ({ kind, ref }));
  const cards = useQuery({
    queryKey: [...newsletterKey, "design-cards", wanted],
    queryFn: () =>
      post("/api/admin/email/cards", emailCardLookupResultSchema, {
        cards: wanted,
      }),
    enabled: wanted.length > 0,
    placeholderData: keepPreviousData,
    staleTime: 60_000,
  });
  const brand = useQuery(emailDesignOptions);
  const socials = (brand.data?.design.footer.socials ?? []).map((each) => ({
    label: emailSocialNetworks[each.network],
    url: each.url,
  }));
  return (
    <DesignedPost design={design} cards={cards.data?.cards} socials={socials} />
  );
}

/** The post as its page shows it, from the draft. */
export function WebPreview({
  draft,
  authors,
  published,
}: {
  draft: PreviewDraft;
  authors: string[];
  /** The saved post is live on the site. */
  published: boolean;
}) {
  const settled = useSettled(draft);
  const paid = hasPaidPart(settled);
  const cover = settled.cover?.src.trim() ? settled.cover : null;
  if (!showsOnWeb(settled.delivery))
    return (
      <Alert tone="neutral" title="This post goes by email only">
        It has no page on the site and isn't in the archive. Change “Goes to” in
        Settings to put it on the web too.
      </Alert>
    );
  return (
    <div className="grid gap-3">
      {published && (
        <Button
          size="sm"
          variant="secondary"
          className="justify-self-start"
          asChild
        >
          <a href={postPath(settled.slug)} target="_blank" rel="noreferrer">
            <ExternalLink />
            Open the saved post on the site
          </a>
        </Button>
      )}
      <article className="rich-text-read site max-h-[720px] overflow-y-auto rounded-md border border-(--fr-card-border) bg-background px-5 py-5">
        {cover && (
          <img
            src={cover.src}
            alt={cover.alt}
            className="mb-4 aspect-[2/1] w-full rounded-md object-cover"
          />
        )}
        <h1 className="font-[650] text-[22px] text-foreground leading-tight">
          {settled.title || "Untitled"}
        </h1>
        {settled.subtitle && (
          <p className="mt-1.5 text-[15px] text-muted-foreground">
            {settled.subtitle}
          </p>
        )}
        {authors.length > 0 && (
          <p className="mt-2 text-muted-foreground">By {authors.join(", ")}</p>
        )}
        {settled.episode && (
          <p className="mt-3 flex items-center gap-2 rounded-md border border-(--fr-card-border) px-3 py-2.5 text-muted-foreground">
            <Podcast className="size-4 shrink-0" aria-hidden />
            The episode's player, {episodeLength(settled.episode.duration)}
            {paidEpisode(settled) ? ", for members" : ""}.
          </p>
        )}
        <div className="mt-4">
          {settled.design ? (
            <DesignedPreview design={settled.design} />
          ) : (
            <AnswerMarkdown body={plainEmailMarkdown(settled.body)} />
          )}
        </div>
        {paid && (
          <>
            <p className="my-5 flex items-center gap-2 text-muted-foreground before:h-px before:flex-1 before:bg-border after:h-px after:flex-1 after:bg-border">
              <LockKeyhole className="size-3.5" aria-hidden />
              {paywallBreakLine}
            </p>
            <AnswerMarkdown body={plainEmailMarkdown(settled.paidBody)} />
          </>
        )}
      </article>
      <p className="text-muted-foreground leading-[1.5]">
        {settled.design
          ? "On the page, the design sits inside your newsletter post page, under its title."
          : "The page uses your newsletter post page's design; this shows its words."}
        {paid &&
          " Readers without access see the paywall where the line is, and nothing below it."}
      </p>
    </div>
  );
}
