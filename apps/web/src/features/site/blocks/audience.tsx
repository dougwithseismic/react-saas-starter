/*
 * The audience's blocks (PRD 35). EmailSignup: a heading, a line of text and
 * the email form, as a band across the page or a card in the grey frame; a
 * signup is confirmed from an email before anything else is sent.
 * GatedDownload: a cover, a title, a few points and the form; the download
 * arrives as an emailed link. The forms live in features/audience.
 */
import { useQuery } from "@tanstack/react-query";
import { TriangleAlert } from "lucide-react";
import { analytics } from "../../../lib/analytics";
import { ApiError } from "../../../lib/auth-client";
import { requestDownload, subscribe, visitContext } from "../../audience/api";
import { EmailForm } from "../../audience/email-form";
import { downloadsOptions } from "../../audience/queries";
import {
  EImage,
  EText,
  Reveal,
  useBlockProp,
  useEditing,
} from "../kit/editable";
import type { Field } from "../kit/fields";
import { defineBlock, Kicker } from "../kit/ui";
import { Checklist, cx, Frame, PAD_Y, Section, WRAP } from "./pages/shared";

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
  const form = (
    <EmailForm
      tone={tone}
      layout="pill"
      editing={editing}
      placeholder={placeholder || "you@example.com"}
      buttonText={button}
      button={<EText path="button" placeholder="Subscribe" />}
      send={signup(source, consent)}
      sentTitle={successTitle || undefined}
      note={
        <EText
          path="consent"
          as="p"
          placeholder="What they'll get, and that they can unsubscribe"
          className="t-sm mt-4"
          style={{ color: dark ? "#ffffff99" : "var(--muted)" }}
        />
      }
    />
  );
  const heading = (
    <div className="flex flex-col gap-4">
      <Kicker path="kicker" tone={dark ? "light" : "dark"} />
      <EText
        path="title"
        as="h2"
        multiline
        className="t-h3"
        style={{ color: dark ? "#fff" : "var(--ink-2)" }}
      />
      <EText
        path="text"
        as="p"
        multiline
        className="t-lg"
        style={{ color: dark ? "var(--fog)" : "var(--muted)" }}
      />
    </div>
  );
  return (
    <Section
      style={{
        background: dark
          ? "var(--deep)"
          : layout === "card"
            ? "var(--paper)"
            : "#fff",
      }}
    >
      <div className={cx(WRAP, PAD_Y)}>
        {layout === "card" ? (
          <Reveal className="mx-auto max-w-[680px]">
            <Frame dark={dark}>
              <div
                className="flex flex-col gap-8 rounded-[2px] p-12 @max-[1280px]/page:p-8 @max-[810px]/page:gap-6 @max-[810px]/page:p-6"
                style={{ background: dark ? "var(--ink-2)" : "#fff" }}
              >
                {heading}
                {form}
              </div>
            </Frame>
          </Reveal>
        ) : (
          <Reveal className="grid grid-cols-[minmax(0,5fr)_minmax(0,6fr)] items-end gap-16 @max-[1280px]/page:gap-10 @max-[810px]/page:grid-cols-1 @max-[810px]/page:gap-8">
            {heading}
            {form}
          </Reveal>
        )}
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
      className="t-sm mt-4 flex items-start gap-2 rounded-[2px] border border-dashed px-3 py-2"
      style={{
        borderColor: "#d0a24a",
        color: "#7a5a12",
        background: "#fff8e8",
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
  const [optInText] = useBlockProp<string>("optIn");
  async function send(
    email: string,
    checks: { nickname: string; elapsedMs?: number },
    form: FormData,
  ) {
    const consent = form.get("optIn") ? optIn.trim() : undefined;
    try {
      await requestDownload({
        slug: download,
        email,
        source: source || undefined,
        consent: consent || undefined,
        ...checks,
        ...visitContext(),
      });
    } catch (error) {
      if (error instanceof ApiError && error.status === 404)
        throw new ApiError(
          "This download isn't available right now. Please try again later.",
          404,
        );
      throw error;
    }
    analytics.track("download_requested", { download });
    return "sent" as const;
  }
  return (
    <Section className="bg-white">
      <div className={cx(WRAP, PAD_Y)}>
        <Reveal>
          <Frame>
            <div className="grid grid-cols-[minmax(0,5fr)_minmax(0,7fr)] overflow-hidden rounded-[2px] bg-white @max-[810px]/page:grid-cols-1">
              {/* The cover: the image as a document resting on paper. */}
              <div
                className="relative flex items-center justify-center p-12 @max-[1280px]/page:p-8 @max-[810px]/page:p-6"
                style={{ background: "var(--paper)" }}
              >
                <div
                  className="relative aspect-[3/4] w-full max-w-[300px] -rotate-2 overflow-hidden rounded-[3px] transition-transform duration-700 hover:rotate-0 @max-[810px]/page:max-w-[220px]"
                  style={{
                    boxShadow:
                      "0 1px 2px rgba(11,36,39,0.08), 0 18px 40px -12px rgba(11,36,39,0.35)",
                    background: "var(--deep)",
                  }}
                >
                  <EImage
                    path="image"
                    className="absolute inset-0 size-full opacity-60"
                  />
                  <div
                    className="absolute inset-0 flex flex-col justify-end p-5"
                    style={{
                      background:
                        "linear-gradient(180deg, rgba(0,28,33,0) 30%, rgba(0,28,33,0.92) 100%)",
                    }}
                  >
                    {(badge || editing) && (
                      <EText
                        path="badge"
                        placeholder="Chip"
                        className="t-tag mb-2 self-start rounded-[1px] px-1.5 py-1"
                        style={{
                          background: "var(--lime)",
                          color: "var(--ink)",
                        }}
                      />
                    )}
                    <span className="t-h5 text-white">{title}</span>
                  </div>
                </div>
              </div>
              <div
                className="flex flex-col gap-6 p-12 @max-[1280px]/page:p-8 @max-[810px]/page:gap-5 @max-[810px]/page:p-6"
                style={{ color: "var(--ink)" }}
              >
                <div className="flex flex-col gap-4">
                  <Kicker path="kicker" />
                  <EText
                    path="title"
                    as="h2"
                    multiline
                    className="t-h3"
                    style={{ color: "var(--ink-2)" }}
                  />
                  <EText
                    path="text"
                    as="p"
                    multiline
                    className="t-lg"
                    style={{ color: "var(--muted)" }}
                  />
                </div>
                {bullets.length > 0 && (
                  <Checklist base="bullets" count={bullets.length} />
                )}
                <EmailForm
                  tone="light"
                  layout="pill"
                  editing={editing}
                  placeholder={placeholder || "you@example.com"}
                  buttonText={button}
                  button={
                    <EText path="button" placeholder="Email me the download" />
                  }
                  send={send}
                  sentText={(email) => (
                    <>
                      The link to {title || "the download"} is on its way to{" "}
                      {email}.
                    </>
                  )}
                  extra={
                    (optInText || editing) && (
                      <label className="mt-4 flex cursor-pointer items-start gap-2.5">
                        <input
                          type="checkbox"
                          name="optIn"
                          value="yes"
                          disabled={editing}
                          className="mt-[3px] size-4 flex-none rounded-[2px] accent-[color:var(--ink-2)]"
                        />
                        <EText
                          path="optIn"
                          placeholder="Also send me email (leave empty to hide)"
                          className="t-sm"
                          style={{ color: "var(--muted)" }}
                        />
                      </label>
                    )
                  }
                  note={
                    <EText
                      path="note"
                      as="p"
                      className="t-sm mt-3"
                      style={{ color: "rgba(77, 96, 100, 0.75)" }}
                    />
                  }
                />
                {editing && <MissingDownload slug={download} />}
              </div>
            </div>
          </Frame>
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
