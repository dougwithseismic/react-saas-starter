/*
 * Emails on the canvas for agents (PRD 146, part C): read any email's
 * blocks, add, change and remove them, check it, and send yourself a test.
 * Every email is opened by its key (`account:passwordReset`, `post:<id>`,
 * `template:<id>`, `automation:<flowId>:<stepId>`) through the same store
 * the editor's history uses, so each kind's rules hold: a post that's
 * scheduled or sent, or an automation that's on, can't change; an account
 * email's change goes to its draft, which a person publishes; its action
 * link's button and its message block, and every email's footer, stay.
 * A change made from an older copy is refused with CONFLICT. Admins only;
 * the demo's viewer reads.
 */
import {
  type EmailBlockName,
  type EmailTree,
  type EmailTreeNode,
  emailBlockNames,
  emailBlockProps,
  emailKeySchema,
  emailNodeSlot,
  emailTreeFooter,
  emailTreeNode,
  emailTreeProblems,
  emailTreeRoot,
  emailTreeSchema,
  isEmailLeaf,
  newEmailNode,
} from "@repo/contracts";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import type { EmailDesigns, OpenEmail } from "../email/designs.js";
import { type AgentTool, AgentToolFailure, defineTool } from "./registry.js";

const readOnly = { readOnlyHint: true, destructiveHint: false } as const;
const writes = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
} as const;

const key = emailKeySchema.describe(
  "The email's key, from list_emails: `account:<kind>`, `post:<id>`, `template:<id>` or `automation:<flowId>:<stepId>`",
);
const updatedAt = z
  .string()
  .max(40)
  .describe(
    "The updatedAt get_email_design (or the last change) returned: a change made from an older copy is refused",
  );
const nodeId = z.string().min(1).max(60).describe("A block's id");
const props = z
  .record(z.string(), z.unknown())
  .describe(
    "The block's settings to set, e.g. a heading's {text, level, align}, a text's {text (inline Markdown), style, align}, a button's {label, href, align, width}, an image's {src, alt, href, size, align}",
  );

/** A block as the tools show it: what it is, where, and whether it stays. */
function outline(tree: EmailTree) {
  const footer = emailTreeFooter(tree).id;
  const blocks: {
    id: string;
    type: EmailBlockName;
    parent: string | null;
    children: string[];
    props: Record<string, unknown>;
    locked: string | null;
  }[] = [];
  const visit = (id: string) => {
    const node = emailTreeNode(tree, id);
    if (!node) return;
    blocks.push({
      id,
      type: node.type.resolvedName,
      parent: node.parent,
      children: [...node.nodes],
      props: emailBlockProps(node.type.resolvedName, node.props) as Record<
        string,
        unknown
      >,
      locked: lockOf(tree, id, footer),
    });
    for (const child of node.nodes) visit(child);
  };
  visit(emailTreeRoot);
  if (footer) visit(footer);
  return blocks;
}

/** Why a block can't be removed (or its link changed), or null. */
function lockOf(
  tree: EmailTree,
  id: string,
  footer = emailTreeFooter(tree).id,
) {
  if (id === emailTreeRoot) return "The email itself.";
  if (id === footer)
    return "The footer says why the reader gets the email and how to stop: it stays.";
  const slot = emailNodeSlot(emailTreeNode(tree, id));
  if (slot === "url")
    return "The email's action link: its button stays, and its link is filled in when it sends.";
  if (slot === "body") return "Where the message goes: it stays.";
  return null;
}

const fail = (message: string) =>
  new AgentToolFailure("INVALID_INPUT", message, 400);

/** The tree after a change, checked as the editor's save checks it. */
function checked(tree: EmailTree) {
  const parsed = emailTreeSchema.safeParse(tree);
  if (!parsed.success)
    throw fail(parsed.error.issues[0]?.message ?? "That change isn't valid");
  return parsed.data;
}

const copy = (tree: EmailTree): EmailTree => structuredClone(tree);

