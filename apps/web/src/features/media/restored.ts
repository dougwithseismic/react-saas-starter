/*
 * After an old version of a page or a component is restored (PRD 131):
 * what became of the library files it names. History isn't rewritten when
 * a file is replaced everywhere, so the server takes the version through
 * the replacements made since, brings back a file it uses from the bin,
 * and says which files have been deleted. This puts that in words.
 */
import type { MediaRestored } from "@repo/contracts";
import { toast } from "@repo/ui";
import { plural } from "../experiments/queries";

/** How many addresses a notice lists before "and N more". */
const listed = 3;
const capital = (text: string) =>
  `${text.charAt(0).toUpperCase()}${text.slice(1)}`;

/**
 * The notice for a restore's files, or null when there's nothing to say:
 * a warning when files it used have been deleted (they show nothing until
 * others are picked), otherwise a line about the ones that were swapped
 * or brought back.
 */
export function restoredMediaNotice(media: MediaRestored | undefined) {
  if (!media) return null;
  const { replaced, unbinned, missing } = media;
  const done = [
    replaced.length
      ? `${plural(replaced.length, "file")} replaced since ${replaced.length === 1 ? "shows as its replacement" : "show as their replacements"}`
      : "",
    unbinned.length
      ? `${plural(unbinned.length, "file")} came back from the media bin`
      : "",
  ].filter(Boolean);
  if (missing.length) {
    const one = missing.length === 1;
    return {
      warning: true,
      title: `${plural(missing.length, "file")} this version used ${one ? "has" : "have"} been deleted`,
      description: `${one ? "It shows" : "They show"} nothing until you pick ${one ? "another" : "others"}: ${missing.slice(0, listed).join(", ")}${missing.length > listed ? ` and ${missing.length - listed} more` : ""}.${done.length ? ` ${capital(done.join(", and "))}.` : ""}`,
    };
  }
  const [first, ...rest] = done;
  if (!first) return null;
  return {
    warning: false,
    title: capital(first),
    description: rest.length ? `${capital(rest.join(", and "))}.` : undefined,
  };
}

/** Shows that notice, beside whatever says the restore went through. */
export function noteRestoredMedia(media: MediaRestored | undefined) {
  const notice = restoredMediaNotice(media);
  if (!notice) return;
  (notice.warning ? toast.warning : toast)(notice.title, {
    id: "restored-media",
    description: notice.description,
    duration: notice.warning ? 20_000 : 10_000,
  });
}
