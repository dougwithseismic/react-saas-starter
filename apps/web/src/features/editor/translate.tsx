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
import { PanelSection } from "@repo/ui";
import {
  AgentPrompt,
  AgentToolMode,
  ConnectClaudeCode,
  useAgentTool,
} from "../agent-tools/agent-handoff";

const saveTool = "save_page_translation";

export function TranslateWithAgent({
  page,
  language,
}: {
  page: Page;
  language: SiteLanguageCode;
}) {
  const { mode, endpoint } = useAgentTool(saveTool);
  const name = siteLanguage(language)?.name ?? language;
  const which = sitePartSlugs.includes(page.slug)
    ? `the "${page.title}" page (id ${page.id})`
    : pagePath(page.slug);
  return (
    <PanelSection title="Translate with an agent">
      <div className="grid gap-2.5 px-2.5">
        <p className="text-(--fr-text-muted) leading-[1.6]">
          A connected agent, such as Claude Code, can translate this page into{" "}
          {name}. It saves this draft for you to review and publish.
        </p>
        <AgentToolMode name={saveTool} mode={mode} does="save the draft" />
        <AgentPrompt
          prompt={`Use get_page_text, then save_page_translation, to translate ${which} into ${name}.`}
        />
        <ConnectClaudeCode endpoint={endpoint} />
      </div>
    </PanelSection>
  );
}
