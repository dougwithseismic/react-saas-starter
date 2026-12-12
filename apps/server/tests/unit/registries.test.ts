import assert from "node:assert/strict";
import test from "node:test";
import {
  anyAsync,
  createCacheRegistry,
  matchAnyPath,
  matchAnyRequest,
} from "../../src/lib/registries.js";

test("createCacheRegistry registers and clears every cache", () => {
  const cleared: string[] = [];
  const registry = createCacheRegistry([() => cleared.push("initial")]);
  registry.register(
    () => cleared.push("second"),
    () => cleared.push("third"),
  );

  assert.equal(registry.size(), 3);
  registry.clearAll();
  assert.deepEqual(cleared, ["initial", "second", "third"]);
});

test("matchAnyRequest and matchAnyPath compose predicates cleanly", () => {
  const isUpload = matchAnyRequest([
    (method, path) => method === "POST" && path === "/api/media",
    (method, path) => method === "PUT" && path.startsWith("/api/uploads/"),
  ]);

  assert.equal(isUpload("POST", "/api/media"), true);
  assert.equal(isUpload("GET", "/api/media"), false);
  assert.equal(isUpload("PUT", "/api/uploads/123"), true);
  assert.equal(isUpload("DELETE", "/api/uploads/123"), false);

  const isPublicAsset = matchAnyPath([
    (path) => path.startsWith("/media/"),
    (path) => path.startsWith("/fonts/"),
  ]);

  assert.equal(isPublicAsset("/media/a.webp"), true);
  assert.equal(isPublicAsset("/fonts/a.woff2"), true);
  assert.equal(isPublicAsset("/api/users"), false);
});

test("anyAsync short-circuits on the first truthy async check", async () => {
  const calls: string[] = [];
  const check = anyAsync<[string]>([
    async (path) => {
      calls.push(`first:${path}`);
      return false;
    },
    async (path) => {
      calls.push(`second:${path}`);
      return path === "/hit";
    },
    async (path) => {
      calls.push(`third:${path}`);
      return true;
    },
  ]);

  assert.equal(await check("/hit"), true);
  assert.deepEqual(calls, ["first:/hit", "second:/hit"]);

  calls.length = 0;
  assert.equal(await check("/miss"), true);
  assert.deepEqual(calls, ["first:/miss", "second:/miss", "third:/miss"]);
});
