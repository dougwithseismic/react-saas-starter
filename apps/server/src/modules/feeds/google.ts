/*
 * Google's Merchant API (PRD 103, part C2): the Google feed's changed rows,
 * inserted into an API data source of the Merchant Center account, and the
 * rows that left the feed deleted, so Merchant Center has them in minutes
 * rather than at its next fetch. Signs in as a service account (a JWT
 * signed with its key, swapped for an hour's token). The only code that
 * talks to Google; tests pass a fake fetch. Neither the key nor the token
 * ever goes in an address, a log line or an error.
 */
import { createSign } from "node:crypto";
import type { FeedRow } from "@repo/contracts";
import type { Environment } from "../../config/env.js";
import { PlatformError, platformFetch, statusErrorKind } from "./queue.js";

export type ServiceAccount = { clientEmail: string; privateKey: string };

export type MerchantConfig = {
  accountId: string | null;
  dataSourceId: string | null;
  serviceAccount: ServiceAccount | null;
  /** Set but unreadable: said by name, never its value. */
  serviceAccountBroken: boolean;
  feedLabel: string | null;
  language: string;
};

/** The service account's JSON key, as downloaded or base64 of it. */
export function readServiceAccount(value: string | undefined) {
  if (!value) return null;
  for (const text of [value, Buffer.from(value, "base64").toString("utf8")]) {
    try {
      const key = JSON.parse(text) as {
        client_email?: unknown;
        private_key?: unknown;
      };
      if (
        typeof key.client_email === "string" &&
        typeof key.private_key === "string" &&
        key.private_key.includes("PRIVATE KEY")
      )
        return { clientEmail: key.client_email, privateKey: key.private_key };
    } catch {
      // Not this way: try the next.
    }
  }
  return null;
}

export function merchantConfig(env: Environment): MerchantConfig {
  const serviceAccount = readServiceAccount(
    env.GOOGLE_MERCHANT_SERVICE_ACCOUNT,
  );
  return {
    accountId: env.GOOGLE_MERCHANT_ACCOUNT_ID ?? null,
    dataSourceId: env.GOOGLE_MERCHANT_DATA_SOURCE_ID ?? null,
    serviceAccount,
    serviceAccountBroken: Boolean(
      env.GOOGLE_MERCHANT_SERVICE_ACCOUNT && !serviceAccount,
    ),
    feedLabel: env.GOOGLE_MERCHANT_FEED_LABEL ?? null,
    language: env.GOOGLE_MERCHANT_LANGUAGE,
  };
}

/** Google's variables still unset (or unreadable), by name. */
export const missingMerchantSettings = (config: MerchantConfig) =>
  [
    config.accountId ? null : "GOOGLE_MERCHANT_ACCOUNT_ID",
    config.dataSourceId ? null : "GOOGLE_MERCHANT_DATA_SOURCE_ID",
    config.serviceAccount ? null : "GOOGLE_MERCHANT_SERVICE_ACCOUNT",
    config.feedLabel ? null : "GOOGLE_MERCHANT_FEED_LABEL",
  ].filter((name): name is string => name !== null);

/** A price as the feed writes it ("12.50 GBP") in Google's micros. */
export function priceOf(text: string | undefined) {
  const match = /^(\d+)(?:\.(\d+))?\s+([A-Z]{3})$/.exec(text?.trim() ?? "");
  if (!match) return null;
  const [, whole = "0", fraction = "", currencyCode = ""] = match;
  const micros =
    BigInt(whole) * 1_000_000n + BigInt(fraction.padEnd(6, "0").slice(0, 6));
  return { amountMicros: micros.toString(), currencyCode };
}

const upper = (value: string | undefined) =>
  value ? value.toUpperCase().replaceAll(" ", "_") : undefined;

/** A Google feed's row as the Merchant API's ProductInput. */
export function productInputOf(
  row: FeedRow,
  config: Pick<MerchantConfig, "feedLabel" | "language">,
) {
  const attributes: Record<string, unknown> = {
    title: row.title,
    description: row.description,
    link: row.link,
    imageLink: row.image_link,
    ...(row.additional_image_link
      ? { additionalImageLinks: row.additional_image_link.split(",") }
      : {}),
    availability: upper(row.availability),
    price: priceOf(row.price),
    ...(row.sale_price ? { salePrice: priceOf(row.sale_price) } : {}),
    brand: row.brand,
    ...(row.gtin ? { gtins: [row.gtin] } : {}),
    ...(row.mpn ? { mpn: row.mpn } : {}),
    ...(row.identifier_exists === "no" ? { identifierExists: false } : {}),
    condition: upper(row.condition),
    ...(row.google_product_category
      ? { googleProductCategory: row.google_product_category }
      : {}),
    ...(row.product_type ? { productTypes: [row.product_type] } : {}),
    ...(row.item_group_id ? { itemGroupId: row.item_group_id } : {}),
    ...(row.color ? { color: row.color } : {}),
    ...(row.size ? { size: row.size } : {}),
    ...(row.material ? { material: row.material } : {}),
    ...(row.pattern ? { pattern: row.pattern } : {}),
    ...(row.gender ? { gender: upper(row.gender) } : {}),
    ...(row.age_group ? { ageGroup: upper(row.age_group) } : {}),
  };
  for (let index = 0; index < 5; index += 1) {
    const label = row[`custom_label_${index}`];
    if (label) attributes[`customLabel${index}`] = label;
  }
  return {
    offerId: row.id ?? "",
    contentLanguage: config.language,
    feedLabel: config.feedLabel ?? "",
    productAttributes: Object.fromEntries(
      Object.entries(attributes).filter(([, value]) => value !== undefined),
    ),
  };
}
export type ProductInput = ReturnType<typeof productInputOf>;

