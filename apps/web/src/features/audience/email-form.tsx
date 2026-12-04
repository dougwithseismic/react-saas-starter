/*
 * The one-field email form behind the footer signup, the EmailSignup block and
 * GatedDownload (PRD 35). It never reloads the page: the button shows
 * progress, then the form gives way to "Check your inbox", which names the
 * address and lets the visitor fix a typo. Errors keep what was typed.
 */
import { subscribeInputSchema } from "@repo/contracts";
import { useMutation } from "@tanstack/react-query";
import {
  type FormEvent,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { cx } from "../site/blocks/pages/shared";
import { Glyph } from "../site/kit/glyph";
import { problem, useFormTimer } from "./api";
import { FieldError, Honeypot, SentMark, Spinner } from "./fields";

const emailSchema = subscribeInputSchema.shape.email;

export type Outcome = "sent" | "already";
export type EmailFormProps = {
  tone: "light" | "dark";
  /** "underline": a ruled line with a round button (the footer); "pill": a field and a full button. */
  layout: "underline" | "pill";
  /** In the editor: shown, not sent. */
  editing: boolean;
  label?: string;
  placeholder?: string;
  /** The button's text for screen readers, and its content in the pill layout. */
  buttonText: string;
  button?: ReactNode;
  /** Under the field: extra inputs (an opt-in box) and the consent line. */
  extra?: ReactNode;
  note?: ReactNode;
  /** Posts the address. `form` carries any extra inputs. */
  send: (
    email: string,
    checks: { nickname: string; elapsedMs?: number },
    form: FormData,
  ) => Promise<Outcome>;
  sentTitle?: string;
  sentText?: (email: ReactNode) => ReactNode;
  /** Under the done state: what to read next (the newsletter's recommendations). */
  after?: ReactNode;
  className?: string;
};

export function EmailForm({
  tone,
  layout,
  editing,
  label = "Email address",
  placeholder = "you@example.com",
  buttonText,
  button,
  extra,
  note,
  send,
  sentTitle = "Check your inbox",
  sentText = (email) => (
    <>We sent a link to {email}. Open it to confirm, and you're in.</>
  ),
  after,
  className,
}: EmailFormProps) {
  const id = useId();
  const elapsed = useFormTimer();
  const input = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLParagraphElement>(null);
  const [value, setValue] = useState("");
  const [error, setError] = useState<string>();
  const [done, setDone] = useState<{ outcome: Outcome; email: string }>();
  const mutation = useMutation({
    mutationFn: (args: { email: string; form: FormData }) =>
      send(
        args.email,
        {
          nickname: String(args.form.get("nickname") ?? ""),
          elapsedMs: elapsed(),
        },
        args.form,
      ),
  });
  const pending = mutation.isPending;
  // Move focus with the state, so keyboard and screen reader users follow it.
  const moved = useRef(false);
  useEffect(() => {
    if (!moved.current) return;
    if (done) heading.current?.focus({ preventScroll: true });
    else {
      input.current?.focus({ preventScroll: true });
      input.current?.select();
    }
  }, [done]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (editing || pending) return;
    const parsed = emailSchema.safeParse(value);
    if (!parsed.success) {
      setError(
        parsed.error.issues[0]?.message ?? "Enter a valid email address",
      );
      input.current?.focus();
      return;
    }
    const form = new FormData(event.currentTarget);
    mutation.mutate(
      { email: parsed.data, form },
      {
        onSuccess: (outcome) => {
          moved.current = true;
          setDone({ outcome, email: parsed.data });
        },
        onError: (failure) => setError(problem(failure)),
      },
    );
  }
  function fix() {
    moved.current = true;
    mutation.reset();
    setDone(undefined);
  }

  const dark = tone === "dark";
  const errorId = `${id}-error`;
  if (done) {
    const address = (
      <strong className="aud-address font-medium">{done.email}</strong>
    );
    const already = done.outcome === "already";
    return (
      <div className={cx("aud-in flex items-start gap-4", className)}>
        <SentMark tone={tone} />
        <div className="min-w-0">
          <p
            ref={heading}
            tabIndex={-1}
            className="t-lg font-medium outline-none"
            style={{ color: dark ? "#fff" : "var(--ink-2)" }}
          >
            {already ? "You're already subscribed" : sentTitle}
          </p>
          <p
            className="t-sm mt-1"
            style={{ color: dark ? "#ffffffb3" : "var(--muted)" }}
          >
            {already ? (
              <>{address} is confirmed, so there's nothing more to do.</>
            ) : (
              <>
                {sentText(address)} Not there in a minute? Check your spam
                folder.
              </>
            )}
          </p>
          <button
            type="button"
            onClick={fix}
            className="t-sm mt-3 underline decoration-1 underline-offset-4 transition-opacity hover:opacity-70"
            style={{ color: dark ? "var(--lime)" : "var(--ink-2)" }}
          >
            {already ? "Use a different address" : "Wrong address? Fix it"}
          </button>
          {after}
        </div>
      </div>
    );
  }

  const field = {
    ref: input,
    id: `${id}-email`,
    name: "email",
    type: "email",
    inputMode: "email" as const,
    autoComplete: "email",
    spellCheck: false,
    value,
    placeholder,
    disabled: editing,
    readOnly: pending,
    "aria-invalid": error ? true : undefined,
    "aria-describedby": error ? errorId : undefined,
    onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
      setValue(event.target.value);
      if (error) setError(undefined);
    },
  };
  return (
    <form noValidate onSubmit={submit} className={cx("relative", className)}>
      <Honeypot />
      <label htmlFor={field.id} className="sr-only">
        {label}
      </label>
      {layout === "underline" ? (
        <div
          className="flex items-center gap-3 border-b pb-3 transition-colors focus-within:border-(--lime)"
          style={{
            borderColor: error
              ? "#ffb4a8"
              : dark
                ? "var(--line-soft)"
                : "var(--line)",
          }}
        >
          <input
            {...field}
            className={cx(
              "t-body min-w-0 flex-1 bg-transparent outline-none",
              dark
                ? "text-white placeholder:text-[#ffffff4d]"
                : "text-(--ink) placeholder:text-[color:rgba(77,96,100,0.6)]",
            )}
          />
          <button
            type="submit"
            aria-label={pending ? "Sending" : buttonText}
            aria-busy={pending || undefined}
            className="grid size-8 shrink-0 place-items-center rounded-full bg-(--lime) text-(--ink-2) transition-transform duration-300 hover:scale-110 disabled:hover:scale-100"
            disabled={pending}
          >
            {pending ? <Spinner /> : <Glyph name="arrowUpRight" size={16} />}
          </button>
        </div>
      ) : (
        <div className="flex gap-2 @max-[810px]/page:flex-col">
          <input
            {...field}
            className={cx(
              "t-body h-[52px] min-w-0 flex-1 rounded-[32px] border px-5 outline-none transition-[border-color,box-shadow] @max-[810px]/page:flex-none",
              dark
                ? "bg-white/5 text-white placeholder:text-[#ffffff59] focus:border-(--lime)"
                : "bg-white text-(--ink) placeholder:text-[color:rgba(77,96,100,0.6)] focus:border-(--ink-2)",
            )}
            style={{
              borderColor: error
                ? dark
                  ? "#ffb4a8"
                  : "#b42318"
                : dark
                  ? "var(--line-soft)"
                  : "var(--line)",
            }}
          />
          <button
            type="submit"
            aria-busy={pending || undefined}
            disabled={pending}
            className="site-btn t-btn h-[52px] flex-none justify-center rounded-[32px] @max-[810px]/page:w-full"
            data-variant={dark ? "light" : "dark"}
          >
            {pending ? (
              <>
                <Spinner />
                <span>Sending…</span>
              </>
            ) : (
              (button ?? buttonText)
            )}
          </button>
        </div>
      )}
      <FieldError id={errorId} tone={tone}>
        {error}
      </FieldError>
      {extra}
      {note}
    </form>
  );
}
