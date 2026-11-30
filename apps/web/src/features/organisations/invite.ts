/**
 * Reading the addresses someone pastes into the invite field (PRD 90):
 * separated by commas, semicolons, spaces or new lines, with or without a
 * name ("Ada Lovelace <ada@example.com>", as mail apps copy them). Addresses
 * are compared without case, so the same person twice is one invitation.
 */
export type ParsedInvites = {
  /** Valid addresses, lower-cased, each once, in the order given. */
  emails: string[];
  /** What isn't an address, as typed. */
  invalid: string[];
  /** Addresses given more than once, each named once. */
  duplicates: string[];
};

const emailPattern =
  /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:".]{2,}$/;
// "Ada Lovelace <ada@example.com>" and "\"Lovelace, Ada\" <ada@…>" → the
// address. The name can't hold an @, so it never swallows an address
// before it.
const named = /(?<=^|[\s,;])(?:"[^"\n]*"|[^<>,;\n@"])*?<([^<>\s,;]+)>/g;

export const isEmail = (value: string) =>
  value.length <= 254 && emailPattern.test(value);

export function parseInviteEmails(text: string): ParsedInvites {
  const tokens = text
    .replace(named, " $1 ")
    .split(/[\s,;]+/)
    .map((token) => token.replace(/^mailto:/i, "").replace(/^<|>$/g, ""))
    .filter(Boolean);
  const emails: string[] = [];
  const invalid: string[] = [];
  const duplicates: string[] = [];
  for (const token of tokens) {
    const email = token.toLowerCase();
    if (!isEmail(email)) {
      if (!invalid.includes(token)) invalid.push(token);
    } else if (emails.includes(email)) {
      if (!duplicates.includes(email)) duplicates.push(email);
    } else emails.push(email);
  }
  return { emails, invalid, duplicates };
}

/** "a@x.com", "a@x.com and b@y.com", "a@x.com, b@y.com and c@z.com". */
export function listOf(items: string[]) {
  if (items.length <= 1) return items[0] ?? "";
  return `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
}

/** "1 person", "3 people". */
export const people = (count: number) =>
  `${count} ${count === 1 ? "person" : "people"}`;
