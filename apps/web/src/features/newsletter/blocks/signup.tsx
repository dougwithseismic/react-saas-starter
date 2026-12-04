/*
 * The newsletter's signup as a section any page can hold (PRD 100, part A):
 * the card under a post and on the archive, on its own. A signup goes to
 * the audience like every other (confirmed from an email before the
 * newsletter sends anything), tagged "newsletter" unless the block says
 * otherwise, with the newsletter's consent line. A read-only account (the
 * demo login) is refused by the server and sees why; nothing is stored.
 */
import { cx, PAD_Y, Section, WRAP } from "../../site/blocks/pages/shared";
import { SiteLink } from "../../site/kit/editable";
import { defineBlock } from "../../site/kit/ui";
import { archivePath } from "./data";
import { SignupCard, useAddressLanguage } from "./shared";

export type NewsletterSignupProps = {
  heading?: string;
  text?: string;
  /** "Read past issues", under the form; links to the archive. */
  archiveLink?: boolean;
  /** Tags signups from this block, as "source" in Admin → Audience. */
  source?: string;
};

function NewsletterSignupView({
  archiveLink = true,
  source = "",
}: NewsletterSignupProps) {
  const language = useAddressLanguage();
  return (
    <Section className="bg-white">
      <div className={cx(WRAP, PAD_Y)}>
        <SignupCard
          source={source.trim() || "newsletter"}
          heading="heading"
          text="text"
          className="nl-signup-block"
        />
        {archiveLink && (
          <p className="t-sm nl-signup-more">
            <SiteLink href={archivePath(language)}>Read past issues</SiteLink>
          </p>
        )}
      </div>
    </Section>
  );
}

export const NewsletterSignup = defineBlock(NewsletterSignupView, {
  label: "Newsletter signup",
  fields: [
    { type: "text", key: "heading", label: "Heading", multiline: true },
    { type: "text", key: "text", label: "Text", multiline: true },
    {
      type: "toggle",
      key: "archiveLink",
      label: "Past issues",
      fallback: true,
    },
    { type: "text", key: "source", label: "Source tag" },
  ],
});
