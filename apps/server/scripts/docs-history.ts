/*
 * The docs history (PRD 117): when each public doc last changed on main,
 * what changed, and which docs fell behind their sources, read from git and
 * written to src/modules/docs/history.json, which the server ships since
 * production has no `.git`.
 *
 *   pnpm docs:history
 *
 * Run it after changing a doc; a test fails when a doc no longer matches the
 * hash the history recorded for it. On a branch, a doc changed here takes
 * this branch's date until the history is read again on main.
 */
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  docFiles,
  gitIn,
  hasGit,
  readDocsHistory,
} from "../src/modules/docs/git-history.js";
import { writeFormattedJson } from "./write-json.js";

const root = resolve(fileURLToPath(new URL("../../..", import.meta.url)));
const out = fileURLToPath(
  new URL("../src/modules/docs/history.json", import.meta.url),
);
const git = gitIn(root);
if (!hasGit(git)) {
  console.error("The docs history is read from git: run it in a checkout.");
  process.exit(1);
}

const files = docFiles(root);
const history = readDocsHistory({ git, files });
writeFormattedJson(root, out, history);

const pending = Object.values(history.pages).filter((page) => !page.commit);
console.log(
  `Wrote the history of ${files.length} docs as of main at ${history.base?.commit}: ${history.changes.length} changes, ${Object.keys(history.stale).length} stale docs${pending.length ? `, ${pending.length} changed on this branch` : ""}.`,
);
