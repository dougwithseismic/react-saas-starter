/*
 * The one-field email form in the workshop (PRD 108, part C1), as the
 * site's signup blocks and footer draw it. Sending waits a moment and
 * says it's sent: nothing reaches the server.
 */
import { workshop } from "@repo/ui/workshop";
import { onSiteInset } from "../design/feature-frames";
import { EmailForm, type Outcome } from "./email-form";

const send = () =>
  new Promise<Outcome>((resolve) => setTimeout(() => resolve("sent"), 600));

const note = (
  <p className="t-sm mt-3 text-(--muted)">
    One email a month. Unsubscribe whenever you like.
  </p>
);

const pill = {
  tone: "light",
  layout: "pill",
  editing: false,
  buttonText: "Subscribe",
  send,
  note,
} as const;

export default {
  EmailForm: workshop(EmailForm, {
    frame: (children, state) =>
      state === "footer" ? (
        <div
          className="site @container/page w-full p-6"
          style={{ background: "var(--ink-2)" }}
        >
          {children}
        </div>
      ) : (
        onSiteInset(children, state)
      ),
    states: {
      default: pill,
      footer: {
        tone: "dark",
        layout: "underline",
        editing: false,
        placeholder: "Email",
        buttonText: "Subscribe",
        send,
      },
      editing: { ...pill, editing: true },
    },
  }),
};
