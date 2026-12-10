/*
 * License keys for agents (PRD 150, part B): list them, read one, and
 * disable or turn one back on. The same service Admin → Store → Licenses
 * calls, so statuses, plans' keys and events (`license.revoked` on a
 * disable, `license.reinstated` on an enable that makes it work) follow
 * the same rules. The two writes are off until an admin
 * turns them on in Admin → Agents, or sets them to wait for approval,
 * and each is audited as the admin's own change is. No tool makes a key:
 * orders and plans do. A read-only account sees keys as the admin panel
 * shows them to it: the demo's own whole, everyone else's cut to their last
 * group, with buyers by their initials.
 */
import {
  type AdminLicense,
  type AdminLicenseRow,
  licenseKeyEnding,
  licenseSources,
  licenseStatuses,
  normaliseLicenseKey,
} from "@repo/contracts";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { privacyFor } from "../../lib/demo-privacy.js";
import { licenseRowShown, licenseShown } from "../licenses/privacy.js";
import type { Licenses } from "../licenses/service.js";
import { AgentToolFailure, defineTool } from "./registry.js";

const readOnly = { readOnlyHint: true, destructiveHint: false } as const;
const writes = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: true,
} as const;

const licenseRef = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .describe(
    "The key's id, or the key itself (any case, with or without dashes)",
  );
const refInput = z.object({ license: licenseRef }).strict();

const listInputSchema = z
  .object({
    q: z
      .string()
      .trim()
      .max(200)
      .optional()
      .describe(
        "Part of the key, the product or plan, an order number, the buyer's name or email, or the workspace",
      ),
    status: z
      .enum(licenseStatuses)
      .optional()
      .describe("active, expired, disabled or refunded"),
    source: z
      .enum(licenseSources)
      .optional()
      .describe(
        "order for keys sold with a product, plan for workspaces' plan keys",
      ),
    product: z
      .string()
      .trim()
      .max(200)
      .optional()
      .describe("One product's keys, by its id"),
    page: z.number().int().min(1).max(1000).default(1),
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

const admin = (id: string) => `/admin/store/licenses/${encodeURIComponent(id)}`;

/** A key as tools answer with it. */
const summary = (row: AdminLicenseRow) => ({
  id: row.id,
  key: row.key,
  status: row.status,
  product: row.product.title,
  source: row.source,
  ...(row.order ? { order: row.order } : {}),
  ...(row.organization ? { workspace: row.organization } : {}),
  ...(row.source === "plan" ? { plan: row.plan } : {}),
  ...(row.buyer.email || row.buyer.name ? { buyer: row.buyer } : {}),
  activations: row.activations,
  expiresAt: row.expiresAt,
  disabledAt: row.disabledAt,
  revokedAt: row.revokedAt,
  lastCheckedAt: row.checkedAt,
  createdAt: row.createdAt,
  admin: admin(row.id),
});

const detail = (license: AdminLicense) => ({
  ...summary(license),
  instances: license.instances.map((instance) => ({
    id: instance.id,
    name: instance.name,
    activatedAt: instance.activatedAt,
    deactivatedAt: instance.deactivatedAt,
    ...(instance.removedBy ? { removedBy: instance.removedBy.name } : {}),
  })),
});

export function licenseTools({ licenses }: { licenses?: Licenses }) {
  const service = () => {
    if (!licenses)
      throw new AgentToolFailure(
        "TOOL_ERROR",
        "License keys aren't available here",
        503,
      );
    return licenses;
  };
  /** A key's id from its id or the key. */
  const idOf = async (ref: string) =>
    normaliseLicenseKey(ref) ? service().idOfKey(ref) : ref;
  return [
    defineTool({
      name: "list_licenses",
      title: "List license keys",
      description:
        "Lists license keys, newest first, 25 a page: keys sold with a download or bundle (with their order and buyer) and workspaces' plan keys (with the workspace and the plan giving it now). Each with its status (active, expired, disabled or refunded), activations used and allowed, when it ends and when an app last checked it. A plan's key works while the workspace's subscription gives a plan with keys, and reads expired once it doesn't. Filter by words, status, source (order or plan) or product. Also how many keys each status holds.",
      audience: "admin",
      input: listInputSchema,
      annotations: readOnly,
      async handler(input, { session }) {
        const privacy = privacyFor(session.user);
        const list = await service().list({
          ...input,
          sampleOnly: privacy.limitsSearch(input.q),
        });
        return {
          licenses: list.items.map((row) =>
            summary(licenseRowShown(row, privacy)),
          ),
          total: list.total,
          pageSize: list.pageSize,
          counts: list.counts,
        };
      },
    }),
    defineTool({
      name: "get_license",
      title: "Read a license key",
      description:
        "One license key by its id or the key itself: its status, product or plan, order and buyer or workspace, activations, when it ends, and its instances (the active ones and the last 50 that ended, with who removed one).",
      audience: "admin",
      input: refInput,
      annotations: readOnly,
      async handler(input, { session }) {
        return asTool(async () =>
          detail(
            licenseShown(
              await service().get(await idOf(input.license)),
              privacyFor(session.user),
            ),
          ),
        );
      },
    }),
    defineTool({
      name: "disable_license",
      title: "Disable a license key",
      description:
        "Turns a license key off: the public calls answer `disabled`, it can't be activated, and `license.revoked` goes to hooks and webhooks with reason `disabled`. Its activations stay, so turning it back on (enable_license) picks up where it was. A key whose order was refunded is already off. Name the key by its id or the key itself.",
      audience: "admin",
      input: refInput,
      annotations: writes,
      async handler(input, { session, auditAlso }) {
        return asTool(async () => {
          const id = await idOf(input.license);
          const { license, message } = await service().disable(
            id,
            session.user.id,
          );
          auditAlso({
            action: "license.disabled",
            targetType: "license",
            targetId: license.id,
            targetLabel: licenseKeyEnding(license.key),
            details: { status: license.status },
          });
          return { license: summary(license), message };
        });
      },
    }),
    defineTool({
      name: "enable_license",
      title: "Turn a license key back on",
      description:
        "Turns a disabled license key back on, with the activations it had. A plan's key works again only while its workspace's plan gives one, and one past its date stays expired. A key whose order was refunded can't be turned back on. If the key works once it's on, `license.reinstated` goes to hooks and webhooks. Name the key by its id or the key itself.",
      audience: "admin",
      input: refInput,
      annotations: writes,
      async handler(input, { auditAlso }) {
        return asTool(async () => {
          const id = await idOf(input.license);
          const { license, message } = await service().enable(id);
          auditAlso({
            action: "license.enabled",
            targetType: "license",
            targetId: license.id,
            targetLabel: licenseKeyEnding(license.key),
            details: { status: license.status },
          });
          return { license: summary(license), message };
        });
      },
    }),
  ];
}
