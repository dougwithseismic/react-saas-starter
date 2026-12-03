/*
 * What a member's profile shows wherever it shows (PRD 101, part A2): the
 * photo, or initials in its place.
 */
import "./profile.css";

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
