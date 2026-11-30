import { z } from "zod";
import { cleanRedirectPath } from "./redirects.js";
import { backendPath } from "./site.js";
import { isSitePath } from "./vitals.js";

/*
 * Response headers and fixed-path files (PRD 80, part E). Headers are added
 * to the live site's pages and files by path; files answer at addresses such
 * as /.well-known/security.txt or /ads.txt, for the services that look for
 * them there. The rules live here so the admin screen and the server agree.
 */
export const siteFileLimits = {
  headers: 50,
  headerName: 100,
  headerValue: 2000,
  path: 300,
  files: 50,
  /** Characters of text in one file (UTF-8 can make it a little bigger). */
  content: 100_000,
};

const wildcard = "/*";

// --- Response headers -------------------------------------------------

/**
 * Headers the site sets itself, so a rule can't change them: they decide
 * how the page is sent, cached, redirected or signed in.
 */
const managedHeaders = new Set([
  "alt-svc",
  "cache-control",
  "cdn-cache-control",
  // Signs every visitor out, the admin included.
  "clear-site-data",
  "connection",
  "content-disposition",
  "content-encoding",
  "content-length",
  "content-type",
  "date",
  "etag",
  "expires",
  "host",
  "keep-alive",
  "last-modified",
  "location",
  "proxy-authenticate",
  "proxy-connection",
  // A redirect that skips the checks redirects get.
  "refresh",
  "server",
  "set-cookie",
  "surrogate-control",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
  "vary",
  "x-render",
]);
const headerToken = /^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/;

/** Why a header name can't be set by a rule, or null. */
export function headerNameProblem(name: string): string | null {
  if (!name) return "Name the header";
  if (name.length > siteFileLimits.headerName) return "That name is too long";
  if (!headerToken.test(name))
    return "Use letters, digits and dashes, like X-Frame-Options";
  const lower = name.toLowerCase();
  if (managedHeaders.has(lower) || lower.startsWith("sec-"))
    return `The site sets ${name} itself`;
  // The site decides which other sites may read it, with credentials.
  if (lower.startsWith("access-control-"))
    return "The site decides itself which other sites may read it";
  return null;
}

