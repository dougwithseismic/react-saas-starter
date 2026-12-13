/*
 * Admin → Developers — Platform & Modules (PRD 182): displays the active
 * declarative module preset from `packages/contracts/src/app/modules.ts`,
 * every Core & Optional module (enabled state, reason, dependencies, API
 * prefixes), detected custom `app` schema tables, protected buyer zones, and
 * linear release metadata.
 */
import type { PlatformModuleSummary } from "@repo/contracts";
import {
  Badge,
  createDataTableColumnHelper,
  DataTable,
  EmptyState,
  KpiCard,
  KpiGrid,
  SettingsCard,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { Blocks, Database, FolderLock, Layers, Shield } from "lucide-react";
import { useMemo } from "react";
import { Loading, QueryError } from "../../components/query-state";
import { platformOverviewOptions } from "./queries";

const moduleCol = createDataTableColumnHelper<PlatformModuleSummary>();

function reasonBadge(mod: PlatformModuleSummary) {
  if (mod.reason === "core") return { label: "Core", variant: "tint" as const };
  if (mod.reason === "explicit")
    return { label: "Explicit", variant: "success" as const };
  if (mod.reason === "dependency")
    return { label: "Dependency", variant: "warning" as const };
  if (mod.reason === "preset")
    return { label: "Preset", variant: "neutral" as const };
  return { label: "Disabled", variant: "neutral" as const };
}

export function PlatformSection() {
  const query = useQuery(platformOverviewOptions);

  const columns = useMemo(
    () => [
      moduleCol.accessor("label", {
        header: "Module",
        cell: ({ row }) => (
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="font-medium text-foreground">
                {row.original.label}
              </span>
              <span className="font-mono text-[11px] text-(--fr-text-muted)">
                {row.original.id}
              </span>
            </div>
            <p className="mt-0.5 text-[12px] text-(--fr-text-muted)">
              {row.original.description}
            </p>
          </div>
        ),
      }),
      moduleCol.accessor("category", {
        header: "Category",
        cell: (info) => (
          <Badge variant="neutral" className="capitalize">
            {info.getValue()}
          </Badge>
        ),
      }),
      moduleCol.accessor("enabled", {
        header: "Status",
        cell: ({ row }) => {
          const on = row.original.enabled;
          return (
            <Badge variant={on ? "success" : "neutral"}>
              {on ? "Enabled" : "Disabled"}
            </Badge>
          );
        },
      }),
      moduleCol.accessor("reason", {
        header: "Source",
        cell: ({ row }) => {
          const badge = reasonBadge(row.original);
          return <Badge variant={badge.variant}>{badge.label}</Badge>;
        },
      }),
      moduleCol.display({
        id: "dependencies",
        header: "Dependencies",
        enableSorting: false,
        cell: ({ row }) => {
          const deps = row.original.dependsOn;
          const reqBy = row.original.requiredBy;
          if (deps.length === 0 && reqBy.length === 0) {
            return <span className="text-(--fr-text-muted)">—</span>;
          }
          return (
            <div className="flex flex-wrap gap-1 text-[11px]">
              {deps.map((dep) => (
                <Badge key={`dep-${dep}`} variant="neutral">
                  needs {dep}
                </Badge>
              ))}
              {reqBy.map((holder) => (
                <Badge key={`req-${holder}`} variant="tint">
                  used by {holder}
                </Badge>
              ))}
            </div>
          );
        },
      }),
    ],
    [],
  );

  if (query.isPending) return <Loading />;
  if (query.isError) {
    return <QueryError error={query.error} retry={() => query.refetch()} />;
  }

  const data = query.data;

  return (
    <div className="grid gap-5">
      <KpiGrid columns={4}>
        <KpiCard
          label="Active preset"
          value={data.presetLabel}
          hint={`preset: "${data.preset}"`}
          icon={<Layers className="size-4" />}
        />
        <KpiCard
          label="Optional modules"
          value={`${data.optionalEnabled} / ${data.optionalTotal}`}
          hint={`${data.coreCount} core modules always on`}
          icon={<Blocks className="size-4" />}
        />
        <KpiCard
          label="Custom app tables"
          value={data.appTables.length}
          hint="Isolated in Postgres `app` schema"
          icon={<Database className="size-4" />}
        />
        <KpiCard
          label="Protected buyer zones"
          value={data.protectedZones.length}
          hint={
            data.release?.version
              ? `Release ${data.release.version}`
              : "Preserved on upgrades"
          }
          icon={<Shield className="size-4" />}
        />
      </KpiGrid>

      <SettingsCard
        title="Modules"
        description={`${data.presetDescription} Edit packages/contracts/src/app/modules.ts to change presets or toggle individual optional modules.`}
      >
        <DataTable
          columns={columns}
          data={data.modules}
          searchPlaceholder="Filter modules by name, id or category…"
        />
      </SettingsCard>

      <SettingsCard
        title="Custom app tables"
        description="Tables defined in packages/db/src/schema/app/ live in their own PostgreSQL `app` schema with an independent migration journal so upstream Core migrations never collide."
      >
        {data.appTables.length === 0 ? (
          <EmptyState
            icon={<Database className="size-5" />}
            title="No custom app tables yet"
            description="Define tables with appSchema.table(...) in packages/db/src/schema/app/index.ts and run pnpm db:app:generate."
          />
        ) : (
          <div className="grid gap-2">
            {data.appTables.map((table) => (
              <div
                key={`${table.schema}.${table.name}`}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-(--fr-border) px-3 py-2.5"
              >
                <div className="flex items-center gap-2">
                  <Badge variant="tint">{table.schema}</Badge>
                  <span className="font-mono text-[13px] font-medium text-foreground">
                    {table.name}
                  </span>
                </div>
                <span className="font-mono text-[12px] text-(--fr-text-muted)">
                  {table.columns.length} columns:{" "}
                  {table.columns.slice(0, 6).join(", ")}
                  {table.columns.length > 6 ? "…" : ""}
                </span>
              </div>
            ))}
          </div>
        )}
      </SettingsCard>

      <SettingsCard
        title="Protected buyer zones"
        description="Files inside these paths belong to your fork. Upstream upgrades preserve them automatically, and pnpm check:boundaries keeps Core decoupled from your custom code."
      >
        <div className="grid gap-2">
          {data.protectedZones.map((zone) => (
            <div
              key={zone.id}
              className="flex flex-wrap items-start justify-between gap-2 rounded-lg border border-(--fr-border) px-3 py-2.5"
            >
              <div className="flex items-center gap-2">
                <FolderLock
                  aria-hidden
                  className="size-3.5 shrink-0 text-(--fr-text-muted)"
                />
                <span className="font-mono text-[12.5px] font-medium text-foreground">
                  {zone.path}
                </span>
              </div>
              <p className="text-[12.5px] text-(--fr-text-muted)">
                {zone.purpose}
              </p>
            </div>
          ))}
        </div>
      </SettingsCard>
    </div>
  );
}
