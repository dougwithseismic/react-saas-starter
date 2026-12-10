/*
 * Short links for agents (PRD 148, part B2): list them with their numbers,
 * read one's stats, make one, swap where one goes (now or at a time), and
 * get its QR code. The same services Admin → Links calls, so keys, the
 * history and scheduled swaps follow the same rules. The writes are off
 * until an admin turns them on in Admin → Agent tools, and each is audited
 * as the admin's change would be. Nothing here reads who clicked: the
 * numbers are counts. Affiliates' links are among them (part C2), to read:
 * a read-only account sees only the demo's sample affiliate's.
 */
import {
  createShortLinkSchema,
  linkDestinationSchema,
  linkPinProblemText,
  linkStatRanges,
  type ShortLink,
  shortLinkKinds,
  variantKeySchema,
} from "@repo/contracts";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { privacyFor } from "../../lib/demo-privacy.js";
import type { QrCodes } from "../links/codes.js";
import { qrPng, sized } from "../links/qr.js";
import type { Links } from "../links/service.js";
import { type AgentTool, AgentToolFailure, defineTool } from "./registry.js";
import { withImages } from "./tool-images.js";

const readOnly = { readOnlyHint: true, destructiveHint: false } as const;
const writes = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
} as const;

/** Links a list returns at most; the rest are counted. */
const listed = 200;
/** A QR code's SVG comes back as text up to this size (a logo makes it big). */
const svgText = 64 * 1024;

const linkRef = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .describe(
    "The link's key (what follows /go/, or /r/ for an affiliate's) or its id",
  );

const listInputSchema = z
  .object({
    q: z
      .string()
      .max(200)
      .optional()
      .describe("Words in the key, name, destination or affiliate's name"),
    tag: z.string().max(64).optional().describe("Only links with this tag"),
    archived: z
      .boolean()
      .optional()
      .describe("Archived links instead of live ones"),
    kind: z
      .enum(shortLinkKinds)
      .optional()
      .describe(
        "links for the site's own short links, affiliates for affiliates' links; both if left out",
      ),
  })
  .strict();

const statsInputSchema = z
  .object({
    link: linkRef,
    range: z
      .enum(linkStatRanges)
      .default("30d")
      .describe("7d, 30d (the default), 12m or all"),
  })
  .strict();

/** Which variant of the destination page's test it opens (PRD 149). */
const variantInput = {
  variant: variantKeySchema
    .optional()
    .describe(
      "Which variant of the destination page's test it opens, by key (a is the control, then b, c...). Leave out for whatever the test shows. Only for a page of this site with a test that isn't completed. People a variant link sends are kept out of the test's results.",
    ),
  experiment: z
    .string()
    .max(100)
    .optional()
    .describe(
      "The test's id, when the page has more than one test. Leave out otherwise.",
    ),
};

const createInputSchema = createShortLinkSchema
  .pick({ key: true, destination: true, title: true, tags: true, utm: true })
  .partial({ key: true, title: true, tags: true, utm: true })
  .extend(variantInput)
  .strict();

const destinationInputSchema = z
  .object({
    link: linkRef,
    destination: linkDestinationSchema.describe(
      "Where it goes: a path on this site (/pricing) or an https:// address",
    ),
    at: z.iso
      .datetime({ offset: true })
      .optional()
      .describe(
        "When to swap, in the future (ISO 8601 with an offset). Leave out to swap now.",
      ),
    ...variantInput,
  })
  .strict();

const qrInputSchema = z
  .object({
    link: linkRef,
    size: z
      .union([z.literal(512), z.literal(1024), z.literal(2048)])
      .optional()
      .describe("The PNG's width in pixels: 512 (the default), 1024 or 2048"),
  })
  .strict();

/** Turns the service's refusals into the tool's. */
async function asTool<T>(run: () => Promise<T>) {
  try {
    return await run();
  } catch (error) {
    if (error instanceof HTTPException)
      throw new AgentToolFailure(
        error.status === 404
          ? "NOT_FOUND"
          : error.status === 409
            ? "CONFLICT"
            : "INVALID_INPUT",
        error.message,
        error.status === 404 ? 404 : error.status === 409 ? 409 : 400,
      );
    throw error;
  }
}

const admin = (id: string) => `/admin/links/${encodeURIComponent(id)}`;
const files = (id: string) => `/api/admin/links/${encodeURIComponent(id)}`;