export function emailDesignTools({
  designs,
}: {
  designs?: EmailDesigns;
}): AgentTool[] {
  const store = () => {
    if (!designs)
      throw new AgentToolFailure(
        "TOOL_ERROR",
        "Emails aren't available here",
        503,
      );
    return designs;
  };
  /** An email by key, its HTTP errors as the tools' own. */
  async function opened(emailKey: string): Promise<OpenEmail> {
    try {
      return await store().open(emailKey);
    } catch (error) {
      if (error instanceof HTTPException && error.status === 404)
        throw new AgentToolFailure("NOT_FOUND", error.message, 404);
      throw error;
    }
  }
  /** The email's blocks, for a change: a Markdown post has none yet. */
  function treeOf(email: OpenEmail) {
    if (email.readOnly)
      throw new AgentToolFailure("FORBIDDEN", email.readOnly, 403);
    if (!email.design)
      throw fail(
        "This post is written in Markdown. Open it on the canvas in the post editor first, or edit it with update_post.",
      );
    return copy(email.design);
  }
  /** Saves a changed email, mapping a clash to CONFLICT. */
  async function save(
    email: OpenEmail,
    change: { design?: EmailTree; subject?: string; preheader?: string },
    base: string,
    session: { user: { id: string; name: string; email: string } },
  ) {
    try {
      const { updatedAt: next } = await store().write(
        email.key,
        change,
        { ...session.user, agent: true },
        base,
      );
      const problems = change.design
        ? emailTreeProblems(change.design, email.slots)
        : [];
      return {
        updatedAt: next,
        problems,
        editor: email.link,
        message: email.key.startsWith("account:")
          ? "Saved to the draft. Nothing sends from it until a person publishes it in the editor."
          : "Saved.",
      };
    } catch (error) {
      if (error instanceof HTTPException && error.status === 409)
        throw new AgentToolFailure("CONFLICT", error.message, 409);
      if (error instanceof HTTPException && error.status === 400)
        throw fail(error.message);
      throw error;
    }
  }

  return [
    defineTool({
      name: "list_emails",
      title: "List the emails you can design",
      description:
        "Every email that can be built on the canvas, by key: the account emails (password reset, sign-in link…), newsletter drafts and campaigns, saved templates and automations' emails. Open one with get_email_design.",
      audience: "admin",
      input: z.object({}).strict(),
      annotations: readOnly,
      async handler() {
        return { emails: await store().list() };
      },
    }),
    defineTool({
      name: "get_email_design",
      title: "Read an email's design",
      description:
        "One email's subject line, preview text and blocks in order, each with its id, type, parent, settings and, when it can't be removed, why; with what Checks finds wrong and the updatedAt to send with a change. An account email shows its draft.",
      audience: "admin",
      input: z.object({ key }).strict(),
      annotations: readOnly,
      async handler({ key: emailKey }) {
        const email = await opened(emailKey);
        return {
          email: {
            key: email.key,
            name: email.name,
            subject: email.subject,
            preheader: email.preheader,
            updatedAt: email.updatedAt,
            readOnly: email.readOnly,
            editor: email.link,
            variables: email.slots?.variables ?? ["first_name"],
          },
          blocks: email.design ? outline(email.design) : null,
          problems: email.design
            ? emailTreeProblems(email.design, email.slots)
            : [],
        };
      },
    }),
    defineTool({
      name: "insert_email_block",
      title: "Add a block to an email",
      description:
        "Adds a block to an email: a section (EmailSection) to the email itself (parent `ROOT`), or a heading, text, image, button, divider, spacer, social links or card to a section or a column. `index` is its place among the parent's blocks (the end when left out). Answers the new block's id.",
      audience: "admin",
      input: z
        .object({
          key,
          updatedAt,
          parent: nodeId.describe(
            "The section or column to add it to, or ROOT",
          ),
          type: z.enum(emailBlockNames),
          index: z.number().int().min(0).max(200).optional(),
          props: props.optional(),
        })
        .strict(),
      annotations: writes,
      async handler(input, { session }) {
        const email = await opened(input.key);
        const tree = treeOf(email);
        const parent = emailTreeNode(tree, input.parent);
        if (!parent) throw fail("There's no block with that parent id.");
        const into = parent.type.resolvedName;
        const fits =
          into === "EmailRoot"
            ? input.type === "EmailSection"
            : (into === "EmailSection" || into === "EmailColumn") &&
              (isEmailLeaf(input.type) || input.type === "EmailColumns") &&
              input.type !== "EmailFooter" &&
              input.type !== "EmailMessage";
        if (!fits)
          throw fail(
            into === "EmailRoot"
              ? "Only a section goes in the email itself: add a section, then blocks to it."
              : "Add blocks to a section or a column. The footer and the message are already there.",
          );
        const id = `a${crypto.randomUUID().replaceAll("-", "").slice(0, 10)}`;
        tree[id] = newEmailNode(input.type, input.parent, input.props ?? {});
        // Columns come with two columns to fill.
        if (input.type === "EmailColumns")
          for (const n of [1, 2]) {
            const column = `${id}c${n}`;
            tree[column] = newEmailNode("EmailColumn", id);
            (tree[id] as EmailTreeNode).nodes.push(column);
          }
        const at = Math.min(
          input.index ?? parent.nodes.length,
          parent.nodes.length,
        );
        parent.nodes.splice(at, 0, id);
        const saved = await save(
          email,
          { design: checked(tree) },
          input.updatedAt,
          session,
        );
        return { id, ...saved };
      },
    }),
    defineTool({
      name: "update_email_block",
      title: "Change an email's block or its subject",
      description:
        "Changes a block's settings (only those sent change), and/or the email's subject line and preview text. A locked button's link (an account email's action link) can't change; its label can. Words may use the email's {{variables}}.",
      audience: "admin",
      input: z
        .object({
          key,
          updatedAt,
          nodeId: nodeId.optional(),
          props: props.optional(),
          subject: z.string().trim().max(200).optional(),
          preheader: z.string().trim().max(200).optional(),
        })
        .strict(),
      annotations: writes,
      async handler(input, { session }) {
        const email = await opened(input.key);
        const change: {
          design?: EmailTree;
          subject?: string;
          preheader?: string;
        } = {};
        if (input.subject !== undefined) change.subject = input.subject;
        if (input.preheader !== undefined) change.preheader = input.preheader;
        if (input.nodeId) {
          const tree = treeOf(email);
          const node = emailTreeNode(tree, input.nodeId);
          if (!node) throw fail("There's no block with that id.");
          const given = input.props ?? {};
          if (
            emailNodeSlot(node) === "url" &&
            "href" in given &&
            given.href !== (node.props as { href?: unknown }).href
          )
            throw fail(
              "That button is the email's action link: its link is filled in when it sends, so it stays.",
            );
          node.props = { ...node.props, ...given };
          change.design = checked(tree);
        } else if (email.readOnly)
          throw new AgentToolFailure("FORBIDDEN", email.readOnly, 403);
        if (!Object.keys(change).length)
          throw fail("Send a nodeId with props, a subject or a preheader.");
        return save(email, change, input.updatedAt, session);
      },
    }),
    defineTool({
      name: "remove_email_block",
      title: "Remove a block from an email",
      description:
        "Removes a block and everything in it. The footer, and an account email's action link button and message block, stay: refused.",
      audience: "admin",
      input: z.object({ key, updatedAt, nodeId }).strict(),
      annotations: { ...writes, destructiveHint: true },
      async handler(input, { session }) {
        const email = await opened(input.key);
        const tree = treeOf(email);
        const node = emailTreeNode(tree, input.nodeId);
        if (!node) throw fail("There's no block with that id.");
        const locked = lockOf(tree, input.nodeId);
        if (locked) throw fail(locked);
        // A section or column holding a locked block keeps it too.
        const inside: string[] = [];
        const gather = (id: string) => {
          inside.push(id);
          for (const child of emailTreeNode(tree, id)?.nodes ?? [])
            gather(child);
        };
        gather(input.nodeId);
        const held = inside.find((id) => lockOf(tree, id));
        if (held)
          throw fail(
            `It holds a block that stays (${lockOf(tree, held)}) Move that out first, or remove the blocks around it.`,
          );
        const parent = node.parent ? emailTreeNode(tree, node.parent) : null;
        if (parent)
          parent.nodes = parent.nodes.filter((id) => id !== input.nodeId);
        for (const id of inside) delete tree[id];
        return save(email, { design: checked(tree) }, input.updatedAt, session);
      },
    }),
    defineTool({
      name: "check_email",
      title: "Check an email before it goes out",
      description:
        "What Checks finds in an email: errors that stop it sending or publishing (a button that goes nowhere, an account email's missing action link or message) and warnings (an image without alt text).",
      audience: "admin",
      input: z.object({ key }).strict(),
      annotations: readOnly,
      async handler({ key: emailKey }) {
        const email = await opened(emailKey);
        const problems = email.design
          ? emailTreeProblems(email.design, email.slots)
          : [];
        if (!email.subject.trim() && emailKey.startsWith("account:"))
          problems.unshift({
            kind: "content",
            level: "error",
            message: "Add a subject first.",
          });
        return {
          ok: !problems.some((problem) => problem.level === "error"),
          problems,
        };
      },
    }),
    defineTool({
      name: "send_email_test",
      title: "Send yourself a test of an email",
      description:
        "Sends the email as saved (an account email's draft, with sample values) to your own address. Saved templates don't send: test an email that uses one.",
      audience: "admin",
      input: z.object({ key }).strict(),
      annotations: writes,
      async handler({ key: emailKey }, { session }) {
        const email = await opened(emailKey);
        if (!email.test)
          throw fail(
            "A saved template doesn't send by itself. Test a campaign or automation email made from it.",
          );
        try {
          return await email.test(session.user);
        } catch (error) {
          if (error instanceof HTTPException)
            throw new AgentToolFailure(
              error.status === 409 ? "CONFLICT" : "TOOL_ERROR",
              error.message,
              error.status === 409 ? 409 : 400,
            );
          throw error;
        }
      },
    }),
  ];
}
