/*
 * pnpm starter:take (PRD 136): bring one feature across from upstream.
 *
 *   pnpm starter:take                  what's new upstream, by PRD
 *   pnpm starter:take 136 --dry-run    what taking PRD 136 would change
 *   pnpm starter:take 136              take it, on a new branch
 *   pnpm starter:take --continue       after resolving a conflict
 *   pnpm starter:take --abort          throw the take away
 *
 * Run by Node's own type stripping, with no dependencies, so it works before
 * `pnpm install` and while a take changes node_modules. See
 * docs/handbook/50-taking-updates.md.
 */
import { createInterface } from "node:readline/promises";
import { main } from "./main.ts";
import { createPnpmTasks } from "./tasks.ts";

const code = await main(process.argv.slice(2), {
  cwd: process.env.INIT_CWD || process.cwd(),
  interactive: Boolean(process.stdin.isTTY && process.stdout.isTTY),
  tasks: createPnpmTasks(),
  today: () => new Date().toISOString().slice(0, 10),
  io: {
    out: (text) => console.log(text),
    err: (text) => console.error(text),
    ask: async (question) => {
      const rl = createInterface({
        input: process.stdin,
        output: process.stdout,
      });
      try {
        const answer = (await rl.question(`${question} [Y/n] `))
          .trim()
          .toLowerCase();
        return answer === "" || answer === "y" || answer === "yes";
      } finally {
        rl.close();
      }
    },
  },
});
process.exit(code);
