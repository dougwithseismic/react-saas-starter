/*
 * A design record's card (PRD 107, part A): its name, kind and how often
 * it's used, with the file and line it's declared at on hover. A record is
 * one card however often it's drawn, keyed by its id (`ui:Button`), which
 * the workshop (PRD 108) reuses for its component view at
 * /admin/design/c/<id>.
 */
import {
  type DesignKind,
  type DesignRecord,
  designKindLabels,
} from "@repo/contracts";
import { Badge, cn } from "@repo/ui";
import { type CSSProperties, memo } from "react";

const kindBadge = {
  route: "neutral",
  block: "tint",
  ui: "component",
} as const satisfies Record<DesignKind, string>;

/**
 * Where the workshop (PRD 108, part A) draws the component live: zoomed in
 * past a threshold, lazily, a few at a time. Until it lands a card shows its
 * name, kind and uses only, so this draws nothing.
 */
export function LiveRender(_props: { record: DesignRecord }) {
  return null;
}

export const DesignCard = memo(function DesignCard({
  record,
  name,
  uses,
  hidden,
  className,
  style,
}: {
  record: DesignRecord;
  /** The name to show instead of the record's: a renamed layer. */
  name?: string | null;
  /** How often it's used, as the card says it. */
  uses?: string;
  /** Left out by the search: hidden, not removed, so searching stays fast. */
  hidden?: boolean;
  className?: string;
  style?: CSSProperties;
}) {
  const title = name || record.name;
  return (
    <li
      aria-label={title}
      data-card=""
      data-record={record.id}
      title={`${record.file}:${record.line}`}
      hidden={hidden}
      style={style}
      className={cn(
        "grid w-50 gap-1.5 rounded-lg border border-(--fr-card-border) bg-card p-2.5 shadow-card",
        className,
      )}
    >
      <LiveRender record={record} />
      <span className="grid min-w-0 gap-0.5">
        <span className="truncate font-[550] text-foreground">{title}</span>
        <span className="truncate font-mono text-(--fr-text-muted) text-[11px]">
          {title === record.code ? record.group : record.code}
        </span>
      </span>
      <span className="flex min-w-0 items-center justify-between gap-1.5">
        <Badge variant={kindBadge[record.kind]}>
          {designKindLabels[record.kind]}
        </Badge>
        {uses && (
          <span className="truncate text-[11px] text-muted-foreground">
            {uses}
          </span>
        )}
      </span>
    </li>
  );
});

/** A block on a page the manifest doesn't list: removed, or from a newer build. */
export function MissingCard({
  block,
  style,
}: {
  block: string;
  style?: CSSProperties;
}) {
  return (
    <li
      aria-label={block}
      data-card=""
      data-record={`block:${block}`}
      style={style}
      className="grid w-50 gap-1.5 rounded-lg border border-(--fr-card-border) border-dashed bg-card p-2.5 text-muted-foreground"
    >
      <span className="truncate font-[550]">{block}</span>
      <span className="text-[11px]">Not in this build's manifest</span>
    </li>
  );
}
