import { resolveModules } from "@repo/contracts";
import { Blocks } from "lucide-react";
import { describe, expect, it } from "vitest";
import { filterAdminGroups } from "../src/features/admin/nav";
import { defineWebApp } from "../src/features/app-extensions/define";

describe("defineWebApp and Admin nav module/extension filtering (PRD 182 & 183)", () => {
  it("registers custom Admin and Member pages and rejects invalid/duplicate slugs", () => {
    const Dummy = () => null;
    const webApp = defineWebApp({
      adminPages: [{ slug: "projects", label: "Projects", component: Dummy }],
      appPages: [{ slug: "boards", title: "Boards", component: Dummy }],
    });
    expect(webApp.adminPages).toHaveLength(1);
    expect(webApp.adminBySlug.get("projects")?.label).toBe("Projects");
    expect(webApp.appBySlug.get("boards")?.title).toBe("Boards");

    expect(() =>
      defineWebApp({
        adminPages: [{ slug: "Bad_Slug", label: "Bad", component: Dummy }],
      }),
    ).toThrow(/Invalid adminPage slug/);

    expect(() =>
      defineWebApp({
        adminPages: [
          { slug: "dup", label: "One", component: Dummy },
          { slug: "dup", label: "Two", component: Dummy },
        ],
      }),
    ).toThrow(/Duplicate adminPage slug/);
  });

  it("hides disabled optional modules and appends buyer App sidebar group", () => {
    const minimal = resolveModules({ preset: "minimal" });
    const groups = filterAdminGroups(minimal, [
      { slug: "projects", label: "Projects", icon: Blocks },
    ]);
    const allPaths = groups.flatMap((g) => g.sections.map((s) => s.to));
    expect(allPaths).not.toContain("/admin/store");
    expect(allPaths).not.toContain("/admin/courses");
    expect(allPaths).not.toContain("/admin/bookings");
    expect(allPaths).toContain("/admin/developers");
    expect(allPaths).toContain("/admin/users");
    expect(allPaths).toContain("/admin/app/projects");
    expect(groups.find((g) => g.label === "App")?.sections[0]?.label).toBe(
      "Projects",
    );
  });
});