/**
 * What kind of no Google gave, by its status (see SendErrorKind): 404 is
 * an account or data source the service account can't reach.
 */
export const merchantErrorKind = (status: number) =>
  statusErrorKind(status, [400, 409]);

export type MerchantApi = {
  /** Adds the row, or replaces it with what it is now. */
  insert(input: ProductInput): Promise<void>;
  /** Takes a row out of Merchant Center; one that's already gone is fine. */
  remove(offerId: string): Promise<void>;
};

const tokenUrl = "https://oauth2.googleapis.com/token";
const scope = "https://www.googleapis.com/auth/content";
const base64url = (value: string | Buffer) =>
  Buffer.from(value).toString("base64url");

/** Google's Merchant API over fetch; null until every setting is there. */
export function createMerchant(
  config: MerchantConfig,
  options: {
    fetch?: typeof fetch;
    timeoutMs?: number;
    now?: () => Date;
  } = {},
): MerchantApi | null {
  const { accountId, dataSourceId, serviceAccount, feedLabel } = config;
  if (!accountId || !dataSourceId || !serviceAccount || !feedLabel) return null;
  const request = options.fetch ?? fetch;
  const timeoutMs = options.timeoutMs ?? 10_000;
  const now = options.now ?? (() => new Date());
  const dataSource = `accounts/${accountId}/dataSources/${dataSourceId}`;
  let cached: { token: string; until: number } | null = null;

  const call = (url: string, init: RequestInit) =>
    platformFetch("Google", request, timeoutMs, url, init);

  async function failure(response: Response, fallback: string) {
    const answer = (await response.json().catch(() => null)) as {
      error?: unknown;
      error_description?: unknown;
    } | null;
    const error = answer?.error as
      | { message?: unknown; status?: unknown; details?: unknown }
      | string
      | undefined;
    // Google's stable reason (its message isn't), like GCP_NOT_REGISTERED.
    const reason =
      typeof error === "object" && Array.isArray(error?.details)
        ? error.details
            .map(
              (detail: unknown) =>
                (detail as { metadata?: { REASON?: unknown } } | null)?.metadata
                  ?.REASON,
            )
            .find((value): value is string => typeof value === "string")
        : undefined;
    const message =
      typeof error === "object" && typeof error?.message === "string"
        ? error.message
        : typeof answer?.error_description === "string"
          ? answer.error_description
          : fallback;
    return new PlatformError(
      message.slice(0, 300),
      response.status,
      reason ??
        (typeof error === "object" && typeof error?.status === "string"
          ? error.status
          : typeof error === "string"
            ? error
            : null),
      merchantErrorKind(response.status),
    );
  }

  /** An hour's token for the service account, kept until near its end. */
  async function token() {
    const at = now().getTime();
    if (cached && cached.until > at) return cached.token;
    const issued = Math.floor(at / 1000);
    const claims = {
      iss: serviceAccount?.clientEmail,
      scope,
      aud: tokenUrl,
      iat: issued,
      exp: issued + 3600,
    };
    const unsigned = `${base64url(JSON.stringify({ alg: "RS256", typ: "JWT" }))}.${base64url(JSON.stringify(claims))}`;
    let signature: string;
    try {
      signature = createSign("RSA-SHA256")
        .update(unsigned)
        .sign(serviceAccount?.privateKey ?? "", "base64url");
    } catch {
      throw new PlatformError(
        "The service account's key couldn't sign in",
        0,
        null,
        "auth",
      );
    }
    const response = await call(tokenUrl, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion: `${unsigned}.${signature}`,
      }).toString(),
    });
    if (!response.ok) {
      const error = await failure(
        response,
        "Google refused the service account",
      );
      // A refused key is the key's fault, whatever the status says.
      throw response.status === 400 || response.status === 401
        ? new PlatformError(error.message, error.status, error.code, "auth")
        : error;
    }
    const answer = (await response.json().catch(() => null)) as {
      access_token?: unknown;
      expires_in?: unknown;
    } | null;
    if (typeof answer?.access_token !== "string")
      throw new PlatformError("Google gave no token", 0, null, "transient");
    const seconds =
      typeof answer.expires_in === "number" ? answer.expires_in : 3600;
    cached = {
      token: answer.access_token,
      until: at + Math.max(seconds - 120, 60) * 1000,
    };
    return cached.token;
  }

  async function authorised(url: string, init: RequestInit) {
    const response = await call(url, {
      ...init,
      headers: {
        ...init.headers,
        authorization: `Bearer ${await token()}`,
      },
    });
    // A token Google stopped taking early: a new one, once.
    if (response.status !== 401) return response;
    cached = null;
    return call(url, {
      ...init,
      headers: { ...init.headers, authorization: `Bearer ${await token()}` },
    });
  }

  const root = `https://merchantapi.googleapis.com/products/v1/accounts/${accountId}`;
  const query = `dataSource=${encodeURIComponent(dataSource)}`;

  return {
    async insert(input) {
      const response = await authorised(
        `${root}/productInputs:insert?${query}`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(input),
        },
      );
      if (!response.ok)
        throw await failure(response, `Google answered ${response.status}`);
    },
    async remove(offerId) {
      // The row by its language, label and id, base64url-encoded so any
      // character an id holds is safe in the address.
      const name = base64url(`${config.language}~${feedLabel}~${offerId}`);
      const response = await authorised(
        `${root}/productInputs/${name}?${query}`,
        { method: "DELETE" },
      );
      if (response.ok || response.status === 404) return;
      throw await failure(response, `Google answered ${response.status}`);
    },
  };
}