/** A link as tools answer with it: where it goes and its 30 days. */
const summary = (link: ShortLink) => ({
  id: link.id,
  key: link.key,
  url: link.url,
  title: link.title,
  destination: link.destination,
  finalUrl: link.finalUrl,
  tags: link.tags,
  archived: link.archived,
  expired: link.expired,
  health: link.health.state,
  ...(link.health.reason ? { healthReason: link.health.reason } : {}),
  ...(link.pin ? { variant: link.pin } : {}),
  ...(link.pinProblem
    ? { variantProblem: linkPinProblemText[link.pinProblem] }
    : {}),
  swapsWaiting: link.swaps,
  last30Days: link.recent,
  clicksAndScansEver: link.total,
  ...(link.affiliate
    ? {
        affiliate: {
          id: link.affiliate.id,
          name: link.affiliate.name,
          link: link.affiliate.main ? "their main link" : "a named link",
          readOnly: "Changes in Admin → Affiliates",
        },
      }
    : {}),
  admin: admin(link.id),
});

/**
 * Which affiliates' links a tool's caller sees (part C2): all, but a
 * read-only account sees the demo's sample affiliate's alone, as their
 * keys carry names. Undefined for all.
 */
const showsFor = (user: { id: string; role?: string | null }) => {
  const privacy = privacyFor(user);
  return privacy.masks ? (id: string) => privacy.shows(id) : undefined;
};

