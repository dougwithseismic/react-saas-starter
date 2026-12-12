/*
 * Self-serve Customer & Organisation MCP Agent Access panel (PRD 174).
 *
 * Displayed on `/organisation/api` alongside API Keys and Webhooks so
 * customers can connect Claude Code, Cursor, or any Streamable HTTP MCP
 * client to `POST /api/v1/mcp` using their scoped `org_live_`/`org_test_` key.
 */
import {
  type CustomerMcpToolCatalogEntry,
  customerApiV1McpPath,
  customerMcpToolCatalog,
} from "@repo/contracts";
import {
  Badge,
  createDataTableColumnHelper,
  DataTable,
  Panel,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@repo/ui";
import { Bot, Code2, Terminal } from "lucide-react";
import { useMemo } from "react";
import { CopyBlock } from "../account/tokens";

const columnHelper = createDataTableColumnHelper<CustomerMcpToolCatalogEntry>();

const catalogRows: CustomerMcpToolCatalogEntry[] = [...customerMcpToolCatalog];

export function McpConnectPanel() {
  const origin =
    typeof window !== "undefined"
      ? window.location.origin
      : "https://your-site.example";
  const endpoint = `${origin}${customerApiV1McpPath}`;

  const claudeSnippet = `claude mcp add --transport http workspace ${endpoint} --header "Authorization: Bearer org_live_..."`;
  const cursorSnippet = JSON.stringify(
    {
      mcpServers: {
        workspace: {
          url: endpoint,
          headers: {
            Authorization: "Bearer org_live_...",
          },
        },
      },
    },
    null,
    2,
  );
  const httpSnippet = [
    `curl -X POST ${endpoint} \\`,
    `  -H "Authorization: Bearer org_live_..." \\`,
    `  -H "Content-Type: application/json" \\`,
    `  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'`,
  ].join("\n");

  const columns = useMemo(
    () => [
      columnHelper.accessor("name", {
        header: "Tool",
        cell: ({ row }) => (
          <div className="grid gap-0.5">
            <code className="w-fit rounded bg-muted px-1.5 py-0.5 font-mono text-[12px] text-foreground">
              {row.original.name}
            </code>
            <span className="text-[12px] text-muted-foreground">
              {row.original.title}
            </span>
          </div>
        ),
      }),
      columnHelper.accessor("description", {
        header: "Description",
        cell: ({ getValue }) => (
          <span className="text-[13px] text-muted-foreground leading-[1.45]">
            {getValue()}
          </span>
        ),
      }),
      columnHelper.accessor("readOnly", {
        header: "Access",
        cell: ({ getValue }) =>
          getValue() ? (
            <Badge variant="success">Read</Badge>
          ) : (
            <Badge variant="warning">Write</Badge>
          ),
      }),
      columnHelper.accessor("requiredScope", {
        header: "Required scope",
        cell: ({ getValue }) => (
          <Badge variant="neutral">
            <code className="font-mono text-[11px]">{getValue()}</code>
          </Badge>
        ),
      }),
    ],
    [],
  );

  return (
    <Panel title="MCP Agent Access">
      <div className="grid gap-4">
        <p className="max-w-3xl text-[13px] text-muted-foreground leading-[1.55]">
          Connect Claude Code, Cursor, or your own AI agents directly to this
          organisation over Streamable HTTP MCP. Authenticate with any active
          organisation API key carrying the <code>mcp:invoke</code> scope (or
          legacy <code>read</code> for read-only tools) — each tool is strictly
          pinned to this workspace and filtered to the key's granted scopes.
        </p>

        <div className="grid gap-1.5">
          <span className="font-[550] text-[12px] text-muted-foreground">
            MCP server URL
          </span>
          <CopyBlock
            value={endpoint}
            label="Copy Customer MCP server address"
          />
        </div>

        <Tabs defaultValue="claude-code" className="grid gap-2.5">
          <TabsList aria-label="MCP client configuration snippets">
            <TabsTrigger value="claude-code">
              <Terminal className="size-3.5" />
              Claude Code
            </TabsTrigger>
            <TabsTrigger value="cursor">
              <Bot className="size-3.5" />
              Cursor
            </TabsTrigger>
            <TabsTrigger value="http">
              <Code2 className="size-3.5" />
              HTTP JSON-RPC
            </TabsTrigger>
          </TabsList>

          <TabsContent value="claude-code">
            <CopyBlock
              value={claudeSnippet}
              label="Copy Claude Code MCP command"
              multiline
            />
          </TabsContent>

          <TabsContent value="cursor">
            <CopyBlock
              value={cursorSnippet}
              label="Copy Cursor mcp.json snippet"
              multiline
            />
          </TabsContent>

          <TabsContent value="http">
            <CopyBlock
              value={httpSnippet}
              label="Copy HTTP JSON-RPC cURL example"
              multiline
            />
          </TabsContent>
        </Tabs>

        <div className="grid gap-2 pt-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-[550] text-[13px] text-foreground">
              Available workspace tools ({catalogRows.length})
            </h3>
            <span className="text-[12px] text-muted-foreground">
              Requires <code>mcp:invoke</code> plus each tool's scope
            </span>
          </div>

          <DataTable
            data={catalogRows}
            columns={columns}
            getRowId={(row) => row.name}
            pageSize={10}
            searchPlaceholder="Search MCP tools or scopes…"
            searchLabel="Search Customer MCP tools"
            globalFilterFn={(row, query) => {
              const needle = query.toLowerCase();
              const accessLabel = row.readOnly ? "read" : "write";
              return (
                row.name.toLowerCase().includes(needle) ||
                row.title.toLowerCase().includes(needle) ||
                row.description.toLowerCase().includes(needle) ||
                row.requiredScope.toLowerCase().includes(needle) ||
                accessLabel.includes(needle)
              );
            }}
          />
        </div>
      </div>
    </Panel>
  );
}
