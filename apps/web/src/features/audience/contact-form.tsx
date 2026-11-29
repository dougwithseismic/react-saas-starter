/*
 * The contact form inside ConsultForm and ContactIntro (PRD 35). It posts to
 * the server, which stores the enquiry and emails the owner. Fields are
 * checked as the visitor leaves them and again on send; a failed send keeps
 * everything typed; a sent form says what happens next. It looks like the
 * reference's contact page form (contact-form.css): Tanker labels over pale
 * grey fields, and the dark send button beside the consent line.
 */
import { contactInputSchema } from "@repo/contracts";
import { useMutation } from "@tanstack/react-query";
import { Check, ChevronDown } from "lucide-react";
import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import { analytics } from "../../lib/analytics";
import { EText, RollLabel, SiteLink } from "../site/kit/editable";
import { Glyph } from "../site/kit/glyph";
import { prefersReducedMotion } from "../site/kit/motion";
import { problem, sendEnquiry, useFormTimer } from "./api";
import { FieldError, Honeypot, SentMark, Spinner } from "./fields";
import "./contact-form.css";

export type ContactFormProps = {
  nameLabel?: string;
  namePlaceholder?: string;
  emailLabel?: string;
  emailPlaceholder?: string;
  companyLabel?: string;
  companyPlaceholder?: string;
  projectLabel?: string;
  projectPlaceholder?: string;
  topicLabel?: string;
  topics?: { text?: string }[];
  messageLabel?: string;
  messagePlaceholder?: string;
  consent?: string;
  termsHref?: string;
  submit?: string;
  /** What the visitor sees once it's sent. */
  successTitle?: string;
  successText?: string;
};

type TextKey =
  | "nameLabel"
  | "emailLabel"
  | "companyLabel"
  | "projectLabel"
  | "namePlaceholder"
  | "emailPlaceholder"
  | "companyPlaceholder"
  | "projectPlaceholder";
type Name = "name" | "email" | "company" | "website" | "message" | "terms";
const inputs: [Name, TextKey, TextKey, string, string][] = [
  ["name", "nameLabel", "namePlaceholder", "text", "name"],
  ["email", "emailLabel", "emailPlaceholder", "email", "email"],
  ["company", "companyLabel", "companyPlaceholder", "text", "organization"],
  ["website", "projectLabel", "projectPlaceholder", "text", "url"],
];

const LABEL = "aud-form-label t-h6";
const INPUT = "aud-form-field";

const shape = contactInputSchema.shape;
/** The field's problem, or nothing. */
function check(name: Name, value: string, consent: boolean) {
  const schema =
    name === "name"
      ? shape.name
      : name === "email"
        ? shape.email
        : name === "message"
          ? shape.message
          : undefined;
  if (name === "terms")
    return consent && value !== "on"
      ? "Tick the box to accept the terms"
      : undefined;
  if (!schema) return undefined;
  const result = schema.safeParse(value);
  return result.success ? undefined : result.error.issues[0]?.message;
}

