/*
 * The contact form inside ConsultForm and ContactIntro (PRD 35). It posts to
 * the server, which stores the enquiry and emails the owner. Fields are
 * checked as the visitor leaves them and again on send; a failed send keeps
 * everything typed; a sent form says what happens next.
 */
import { contactInputSchema } from "@repo/contracts";
import { useMutation } from "@tanstack/react-query";
import { ChevronDown } from "lucide-react";
import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import { analytics } from "../../lib/analytics";
import { EText, SiteLink } from "../site/kit/editable";
import { ButtonArrow, Glyph } from "../site/kit/glyph";
import { prefersReducedMotion } from "../site/kit/motion";
import { problem, sendEnquiry, useFormTimer } from "./api";
import { FieldError, Honeypot, SentMark, Spinner } from "./fields";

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

const LABEL = "t-sm block";
const LABEL_COLOR = { color: "rgba(77, 96, 100, 0.6)" };
const INPUT =
  "t-body h-[50px] w-full border-0 border-b bg-transparent py-4 pr-4 pl-0 outline-none transition-colors placeholder:text-[color:rgba(77,96,100,0.6)] focus:border-[color:var(--ink-2)] read-only:opacity-60";
const RED = "#b42318";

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
          style={{ color: "var(--ink-2)" }}
        >
          {props.successTitle || `Thanks, ${first}. Your message is with us`}
        </h2>
        <p className="t-body max-w-[460px]" style={{ color: "var(--muted)" }}>
          {props.successText || "We reply within a working day."} We'll write to{" "}
          <strong
            className="aud-address font-medium"
            style={{ color: "var(--ink-2)" }}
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
          style={{ color: "var(--ink-2)" }}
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
  const border = (name: Name) => ({
    borderColor: errors[name] ? RED : "var(--line)",
  });
  return (
    <>
      <EText path="formTitle" as="h2" className="t-h4" />
      <form
        ref={form}
        noValidate
        onSubmit={submit}
        className="relative flex flex-col gap-5 @max-[810px]/page:gap-4"
      >
        <Honeypot />
        <div className="grid grid-cols-2 gap-x-8 gap-y-5 @max-[1280px]/page:gap-x-6 @max-[810px]/page:grid-cols-1 @max-[810px]/page:gap-4">
          {inputs.map(([name, label, placeholder, type, autoComplete]) => (
            <label
              key={name}
              htmlFor={`${id}-${name}`}
              className="flex flex-col"
            >
              <EText path={label} className={LABEL} style={LABEL_COLOR} />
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
                style={border(name)}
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
          <div className="relative">
            <select
              name="topic"
              aria-label={props.topicLabel || "Topic"}
              disabled={editing || pending}
              defaultValue=""
              className={`${INPUT} cursor-pointer appearance-none`}
              style={{ borderColor: "var(--line)" }}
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
            <span className="pointer-events-none absolute top-1/2 right-0 -translate-y-1/2">
              <ChevronDown aria-hidden="true" size={18} />
            </span>
          </div>
        )}
        <label htmlFor={`${id}-message`} className="flex flex-col">
          <EText path="messageLabel" className={LABEL} style={LABEL_COLOR} />
          <textarea
            id={`${id}-message`}
            name="message"
            disabled={editing}
            readOnly={pending}
            maxLength={5000}
            placeholder={props.messagePlaceholder ?? ""}
            className={`${INPUT} h-[124px] resize-none`}
            style={border("message")}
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
        <div className="flex flex-col gap-6 @max-[810px]/page:gap-4">
          <div>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                name="terms"
                disabled={editing}
                className="size-4 flex-none rounded-[2px] accent-[color:var(--ink-2)]"
                style={{ width: 16, height: 16 }}
                onChange={(event) =>
                  revalidate("terms", event.target.checked ? "on" : "", false)
                }
                {...describe("terms")}
              />
              <EText
                path="consent"
                className="t-sm"
                style={{ color: "var(--muted)" }}
              />
              {props.termsHref && (
                <SiteLink
                  href={props.termsHref}
                  aria-label="Read the terms"
                  className="inline-flex"
                  style={{ color: "var(--muted)" }}
                >
                  <Glyph name="arrowUpRight" size={12} />
                </SiteLink>
              )}
            </label>
            <FieldError id={`${id}-terms-error`}>{errors.terms}</FieldError>
          </div>
          {mutation.isError && (
            <p
              role="alert"
              className="t-sm aud-in rounded-[2px] px-4 py-3"
              style={{ background: "#fef3f2", color: RED }}
            >
              Your message wasn't sent. {problem(mutation.error)} Everything you
              wrote is still here.
            </p>
          )}
          <button
            type="submit"
            aria-busy={pending || undefined}
            disabled={pending}
            className="site-btn t-btn w-full justify-center rounded-[32px]"
            data-variant="dark"
          >
            {pending ? (
              <>
                <Spinner />
                <span>Sending…</span>
              </>
            ) : (
              <>
                <EText path="submit" placeholder="Send" />
                <ButtonArrow />
              </>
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
