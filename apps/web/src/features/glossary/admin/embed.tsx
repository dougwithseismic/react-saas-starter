/*
 * Embed a term (PRD 96, part B): the snippet a partner pastes to show a
 * published term's definition card on their site, an iframe on our origin
 * with no script, and a live preview of the card. A draft can't be
 * embedded: the card is a 404 until the term is published.
 */
import {
  glossaryEmbedHeight,
  glossaryEmbedPath,
  glossaryEmbedSnippet,
} from "@repo/contracts";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  Textarea,
  Tooltip,
} from "@repo/ui";
import { Check, Code, Copy } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { siteOrigin } from "../../../lib/ssr";

/** The Embed button for the term editor's bar, and its dialog. */
export function EmbedTerm({
  term,
  published,
}: {
  /** The term as saved: its live address and name. */
  term: { slug: string; name: string };
  published: boolean;
}) {
  const [open, setOpen] = useState(false);
  if (!published)
    return (
      <Tooltip content="Publish the term to embed it on other sites">
        <span>
          <Button variant="ghost" size="icon" aria-label="Embed" disabled>
            <Code />
          </Button>
        </span>
      </Tooltip>
    );
  return (
    <>
      <Tooltip content="Embed on another site">
        <Button
          variant="ghost"
          size="icon"
          aria-label="Embed"
          onClick={() => setOpen(true)}
        >
          <Code />
        </Button>
      </Tooltip>
      {open && <EmbedDialog term={term} onOpenChange={setOpen} />}
    </>
  );
}

function EmbedDialog({
  term,
  onOpenChange,
}: {
  term: { slug: string; name: string };
  onOpenChange: (open: boolean) => void;
}) {
  const id = useId();
  const origin = siteOrigin();
  const snippet = glossaryEmbedSnippet(origin, term);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1600);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="w-[min(560px,calc(100%-32px))]">
        <div className="grid gap-1 pr-8">
          <DialogTitle>Embed this term</DialogTitle>
          <DialogDescription>
            Partners paste this on their site to show the definition, with a
            link back to its page here. It shows your changes within minutes,
            and stops showing the term if you unpublish it.
          </DialogDescription>
        </div>
        <div className="grid gap-1.5">
          <label htmlFor={id} className="text-label">
            Embed code
          </label>
          <Textarea
            id={id}
            readOnly
            rows={3}
            value={snippet}
            onFocus={(event) => event.currentTarget.select()}
            className="resize-none break-all font-mono text-[11px]"
          />
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted-foreground text-xs">
              No script: an iframe {glossaryEmbedHeight}px tall, as wide as its
              column.
            </span>
            <Button
              size="sm"
              onClick={() =>
                void navigator.clipboard
                  .writeText(snippet)
                  .then(() => setCopied(true))
              }
            >
              {copied ? <Check /> : <Copy />}
              {copied ? "Copied" : "Copy"}
            </Button>
          </div>
        </div>
        <div className="grid gap-1.5">
          <span className="text-label">Preview</span>
          <iframe
            src={glossaryEmbedPath(term.slug)}
            title={`${term.name}: definition`}
            width="100%"
            height={glossaryEmbedHeight}
            loading="lazy"
            className="block rounded-md border-0 bg-transparent"
          />
        </div>
      </DialogContent>
    </Dialog>
  );
}
