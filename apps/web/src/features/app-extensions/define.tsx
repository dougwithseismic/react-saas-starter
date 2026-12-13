import { EmptyState, SettingsPage } from "@repo/ui";
import { Blocks, type LucideIcon } from "lucide-react";
import type { ComponentType } from "react";

const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export type AppAdminPageDefinition = {
  /** URL segment under `/admin/app/<slug>`. Lowercase letters, digits and hyphens. */
  slug: string;
  /** Label shown in the Admin sidebar under the "App" group. */
  label: string;
  /** Optional Lucide icon shown in the sidebar (defaults to Blocks). */
  icon?: LucideIcon;
  /** React page component rendered inside the Admin shell. */
  component: ComponentType;
};

export type AppMemberPageDefinition = {
  /** URL segment under `/app/<slug>`. Lowercase letters, digits and hyphens. */
  slug: string;
  /** Human-readable title for the page. */
  title: string;
  /** React page component rendered inside the signed-in App shell. */
  component: ComponentType;
};

export type WebAppInput = {
  adminPages?: readonly AppAdminPageDefinition[];
  appPages?: readonly AppMemberPageDefinition[];
};

export type ResolvedWebApp = {
  readonly adminPages: readonly (AppAdminPageDefinition & {
    readonly icon: LucideIcon;
  })[];
  readonly appPages: readonly AppMemberPageDefinition[];
  readonly adminBySlug: ReadonlyMap<
    string,
    AppAdminPageDefinition & { readonly icon: LucideIcon }
  >;
  readonly appBySlug: ReadonlyMap<string, AppMemberPageDefinition>;
};

function assertSlug(slug: string, kind: string) {
  if (!slugPattern.test(slug) || slug.length > 60) {
    throw new Error(
      `Invalid ${kind} slug "${slug}": use 1-60 lowercase letters, digits and hyphens.`,
    );
  }
}

/**
 * Registers buyer-owned Admin (`/admin/app/<slug>`) and Member (`/app/<slug>`)
 * screens from `apps/web/src/app/extensions.tsx` without editing Core router
 * or sidebar hub files (PRD 183).
 */
export function defineWebApp(input: WebAppInput = {}): ResolvedWebApp {
  const adminBySlug = new Map<
    string,
    AppAdminPageDefinition & { readonly icon: LucideIcon }
  >();
  const adminPages: (AppAdminPageDefinition & { readonly icon: LucideIcon })[] =
    [];

  for (const page of input.adminPages ?? []) {
    assertSlug(page.slug, "adminPage");
    if (!page.label.trim()) {
      throw new Error(`adminPage "${page.slug}" requires a non-empty label.`);
    }
    if (adminBySlug.has(page.slug)) {
      throw new Error(`Duplicate adminPage slug "${page.slug}".`);
    }
    const entry = { ...page, icon: page.icon ?? Blocks };
    adminBySlug.set(page.slug, entry);
    adminPages.push(entry);
  }

  const appBySlug = new Map<string, AppMemberPageDefinition>();
  const appPages: AppMemberPageDefinition[] = [];
  for (const page of input.appPages ?? []) {
    assertSlug(page.slug, "appPage");
    if (!page.title.trim()) {
      throw new Error(`appPage "${page.slug}" requires a non-empty title.`);
    }
    if (appBySlug.has(page.slug)) {
      throw new Error(`Duplicate appPage slug "${page.slug}".`);
    }
    appBySlug.set(page.slug, page);
    appPages.push(page);
  }

  return { adminPages, appPages, adminBySlug, appBySlug };
}

export function MissingExtensionPage({
  kind,
  slug,
}: {
  kind: "admin" | "app";
  slug: string;
}) {
  const file = "apps/web/src/app/extensions.tsx";
  const key = kind === "admin" ? "adminPages" : "appPages";
  return (
    <div className="flex-1 overflow-y-auto">
      <SettingsPage
        title="Custom page not found"
        description={`No custom page is registered for "${slug}".`}
      >
        <EmptyState
          icon={<Blocks className="size-5" />}
          title={`Register "${slug}" in ${file}`}
          description={`Add an entry with slug: "${slug}" to ${key} inside defineWebApp(...) in ${file}.`}
        />
      </SettingsPage>
    </div>
  );
}
