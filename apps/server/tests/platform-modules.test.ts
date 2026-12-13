import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  coreModuleCatalogue,
  defineModules,
  isModuleEnabled,
  moduleForAdminPath,
  moduleForApiPath,
  moduleForTaskName,
  moduleForToolName,
  optionalModuleCatalogue,
  resolveModules,
} from "@repo/contracts";
import { Hono } from "hono";
import type { AppEnv } from "../src/lib/context.js";
import { createTaskScheduler } from "../src/lib/scheduler.js";
import type { Auth } from "../src/modules/auth/auth.js";
import { moduleGuard } from "../src/modules/platform/middleware.js";
import { platformRoutes } from "../src/modules/platform/routes.js";
import { createPlatform } from "../src/modules/platform/service.js";

function fakeAuth(role: string | null): Auth {
  return {
    api: {
      getSession: async () =>
        role
          ? {
              user: {
                id: "usr_1",
                email: "admin@example.com",
                name: "Admin",
                role,
              },
              session: {
                id: "ses_1",
                userId: "usr_1",
              },
            }
          : null,
    },
  } as unknown as Auth;
}

describe("Declarative module manifest (PRD 182)", () => {
  it("resolves all 5 built-in presets deterministically", () => {
    const all = resolveModules({ preset: "all" });
    assert.equal(all.enabled.size, optionalModuleCatalogue.length);

    const minimal = resolveModules({ preset: "minimal" });
    assert.equal(minimal.enabled.size, 0);
    assert.equal(isModuleEnabled(minimal, "auth"), true);
    assert.equal(isModuleEnabled(minimal, "billing"), true);
    assert.equal(isModuleEnabled(minimal, "store"), false);

    const saas = resolveModules({ preset: "saas" });
    assert.equal(saas.enabled.has("forms"), true);
    assert.equal(saas.enabled.has("experiments"), true);
    assert.equal(saas.enabled.has("support"), true);
    assert.equal(saas.enabled.has("roadmap"), true);
    assert.equal(saas.enabled.has("credits"), true);
    assert.equal(saas.enabled.has("courses"), false);
    assert.equal(saas.enabled.has("bookings"), false);

    const creator = resolveModules({ preset: "creator" });
    assert.equal(creator.enabled.has("courses"), true);
    assert.equal(creator.enabled.has("community"), true);
    assert.equal(creator.enabled.has("newsletter"), true);

    const commerce = resolveModules({ preset: "commerce" });
    assert.equal(commerce.enabled.has("store"), true);
    assert.equal(commerce.enabled.has("reviews"), true);
    assert.equal(commerce.enabled.has("courses"), false);
  });

  it("auto-enables transitive dependencies and tracks requiredBy", () => {
    const manifest = defineModules({
      preset: "minimal",
      modules: { courses: true },
    });
    assert.equal(manifest.enabled.has("courses"), true);
    assert.equal(manifest.enabled.has("store"), true);
    assert.equal(manifest.enabled.has("paywalls"), true);

    const coursesRow = manifest.optional.find((m) => m.id === "courses");
    const storeRow = manifest.optional.find((m) => m.id === "store");
    assert.equal(coursesRow?.reason, "explicit");
    assert.equal(storeRow?.reason, "dependency");
    assert.deepEqual(storeRow?.requiredBy, ["courses"]);
  });

  it("throws a clear error on explicit dependency conflict", () => {
    assert.throws(
      () =>
        resolveModules({
          preset: "minimal",
          modules: { courses: true, store: false },
        }),
      /courses.*store/,
    );
  });

  it("disables dependent preset modules when a prerequisite is explicitly turned off", () => {
    const manifest = resolveModules({
      preset: "creator",
      modules: { store: false },
    });
    assert.equal(manifest.enabled.has("store"), false);
    assert.equal(manifest.enabled.has("courses"), false);
    assert.equal(manifest.enabled.has("events"), false);
    assert.equal(manifest.enabled.has("bookings"), false);
    assert.equal(manifest.enabled.has("reviews"), false);
    assert.equal(manifest.enabled.has("community"), true);
  });

  it("maps API paths, admin paths, MCP tools and scheduler tasks accurately", () => {
    assert.equal(moduleForApiPath("/api/bookings/types"), "bookings");
    assert.equal(moduleForApiPath("/api/admin/bookings/123"), "bookings");
    assert.equal(moduleForApiPath("/api/store/products"), "store");
    assert.equal(moduleForApiPath("/api/platform/modules"), null);
    assert.equal(moduleForApiPath("/api/auth/get-session"), null);
    assert.equal(moduleForApiPath("/api/app/hello"), null);

    assert.equal(moduleForAdminPath("/admin/courses"), "courses");
    assert.equal(moduleForAdminPath("/admin/courses/123"), "courses");
    assert.equal(moduleForAdminPath("/admin/developers"), null);

    assert.equal(moduleForToolName("list_answers"), "answers");
    assert.equal(moduleForToolName("booking_list"), "bookings");
    assert.equal(moduleForToolName("app_recent_sign_ups"), null);
    assert.equal(moduleForToolName("list_pages"), null);

    assert.equal(moduleForTaskName("bookings.tick"), "bookings");
    assert.equal(moduleForTaskName("courses.imports"), "courses");
    assert.equal(moduleForTaskName("hooks.kick"), null);
  });

  it("moduleGuard returns 404 MODULE_DISABLED for disabled modules and allows active ones", async () => {
    const manifest = defineModules({
      preset: "minimal",
      modules: { forms: true },
    });
    const app = new Hono<AppEnv>();
    app.use("/api/*", moduleGuard(manifest));
    app.get("/api/bookings/types", (c) => c.json({ ok: true }));
    app.get("/api/forms/contact", (c) => c.json({ ok: true }));
    app.get("/api/platform/modules", (c) => c.json({ ok: true }));

    const blocked = await app.request("/api/bookings/types");
    assert.equal(blocked.status, 404);
    const body = (await blocked.json()) as {
      error: { code: string; module: string };
    };
    assert.equal(body.error.code, "MODULE_DISABLED");
    assert.equal(body.error.module, "bookings");

    const allowedModule = await app.request("/api/forms/contact");
    assert.equal(allowedModule.status, 200);

    const allowedCore = await app.request("/api/platform/modules");
    assert.equal(allowedCore.status, 200);
  });

  it("TaskScheduler skips workers belonging to disabled modules", () => {
    const manifest = defineModules({
      preset: "minimal",
      modules: { forms: true },
    });
    const scheduler = createTaskScheduler(
      { warn: () => {} },
      { modules: manifest },
    );

    const bookingJob = scheduler.every("bookings.tick", 60_000, () => {});
    const formsJob = scheduler.every("forms.deliver", 60_000, () => {});
    const coreJob = scheduler.every("hooks.kick", 60_000, () => {});

    assert.equal(bookingJob.active, false);
    assert.equal(formsJob.active, true);
    assert.equal(coreJob.active, true);
    assert.deepEqual(scheduler.names().sort(), ["forms.deliver", "hooks.kick"]);
    scheduler.stopAll();
  });

  it("platformRoutes serves public manifest and enforces admin RBAC on overview", async () => {
    const manifest = defineModules({ preset: "saas" });
    const platform = createPlatform({
      modules: manifest,
      appTables: () => [
        { name: "projects", schema: "app", columns: ["id", "name"] },
      ],
    });

    const signedOutApp = new Hono<AppEnv>().route(
      "/api",
      platformRoutes(fakeAuth(null), platform),
    );
    const pub = await signedOutApp.request("/api/platform/modules");
    assert.equal(pub.status, 200);
    const pubBody = (await pub.json()) as {
      preset: string;
      enabled: string[];
      disabled: string[];
    };
    assert.equal(pubBody.preset, "saas");
    assert.ok(pubBody.enabled.includes("forms"));
    assert.ok(pubBody.disabled.includes("courses"));

    const unauth = await signedOutApp.request("/api/admin/developers/platform");
    assert.equal(unauth.status, 401);

    const cookieHeaders = { cookie: "better-auth.session_token=test" };

    const memberApp = new Hono<AppEnv>().route(
      "/api",
      platformRoutes(fakeAuth("user"), platform),
    );
    const forbidden = await memberApp.request(
      "/api/admin/developers/platform",
      {
        headers: cookieHeaders,
      },
    );
    assert.equal(forbidden.status, 403);

    const viewerApp = new Hono<AppEnv>().route(
      "/api",
      platformRoutes(fakeAuth("viewer"), platform),
    );
    const viewerOk = await viewerApp.request("/api/admin/developers/platform", {
      headers: cookieHeaders,
    });
    assert.equal(viewerOk.status, 200);

    const adminApp = new Hono<AppEnv>().route(
      "/api",
      platformRoutes(fakeAuth("admin"), platform),
    );
    const ok = await adminApp.request("/api/admin/developers/platform", {
      headers: cookieHeaders,
    });
    assert.equal(ok.status, 200);
    const overview = (await ok.json()) as {
      preset: string;
      coreCount: number;
      optionalTotal: number;
      optionalEnabled: number;
      appTables: { name: string }[];
    };
    assert.equal(overview.preset, "saas");
    assert.equal(overview.coreCount, coreModuleCatalogue.length);
    assert.equal(overview.optionalTotal, optionalModuleCatalogue.length);
    assert.equal(overview.optionalEnabled, manifest.enabled.size);
    assert.equal(overview.appTables.length, 1);
    assert.equal(overview.appTables[0]?.name, "projects");
  });
});
