/*
 * The template's faces for emails (PRD 146): served on the site's origin,
 * to any mail client, cached for a year; nothing else under the path.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { emailFontFiles, emailFontPath } from "@repo/contracts";
import { emailFontRoutes } from "../../src/modules/email/fonts.js";

test("each template face is served as woff2, readable from any origin", async () => {
  const app = emailFontRoutes();
  for (const file of emailFontFiles) {
    const response = await app.request(emailFontPath(file));
    assert.equal(response.status, 200, file);
    assert.equal(response.headers.get("content-type"), "font/woff2");
    assert.equal(response.headers.get("access-control-allow-origin"), "*");
    assert.match(
      response.headers.get("cache-control") ?? "",
      /max-age=31536000/,
    );
    const bytes = new Uint8Array(await response.arrayBuffer());
    // A woff2 file starts "wOF2".
    assert.equal(new TextDecoder().decode(bytes.slice(0, 4)), "wOF2", file);
  }
});

test("any other file is not found", async () => {
  const app = emailFontRoutes();
  for (const file of ["tanker-700.woff2", "..%2Fpackage.json", "geist.css"])
    assert.equal((await app.request(emailFontPath(file))).status, 404, file);
});