export function linkTools({
  links,
  qrCodes,
}: {
  links?: Links;
  qrCodes?: QrCodes;
}): AgentTool[] {
  const service = () => {
    if (!links)
      throw new AgentToolFailure(
        "TOOL_ERROR",
        "Short links aren't available here",
        503,
      );
    return links;
  };
  /** A link the caller may read, by key or id, or a 404 (part C2). */
  const seen = async (
    ref: string,
    user: { id: string; role?: string | null },
  ) => {
    const id = await service().idOf(ref);
    const shows = showsFor(user);
    if (shows) {
      const owner = await service().affiliateOf(id);
      if (owner && !shows(owner.id))
        throw new HTTPException(404, { message: "Link not found" });
    }
    return id;
  };
  return [
    defineTool({
      name: "list_links",
      title: "List short links",
      description:
        "Lists the site's short links (/go/<key>) and affiliates' links (/r/<key>: each approved affiliate's main link and named links, with `affiliate` saying whose; read-only here, they change in Admin → Affiliates), newest first: each one's key, short link, name, destination and the address visitors land on (with its UTM tags), tags, whether it's archived, expired or goes somewhere broken, swaps waiting, and its clicks, scans and revenue over the last 30 days. Filter by words, a tag, archived, or kind (links or affiliates). Also every tag in use and how many links are live and archived.",
      audience: "admin",
      input: listInputSchema,
      annotations: readOnly,
      async handler(input, { session }) {
        const list = await service().list(
          input,
          new Date(),
          showsFor(session.user),
        );
        return {
          links: list.links.slice(0, listed).map(summary),
          more: Math.max(0, list.links.length - listed),
          tags: list.tags,
          counts: list.counts,
        };
      },
    }),
    defineTool({
      name: "get_link_stats",
      title: "Read a short link's stats",
      description:
        "A short link's numbers over 7 days, 30 days (the default), 12 months or all time: clicks and scans by day (by month for the longer ranges), totals and first-time visitors, top referrers, countries, devices, systems and browsers, and the sign-ups, orders and revenue it led to (within 30 days of a click). Name the link by its key or id; an affiliate's link (/r/<key>) too. Bots and link previews are never counted.",
      audience: "admin",
      input: statsInputSchema,
      annotations: readOnly,
      async handler(input, { session }) {
        return asTool(async () => {
          const id = await seen(input.link, session.user);
          const [{ link }, stats] = await Promise.all([
            service().detail(id),
            service().stats(id, input.range),
          ]);
          return { link: summary(link), ...stats };
        });
      },
    }),
    defineTool({
      name: "create_link",
      title: "Make a short link",
      description:
        "Makes a short link: /go/<key> on the site's own domain, sent on to a page of this site (a path like /pricing) or any https:// address, with a QR code in the site's brand. Give a key (3 to 32 lowercase letters, digits or -) or leave it out for a random six-character one; keys are unique across short links and affiliate links. A name, up to 10 tags and UTM tags (source, medium, campaign, term, content; no email addresses) are optional. When the page has a test, `variant` makes the link open one of its variants (the café poster always shows the café version); people it sends are kept out of the test's results. Returns the link, its QR code's address and where it opens in Admin → Links.",
      audience: "admin",
      input: createInputSchema,
      annotations: writes,
      async handler(input, { session, auditAlso }) {
        return asTool(async () => {
          const { variant, experiment, ...fields } = input;
          const pin = variant
            ? await service().pinFor(input.destination, variant, experiment)
            : null;
          const { link } = await service().create(
            { ...fields, pin },
            session.user.id,
          );
          auditAlso({
            action: "link.created",
            targetType: "short_link",
            targetId: link.id,
            targetLabel: link.title || link.key,
            details: {
              key: link.key,
              tags: link.tags.length,
              ...(pin ? { variant: pin.variantKey } : {}),
            },
          });
          return {
            ...summary(link),
            qrCodeEncodes: link.qrUrl,
          };
        });
      },
    }),
    defineTool({
      name: "set_link_destination",
      title: "Swap where a short link goes",
      description:
        "Sends a short link somewhere new, now or at a time in the future (a scheduled swap; up to 20 can wait). The key, and every printed QR code, keep working; the old destination stays in the link's history so an admin can send it back. A link made with Share stops following its page once sent elsewhere. `variant` makes it open one variant of the page's test (leave it out for whatever the test shows; a variant it opened before is dropped). Name the link by its key or id.",
      audience: "admin",
      input: destinationInputSchema,
      annotations: writes,
      async handler(input, { session, auditAlso }) {
        return asTool(async () => {
          const id = await service().idOf(input.link);
          const pin = input.variant
            ? await service().pinFor(
                input.destination,
                input.variant,
                input.experiment,
              )
            : null;
          const { link, swaps } = input.at
            ? await service().addSwap(
                id,
                { at: input.at, destination: input.destination, pin },
                session.user.id,
              )
            : await service().update(
                id,
                { destination: input.destination, pin },
                session.user.id,
              );
          auditAlso({
            action: input.at ? "link.swap_scheduled" : "link.updated",
            targetType: "short_link",
            targetId: link.id,
            targetLabel: link.title || link.key,
            details: input.at
              ? {
                  at: input.at,
                  destination: input.destination,
                  ...(pin ? { variant: pin.variantKey } : {}),
                }
              : { changed: pin ? ["destination", "pin"] : ["destination"] },
          });
          return {
            ...summary(link),
            ...(input.at
              ? {
                  scheduled: swaps.map((swap) => ({
                    at: swap.at,
                    destination: swap.to,
                    ...(swap.pin ? { variant: swap.pin } : {}),
                  })),
                }
              : {}),
          };
        });
      },
    }),
    defineTool({
      name: "get_link_qr_code",
      title: "Get a short link's QR code",
      description:
        "A short link's QR code in its saved design: the image itself (a PNG, 512 pixels wide unless you ask for 1024 or 2048), what it encodes (the short link with ?qr, so scans count apart from clicks), the SVG as text when it's small, and the addresses of the SVG, PNG and print-ready PDF for an admin to download. Name the link by its key or id; an affiliate's link (/r/<key>) too. Says why if the design won't scan.",
      audience: "admin",
      input: qrInputSchema,
      annotations: readOnly,
      async handler(input, { session }) {
        return asTool(async () => {
          if (!qrCodes)
            throw new AgentToolFailure(
              "TOOL_ERROR",
              "QR codes aren't available here",
              503,
            );
          const id = await seen(input.link, session.user);
          const [{ link }, { prefix }] = await Promise.all([
            service().detail(id),
            service().design(id),
          ]);
          const { drawn, problems } = await qrCodes.draw(
            link.key,
            link.qr,
            prefix,
          );
          const size = input.size ?? 512;
          const svg = sized(drawn, 1024);
          const png = await qrPng(drawn, size);
          return withImages(
            {
              id,
              key: link.key,
              url: link.url,
              encodes: link.qrUrl,
              problems,
              svg: svg.length <= svgText ? svg : null,
              downloads: {
                svg: `${files(id)}/qr.svg?download`,
                png: `${files(id)}/qr.png?size=${size}`,
                pdf: `${files(id)}/qr.pdf?paper=a5`,
              },
              admin: admin(id),
            },
            [{ data: png.toString("base64"), mimeType: "image/png" }],
          );
        });
      },
    }),
  ];
}
