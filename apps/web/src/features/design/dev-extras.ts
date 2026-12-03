/*
 * The Map's developer extras (PRD 107, part C), on your own machine only:
 * which source files differ from `main` (a coloured border on their nodes)
 * and Open in editor. They come from GET /api/admin/design/changes, which,
 * like the code dock's route, only a development server has and only an
 * admin on the same machine gets (the server's design/source.ts). A
 * production build never asks: `import.meta.env.DEV` is false there.
 */
import {
  type DesignChange,
  type DesignRecord,
  designChangesPath,
  designChangesSchema,
} from "@repo/contracts";
import { skipToken, useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { api } from "../../lib/api";
import { adminKey } from "../admin/queries";
import { sessionOptions } from "../auth/queries";

export type DevExtras = {
  /** Whether a record's file differs from `main`, and how. */
  change: (record: DesignRecord) => DesignChange["status"] | undefined;
  /** Opens the file at its line in VS Code (or the editor that takes vscode:). */
  editorHref: (file: string, line: number) => string;
};

/** The extras, or null in production, for the demo account, or until they load. */
export function useDevExtras(): DevExtras | null {
  const session = useQuery(sessionOptions);
  const on = import.meta.env.DEV && session.data?.user.role === "admin";
  const changes = useQuery({
    queryKey: [...adminKey, "design", "changes"],
    queryFn: on
      ? ({ signal }) => api(designChangesPath, designChangesSchema, signal)
      : skipToken,
    staleTime: 15_000,
    retry: false,
  });
  const data = on ? changes.data : undefined;
  return useMemo(() => {
    if (!data) return null;
    const files = new Map(data.files.map((item) => [item.file, item.status]));
    return {
      change: (record) =>
        files.get(record.file) ??
        (record.module ? files.get(record.module) : undefined),
      editorHref: (file, line) =>
        `vscode://file${encodeURI(`${data.root}/${file}`)}:${line}`,
    };
  }, [data]);
}
