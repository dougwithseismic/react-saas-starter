/*
 * Admin → Developers, the page-editor blocks (PRD 105, part C2): the blocks
 * defined in packages/contracts/src/app/blocks.ts and drawn by
 * apps/web/src/app/blocks.tsx. Each shows its props as the Style panel
 * edits them and the pages holding it (draft or published), each a link to
 * the page editor. A block pages still hold that's no longer in code is
 * listed too, marked. Nothing here edits them.
 */
import type { AppBlockSummary } from "@repo/contracts";
import { Badge, SettingsCard } from "@repo/ui";
import { Link } from "@tanstack/react-router";
import { Blocks } from "lucide-react";
import { CodeBlock } from "../markdown/code-block";

const kindCopy: Record<string, string> = {
  text: "Text",
  multiline: "Text",
  markdown: "Markdown",
  href: "Link",
  image: "Image",
  icon: "Icon",
  number: "Number",
  toggle: "On or off",
  choice: "Choice",
  list: "List",
};

const example = `// packages/contracts/src/app/blocks.ts
export const banner = defineAppBlock({
  name: "app_banner",
  title: "Banner",
  description: "A one-line announcement with a link.",
  props: z.object({
    text: z.string().max(120),
    href: z.string().default("/").meta({ field: "href" }),
  }),
  example: { text: "We're live on Product Hunt" },
});
export const appBlocks = [banner] as const;

// apps/web/src/app/blocks.tsx
export const appBlockViews: AppBlockViews = {
  app_banner: ({ text, href }) => <a href={href}>{text}</a>,
};`;

/** No block yet: what one looks like. */
function FirstBlock() {
  return (
    <div className="grid gap-3 px-1 py-2">
      <div className="grid justify-items-center gap-1.5 text-center">
        <Blocks aria-hidden className="size-5 text-(--fr-text-muted)" />
        <p className="text-foreground">No blocks of your own yet</p>
        <p className="max-w-[56ch] text-(--fr-text-muted) leading-[1.6]">
          Define one with <code>defineAppBlock</code> in{" "}
          <code className="font-mono text-[12px]">
            packages/contracts/src/app/blocks.ts
          </code>{" "}
          and draw it in{" "}
          <code className="font-mono text-[12px]">
            apps/web/src/app/blocks.tsx
          </code>
          . Name it <code>app_</code> and then snake_case, so it never clashes
          with the starter's.
        </p>
      </div>
      <CodeBlock
        code={example}
        language="ts"
        title="packages/contracts/src/app/blocks.ts"
        compact
      />
    </div>
  );
}

export function BlocksCard({ blocks }: { blocks: AppBlockSummary[] }) {
  return (
    <SettingsCard
      title="Page-editor blocks"
      description="Your React components with a zod schema of their props, in the page editor's Insert tab under Your blocks. The Style panel is made from the schema, the server checks every save against it and pages render them on the server like the built-in blocks. Agents get them from list_blocks."
    >
      {blocks.length === 0 ? (
        <FirstBlock />
      ) : (
        <ul aria-label="Page-editor blocks" className="grid">
          {blocks.map((block) => (
            <li
              key={block.name}
              aria-label={block.name}
              className="grid gap-1.5 border-(--fr-card-border) border-b py-3 first:pt-0.5 last:border-b-0 last:pb-0.5"
            >
              <div className="flex items-start gap-3">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-(--fr-input) text-muted-foreground [&_svg]:size-4">
                  <Blocks aria-hidden />
                </span>
                <div className="grid min-w-0 flex-1 gap-0.5">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="font-[550] text-foreground">
                      {block.title}
                    </span>
                    {block.title !== block.name && (
                      <code className="min-w-0 break-all font-mono text-(--fr-text-muted) text-[12px]">
                        {block.name}
                      </code>
                    )}
                    {!block.inCode && (
                      <Badge variant="warning">Not in code any more</Badge>
                    )}
                  </span>
                  {block.inCode ? (
                    <span className="text-(--fr-text-muted) leading-[1.6]">
                      {block.description}
                    </span>
                  ) : (
                    <span className="text-(--fr-text-muted) leading-[1.6]">
                      Pages still hold it. Visitors see nothing in its place,
                      and the editor says it's gone: put it back in code, or
                      delete it from these pages.
                    </span>
                  )}
                  {block.props.length > 0 && (
                    <span className="flex flex-wrap items-center gap-1.5 pt-1">
                      {block.props.map((prop) => (
                        <Badge key={prop.key} variant="neutral">
                          {prop.label}
                          <span className="text-(--fr-text-muted)">
                            {" "}
                            · {kindCopy[prop.kind] ?? prop.kind}
                          </span>
                        </Badge>
                      ))}
                    </span>
                  )}
                  <span className="pt-1 text-(--fr-text-muted)">
                    {block.pageCount === 0 ? (
                      "On no page yet"
                    ) : (
                      <>
                        On {block.pageCount}{" "}
                        {block.pageCount === 1 ? "page" : "pages"}:{" "}
                        {block.pages.map((page, index) => (
                          <span key={page.id}>
                            {index > 0 && ", "}
                            <Link
                              to="/admin/pages/$pageId/edit"
                              params={{ pageId: page.id }}
                              className="text-foreground underline-offset-2 hover:underline"
                            >
                              {page.title || page.path}
                            </Link>
                          </span>
                        ))}
                        {block.pageCount > block.pages.length &&
                          ` and ${block.pageCount - block.pages.length} more`}
                      </>
                    )}
                  </span>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </SettingsCard>
  );
}
