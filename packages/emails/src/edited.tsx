/** @jsxRuntime automatic */
/** @jsxImportSource react */
/*
 * An admin's edit of a template (PRD 116, part B): the editor's TipTap
 * document, rendered by TipTap's static renderer into the same React Email
 * parts the templates in code use, with each `{{name}}` filled in. Values
 * are text, so React escapes them; only `{{body}}` on a line of its own
 * keeps its paragraphs, or the server's HTML for it.
 */
import {
  type EmailBrand,
  type EmailData,
  type EmailTemplateDoc,
  type EmailVariable,
  emailVariablePattern,
  emailVariables,
} from "@repo/contracts";
import type { JSONContent } from "@tiptap/core";
import { renderJSONContentToReactElement } from "@tiptap/static-renderer/json/react";
import type { ReactNode } from "react";
import { Heading, Hr, Link, Section } from "react-email";
import { Action, Paragraph, palette, Title, text, Words } from "./layout.js";

type Values = Record<EmailVariable, string>;

/** Each variable's value: the email's field of that name, or the site's name. */
export function variableValues(data: EmailData, brand: EmailBrand): Values {
  const fields = data as Partial<Record<EmailVariable, string>>;
  const values = Object.fromEntries(
    Object.keys(emailVariables).map((name) => [
      name,
      fields[name as EmailVariable] ?? "",
    ]),
  ) as Values;
  return { ...values, siteName: brand.name };
}

/** Text with its variables filled in; one the kind isn't given is blank. */
export function fill(value: string, values: Values) {
  return value.replace(
    emailVariablePattern,
    (_, name: string) => values[name as EmailVariable] ?? "",
  );
}

/** Links go to web pages or an address, never a script. */
function safeHref(value: unknown, values: Values) {
  if (typeof value !== "string") return null;
  const href = fill(value, values).trim();
  return /^(https?:\/\/|mailto:)/i.test(href) ? href : null;
}

/** A paragraph holding nothing but `{{body}}`: the kind's message goes there whole. */
function isBodyLine(node: {
  content?: readonly { type?: string; text?: string }[];
}) {
  const only = node.content?.length === 1 ? node.content[0] : null;
  return (
    only?.type === "text" && /^\s*\{\{\s*body\s*\}\}\s*$/.test(only.text ?? "")
  );
}

const list = { ...text, margin: "0 0 16px", paddingLeft: "24px" };

export function editedWords(
  doc: EmailTemplateDoc,
  data: EmailData,
  brand: EmailBrand,
): ReactNode {
  const values = variableValues(data, brand);
  const render = renderJSONContentToReactElement({
    nodeMapping: {
      doc: ({ children }) => <>{children}</>,
      text: ({ node }) => fill(node.text ?? "", values),
      paragraph: ({ node, children }) =>
        isBodyLine(node) ? (
          <Words body={data.body} html={data.html} />
        ) : (
          <Paragraph>{children}</Paragraph>
        ),
      heading: ({ node, children }) =>
        node.attrs?.level === 1 ? (
          <Title>{children}</Title>
        ) : (
          <Heading
            as={node.attrs?.level === 2 ? "h2" : "h3"}
            style={{
              color: palette.ink,
              fontSize: node.attrs?.level === 2 ? "18px" : "16px",
              lineHeight: "26px",
              fontWeight: 600,
              margin: "0 0 12px",
            }}
          >
            {children}
          </Heading>
        ),
      // A button whose link is blank (a kind sent without one) is left out.
      button: ({ node, children }) => {
        const href = safeHref(node.attrs?.href, values);
        return href ? <Action href={href}>{children}</Action> : null;
      },
      hardBreak: () => <br />,
      bulletList: ({ children }) => <ul style={list}>{children}</ul>,
      orderedList: ({ children }) => <ol style={list}>{children}</ol>,
      listItem: ({ children }) => <li>{children}</li>,
      blockquote: ({ children }) => (
        <Section
          style={{
            borderLeft: `3px solid ${palette.border}`,
            paddingLeft: "16px",
            margin: "0 0 16px",
          }}
        >
          {children}
        </Section>
      ),
      horizontalRule: () => (
        <Hr style={{ borderColor: palette.border, margin: "24px 0" }} />
      ),
      codeBlock: ({ children }) => (
        <pre
          style={{
            ...text,
            fontFamily: "ui-monospace,Menlo,monospace",
            fontSize: "14px",
            whiteSpace: "pre-wrap",
          }}
        >
          {children}
        </pre>
      ),
    },
    markMapping: {
      bold: ({ children }) => <strong>{children}</strong>,
      italic: ({ children }) => <em>{children}</em>,
      underline: ({ children }) => <u>{children}</u>,
      strike: ({ children }) => <s>{children}</s>,
      code: ({ children }) => <code>{children}</code>,
      sup: ({ children }) => <sup>{children}</sup>,
      uppercase: ({ children }) => (
        <span style={{ textTransform: "uppercase" }}>{children}</span>
      ),
      link: ({ mark, children }) => {
        const href = safeHref(mark.attrs?.href, values);
        return href ? (
          <Link href={href} style={{ color: palette.link }}>
            {children}
          </Link>
        ) : (
          children
        );
      },
    },
    // Columns, sections and tables from the editor's menu keep their words,
    // one under another.
    unhandledNode: ({ children }) => <>{children}</>,
    unhandledMark: ({ children }) => <>{children}</>,
  });
  return render({ content: doc as JSONContent });
}
