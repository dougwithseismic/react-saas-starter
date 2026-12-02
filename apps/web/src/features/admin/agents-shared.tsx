/*
 * What Admin → Agents' two tabs share (PRD 113): the tabs themselves, and
 * the card that says how to connect an agent, which the Analytics tab
 * shows too while no agent has called.
 */
import { Badge, Button, tabTriggerClass } from "@repo/ui";
import { Link } from "@tanstack/react-router";
import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { useWebMcp } from "../agent-tools/provider";

const tabs = [
  { to: "/admin/agents", label: "Tools" },
  { to: "/admin/agents/analytics", label: "Analytics" },
] as const;

export function AgentsTabs({
  current,
}: {
  current: (typeof tabs)[number]["to"];
}) {
  return (
    <nav aria-label="Agents" className="flex items-center gap-0.5">
      {tabs.map((tab) => (
        <Link
          key={tab.to}
          to={tab.to}
          // Tools stays unmarked on Analytics, which is under its path.
          activeOptions={{ exact: true, includeSearch: false }}
          aria-current={tab.to === current ? "page" : undefined}
          className={tabTriggerClass}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}

function CopyField({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      <code className="truncate rounded-sm bg-(--fr-input) px-1.5 py-0.5 font-mono text-[11px] text-foreground">
        {value}
      </code>
      <Button
        variant="ghost"
        size="icon"
        aria-label={label}
        onClick={() =>
          void navigator.clipboard?.writeText(value).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          })
        }
      >
        {copied ? <Check /> : <Copy />}
      </Button>
    </span>
  );
}

export function Connection({
  mcpPath,
  mcpUrl,
}: {
  mcpPath: string;
  mcpUrl: string | null;
}) {
  const webMcp = useWebMcp();
  const endpoint = mcpUrl ?? `${window.location.origin}${mcpPath}`;
  return (
    <section
      aria-label="Connection"
      className="grid gap-3 rounded-(--fr-radius) border border-border p-3"
    >
      <h2 className="font-[550] text-foreground">Connect an agent</h2>
      <div className="grid grid-cols-2 gap-5 max-lg:grid-cols-1">
        <div className="grid content-start gap-1.5">
          <span className="text-(--fr-text-muted)">MCP endpoint</span>
          <CopyField value={endpoint} label="Copy the MCP endpoint" />
          <p className="text-muted-foreground leading-[1.6]">
            Streamable HTTP, JSON responses, no sessions. Callers act as the
            signed-in session they send; without one they get public tools.
          </p>
        </div>
        <div className="grid content-start gap-1.5">
          <span className="text-(--fr-text-muted)">WebMCP in this browser</span>
          {webMcp.source ? (
            <>
              <span className="flex items-center gap-2 text-foreground">
                <span className="size-1.5 rounded-full bg-tint" />
                Available
                <code className="font-mono text-[11px] text-muted-foreground">
                  {webMcp.source === "document"
                    ? "document.modelContext"
                    : "navigator.modelContext (older)"}
                </code>
              </span>
              <span className="text-(--fr-text-muted)">
                Registered now ({webMcp.registered.length})
              </span>
              <ul
                className="flex flex-wrap gap-1"
                aria-label="Tools registered in this browser"
              >
                {webMcp.registered.map((name) => (
                  <li key={name}>
                    <Badge variant="neutral" className="font-mono">
                      {name}
                    </Badge>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="text-muted-foreground leading-[1.6]">
              Not available. Browsers with WebMCP (such as Chrome with the
              origin trial) register the tools on every page automatically.
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
