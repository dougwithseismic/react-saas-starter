/*
 * The editors' media manifest: images on the canvas ask for the library
 * assets they show (useMediaImage's `want`), and one request fetches their
 * sizes, alt text, focal points and placeholders, so the canvas renders them
 * as visitors see them. Uploads and edits in the library refresh it.
 */
import type { MediaManifest } from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useCallback, useMemo, useState } from "react";
import { MediaContext } from "../site/kit/media";
import { mediaManifestOptions } from "./queries";

export function EditorMedia({
  initial,
  children,
}: {
  /** Entries already at hand (the live page's own). */
  initial?: MediaManifest;
  children: ReactNode;
}) {
  const [ids, setIds] = useState<string[]>([]);
  const want = useCallback(
    (id: string) =>
      setIds((current) =>
        current.includes(id) ? current : [...current, id].sort(),
      ),
    [],
  );
  const manifest = useQuery(mediaManifestOptions(ids));
  const value = useMemo(
    () => ({ entries: { ...initial, ...manifest.data }, want }),
    [initial, manifest.data, want],
  );
  return (
    <MediaContext.Provider value={value}>{children}</MediaContext.Provider>
  );
}
