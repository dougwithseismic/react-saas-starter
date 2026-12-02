/*
 * What members' home's blocks share (PRD 101, part A): the member's own
 * home (the sample in the editor), the section shell, a progress bar and
 * the editor's notes.
 */
import type { MembersHome } from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { cx, Section, WRAP } from "../site/blocks/pages/shared";
import { EText, useEditing } from "../site/kit/editable";
import { membersHomeOptions } from "./queries";
import { editorSampleHome } from "./sample";
import "./members.css";

export type ShownHome =
  | { state: "sample"; home: MembersHome; editing: true }
  | { state: "member"; home: MembersHome; editing: false }
  | { state: "signed-out"; home: null; editing: false }
  | { state: "loading"; home: null; editing: false };

/**
 * The member's home: theirs on the site, the sample in the editor. Null
 * while it loads and for a signed-out visitor.
 */
export function useMembersHome(): ShownHome {
  const editing = useEditing();
  const query = useQuery({ ...membersHomeOptions, enabled: !editing });
  if (editing) return { state: "sample", home: editorSampleHome, editing };
  if (query.data) return { state: "member", home: query.data, editing };
  if (query.data === null)
    return { state: "signed-out", home: null, editing: false };
  return { state: "loading", home: null, editing: false };
}

/** A section of the home: its own tight rhythm, in the site's look. */
export function MembersSection({
  className,
  children,
  label,
}: {
  className?: string;
  children: ReactNode;
  /** The section's heading's prop path, if it has one. */
  label?: string;
}) {
  return (
    <Section className={cx("mh-section", className)}>
      <div className={cx(WRAP, "mh-pad")}>
        {label && (
          <EText
            path={label}
            as="h2"
            className="t-h4 mh-heading"
            placeholder="Add a heading"
          />
        )}
        {children}
      </div>
    </Section>
  );
}

/** "3 of 11 lessons", as a bar and in words. */
export function Progress({ done, total }: { done: number; total: number }) {
  const share = total > 0 ? Math.min(1, done / total) : 0;
  return (
    <span className="mh-progress">
      <span
        className="mh-progress-bar"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={done}
        aria-label={`${done} of ${total} lessons done`}
      >
        <span style={{ width: `${Math.round(share * 100)}%` }} />
      </span>
      <span className="t-sm mh-progress-text">
        {done} of {total} {total === 1 ? "lesson" : "lessons"}
      </span>
    </span>
  );
}

/** In the editor only: where a section's content comes from. */
export function MembersNote({ children }: { children: ReactNode }) {
  return (
    <p className="mh-note" role="note" contentEditable={false}>
      {children}
    </p>
  );
}

/** A small, safe "when" for a date and time, in the visitor's own zone. */
export function formatWhen(iso: string) {
  return new Date(iso).toLocaleString(undefined, {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}
