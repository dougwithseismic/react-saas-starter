/*
 * The pnpm commands a take runs in the copy. By default each inherits the
 * terminal, so drizzle-kit can ask about a rename and the person sees
 * verify's output.
 */
import { spawnSync } from "node:child_process";
import type { Tasks } from "./take.ts";

/** drizzle.config.ts wants a DATABASE_URL, though generating never connects. */
const placeholderDatabase =
  "postgresql://starter-take@127.0.0.1:1/generate-only";

export function createPnpmTasks(stdio: "inherit" | "pipe" = "inherit"): Tasks {
  const pnpm = (
    root: string,
    args: string[],
    env: Record<string, string> = {},
  ) => {
    const result = spawnSync("pnpm", args, {
      cwd: root,
      stdio,
      env: { ...process.env, ...env },
    });
    return result.status === 0;
  };
  return {
    generate: (root, { name, custom }) =>
      pnpm(
        root,
        ["db:generate", "--name", name, ...(custom ? ["--custom"] : [])],
        { DATABASE_URL: process.env.DATABASE_URL || placeholderDatabase },
      ),
    install: (root, { lockfileOnly }) =>
      pnpm(root, ["install", ...(lockfileOnly ? ["--lockfile-only"] : [])]),
    script: (root, name) => pnpm(root, [name]),
    verify: (root) => pnpm(root, ["verify"]),
  };
}
