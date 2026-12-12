/*
 * Organisation settings → API & Webhooks (PRD 164).
 *
 * Shows a clean upgrade nudge when the organisation's plan lacks `apiAccess`,
 * or the API Keys and Webhooks management panels for owners and admins.
 */
import { Panel } from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Loading, QueryError } from "../../components/query-state";
import { useOrganisation } from "../organisations/context";
import { ApiKeysPanel, CustomerApiQuickstartCard } from "./api-keys-panel";
import { McpConnectPanel } from "./mcp-connect-panel";
import { orgApiKeysOptions, orgWebhooksOptions } from "./queries";
import { WebhooksPanel } from "./webhooks-panel";

export default function OrganisationApiPage() {
  const { organisation, canManage } = useOrganisation();
  const keysQuery = useQuery(orgApiKeysOptions(organisation.id));
  const webhooksQuery = useQuery(orgWebhooksOptions(organisation.id));

  if (keysQuery.isPending || webhooksQuery.isPending) return <Loading />;
  if (keysQuery.error)
    return (
      <QueryError
        error={keysQuery.error}
        retry={() => void keysQuery.refetch()}
      />
    );
  if (webhooksQuery.error)
    return (
      <QueryError
        error={webhooksQuery.error}
        retry={() => void webhooksQuery.refetch()}
      />
    );

  const entitled = Boolean(
    keysQuery.data?.entitled && webhooksQuery.data?.entitled,
  );
  const keys = keysQuery.data?.keys ?? [];
  const endpoints = webhooksQuery.data?.endpoints ?? [];

  return (
    <div className="grid gap-5">
      <p className="text-(--fr-text-muted) leading-[1.5]">
        Programmatic API keys and real-time outbound webhooks for{" "}
        {organisation.name}.
      </p>

      {!entitled && (
        <Panel title="API access comes with the Pro and Team plans">
          <p className="text-[13px] text-muted-foreground leading-[1.55]">
            Upgrade your organisation's plan to unlock programmatic API access
            and self-serve outbound webhooks:
          </p>
          <ul className="grid list-disc gap-1 pl-5 text-[13px] text-foreground sm:grid-cols-2">
            <li>Fine-grained scoped Bearer API keys &amp; IP allowlists</li>
            <li>Public Customer REST API v1 (/api/v1/*) &amp; /api/app/*</li>
            <li>Workspace MCP Server (/api/v1/mcp) for AI agents</li>
            <li>Per-key rate limits &amp; metered API call allowances</li>
            <li>Signed HTTPS webhooks with automatic retries</li>
          </ul>
          <div className="actions">
            <Link className="button" to="/organisation/billing">
              Upgrade in billing
            </Link>
          </div>
        </Panel>
      )}

      {entitled && <CustomerApiQuickstartCard />}

      {(entitled || keys.length > 0) && (
        <ApiKeysPanel
          organizationId={organisation.id}
          keys={keys}
          entitled={entitled}
          canManage={canManage}
        />
      )}

      {(entitled || endpoints.length > 0) && (
        <WebhooksPanel
          organizationId={organisation.id}
          endpoints={endpoints}
          entitled={entitled}
          canManage={canManage}
        />
      )}

      {entitled && <McpConnectPanel />}
    </div>
  );
}
