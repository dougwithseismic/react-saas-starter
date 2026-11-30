/*
 * Admin → Site settings (PRD 33): the site's name, summary, default share
 * image, icons (PRD 80), extra robots lines and Search Console token, in one
 * row. Empty fields fall back to the defaults (see `siteInfo` in sources.ts).
 */
import {
  defaultSiteConsent,
  defaultSiteLanguages,
  type SiteCodeInput,
  type SiteConsentInput,
  type SiteCountryInput,
  type SiteHeader,
  type SiteLanguagesInput,
  type SiteSettingsInput,
  siteConsentInputSchema,
  siteHeaderSchema,
  siteLanguage,
} from "@repo/contracts";
import { type Database, eq, schema } from "@repo/db";

const rowId = "site";
const empty = {
  name: "",
  summary: "",
  shareImage: "",
  favicon: "",
  appIcon: "",
  robots: "",
  googleVerification: "",
};

export type StoredSettings = SiteSettingsInput &
  SiteLanguagesInput & {
    /** The tab and home-screen icons (PRD 80), or empty. */
    favicon: string;
    appIcon: string;
    /** Country targeting (PRD 61): the proxy's country header, or empty. */
    countryHeader: string;
    /** Custom code (PRD 80) for every live page's head and body end. */
    code: SiteCodeInput;
    /** The cookie banner (PRD 80, part D). */
    consent: SiteConsentInput;
    /** Response headers (PRD 80, part E), by address. */
    headers: SiteHeader[];
    updatedAt: Date | null;
  };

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
    if (!row)
      return {
        ...empty,
        ...defaultSiteLanguages,
        countryHeader: "",
        code: { headCode: "", bodyEndCode: "" },
        consent: defaultSiteConsent,
        headers: [],
        updatedAt: null,
      };
    return {
      name: row.name,
      summary: row.summary,
      shareImage: row.shareImage,
      favicon: row.favicon,
      appIcon: row.appIcon,
      robots: row.robots,
      googleVerification: row.googleVerification,
      ...knownLanguages(row),
      countryHeader: row.countryHeader,
      code: { headCode: row.headCode, bodyEndCode: row.bodyEndCode },
      // A row saved by an older build, or edited by hand, reads as off.
      consent:
        siteConsentInputSchema.safeParse(row.consent).data ??
        defaultSiteConsent,
      // A rule a later build refuses (a header it now sets itself) is
      // dropped, never served; the others still are.
      headers: (Array.isArray(row.headers) ? row.headers : []).flatMap(
        (rule) => siteHeaderSchema.safeParse(rule).data ?? [],
      ),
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
    /** The country header (PRD 61); the other settings are left alone. */
    async saveCountry(actorId: string, input: SiteCountryInput) {
      const values = {
        countryHeader: input.header,
        updatedBy: actorId,
        updatedAt: new Date(),
      };
      await db
        .insert(table)
        .values({ id: rowId, ...values })
        .onConflictDoUpdate({ target: table.id, set: values });
      last = null;
      return this.current();
    },
    /** The custom code (PRD 80); the other settings are left alone. */
    async saveCode(actorId: string, input: SiteCodeInput) {
      const values = { ...input, updatedBy: actorId, updatedAt: new Date() };
      await db
        .insert(table)
        .values({ id: rowId, ...values })
        .onConflictDoUpdate({ target: table.id, set: values });
      last = null;
      return this.current();
    },
    /** The cookie banner (PRD 80, part D); the rest is left alone. */
    async saveConsent(actorId: string, consent: SiteConsentInput) {
      const values = { consent, updatedBy: actorId, updatedAt: new Date() };
      await db
        .insert(table)
        .values({ id: rowId, ...values })
        .onConflictDoUpdate({ target: table.id, set: values });
      last = null;
      return this.current();
    },
    /** Response headers (PRD 80, part E); the rest is left alone. */
    async saveHeaders(actorId: string, headers: SiteHeader[]) {
      const values = { headers, updatedBy: actorId, updatedAt: new Date() };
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
