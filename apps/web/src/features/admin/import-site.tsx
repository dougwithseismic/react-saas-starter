/*
 * Importing an existing marketing site (PRD 66). The server fetches nothing
 * and calls no model: a connected agent such as Claude Code reads the old
 * site itself, maps each page to the site's blocks with list_blocks and
 * saves it with import_page as an unpublished page marked "Imported". After
 * review, the old address can redirect to the new page in one step.
 */
import {
  importOldPath,
  importRedirectSchema,
  type PageSummary,
  pagePath,
} from "@repo/contracts";
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
  Feedback,
  Input,
  PanelSection,
  toast,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Download } from "lucide-react";
import { useId, useState } from "react";
import { post } from "../../lib/api";
import {
  AgentPrompt,
  AgentToolMode,
  ConnectClaudeCode,
  useAgentTool,
} from "../agent-tools/agent-handoff";
import { Fact } from "./list";
import { redirectsOptions, siteKey } from "./queries";

export const importTool = "import_page";

/** The prompt that starts a connected agent on the import. */
export function importPrompt(site: string) {
  const address = site.trim();
  const where = address ? `my current site at ${address}` : "my current site";
  return `Import ${where} into this one. Read its pages yourself: the home page and every page its navigation and footer link to. Call list_blocks once, then recreate each page with ${importTool}: map each section to the closest block, keep the words, links and image addresses as they are, and leave out the old header, footer and cookie banner. Use the old path as the address; if it's taken, use another and tell me which. Don't publish anything: every page is saved as a draft for me to review.`;
}

/** "Import with an agent": beside New page, and in the empty list. */
export function ImportWithAgentDialog({
  variant = "secondary",
}: {
  variant?: "secondary" | "primary";
}) {
  const [site, setSite] = useState("");
  const inputId = useId();
  const { mode, endpoint } = useAgentTool(importTool);
  return (
    <Dialog onOpenChange={(open) => !open && setSite("")}>
      <DialogTrigger asChild>
        <Button variant={variant} className="shrink-0">
          <Download />
          <span className={variant === "secondary" ? "max-sm:sr-only" : ""}>
            Import with an agent
          </span>
        </Button>
      </DialogTrigger>
      <DialogContent>
        <div className="grid gap-4" data-testid="import-with-agent">
          <div className="grid gap-1">
            <DialogTitle>Import your site with an agent</DialogTitle>
            <DialogDescription>
              Moving from Framer, Webflow or WordPress? A connected agent, such
              as Claude Code, reads your current site and rebuilds each page
              here from the site's blocks. Every page arrives as a draft marked
              Imported. Nothing is published until you publish it.
            </DialogDescription>
          </div>
          <div className="grid gap-1.5">
            <label htmlFor={inputId} className="text-label">
              Your current site
            </label>
            <Input
              id={inputId}
              value={site}
              maxLength={200}
              inputMode="url"
              onChange={(event) => setSite(event.target.value)}
              placeholder="https://www.example.com"
            />
          </div>
          <AgentToolMode
            name={importTool}
            mode={mode}
            does="save the imported pages"
          />
          <AgentPrompt prompt={importPrompt(site)} />
          <ConnectClaudeCode endpoint={endpoint} />
          <p className="text-(--fr-text-muted) leading-[1.6]">
            Images keep loading from your old site until you replace them; the
            editor lists them. Once a page is reviewed, redirect its old address
            to it from the page's details here.
          </p>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** "Imported" on a page an agent brought over from the old site. */
export function ImportedBadge({ from }: { from: string }) {
  return (
    <Badge variant="component" title={`Imported from ${from}`}>
      <Download className="mr-1 size-3" aria-hidden />
      Imported
    </Badge>
  );
}

/**
 * Where an imported page came from, and the one step that redirects its old
 * address to it. The redirect answers once the page is published.
 */
export function ImportedFrom({
  page,
}: {
  page: PageSummary & { importedFrom: string };
}) {
  const queryClient = useQueryClient();
  const redirects = useQuery(redirectsOptions);
  const from = importOldPath(page.importedFrom);
  const to = pagePath(page.slug);
  const redirected = redirects.data?.some(
    (redirect) => redirect.from === from && redirect.to === to,
  );
  const add = useMutation({
    mutationFn: () =>
      post(
        `/api/admin/pages/${encodeURIComponent(page.id)}/import-redirect`,
        importRedirectSchema,
      ),
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: siteKey });
      toast.success(
        page.status === "published"
          ? `${result.from} now redirects to ${result.to}`
          : `${result.from} will redirect to ${result.to} once you publish`,
      );
    },
  });
  return (
    <PanelSection title="Imported">
      <Fact label="From">
        <a
          href={page.importedFrom}
          target="_blank"
          rel="noreferrer noopener"
          className="text-tint hover:underline"
          title={page.importedFrom}
        >
          {page.importedFrom.replace(/^https?:\/\//, "")}
        </a>
      </Fact>
      <div className="grid gap-2 pt-1 pl-2.5">
        {from === to ? (
          <p className="text-(--fr-text-muted) leading-[1.6]">
            It keeps its old address, {to}, so no redirect is needed.
          </p>
        ) : redirected ? (
          <p className="text-(--fr-text-muted) leading-[1.6]">
            {from} redirects here
            {page.status === "published" ? "" : " once you publish"}.
          </p>
        ) : (
          <>
            <p className="text-(--fr-text-muted) leading-[1.6]">
              Once your domain points here, links to the old address can land on
              this page.
            </p>
            <p className="flex min-w-0 items-center gap-1.5 font-mono text-[11px] text-foreground">
              <span className="truncate">{from}</span>
              <ArrowRight className="size-3 shrink-0" aria-label="to" />
              <span className="truncate">{to}</span>
            </p>
            <Button
              variant="secondary"
              disabled={add.isPending || !from}
              onClick={() => add.mutate()}
            >
              Redirect the old address
            </Button>
          </>
        )}
        <Feedback error={add.error?.message} />
      </div>
    </PanelSection>
  );
}