/** Why `path` can't take headers, or null. Same shape as a redirect's. */
function headerPathProblem(path: string): string | null {
  if (path.length > siteFileLimits.path) return "That address is too long";
  if (/[?#\s]/.test(path)) return "Leave out the query and spaces";
  if (path.includes("*") && !/^[^*]*\/\*$/.test(path))
    return "A * can only end the address, after a /, like /blog/*";
  const base = path.endsWith(wildcard) ? path.slice(0, -2) : path;
  if (base && (!isSitePath(base) || backendPath.test(base)))
    return "That address belongs to the app: headers apply to the site only";
  return null;
}

const headerPathSchema = z
  .string()
  .trim()
  .min(1, "Say which addresses")
  .max(siteFileLimits.path + 10)
  .transform(cleanRedirectPath)
  .superRefine((value, ctx) => {
    const problem = headerPathProblem(value);
    if (problem) ctx.addIssue({ code: "custom", message: problem });
  });

export const siteHeaderSchema = z.object({
  /** "/*" for every address, "/blog/*" for a section, or one address. */
  path: headerPathSchema,
  name: z
    .string()
    .trim()
    .superRefine((value, ctx) => {
      const problem = headerNameProblem(value);
      if (problem) ctx.addIssue({ code: "custom", message: problem });
    }),
  value: z
    .string()
    .trim()
    .min(1, "Give it a value")
    .max(siteFileLimits.headerValue, "That value is too long")
    // A line break would start a header of its own, and anything past
    // plain ASCII (a curly quote pasted from a document) can't be sent.
    .refine(
      (value) => /^[\t\x20-\x7e]*$/.test(value),
      "Use plain text on one line, with straight quotes",
    ),
});
export type SiteHeader = z.infer<typeof siteHeaderSchema>;
export type SiteHeaderInput = z.input<typeof siteHeaderSchema>;

export const siteHeadersInputSchema = z.object({
  headers: z
    .array(siteHeaderSchema)
    .max(siteFileLimits.headers, `Up to ${siteFileLimits.headers} headers`)
    .superRefine((headers, ctx) => {
      const seen = new Set<string>();
      headers.forEach((header, index) => {
        const key = `${header.path} ${header.name.toLowerCase()}`;
        if (seen.has(key))
          ctx.addIssue({
            code: "custom",
            path: [index, "name"],
            message: `${header.name} is already set for ${header.path}`,
          });
        seen.add(key);
      });
    }),
});
export type SiteHeadersInput = z.input<typeof siteHeadersInputSchema>;
export const siteHeadersSchema = z.object({
  headers: z.array(siteHeaderSchema),
  updatedAt: z.string().nullable(),
});

/**
 * The headers for a site address: every matching rule, the more specific
 * winning ("/*", then "/blog/*", then "/blog/launch"). Addresses match
 * whatever their case, as pages do; names are kept as written; one header
 * per name.
 */
export function headersFor(headers: SiteHeader[], address: string) {
  const path = address.toLowerCase();
  const rank = (rule: string) =>
    rule.toLowerCase() === path ? Number.MAX_SAFE_INTEGER : rule.length;
  const matching = headers.filter(({ path: written }) => {
    const rule = written.toLowerCase();
    if (rule === path) return true;
    if (!rule.endsWith(wildcard)) return false;
    const base = rule.slice(0, -2);
    return path === base || path.startsWith(`${base}/`) || rule === wildcard;
  });
  const chosen = new Map<string, SiteHeader>();
  for (const header of matching.sort((a, b) => rank(a.path) - rank(b.path)))
    chosen.set(header.name.toLowerCase(), header);
  return [...chosen.values()].map(({ name, value }) => ({ name, value }));
}

/**
 * What every page already gets (the server's secure defaults), so the admin
 * screen can show them and a rule can knowingly replace one.
 */
export const defaultSiteHeaders: { name: string; value: string }[] = [
  {
    name: "Strict-Transport-Security",
    value: "max-age=15552000; includeSubDomains",
  },
  { name: "X-Content-Type-Options", value: "nosniff" },
  { name: "X-Frame-Options", value: "SAMEORIGIN" },
  { name: "Referrer-Policy", value: "no-referrer" },
  { name: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { name: "Cross-Origin-Resource-Policy", value: "same-origin" },
];

/** One-click starting points in the admin screen. */
export const headerPresets: {
  label: string;
  hint: string;
  headers: SiteHeaderInput[];
}[] = [
  {
    label: "Let other sites see you sent visitors",
    hint: "Partners and affiliate networks see your domain as the referrer, not nothing.",
    headers: [
      {
        path: "/*",
        name: "Referrer-Policy",
        value: "strict-origin-when-cross-origin",
      },
    ],
  },
  {
    label: "Allow one site to embed yours",
    hint: "Replace the address with the site that frames your pages.",
    headers: [
      {
        path: "/*",
        name: "Content-Security-Policy",
        value: "frame-ancestors 'self' https://partner.example.com",
      },
    ],
  },
  {
    label: "Keep a section out of search",
    hint: "Search engines drop these pages, and still follow their links.",
    headers: [{ path: "/drafts/*", name: "X-Robots-Tag", value: "noindex" }],
  },
  {
    label: "HTTPS for two years (preload)",
    hint: "Only once every subdomain serves HTTPS: browsers remember it.",
    headers: [
      {
        path: "/*",
        name: "Strict-Transport-Security",
        value: "max-age=63072000; includeSubDomains; preload",
      },
    ],
  },
  {
    label: "Turn off camera, microphone and location",
    hint: "No script on your pages can ask for them.",
    headers: [
      {
        path: "/*",
        name: "Permissions-Policy",
        value: "camera=(), microphone=(), geolocation=()",
      },
    ],
  },
];

// --- Fixed-path files ---------------------------------------------------

/** What a file is sent as, by its extension. */
const fileTypes: Record<string, string> = {
  txt: "text/plain",
  json: "application/json",
  xml: "application/xml",
  html: "text/html",
  webmanifest: "application/manifest+json",
};
export const siteFileExtensions = Object.keys(fileTypes);

// The site's own files, and the web build's: a file can't take their place.
const ownFiles = new Set([
  "/robots.txt",
  "/sitemap.xml",
  "/llms.txt",
  "/llms-full.txt",
  "/index.html",
]);

/** The address as stored: one leading slash, no trailing one. */
export function cleanFilePath(value: string) {
  return `/${value.trim().replace(/^\/+|\/+$/g, "")}`;
}

/** Why a file can't be served at `path` (cleaned), or null. */
export function filePathProblem(path: string): string | null {
  if (path === "/") return "Name the file, like /ads.txt";
  if (path.length > siteFileLimits.path) return "That address is too long";
  if (!/^[A-Za-z0-9._~/-]+$/.test(path) || /\/\.\.?(\/|$)|\/\//.test(path))
    return "Use letters, digits, dots, dashes and slashes only";
  if (backendPath.test(path)) return "That address belongs to the app";
  // Certificate authorities read these to prove who owns the domain.
  if (/^\/\.well-known\/(acme-challenge|pki-validation)\//i.test(path))
    return "That address proves who owns the domain, so it's kept for the site's certificates";
  if (path.startsWith("/.well-known/")) return null;
  const name = path.slice(1);
  if (name.includes("/"))
    return "Put files at the top level, like /ads.txt, or under /.well-known/";
  const extension = name.split(".").pop()?.toLowerCase() ?? "";
  if (!name.includes(".") || !fileTypes[extension])
    return `End the name with ${siteFileExtensions.map((type) => `.${type}`).join(", ")}`;
  if (ownFiles.has(path.toLowerCase()))
    return "The site makes that file itself";
  return null;
}

/**
 * How a file is sent: by its extension; under /.well-known/ a name without
 * one is JSON when it reads as JSON (apple-app-site-association,
 * assetlinks), and text otherwise.
 */
export function fileContentType(path: string, content: string) {
  const name = path.split("/").pop() ?? "";
  const extension = name.includes(".")
    ? (name.split(".").pop()?.toLowerCase() ?? "")
    : "";
  const known = fileTypes[extension];
  if (known) return `${known}; charset=utf-8`;
  try {
    JSON.parse(content);
    return "application/json; charset=utf-8";
  } catch {
    return "text/plain; charset=utf-8";
  }
}

const filePathSchema = z
  .string()
  .trim()
  .min(1, "Say where the file goes")
  .max(siteFileLimits.path + 10)
  .transform(cleanFilePath)
  .superRefine((value, ctx) => {
    const problem = filePathProblem(value);
    if (problem) ctx.addIssue({ code: "custom", message: problem });
  });

export const siteFileInputSchema = z
  .object({
    path: filePathSchema,
    content: z
      .string()
      .min(1, "Add the file's contents")
      .max(
        siteFileLimits.content,
        "That file is too big: up to 100,000 characters",
      ),
    /** The address it had, when it moves. */
    previousPath: z
      .string()
      .max(siteFileLimits.path + 10)
      .optional(),
  })
  .superRefine((file, ctx) => {
    if (
      !fileContentType(file.path, file.content).startsWith("application/json")
    )
      return;
    try {
      JSON.parse(file.content);
    } catch {
      ctx.addIssue({
        code: "custom",
        path: ["content"],
        message: "That isn't valid JSON",
      });
    }
  });
export type SiteFileInput = z.input<typeof siteFileInputSchema>;

export const siteFileSummarySchema = z.object({
  path: z.string(),
  contentType: z.string(),
  size: z.number().int(),
  updatedAt: z.string(),
});
export type SiteFileSummary = z.infer<typeof siteFileSummarySchema>;
export const siteFileSchema = siteFileSummarySchema.extend({
  content: z.string(),
});
export type SiteFile = z.infer<typeof siteFileSchema>;
export const siteFileListSchema = z.object({
  files: z.array(siteFileSummarySchema),
});

/** One-click starting points: the files sites most often need. */
export const filePresets: { label: string; path: string; content: string }[] = [
  {
    label: "security.txt",
    path: "/.well-known/security.txt",
    content:
      "Contact: mailto:security@example.com\nExpires: 2027-12-31T23:59:59Z\nPreferred-Languages: en\n",
  },
  {
    label: "ads.txt",
    path: "/ads.txt",
    content: "google.com, pub-0000000000000000, DIRECT, f08c47fec0942fa0\n",
  },
  {
    label: "Apple app links",
    path: "/.well-known/apple-app-site-association",
    content: `${JSON.stringify(
      {
        applinks: {
          details: [{ appIDs: ["TEAMID.com.example.app"], components: [] }],
        },
      },
      null,
      2,
    )}\n`,
  },
  {
    label: "Android app links",
    path: "/.well-known/assetlinks.json",
    content: `${JSON.stringify(
      [
        {
          relation: ["delegate_permission/common.handle_all_urls"],
          target: {
            namespace: "android_app",
            package_name: "com.example.app",
            sha256_cert_fingerprints: [],
          },
        },
      ],
      null,
      2,
    )}\n`,
  },
];
