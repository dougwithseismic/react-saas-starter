/*
 * The audience's blocks (PRD 35), as the reference blog's newsletter card: a
 * near-black card on 12px corners, the Tanker heading centred over a line of
 * grey text, a dashed rule round an icon tile, then the black field and the
 * orange button stacked in the middle. EmailSignup sits in that card (or, as
 * a band, across the page); a signup is confirmed from an email before
 * anything else is sent. GatedDownload puts a cover beside the same language:
 * a title, a few points on the pricing cards' squares and the form; the
 * download arrives as an emailed link. The forms live in features/audience.
 */
import { useQuery } from "@tanstack/react-query";
import { TriangleAlert } from "lucide-react";
import { analytics } from "../../../lib/analytics";
import { requestDownload, subscribe, visitContext } from "../../audience/api";
import { EmailForm } from "../../audience/email-form";
import { downloadsOptions } from "../../audience/queries";
import { EImage, EText, Reveal, useEditing } from "../kit/editable";
import type { Field } from "../kit/fields";
import { FeatureIconView } from "../kit/glyph";
import { defineBlock, Kicker } from "../kit/ui";
import { cx, Section } from "./pages/shared";
import "./marketing.css";

type Image = { src?: string; alt?: string };

/** The consent line stored with a signup when the block's is left empty. */
const fallbackConsent = "Send me email updates. I can unsubscribe at any time.";

/** Sends a signup from a block and records the goal. */
export function signup(source: string, consent: string) {
  return async (
    email: string,
    checks: { nickname: string; elapsedMs?: number },
  ) => {
    const { result } = await subscribe({
      email,
      source,
      consent: consent.trim() || fallbackConsent,
      ...checks,
      ...visitContext(),
    });
    if (result === "sent") analytics.track("subscribed", { source });
    return result;
  };
}

/** The dashed rule round a pastel icon tile, between the text and the form. */
function NewsRule({ icon }: { icon: string }) {
  return (
    <div className="mk-rule mk-news-rule">
      <span className="mk-news-icon" aria-hidden="true">
        <FeatureIconView name={icon} size={28} />
      </span>
    </div>
  );
}

/* ------------------------------------------------------------------ */

export type EmailSignupProps = {
  layout?: "band" | "card";
  tone?: "light" | "dark";
  kicker?: string;
  title?: string;
  text?: string;
  placeholder?: string;
  button?: string;
  consent?: string;
  /** Tags signups from this block, as "source" in Admin → Audience. */
  source?: string;
  successTitle?: string;
};

function EmailSignupView({
  layout = "band",
  tone = "light",
  placeholder,
  button = "Subscribe",
  consent = "",
  source = "signup",
  successTitle,
}: EmailSignupProps) {
  const editing = useEditing();
  const dark = tone === "dark";
  const band = layout === "band";
  return (
    <Section
      className={cx("mk-news-section", !band && "mk-section")}
      style={{
        background: band ? (dark ? "var(--neutral)" : "var(--card)") : "#fff",
      }}
    >
      <div className="site-wrap">
        <Reveal>
          <div
            className="mk-news"
            data-news={dark ? "dark" : "light"}
            data-layout={layout}
          >
            <EText
              path="title"
              as="h2"
              multiline
              placeholder="Heading"
              className="t-h2 mk-news-title"
            />
            <EText
              path="text"
              as="p"
              multiline
              placeholder="A line on what they'll get"
              className="t-lg mk-news-text"
            />
            <NewsRule icon="mail" />
            <EText
              path="kicker"
              as="p"
              placeholder="Label"
              className="t-h5 mk-news-sub"
            />
            <EmailForm
              tone={tone}
              layout="pill"
              editing={editing}
              placeholder={placeholder || "you@example.com"}
              buttonText={button}
              button={<EText path="button" placeholder="Subscribe" />}
              send={signup(source, consent)}
              sentTitle={successTitle || undefined}
              className={cx("mk-news-form", !dark && "mk-news-form-light")}
              note={
                <EText
                  path="consent"
                  as="p"
                  placeholder="What they'll get, and that they can unsubscribe"
                  className="t-sm mk-news-note"
                />
              }
            />
          </div>
        </Reveal>
      </div>
    </Section>
  );
}

export const EmailSignup = defineBlock(EmailSignupView, {
  label: "Email signup",
  fields: [
    {
      type: "choice",
      key: "layout",
      label: "Layout",
      options: [
        ["band", "Band"],
        ["card", "Card"],
      ],
    },
    {
      type: "choice",
      key: "tone",
      label: "Colour",
      options: [
        ["light", "Light"],
        ["dark", "Dark"],
      ],
    },
    { type: "text", key: "kicker", label: "Label" },
    { type: "text", key: "title", label: "Heading", multiline: true },
    { type: "text", key: "text", label: "Text", multiline: true },
    { type: "text", key: "placeholder", label: "Email hint" },
    { type: "text", key: "button", label: "Button" },
    { type: "text", key: "consent", label: "Consent line", multiline: true },
    { type: "text", key: "successTitle", label: "After signing up" },
    { type: "text", key: "source", label: "Source tag" },
  ],
});

/* ------------------------------------------------------------------ */

