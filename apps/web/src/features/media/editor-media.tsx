/*
 * The editors' media manifest: images on the canvas ask for the library
 * assets they show (useMediaImage's `want`), and one request fetches their
 * sizes, alt text, focal points and placeholders, so the canvas renders them
 * as visitors see them. Uploads and edits in the library refresh it. The live
 * site does the same while an admin previews a test's variant, which may
 * show images the page's own entries don't cover (a draft test's).
 */
import type { MediaManifest } from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useCallback, useMemo, useState } from "react";
import { MediaContext } from "../site/kit/media";
import { mediaManifestOptions } from "./queries";

/**
 * MediaContext's value: the entries at hand, and while `fetching`, a `want`
 * that fetches the ones images ask for (the admin manifest route).
 */
export function useFetchedMedia(
  initial: MediaManifest | undefined,
  fetching = true,
) {
  const [ids, setIds] = useState<string[]>([]);
  const want = useCallback(
    (id: string) =>
      setIds((current) =>
        current.includes(id) ? current : [...current, id].sort(),
      ),
    [],
  );
  const manifest = useQuery({
    ...mediaManifestOptions(ids),
    enabled: fetching && ids.length > 0,
  });
  return useMemo(
    () => ({
      entries: { ...initial, ...manifest.data },
      want: fetching ? want : undefined,
    }),
    [initial, manifest.data, fetching, want],
  );
}

export function EditorMedia({
  initial,
  children,
}: {
  /** Entries already at hand (the live page's own). */
  initial?: MediaManifest;
  children: ReactNode;
}) {
  const value = useFetchedMedia(initial);
  return (
    <MediaContext.Provider value={value}>{children}</MediaContext.Provider>
  );
}
