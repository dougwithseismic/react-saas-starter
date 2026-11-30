// The library half of `pnpm demos:publish` (PRD 89; see
// modules/demo/publish.ts), run inside the server's container, where its
// database and bucket are:
//
//   node apps/server/dist/demos-apply.mjs <dry-run|apply> <plan>
//
// The publisher runs it over `railway ssh` after uploading the files, so
// production's database is never reached from outside. It prints one line,
// the result (or the refusal) for the publisher to read; warnings go to
// stderr. Nothing it prints holds a password or key.
import {
  DemoPublishError,
  encodeError,
  encodeResult,
  runDemoApply,
} from "./modules/demo/publish.js";

const [mode, ...words] = process.argv.slice(2);
try {
  if ((mode !== "dry-run" && mode !== "apply") || !words.length)
    throw new DemoPublishError(
      "Usage: node apps/server/dist/demos-apply.mjs <dry-run|apply> <plan>. pnpm demos:publish runs it.",
    );
  const result = await runDemoApply({
    source: process.env,
    encoded: words.join(""),
    apply: mode === "apply",
    warn: (message) => console.error(message),
  });
  console.log(encodeResult(result));
} catch (error) {
  // The database's and bucket's errors name what failed, not credentials;
  // only the message goes back.
  const message =
    error instanceof DemoPublishError
      ? error.message
      : `The server couldn't apply the plan: ${error instanceof Error ? error.message : String(error)}`;
  console.log(encodeError(message));
  process.exitCode = 1;
}
