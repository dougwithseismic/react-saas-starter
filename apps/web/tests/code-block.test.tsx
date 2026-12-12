// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AnswerMarkdown } from "../src/features/answers/markdown";
import { lookupCodeApiRef } from "../src/features/markdown/code-api-reference";
import { CodeBlock } from "../src/features/markdown/code-block";
import {
  highlightCode,
  parseCodeMetaTitle,
} from "../src/features/markdown/code-highlight";

vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, children }: { to: string; children?: ReactNode }) => (
    <a href={to}>{children}</a>
  ),
}));

afterEach(() => cleanup());

describe("code syntax highlighting & API references", () => {
  it("tokenizes TypeScript and annotates modules, types, events, and ctx methods", () => {
    const sample = `import { defineApp, type Hook } from "../modules/hooks/index.js";

export const welcomeEmail: Hook<"user.signed_up"> = async ({ user }, ctx) => {
  await ctx.email.send("notice", user.email, { name: user.name });
  await ctx.notify({ userId: user.id, category: "system", title: "Hi" });
};

export default defineApp({ hooks: { "user.signed_up": [welcomeEmail] } });`;

    const result = highlightCode(sample, "ts");
    expect(result.language).toBe("ts");
    expect(result.label).toBe("TypeScript");
    expect(result.hasRefs).toBe(true);

    const refs = result.lines
      .flat()
      .map((t) => t.refKey)
      .filter((key): key is string => Boolean(key));

    expect(refs).toContain("defineApp");
    expect(refs).toContain("Hook");
    expect(refs).toContain("../modules/hooks/index.js");
    expect(refs).toContain("user.signed_up");
    expect(refs).toContain("ctx.email.send");
    expect(refs).toContain("ctx.notify");
    expect(refs).toContain("notice");
  });

  it("derives event hover entries directly from @repo/contracts appEvents", () => {
    const paymentFirst = lookupCodeApiRef("payment.first");
    expect(paymentFirst?.kind).toBe("event");
    expect(paymentFirst?.signature).toBe('Hook<"payment.first">');
    expect(paymentFirst?.summary).toContain("Sent when:");
  });

  it("annotates shell CLI commands and event arguments", () => {
    const result = highlightCode("pnpm hooks:fire user.signed_up", "bash");
    const refs = result.lines
      .flat()
      .map((t) => t.refKey)
      .filter((key): key is string => Boolean(key));
    expect(refs).toContain("pnpm hooks:fire");
    expect(refs).toContain("user.signed_up");
  });

  it("extracts title metadata from markdown fence info strings", () => {
    expect(parseCodeMetaTitle('title="apps/server/src/app/index.ts"')).toBe(
      "apps/server/src/app/index.ts",
    );
    expect(parseCodeMetaTitle("file='packages/contracts/src/billing.ts'")).toBe(
      "packages/contracts/src/billing.ts",
    );
    expect(parseCodeMetaTitle(null)).toBeNull();
  });

  it("opens and closes an interactive API reference card on click/focus and Escape", () => {
    render(
      <CodeBlock
        language="ts"
        title="apps/server/src/app/index.ts"
        code={`import { defineApp } from "../modules/hooks/index.js";\nexport default defineApp({});`}
      />,
    );

    expect(screen.getByText("apps/server/src/app/index.ts")).toBeTruthy();
    const trigger = screen.getAllByRole("button", {
      name: /^defineApp:/,
    })[0];
    expect(trigger).toBeTruthy();

    fireEvent.focus(trigger as HTMLElement);
    const card = screen.getByRole("tooltip");
    expect(card.textContent).toContain("defineApp");
    expect(card.textContent).toContain("function");
    expect(card.textContent).toContain("apps/server/src/app/index.ts");

    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it("renders markdown fenced code blocks with title and syntax tokens", () => {
    const md = `Example:\n\n\`\`\`ts title="apps/server/src/app/index.ts"\nexport default defineApp({ routes: [] });\n\`\`\``;
    const { container } = render(<AnswerMarkdown body={md} />);
    expect(container.querySelector(".code-block")).toBeTruthy();
    expect(container.querySelector(".code-block-title")?.textContent).toBe(
      "apps/server/src/app/index.ts",
    );
    expect(container.querySelector(".code-tok-keyword")?.textContent).toBe(
      "export",
    );
    expect(container.querySelector(".code-ref")?.textContent).toBe("defineApp");
  });
});
