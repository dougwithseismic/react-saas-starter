/*
 * Small pieces every audience form shares: the honeypot, the send button
 * with its progress state, and the round check that marks a sent form.
 */
import { Check, LoaderCircle } from "lucide-react";
import type { ReactNode } from "react";
import "./audience.css";

/** A field only bots fill in. The server drops any post that fills it. */
export function Honeypot() {
  return (
    <div className="aud-trap" aria-hidden="true">
      <label>
        Leave this empty
        <input name="nickname" type="text" tabIndex={-1} autoComplete="off" />
      </label>
    </div>
  );
}

/** The round mark beside a "sent" message. */
export function SentMark({ tone }: { tone: "light" | "dark" }) {
  return (
    <span
      aria-hidden="true"
      className="grid size-10 flex-none place-items-center rounded-full"
      style={
        tone === "dark"
          ? { background: "var(--lime)", color: "var(--ink-2)" }
          : { background: "var(--ink-2)", color: "var(--lime)" }
      }
    >
      <Check size={18} strokeWidth={2.5} />
    </span>
  );
}

/** A spinner, for buttons while a form is sending. */
export function Spinner({ size = 16 }: { size?: number }) {
  return (
    <LoaderCircle
      aria-hidden="true"
      size={size}
      className="animate-spin motion-reduce:animate-none"
    />
  );
}

/** A field's message under it: an error, announced as it appears. */
export function FieldError({
  id,
  tone = "light",
  children,
}: {
  id: string;
  tone?: "light" | "dark";
  children?: ReactNode;
}) {
  if (!children) return null;
  return (
    <span
      id={id}
      role="alert"
      className="t-sm aud-in mt-1.5 block"
      style={{ color: tone === "dark" ? "#ffb4a8" : "#b42318" }}
    >
      {children}
    </span>
  );
}
