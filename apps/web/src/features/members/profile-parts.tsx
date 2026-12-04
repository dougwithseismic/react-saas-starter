/*
 * What a member's profile shows wherever it shows (PRD 101, part A2): the
 * photo, or initials in its place, and (PRD 124) an answer to one of the
 * owner's fields.
 */
import type { ProfileFieldValue } from "@repo/contracts";
import "./profile.css";

/** A link's site, for its label: example.com. */
export const hostOf = (url: string) => {
  try {
    return new URL(url).host.replace(/^www\./, "");
  } catch {
    return url;
  }
};

/**
 * A filled-in field: its answer, or a link to the address given. (A demo
 * account's view has the answer hidden, so that shows as text.)
 */
export function ProfileFieldAnswer({ field }: { field: ProfileFieldValue }) {
  return field.kind === "link" && field.value.startsWith("https://") ? (
    <a
      href={field.value}
      target="_blank"
      rel="nofollow ugc noopener noreferrer"
    >
      {hostOf(field.value)}
    </a>
  ) : (
    field.value
  );
}

/** The filled-in fields as a list: each label, then its answer. */
export function ProfileFieldList({
  fields,
  className,
}: {
  fields: readonly ProfileFieldValue[];
  className: string;
}) {
  if (!fields.length) return null;
  return (
    <dl className={className}>
      {fields.map((field) => (
        <div key={field.id}>
          <dt>{field.label}</dt>
          <dd>
            <ProfileFieldAnswer field={field} />
          </dd>
        </div>
      ))}
    </dl>
  );
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => Array.from(part)[0]?.toUpperCase() ?? "")
    .join("") || "?";

/** The member's photo, or their initials on a soft tile. */
export function ProfileAvatar({
  name,
  src,
  size,
}: {
  name: string;
  src: string | null;
  size: "md" | "lg";
}) {
  return src ? (
    <img className="mp-avatar" data-size={size} src={src} alt="" />
  ) : (
    <span className="mp-avatar" data-size={size} aria-hidden="true">
      {initials(name)}
    </span>
  );
}