export type GatedDownloadProps = {
  image?: Image;
  kicker?: string;
  /** The chip on the cover; empty hides it. */
  badge?: string;
  title?: string;
  text?: string;
  bullets?: { text?: string }[];
  /** The download's slug, from Admin → Audience → Downloads. */
  download?: string;
  source?: string;
  placeholder?: string;
  button?: string;
  /** The optional "also send me email" box; empty hides it. */
  optIn?: string;
  note?: string;
};

/** In the editor: says when the block's download doesn't exist yet. */
function MissingDownload({ slug }: { slug?: string }) {
  const downloads = useQuery({ ...downloadsOptions, retry: false });
  const list = downloads.data?.downloads;
  if (!list || list.some((item) => item.slug === slug)) return null;
  return (
    <p
      className="t-sm mt-4 flex items-start gap-2 rounded-(--radius) border border-dashed px-3 py-2"
      style={{
        borderColor: "#d0a24a",
        color: "#7a5a12",
        background: "var(--lemon)",
      }}
    >
      <TriangleAlert
        size={16}
        aria-hidden="true"
        className="mt-0.5 flex-none"
      />
      <span>
        {slug
          ? `No download is called “${slug}” yet. Add it in Admin → Audience → Downloads, or set the slug in the Style panel.`
          : "Choose a download: set its slug in the Style panel."}{" "}
        Visitors see this form, not this note.
      </span>
    </p>
  );
}

function GatedDownloadView({
  bullets = [],
  download = "",
  source,
  title = "",
  placeholder,
  button = "Email me the download",
  optIn = "",
  badge = "",
}: GatedDownloadProps) {
  const editing = useEditing();
  async function send(
    email: string,
    checks: { nickname: string; elapsedMs?: number },
    form: FormData,
  ) {
    const consent = form.get("optIn") ? optIn.trim() : undefined;
    await requestDownload({
      slug: download,
      email,
      source: source || undefined,
      consent: consent || undefined,
      ...checks,
      ...visitContext(),
    });
    analytics.track("download_requested", { download });
    return "sent" as const;
  }
  return (
    <Section className="mk-section bg-white">
      <div className="site-wrap">
        <Reveal>
          <div className="mk-news mk-gated" data-news="dark">
            {/* The cover: the image as a document resting on a pastel card. */}
            <div className="mk-gated-cover">
              <div className="mk-gated-doc">
                <EImage path="image" className="absolute inset-0 size-full" />
                <div className="mk-gated-doc-shade">
                  {(badge || editing) && (
                    <EText
                      path="badge"
                      placeholder="Chip"
                      className="t-h6 mk-tag mk-gated-badge"
                    />
                  )}
                  <span className="t-h5 text-(--off-white)">{title}</span>
                </div>
              </div>
            </div>
            <div className="mk-gated-body">
              <Kicker path="kicker" tone="light" />
              <EText
                path="title"
                as="h2"
                multiline
                className="t-h3 mk-news-title"
              />
              <EText
                path="text"
                as="p"
                multiline
                className="t-lg mk-gated-text"
              />
              {bullets.length > 0 && (
                <ul className="mk-dots">
                  {bullets.map((_, i) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: the points are edited in place, by position
                    <li key={i}>
                      <EText path={`bullets.${i}.text`} placeholder="Point" />
                    </li>
                  ))}
                </ul>
              )}
              <div className="mk-rule mk-gated-rule" data-plain="" />
              <EmailForm
                tone="dark"
                layout="pill"
                editing={editing}
                placeholder={placeholder || "you@example.com"}
                buttonText={button}
                button={
                  <EText path="button" placeholder="Email me the download" />
                }
                send={send}
                className="mk-news-form mk-news-form-start"
                sentText={(email) => (
                  <>
                    The link to {title || "the download"} is on its way to{" "}
                    {email}.
                  </>
                )}
                extra={
                  (optIn || editing) && (
                    <label className="mk-news-check">
                      <input
                        type="checkbox"
                        name="optIn"
                        value="yes"
                        disabled={editing}
                      />
                      <EText
                        path="optIn"
                        placeholder="Also send me email (leave empty to hide)"
                        className="t-sm"
                      />
                    </label>
                  )
                }
                note={
                  <EText path="note" as="p" className="t-sm mk-news-note" />
                }
              />
              {editing && <MissingDownload slug={download} />}
            </div>
          </div>
        </Reveal>
      </div>
    </Section>
  );
}

const downloadFields: Field[] = [
  { type: "image", key: "image", label: "Cover" },
  { type: "text", key: "badge", label: "Cover chip (empty hides it)" },
  { type: "text", key: "kicker", label: "Label" },
  { type: "text", key: "title", label: "Title", multiline: true },
  { type: "text", key: "text", label: "Text", multiline: true },
  {
    type: "list",
    key: "bullets",
    label: "Points",
    title: "text",
    fields: [{ type: "text", key: "text", label: "Point" }],
    make: () => ({ text: "What's inside" }),
    max: 6,
  },
  { type: "text", key: "download", label: "Download (its slug)" },
  { type: "text", key: "placeholder", label: "Email hint" },
  { type: "text", key: "button", label: "Button" },
  { type: "text", key: "optIn", label: "Opt-in box (empty hides it)" },
  { type: "text", key: "note", label: "Note" },
  { type: "text", key: "source", label: "Source tag" },
];

export const GatedDownload = defineBlock(GatedDownloadView, {
  label: "Gated download",
  fields: downloadFields,
});