export function ContactForm({
  editing,
  ...props
}: ContactFormProps & { editing: boolean }) {
  const { topics = [] } = props;
  const id = useId();
  const elapsed = useFormTimer();
  const form = useRef<HTMLFormElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [errors, setErrors] = useState<Partial<Record<Name, string>>>({});
  const [sent, setSent] = useState<{ name: string; email: string }>();
  const mutation = useMutation({ mutationFn: sendEnquiry });
  const pending = mutation.isPending;
  const needsConsent = Boolean(props.consent?.trim());
  const moved = useRef(false);
  useEffect(() => {
    if (!moved.current) return;
    if (sent) heading.current?.focus({ preventScroll: false });
    else
      form.current
        ?.querySelector<HTMLInputElement>("input[name=name]")
        ?.focus();
  }, [sent]);

  const value = (data: FormData, key: string) =>
    String(data.get(key) ?? "").trim();
  function revalidate(name: Name, raw: string, always: boolean) {
    if (!always && !errors[name]) return;
    setErrors((current) => ({
      ...current,
      [name]: check(name, raw, needsConsent),
    }));
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (editing || pending) return;
    const data = new FormData(event.currentTarget);
    const found: Partial<Record<Name, string>> = {};
    for (const name of ["name", "email", "message", "terms"] as const) {
      const problem = check(name, value(data, name), needsConsent);
      if (problem) found[name] = problem;
    }
    setErrors(found);
    const first = Object.keys(found)[0];
    if (first) {
      // Centred, so the site's fixed header doesn't cover it.
      const field = event.currentTarget.querySelector<HTMLElement>(
        `[name="${first}"]`,
      );
      field?.focus({ preventScroll: true });
      field?.scrollIntoView({
        block: "center",
        behavior: prefersReducedMotion() ? "auto" : "smooth",
      });
      return;
    }
    const optional = (key: string) => value(data, key) || undefined;
    const input = {
      name: value(data, "name"),
      email: value(data, "email"),
      company: optional("company"),
      website: optional("website"),
      topic: optional("topic"),
      message: value(data, "message"),
      page: window.location.pathname.slice(0, 300),
      nickname: value(data, "nickname"),
      elapsedMs: elapsed(),
    };
    mutation.mutate(input, {
      onSuccess: () => {
        analytics.track("enquiry_sent", { topic: input.topic ?? null });
        moved.current = true;
        setSent({ name: input.name, email: input.email.toLowerCase() });
      },
    });
  }

  if (sent) {
    const first = sent.name.split(/\s+/)[0];
    return (
      <div
        className="aud-in flex flex-col items-start gap-5 py-6"
        role="status"
      >
        <SentMark tone="light" />
        <h2
          ref={heading}
          tabIndex={-1}
          className="t-h4 outline-none"
          style={{ color: "var(--neutral)" }}
        >
          {props.successTitle || `Thanks, ${first}. Your message is with us`}
        </h2>
        <p
          className="t-body max-w-[460px]"
          style={{ color: "var(--dark-text)" }}
        >
          {props.successText || "We reply within a working day."} We'll write to{" "}
          <strong
            className="aud-address font-medium"
            style={{ color: "var(--neutral)" }}
          >
            {sent.email}
          </strong>
          .
        </p>
        <button
          type="button"
          onClick={() => {
            moved.current = true;
            mutation.reset();
            setErrors({});
            setSent(undefined);
          }}
          className="t-sm underline decoration-1 underline-offset-4 transition-opacity hover:opacity-70"
          style={{ color: "var(--neutral)" }}
        >
          Send another message
        </button>
      </div>
    );
  }

  const describe = (name: Name) =>
    errors[name]
      ? {
          "aria-invalid": true as const,
          "aria-describedby": `${id}-${name}-error`,
        }
      : {};
  return (
    <>
      <EText path="formTitle" as="h2" className="aud-form-title t-h4" />
      <form ref={form} noValidate onSubmit={submit} className="aud-form">
        <Honeypot />
        <div className="aud-form-row">
          {inputs.map(([name, label, placeholder, type, autoComplete]) => (
            <label
              key={name}
              htmlFor={`${id}-${name}`}
              className="aud-form-item"
            >
              <EText path={label} className={LABEL} />
              <input
                id={`${id}-${name}`}
                name={name}
                type={type}
                autoComplete={autoComplete}
                maxLength={name === "website" ? 300 : 160}
                disabled={editing}
                readOnly={pending}
                placeholder={props[placeholder] ?? ""}
                className={INPUT}
                onBlur={(event) =>
                  revalidate(
                    name,
                    event.target.value.trim(),
                    event.target.value !== "",
                  )
                }
                onChange={(event) =>
                  revalidate(name, event.target.value.trim(), false)
                }
                {...describe(name)}
              />
              <FieldError id={`${id}-${name}-error`}>{errors[name]}</FieldError>
            </label>
          ))}
        </div>
        {topics.length > 0 && (
          <div className="aud-form-select">
            <select
              name="topic"
              aria-label={props.topicLabel || "Topic"}
              disabled={editing || pending}
              defaultValue=""
              className={INPUT}
            >
              <option value="" disabled>
                {props.topicLabel}
              </option>
              {topics.map((topic, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: topics have no ids
                <option key={i} value={topic.text}>
                  {topic.text}
                </option>
              ))}
            </select>
            <span className="aud-form-chevron">
              <ChevronDown aria-hidden="true" size={18} />
            </span>
          </div>
        )}
        <label htmlFor={`${id}-message`} className="aud-form-item">
          <EText path="messageLabel" className={LABEL} />
          <textarea
            id={`${id}-message`}
            name="message"
            disabled={editing}
            readOnly={pending}
            maxLength={5000}
            placeholder={props.messagePlaceholder ?? ""}
            className={`${INPUT} aud-form-area`}
            onBlur={(event) =>
              revalidate(
                "message",
                event.target.value.trim(),
                event.target.value !== "",
              )
            }
            onChange={(event) =>
              revalidate("message", event.target.value.trim(), false)
            }
            {...describe("message")}
          />
          <FieldError id={`${id}-message-error`}>{errors.message}</FieldError>
        </label>
        {mutation.isError && (
          <p role="alert" className="aud-form-alert t-sm aud-in">
            Your message wasn't sent. {problem(mutation.error)} Everything you
            wrote is still here.
          </p>
        )}
        {/* The consent comes first, so the keyboard reaches it before the
            button; the row shows the button first, as the reference does. */}
        <div className="aud-form-send">
          <div className="aud-form-consent">
            <label className="aud-form-check">
              <span className="aud-form-box">
                <input
                  type="checkbox"
                  name="terms"
                  disabled={editing}
                  onChange={(event) =>
                    revalidate("terms", event.target.checked ? "on" : "", false)
                  }
                  {...describe("terms")}
                />
                <Check aria-hidden="true" size={16} strokeWidth={2.5} />
              </span>
              <EText path="consent" className="aud-form-terms t-body" />
              {props.termsHref && (
                <SiteLink
                  href={props.termsHref}
                  aria-label="Read the terms"
                  className="aud-form-terms-link"
                >
                  <Glyph name="arrowUpRight" size={12} />
                </SiteLink>
              )}
            </label>
            <FieldError id={`${id}-terms-error`}>{errors.terms}</FieldError>
          </div>
          <button
            type="submit"
            aria-busy={pending || undefined}
            disabled={pending}
            className="site-btn aud-form-submit"
            data-variant="dark"
          >
            {pending ? (
              <>
                <Spinner />
                <span>Sending…</span>
              </>
            ) : (
              <RollLabel path="submit" placeholder="Send" />
            )}
          </button>
        </div>
      </form>
    </>
  );
}

/** The contact form's fields in the Style panel, after its labels. */
export const contactSuccessFields = [
  { type: "text", key: "successTitle", label: "After sending: heading" },
  {
    type: "text",
    key: "successText",
    label: "After sending: what happens next",
    multiline: true,
  },
] as const;
