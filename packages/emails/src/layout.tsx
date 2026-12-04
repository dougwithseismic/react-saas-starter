/** @jsxRuntime automatic */
/** @jsxImportSource react */
/*
 * The frame every account email shares (PRD 116): the newsletter's palette
 * and type, one column, a button, a footer saying why it came. Templates
 * put their words inside; nothing here knows a kind.
 */
import type { EmailBrand } from "@repo/contracts";
import { createContext, type ReactNode, useContext } from "react";
import {
  Body,
  Button,
  Container,
  Head,
  Heading,
  Hr,
  Html,
  Link,
  Preview,
  Section,
  Text,
} from "react-email";

export const palette = {
  ink: "#1a1a17",
  muted: "#55554f",
  faint: "#6b6b64",
  page: "#f5f5f2",
  card: "#ffffff",
  border: "#e4e4e0",
  link: "#1d4ed8",
} as const;

/**
 * How the frame renders (PRD 116, part B). "email" is the email. "words" is
 * only a template's words, as plain tags the admin's editor reads, noting
 * the preview line. "edited" swaps the template's words for an admin's
 * edit, keeping the frame, the footer and its unsubscribe link.
 */
export type LayoutMode =
  | { mode: "email" }
  | { mode: "words"; seen: { preview?: string } }
  | { mode: "edited"; words: ReactNode; preview?: string };

export const LayoutContext = createContext<LayoutMode>({ mode: "email" });

const useWordsOnly = () => useContext(LayoutContext).mode === "words";

const font =
  "-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif";

export const text = {
  color: palette.ink,
  fontSize: "16px",
  lineHeight: "26px",
  margin: "0 0 16px",
};

export function Layout({
  brand,
  preview,
  reason,
  unsubscribeUrl,
  unsubscribeLabel = "Unsubscribe",
  children,
}: {
  brand: EmailBrand;
  /** The inbox's preview line. */
  preview: string;
  /** Why this email came, for the footer. */
  reason: string;
  unsubscribeUrl?: string;
  unsubscribeLabel?: string;
  children: ReactNode;
}) {
  const slot = useContext(LayoutContext);
  if (slot.mode === "words") {
    slot.seen.preview = preview;
    return <>{children}</>;
  }
  const edited = slot.mode === "edited" ? slot : null;
  return (
    <Html lang="en">
      <Head />
      <Preview>{edited?.preview || preview}</Preview>
      <Body
        style={{
          backgroundColor: palette.page,
          fontFamily: font,
          margin: 0,
          padding: "24px 0",
        }}
      >
        <Container
          style={{
            backgroundColor: palette.card,
            border: `1px solid ${palette.border}`,
            borderRadius: "8px",
            maxWidth: "560px",
            padding: "32px",
          }}
        >
          <Text
            style={{
              ...text,
              color: palette.faint,
              fontSize: "14px",
              fontWeight: 600,
              margin: "0 0 24px",
            }}
          >
            {brand.name}
          </Text>
          {edited ? edited.words : children}
          <Hr style={{ borderColor: palette.border, margin: "32px 0 16px" }} />
          <Text
            style={{
              ...text,
              color: palette.faint,
              fontSize: "13px",
              lineHeight: "20px",
              margin: 0,
            }}
          >
            {reason}{" "}
            <Link href={brand.origin} style={{ color: palette.faint }}>
              {new URL(brand.origin).host}
            </Link>
            {unsubscribeUrl ? (
              <>
                {" · "}
                <Link href={unsubscribeUrl} style={{ color: palette.faint }}>
                  {unsubscribeLabel}
                </Link>
              </>
            ) : null}
          </Text>
        </Container>
      </Body>
    </Html>
  );
}

export function Title({ children }: { children: ReactNode }) {
  if (useWordsOnly()) return <h1>{children}</h1>;
  return (
    <Heading
      as="h1"
      style={{
        color: palette.ink,
        fontSize: "22px",
        lineHeight: "30px",
        fontWeight: 600,
        margin: "0 0 16px",
      }}
    >
      {children}
    </Heading>
  );
}

export function Paragraph({ children }: { children: ReactNode }) {
  if (useWordsOnly()) return <p>{children}</p>;
  return <Text style={text}>{children}</Text>;
}

/** A line under the button, quieter than the rest. */
export function Note({ children }: { children: ReactNode }) {
  if (useWordsOnly()) return <p>{children}</p>;
  return (
    <Text
      style={{
        ...text,
        color: palette.muted,
        fontSize: "14px",
        lineHeight: "22px",
      }}
    >
      {children}
    </Text>
  );
}

export function Action({
  href,
  children,
}: {
  href: string;
  children: ReactNode;
}) {
  // The editor reads this as its own button (PRD 116, part B).
  if (useWordsOnly())
    return (
      <a data-id="react-email-button" href={href}>
        {children}
      </a>
    );
  return (
    <Section style={{ margin: "8px 0 24px" }}>
      <Button
        href={href}
        style={{
          backgroundColor: palette.ink,
          borderRadius: "6px",
          color: "#ffffff",
          fontSize: "15px",
          fontWeight: 600,
          padding: "12px 20px",
          textDecoration: "none",
        }}
      >
        {children}
      </Button>
      <Text
        // The text part already shows the link beside the button's words.
        data-skip-in-text={true}
        style={{
          ...text,
          color: palette.faint,
          fontSize: "13px",
          lineHeight: "20px",
          margin: "12px 0 0",
          wordBreak: "break-all",
        }}
      >
        Or open this link:{" "}
        <Link href={href} style={{ color: palette.link }}>
          {href}
        </Link>
      </Text>
    </Section>
  );
}

/**
 * Words written elsewhere (a notice, a form's reply, an order): the
 * server's HTML when it made some, else the plain text, a paragraph per
 * blank line.
 */
export function Words({ body, html }: { body?: string; html?: string }) {
  if (html)
    return (
      <div
        style={{ ...text, margin: "0 0 16px" }}
        // Made by the server from escaped values (orders, reports, a form's
        // formatted reply), never from a visitor's raw input.
        // biome-ignore lint/security/noDangerouslySetInnerHtml: server-made HTML, see above
        dangerouslySetInnerHTML={{ __html: html }}
      />
    );
  if (!body) return null;
  return (
    <>
      {body
        .split(/\n\s*\n/)
        .filter((part) => part.trim())
        .map((part, index) => {
          const lines = part.split("\n");
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: the text's own order, never reordered
            <Paragraph key={index}>
              {lines.map((line, at) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: the text's own order, never reordered
                <span key={at}>
                  {at > 0 ? <br /> : null}
                  {line}
                </span>
              ))}
            </Paragraph>
          );
        })}
    </>
  );
}

/** "Hi Sam," or "Hi there,". */
export function greeting(name: string) {
  return `Hi ${name.trim() || "there"},`;
}
