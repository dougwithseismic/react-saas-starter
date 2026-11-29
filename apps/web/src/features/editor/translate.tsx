/*
 * "Translate with an agent" in the editor's Style panel, on a translation
 * (PRD 54). The server calls no model: a connected agent (Claude Code, a
 * desktop assistant) reads the page with get_page_text and saves this draft
 * with save_page_translation, and the editor picks the new draft up. The
 * panel hands over a prompt and the connect command.
 */
import {
  type Page,
  pagePath,
  type SiteLanguageCode,
  siteLanguage,
  sitePartSlugs,
} from "@repo/contracts";
import { Badge, PanelSection } from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";
import { CopyBlock, claudeCommand } from "../account/tokens";
import { adminAgentToolsOptions } from "../agent-tools/queries";

const saveTool = "save_page_translation";

const modeLabel = {
  on: { text: "On", variant: "tint" },
  approval: { text: "Needs approval", variant: "neutral" },
  off: { text: "Off", variant: "label" },
} as const;

export function TranslateWithAgent({
  page,
  language,
}: {
  page: Page;
  language: SiteLanguageCode;
}) {
  const tools = useQuery(adminAgentToolsOptions);
  const name = siteLanguage(language)?.name ?? language;
  const which = sitePartSlugs.includes(page.slug)
    ? `the "${page.title}" page (id ${page.id})`
    : pagePath(page.slug);
  const prompt = `Use get_page_text, then save_page_translation, to translate ${which} into ${name}.`;
  const mode = tools.data?.tools.find((tool) => tool.name === saveTool)?.mode;
  const endpoint = tools.data
    ? (tools.data.mcpUrl ?? `${window.location.origin}${tools.data.mcpPath}`)
    : null;
  return (
    <PanelSection title="Translate with an agent">
      <div className="grid gap-2.5 px-2.5">
        <p className="text-(--fr-text-muted) leading-[1.6]">
          A connected agent, such as Claude Code, can translate this page into{" "}
          {name}. It saves this draft for you to review and publish.
        </p>
        <div className="flex min-h-6 items-center justify-between gap-2">
          <span className="font-mono text-[11px] text-muted-foreground">
            {saveTool}
          </span>
          {mode && (
            <Link
              to="/admin/agents"
              aria-label={`${saveTool}: ${modeLabel[mode].text}. Change it in Agents`}
            >
              <Badge variant={modeLabel[mode].variant}>
                {modeLabel[mode].text}
              </Badge>
            </Link>
          )}
        </div>
        {mode === "off" && (
          <p className="text-(--fr-text-muted) leading-[1.6]">
            Turn it on in{" "}
            <Link to="/admin/agents" className="text-tint hover:underline">
              Admin → Agents
            </Link>{" "}
            so an agent can save the draft.
          </p>
        )}
        <div className="grid gap-1.5">
          <span className="text-label">Ask your agent</span>
          <CopyBlock value={prompt} label="Copy the prompt" prose compact />
        </div>
        {endpoint && (
          <details className="group">
            <summary className="flex cursor-pointer list-none items-center gap-1 text-(--fr-text-muted) hover:text-foreground">
              <ChevronRight className="size-3 transition-transform group-open:rotate-90" />
              Connect Claude Code
            </summary>
            <div className="grid gap-1.5 pt-2">
              <CopyBlock
                value={claudeCommand(endpoint, "<your token>")}
                label="Copy the Claude Code command"
                multiline
                compact
              />
              <p className="text-(--fr-text-muted) leading-[1.6]">
                Replace {"<your token>"} with one from{" "}
                <Link
                  to="/account"
                  search={{ tab: "tokens" }}
                  className="text-tint hover:underline"
                >
                  Account → Tokens
                </Link>
                .
              </p>
            </div>
          </details>
        )}
      </div>
    </PanelSection>
  );
}
