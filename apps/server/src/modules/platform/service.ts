import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  type AdminPlatformOverview,
  type AppTableSummary,
  coreModuleCatalogue,
  platformModules as defaultPlatformModules,
  modulePresets,
  type OptionalModuleId,
  type PublicPlatformModules,
  protectedBuyerZones,
  type ResolvedPlatformModules,
} from "@repo/contracts";

type ReleaseRecord = {
  version: string | null;
  base: string | null;
  upgradedAt: string | null;
};

function readReleaseRecord(rootDir = process.cwd()): ReleaseRecord | null {
  const candidates = [
    resolve(rootDir, ".starter/release.json"),
    resolve(rootDir, "../../.starter/release.json"),
  ];
  for (const file of candidates) {
    if (!existsSync(file)) continue;
    try {
      const parsed = JSON.parse(readFileSync(file, "utf8")) as Record<
        string,
        unknown
      >;
      return {
        version: typeof parsed.version === "string" ? parsed.version : null,
        base: typeof parsed.base === "string" ? parsed.base : null,
        upgradedAt:
          typeof parsed.upgradedAt === "string" ? parsed.upgradedAt : null,
      };
    } catch {
      return null;
    }
  }
  return null;
}

export type PlatformServiceOptions = {
  modules?: ResolvedPlatformModules;
  appTables?: () => readonly AppTableSummary[];
  rootDir?: string;
};

export function createPlatform(options: PlatformServiceOptions = {}) {
  const modules = options.modules ?? defaultPlatformModules;
  const readTables = options.appTables ?? (() => []);

  function publicModules(): PublicPlatformModules {
    const enabled: OptionalModuleId[] = [];
    const disabled: OptionalModuleId[] = [];
    for (const mod of modules.optional) {
      if (mod.enabled) enabled.push(mod.id);
      else disabled.push(mod.id);
    }
    return {
      preset: modules.preset,
      enabled,
      disabled,
    };
  }

  function adminOverview(): AdminPlatformOverview {
    const presetMeta = modulePresets[modules.preset];
    const coreRows = coreModuleCatalogue.map((mod) => ({
      id: mod.id,
      label: mod.label,
      kind: "core" as const,
      category: mod.category,
      description: mod.description,
      enabled: true,
      reason: "core" as const,
      dependsOn: [] as string[],
      requiredBy: [] as string[],
      apiPrefixes: [] as string[],
      adminPaths: [] as string[],
    }));
    const optionalRows = modules.optional.map((mod) => ({
      id: mod.id,
      label: mod.label,
      kind: "optional" as const,
      category: mod.category,
      description: mod.description,
      enabled: mod.enabled,
      reason: mod.reason,
      dependsOn: [...mod.dependsOn],
      requiredBy: [...mod.requiredBy],
      apiPrefixes: [...mod.apiPrefixes],
      adminPaths: [...mod.adminPaths],
    }));

    return {
      preset: modules.preset,
      presetLabel: presetMeta.label,
      presetDescription: presetMeta.description,
      coreCount: coreModuleCatalogue.length,
      optionalTotal: modules.optional.length,
      optionalEnabled: modules.enabled.size,
      modules: [...coreRows, ...optionalRows],
      appTables: [...readTables()],
      protectedZones: protectedBuyerZones.map((zone) => ({
        id: zone.id,
        path: zone.path,
        kind: zone.kind,
        purpose: zone.purpose,
      })),
      release: readReleaseRecord(options.rootDir),
    };
  }

  return {
    modules,
    publicModules,
    adminOverview,
  };
}

export type PlatformService = ReturnType<typeof createPlatform>;
