/*
 * The workshop's code dock (PRD 108, part B): the component's source file,
 * read-only, under the frames, opened at the line it's declared on. Only a
 * development build has it, and only a development server answers for it,
 * to an admin on the same machine (the server's design/source.ts): a
 * production build drops this module and the route alike.
 */
import { designSourcePath, designSourceSchema } from "@repo/contracts";
import { Button } from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { X } from "lucide-react";
import { useEffect, useRef } from "react";
import { api } from "../../lib/api";

export default function CodeDock({
  file,
  line,
  onClose,
}: {
  /** Repo-relative, as the design manifest records it. */
  file: string;
  line: number;
  onClose: () => void;
}) {
  const source = useQuery({
    queryKey: ["admin", "design", "source", file],
    queryFn: ({ signal }) =>
      api(
        `${designSourcePath}?${new URLSearchParams({ file })}`,
        designSourceSchema,
        signal,
      ),
    staleTime: 0,
    retry: false,
  });
  const lines = source.data?.text.split("\n") ?? [];
  const body = useRef<HTMLDivElement>(null);
  // Opens at the declaration, a few lines above it in view.
  useEffect(() => {
    if (!source.data) return;
    const row = body.current?.querySelector<HTMLElement>(
      `[data-line="${Math.max(1, line - 3)}"]`,
    );
    if (row && body.current) body.current.scrollTop = row.offsetTop;
  }, [source.data, line]);

  return (
    <section
      aria-label="Source"
      className="flex h-[min(45dvh,420px)] min-h-40 flex-col border-border border-t bg-panel"
    >
      <div className="flex h-10 shrink-0 items-center gap-2 pr-1.5 pl-3">
        <h2 className="font-[550] text-foreground">Source</h2>
        <span className="min-w-0 flex-1 truncate font-mono text-(--fr-text-muted) text-[11px]">
          {file}:{line}
        </span>
        <span className="text-[11px] text-(--fr-text-muted) max-sm:hidden">
          Read-only, from this machine
        </span>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Close the source"
          onClick={onClose}
        >
          <X />
        </Button>
      </div>
      <div
        ref={body}
        className="relative min-h-0 flex-1 overflow-auto overscroll-contain bg-canvas"
      >
        {source.isPending ? (
          <p className="p-3 text-[11px] text-(--fr-text-muted)">Loading…</p>
        ) : source.isError ? (
          <p role="alert" className="p-3 text-[11px] text-destructive">
            {source.error.message}
          </p>
        ) : (
          <pre className="min-w-max py-2 font-mono text-[11px] leading-[1.6]">
            <code>
              {lines.map((text, index) => {
                const number = index + 1;
                return (
                  <div
                    key={number}
                    data-line={number}
                    data-declared={number === line || undefined}
                    className="flex pr-4 data-declared:bg-(--fr-tint-dimmed)"
                  >
                    <span className="sticky left-0 w-12 shrink-0 select-none bg-canvas pr-3 text-right text-(--fr-text-muted) tabular-nums">
                      {number}
                    </span>
                    <span className="whitespace-pre text-foreground">
                      {text || " "}
                    </span>
                  </div>
                );
              })}
            </code>
          </pre>
        )}
      </div>
    </section>
  );
}
