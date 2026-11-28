/*
 * Admin → Site settings (PRD 33): the site's name, summary, default share
 * image, extra robots lines and Search Console token, in one row. Empty
 * fields fall back to the defaults (see `siteInfo` in sources.ts).
 */
import type { SiteSettingsInput } from "@repo/contracts";
import { type Database, eq, schema } from "@repo/db";

const rowId = "site";
const empty: SiteSettingsInput = {
  name: "",
  summary: "",
  shareImage: "",
  robots: "",
  googleVerification: "",
};

export type StoredSettings = SiteSettingsInput & { updatedAt: Date | null };

export function createSiteSettings(db: Database, ttl = 10_000) {
  const table = schema.siteSettings;
  let last: { at: number; value: Promise<StoredSettings> } | null = null;
  async function load(): Promise<StoredSettings> {
    const [row] = await db.select().from(table).where(eq(table.id, rowId));
    if (!row) return { ...empty, updatedAt: null };
    return {
      name: row.name,
      summary: row.summary,
      shareImage: row.shareImage,
      robots: row.robots,
      googleVerification: row.googleVerification,
      updatedAt: row.updatedAt,
    };
  }
  return {
    /** The saved settings, read at most once every ten seconds. */
    current() {
      if (!last || Date.now() - last.at > ttl)
        last = { at: Date.now(), value: load() };
      const current = last;
      current.value.catch(() => {
        if (last === current) last = null;
      });
      return current.value;
    },
    async save(actorId: string, input: SiteSettingsInput) {
      const values = { ...input, updatedBy: actorId, updatedAt: new Date() };
      await db
        .insert(table)
        .values({ id: rowId, ...values })
        .onConflictDoUpdate({ target: table.id, set: values });
      last = null;
      return this.current();
    },
  };
}
export type SiteSettingsStore = ReturnType<typeof createSiteSettings>;
