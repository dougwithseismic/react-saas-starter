/*
 * "Email me this" beside Copy link (PRD 42): the visitor's result, sent as a
 * link to the tool with their inputs. A button opens one field in place; the
 * optional box also signs them up, and then the link confirms that first.
 */
import type { ToolSlug } from "@repo/contracts";
import { Mail, X } from "lucide-react";
import { useId, useState } from "react";
import { analytics } from "../../lib/analytics";
import { emailToolResult, visitContext } from "../audience/api";
import { EmailForm } from "../audience/email-form";

const consentLine = "Also send me new tools and guides. Unsubscribe any time.";

export function EmailResultButton({
  open,
  controls,
  onToggle,
}: {
  open: boolean;
  controls: string;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      className="tools-copy"
      aria-expanded={open}
      aria-controls={open ? controls : undefined}
      onClick={onToggle}
    >
      {open ? <X aria-hidden size={16} /> : <Mail aria-hidden size={16} />}
      <span>Email me this</span>
    </button>
  );
}

/** The form under the result; `query` reads the inputs when it's sent. */
export function EmailResultForm({
  id,
  slug,
  query,
}: {
  id: string;
  slug: ToolSlug;
  query: () => string;
}) {
  const optIn = useId();
  async function send(
    email: string,
    checks: { nickname: string; elapsedMs?: number },
    form: FormData,
  ) {
    const subscribed = Boolean(form.get("optIn"));
    await emailToolResult({
      slug,
      query: query(),
      email,
      consent: subscribed ? consentLine : undefined,
      ...checks,
      ...visitContext(),
    });
    analytics.track("tool_result_emailed", { slug, subscribed });
    return "sent" as const;
  }
  return (
    <div id={id} className="aud-in tools-email">
      <EmailForm
        tone="light"
        layout="pill"
        className="mk-news-form mk-news-form-light mk-news-form-start"
        editing={false}
        label="Email address for your result"
        buttonText="Send it"
        send={send}
        sentTitle="On its way"
        sentText={(email) => (
          <>
            The link to this result is on its way to {email}. It opens the tool
            with your numbers, so you can pick up where you left off.
          </>
        )}
        extra={
          <label htmlFor={optIn} className="tools-email-check">
            <input id={optIn} type="checkbox" name="optIn" value="yes" />
            <span className="t-sm">{consentLine}</span>
          </label>
        }
      />
    </div>
  );
}

/** Whether the form is open, and the id that ties the button to it. */
export function useEmailResult() {
  const id = useId();
  const [open, setOpen] = useState(false);
  return { id, open, toggle: () => setOpen((value) => !value) };
}
