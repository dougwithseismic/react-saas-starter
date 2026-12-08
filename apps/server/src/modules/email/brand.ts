/*
 * The email brand (PRD 145, part A): the one design every email is drawn
 * in. Until an admin saves one it follows the site's published styles (its
 * primary colour, page and card colours, display and body fonts) and app
 * icon; Reset goes back to that. The footer's postal address is the
 * newsletter's, so the two pages edit one value.
 *
 * Senders are made all over the server, so the lookup is set once, when the
 * database opens, like the template edits. Until then, and when reading it
 * fails, an email is drawn in the template's design: a broken design never
 * stops a password reset.
 */
import {
  defaultEmailDesign,
  defaultSiteStyles,
  type EmailDesign,
  type EmailDesignSave,
  type EmailDesignState,
  emailDesignFromSite,
  emailDesignProblems,
  resolveEmailDesign,
} from "@repo/contracts";
import { type Database, eq, schema } from "@repo/db";
import { HTTPException } from "hono/http-exception";
import { readSettings, savePostalAddress } from "../newsletter/service.js";
import { createSiteStyles } from "../site-styles/service.js";

const { emailBrand, siteSettings, user } = schema;
const rowId = "site";
/** How long a server keeps the design before reading it again. */
const ttl = 10_000;
// One per process, as the row is one per database: a save through any
// store is what the next email in this process is drawn in.
let last: { at: number; value: Promise<EmailDesign> } | null = null;

export function createEmailBrand(db: Database) {
  const siteStyles = createSiteStyles(db);

  /** What the site's styles, icon and postal address make. */
  async function fromSite(): Promise<EmailDesign> {
    const [styles, [site], { settings }] = await Promise.all([
      siteStyles.published(),
      db
        .select({ appIcon: siteSettings.appIcon })
        .from(siteSettings)
        .where(eq(siteSettings.id, "site"))
        .limit(1),
      readSettings(db),
    ]);
    return emailDesignFromSite(styles ?? defaultSiteStyles, {
      logo: site?.appIcon || undefined,
      postalAddress: settings.postalAddress,
    });
  }

  async function read() {
    const [[row], site] = await Promise.all([
      db
        .select({
          design: emailBrand.design,
          updatedAt: emailBrand.updatedAt,
          author: user.name,
        })
        .from(emailBrand)
        .leftJoin(user, eq(user.id, emailBrand.updatedBy))
        .where(eq(emailBrand.id, rowId))
        .limit(1),
      fromSite(),
    ]);
    const design = row ? resolveEmailDesign(row.design, site) : site;
    return {
      row,
      site,
      // One postal address: the newsletter's, whichever page saved it.
      design: {
        ...design,
        footer: {
          ...design.footer,
          postalAddress: site.footer.postalAddress,
        },
      },
    };
  }

  return {
    /** What every email is drawn in now. Read at most once every ten seconds. */
    current(): Promise<EmailDesign> {
      if (!last || Date.now() - last.at > ttl)
        last = { at: Date.now(), value: read().then(({ design }) => design) };
      const current = last;
      current.value.catch(() => {
        if (last === current) last = null;
      });
      return current.value;
    },

    async state(): Promise<EmailDesignState> {
      const { row, site, design } = await read();
      return {
        design,
        fromSite: site,
        saved: Boolean(row),
        updatedAt: row?.updatedAt.toISOString() ?? null,
        updatedBy: row?.author ?? null,
      };
    },

    /**
     * Saves the design every email is drawn in; refused when a colour can't
     * be read. The postal address is written to the newsletter's settings,
     * and only when the save carries one.
     */
    async save(actorId: string, input: EmailDesignSave) {
      const { postalAddress, ...footer } = input.footer;
      // The row keeps no address of its own: reading puts the newsletter's in.
      const design: EmailDesign = {
        ...input,
        footer: { ...footer, postalAddress: "" },
      };
      const [problem] = emailDesignProblems(design);
      if (problem) throw new HTTPException(400, { message: problem.message });
      const values = { design, updatedBy: actorId, updatedAt: new Date() };
      await db.transaction(async (tx) => {
        await tx
          .insert(emailBrand)
          .values({ id: rowId, ...values })
          .onConflictDoUpdate({ target: emailBrand.id, set: values });
        if (postalAddress !== undefined)
          await savePostalAddress(tx, postalAddress, actorId);
      });
      last = null;
      return this.state();
    },

    /** Back to following the site's styles. The postal address stays. */
    async reset() {
      await db.delete(emailBrand).where(eq(emailBrand.id, rowId));
      last = null;
      return this.state();
    },
  };
}

export type EmailBrandStore = ReturnType<typeof createEmailBrand>;

type Lookup = () => Promise<EmailDesign>;

let lookup: Lookup | null = null;
let warn: (message: string) => void = () => {};

export function setEmailDesign(
  next: Lookup | null,
  log: (message: string) => void = () => {},
) {
  lookup = next;
  warn = log;
}

/** The design to draw an email in: the saved one, the site's, or the template's. */
export async function currentEmailDesign(): Promise<EmailDesign> {
  if (!lookup) return defaultEmailDesign;
  try {
    return await lookup();
  } catch {
    warn("Couldn't read the email design, so the template's was used");
    return defaultEmailDesign;
  }
}
