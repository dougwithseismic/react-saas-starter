/*
 * Where every email sender finds the templates admins edited (PRD 116,
 * part B). Senders are made all over the server, so the lookup is set once,
 * when the database opens, rather than handed to each. Until then, and when
 * the lookup fails or the edit won't render, a kind sends its template in
 * code: a broken edit never stops a password reset.
 */
import type { EmailKind } from "@repo/contracts";
import type { EmailEdit } from "@repo/emails";

type Lookup = (kind: EmailKind) => Promise<EmailEdit | null>;

let lookup: Lookup | null = null;
let warn: (message: string) => void = () => {};

export function setTemplateEdits(
  next: Lookup | null,
  log: (message: string) => void = () => {},
) {
  lookup = next;
  warn = log;
}

export async function templateEdit(kind: EmailKind) {
  if (!lookup) return null;
  try {
    return await lookup(kind);
  } catch {
    warn(
      `Couldn't read the ${kind} email's edit, so its template in code was sent`,
    );
    return null;
  }
}

/** A saved edit that wouldn't render: the sender fell back to the template in code. */
export function editFailed(kind: EmailKind) {
  warn(
    `The ${kind} email's edit wouldn't render, so its template in code was sent`,
  );
}
