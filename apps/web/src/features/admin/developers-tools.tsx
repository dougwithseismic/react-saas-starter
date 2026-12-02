/*
 * Admin → Developers, the agent tools (PRD 105, part C1): the tools written
 * in apps/server/src/app/index.ts under `tools`, served over MCP and WebMCP
 * beside the starter's. Each shows who may call it, whether it reads or
 * writes and whether it's on; an admin turns one on or off in Admin →
 * Agents, as for the starter's tools. Nothing here edits them.
 */
import type { AgentToolAudience, AppToolSummary } from "@repo/contracts";
import { Badge, SettingsCard } from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Bot } from "lucide-react";
import { adminAgentToolsOptions } from "../agent-tools/queries";

const seconds = (ms: number) => `${Math.round(ms / 1000)} s`;

const audienceCopy: Record<AgentToolAudience, string> = {
  public: "Anyone",
  user: "Signed in",
  admin: "Admins",
};

const modeLabel = {
  on: { text: "On", variant: "tint" },
  approval: { text: "Needs approval", variant: "neutral" },
  off: { text: "Off", variant: "label" },
} as const;

const example = `// apps/server/src/app/index.ts
export default defineApp({
  tools: [
    defineTool({
      name: "app_whoami",
      title: "Who am I",
      description: "The signed-in person's name and role.",
      audience: "user",
      input: z.object({}),
      annotations: { readOnlyHint: true, destructiveHint: false },
      run: (input, ctx) => ({ name: ctx.user.name, role: ctx.user.role }),
    }),
  ],
});`;

/** No tool yet: what one looks like. */
function FirstTool() {
  return (
    <div className="grid gap-3 px-1 py-2">
      <div className="grid justify-items-center gap-1.5 text-center">
        <Bot aria-hidden className="size-5 text-(--fr-text-muted)" />
        <p className="text-foreground">No tools of your own yet</p>
        <p className="max-w-[56ch] text-(--fr-text-muted) leading-[1.6]">
          List one made with <code>defineTool</code> under <code>tools</code> in{" "}
          <code className="font-mono text-[12px]">
            apps/server/src/app/index.ts
          </code>{" "}
          and restart the server. Name it <code>app_</code> and then snake_case,
          so it never clashes with the starter's.
        </p>
      </div>
      <pre className="overflow-x-auto rounded-lg border border-(--fr-card-border) bg-(--fr-input) p-2.5 font-mono text-[12px] text-foreground leading-[1.6]">
        {example}
      </pre>
      <p className="text-(--fr-text-muted) leading-[1.6]">
        The file ships with an example for admins (who signed up lately)
        switched off.
      </p>
    </div>
  );
}

export function ToolsCard({ tools }: { tools: AppToolSummary[] }) {
  // Whether each is on, from Admin → Agents' list of every tool.
  const agents = useQuery({
    ...adminAgentToolsOptions,
    enabled: tools.length > 0,
  });
  const modeOf = (name: string) =>
    agents.data?.tools.find((tool) => tool.name === name)?.mode;
  return (
    <SettingsCard
      title="Agent tools"
      description="Your code, called by AI agents beside the starter's tools: Claude or Cursor over MCP with a personal access token, or the browser's own agent with WebMCP. Each gets the same checks as the starter's: only the audience it names sees and calls it, its input is checked first and every call is logged. One that writes stays off until an admin turns it on in Agents."
    >
      {tools.length === 0 ? (
        <FirstTool />
      ) : (
        <ul aria-label="Agent tools" className="grid">
          {tools.map((tool) => {
            const mode = modeOf(tool.name);
            return (
              <li
                key={tool.name}
                aria-label={tool.name}
                className="grid gap-1.5 border-(--fr-card-border) border-b py-3 first:pt-0.5 last:border-b-0 last:pb-0.5"
              >
                <div className="flex items-start gap-3">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-(--fr-input) text-muted-foreground [&_svg]:size-4">
                    <Bot aria-hidden />
                  </span>
                  <div className="grid min-w-0 flex-1 gap-0.5">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="font-[550] text-foreground">
                        {tool.title}
                      </span>
                      <code className="min-w-0 break-all font-mono text-(--fr-text-muted) text-[12px]">
                        {tool.name}
                      </code>
                    </span>
                    <span className="text-(--fr-text-muted) leading-[1.6]">
                      {tool.description}
                    </span>
                    <span className="flex flex-wrap items-center gap-2 pt-1">
                      <Badge variant="neutral">
                        {audienceCopy[tool.audience]}
                      </Badge>
                      <Badge variant={tool.writes ? "component" : "neutral"}>
                        {tool.writes ? "Writes" : "Reads"}
                      </Badge>
                      {mode && (
                        <Link
                          to="/admin/agents"
                          search={{ selected: tool.name }}
                          aria-label={`${modeLabel[mode].text}. Change it in Agents`}
                        >
                          <Badge variant={modeLabel[mode].variant}>
                            {modeLabel[mode].text}
                          </Badge>
                        </Link>
                      )}
                      <span className="text-(--fr-text-muted)">
                        times out after {seconds(tool.timeoutMs)}
                      </span>
                    </span>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </SettingsCard>
  );
}
