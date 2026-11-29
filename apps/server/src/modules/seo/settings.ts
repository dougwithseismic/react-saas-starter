/*
 * Admin → Site settings (PRD 33): the site's name, summary, default share
 * image, extra robots lines and Search Console token, in one row. Empty
 * fields fall back to the defaults (see `siteInfo` in sources.ts).
 */
import {
  defaultSiteLanguages,
  type SiteLanguagesInput,
  type SiteSettingsInput,
  siteLanguage,
} from "@repo/contracts";
import { type Database, eq, schema } from "@repo/db";

const rowId = "site";
const empty: SiteSettingsInput = {
  name: "",
  summary: "",
  shareImage: "",
  robots: "",
  googleVerification: "",
};

export type StoredSettings = SiteSettingsInput &
  SiteLanguagesInput & { updatedAt: Date | null };

// Codes saved before a language left the list are dropped, never served.
function knownLanguages(row: { defaultLanguage: string; languages: string[] }) {
  const defaultLanguage =
    siteLanguage(row.defaultLanguage)?.code ??
    defaultSiteLanguages.defaultLanguage;
  const languages = (Array.isArray(row.languages) ? row.languages : [])
    .map((code) => siteLanguage(code)?.code)
    .filter(
      (code): code is SiteLanguagesInput["languages"][number] =>
        !!code && code !== defaultLanguage,
    );
  return { defaultLanguage, languages: [...new Set(languages)] };
}

export function createSiteSettings(db: Database, ttl = 10_000) {
  const table = schema.siteSettings;
  let last: { at: number; value: Promise<StoredSettings> } | null = null;
  async function load(): Promise<StoredSettings> {
    const [row] = await db.select().from(table).where(eq(table.id, rowId));
    if (!row) return { ...empty, ...defaultSiteLanguages, updatedAt: null };
    return {
      name: row.name,
      summary: row.summary,
      shareImage: row.shareImage,
      robots: row.robots,
      googleVerification: row.googleVerification,
      ...knownLanguages(row),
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
    /** The site's languages (PRD 54); the other settings are left alone. */
    async saveLanguages(actorId: string, input: SiteLanguagesInput) {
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
