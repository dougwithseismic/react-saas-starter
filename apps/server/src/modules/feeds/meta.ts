/*
 * Meta's Graph API (PRD 103, part A): Conversions API events to the dataset
 * and changed rows to the catalogue, and the catalogue batches' results.
 * The only code that talks to Meta; tests pass a fake. The access token goes
 * in the request body (or, for a read, the Authorization header), never the
 * address, so no log line or error carries it.
 */
import type { Environment } from "../../config/env.js";

export type MetaServerEvent = {
  event_name: string;
  event_time: number;
  event_id: string;
  action_source: "website";
  event_source_url?: string;
  user_data: Record<string, unknown>;
  custom_data: Record<string, unknown>;
  data_processing_options?: string[];
  data_processing_options_country?: number;
  data_processing_options_state?: number;
};
export type CatalogRequest =
  | { method: "UPDATE"; data: Record<string, unknown> }
  | { method: "DELETE"; data: { id: string } };

/** What Meta made of one items_batch call, once it has worked through it. */
export type CatalogBatchStatus = {
  /** Meta has finished with it; until then the rest is empty. */
  done: boolean;
  /** Rows Meta refused, by the feed's id where it says which. */
  errors: { id: string | null; message: string }[];
  errorCount: number;
  warningCount: number;
};

export type MetaGraph = {
  sendEvents(input: {
    events: MetaServerEvent[];
    testEventCode?: string;
  }): Promise<void>;
  /** Queues the changes; Meta works through them later, by these handles. */
  itemsBatch(requests: CatalogRequest[]): Promise<string[]>;
  batchStatus(handle: string): Promise<CatalogBatchStatus>;
};

/**
 * What kind of no Meta gave:
 * - `auth`: the token is wrong, expired or lacks a permission, or the id
 *   it's used with isn't one it can reach. Nothing works until someone
 *   fixes it, so everything waits.
 * - `transient`: busy, rate limited or down; later may work.
 * - `event`: a bad parameter, which in a batch of events points at one of
 *   them.
 * - `permanent`: anything else Meta won't take as it is.
 */
export type MetaErrorKind = "auth" | "transient" | "event" | "permanent";

/** What Meta said no with, and what kind of no it was. */
export class MetaGraphError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: number | null,
    readonly kind: MetaErrorKind,
  ) {
    super(message);
    this.name = "MetaGraphError";
  }
  /** Whether trying later may work. */
  get retryable() {
    return this.kind === "transient";
  }
}

// Graph error codes that mean "later": unknown, service, too many calls,
// rate limits, and the catalogue batch's own (80014).
const transientCodes = new Set([1, 2, 4, 17, 32, 341, 613, 80014]);
// The token: invalid or expired (190), the session (102), and permissions
// (10, and 200 to 299).
const authCodes = new Set([10, 102, 190]);

/** What kind of no an error answer is (see MetaErrorKind). */
export function metaErrorKind(answer: {
  status: number;
  code: number | null;
  subcode?: number | null;
  transient?: boolean;
}): MetaErrorKind {
  const { status, code, subcode = null } = answer;
  if (
    (code !== null &&
      (authCodes.has(code) ||
        (code >= 200 && code <= 299) ||
        // An id the token can't reach, or that doesn't exist.
        (code === 100 && subcode === 33))) ||
    (code === null && (status === 401 || status === 403))
  )
    return "auth";
  if (
    status >= 500 ||
    status === 429 ||
    answer.transient === true ||
    (code !== null && transientCodes.has(code))
  )
    return "transient";
  if (code === 100) return "event";
  return "permanent";
}

export type MetaConfig = {
  datasetId: string | null;
  catalogId: string | null;
  accessToken: string | null;
  graphVersion: string;
  /** The site's origin: a page address from anywhere else is never sent. */
  appOrigin?: string;
};

export function metaConfig(env: Environment): MetaConfig {
  return {
    datasetId: env.META_DATASET_ID ?? null,
    catalogId: env.META_CATALOG_ID ?? null,
    accessToken: env.META_CAPI_ACCESS_TOKEN ?? null,
    graphVersion: env.META_GRAPH_VERSION,
    appOrigin: env.APP_ORIGIN,
  };
}

/** The Meta variables still unset, by name, for the start-up log and Admin. */
export function missingMetaSettings(config: MetaConfig) {
  return [
    config.datasetId ? null : "META_DATASET_ID",
    config.accessToken ? null : "META_CAPI_ACCESS_TOKEN",
    config.catalogId ? null : "META_CATALOG_ID",
  ].filter((name): name is string => name !== null);
}

/**
 * One Graph API call with a token: a POST carries the token in its body,
 * a GET in the Authorization header, never the address. A refusal throws
 * MetaGraphError with its kind. Ad spend (part B) reads Insights with it.
 */
export function createGraphCaller(
  config: { accessToken: string; graphVersion: string },
  options: { fetch?: typeof fetch; timeoutMs?: number } = {},
) {
  const { accessToken } = config;
  const request = options.fetch ?? fetch;
  const timeoutMs = options.timeoutMs ?? 10_000;
  return async function call(
    method: "GET" | "POST",
    path: string,
    body?: Record<string, unknown>,
  ): Promise<unknown> {
    let response: Response;
    try {
      response = await request(
        `https://graph.facebook.com/${config.graphVersion}/${path}`,
        method === "POST"
          ? {
              method,
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ ...body, access_token: accessToken }),
              signal: AbortSignal.timeout(timeoutMs),
            }
          : {
              method,
              headers: { authorization: `Bearer ${accessToken}` },
              signal: AbortSignal.timeout(timeoutMs),
            },
      );
    } catch (error) {
      throw new MetaGraphError(
        error instanceof Error && error.name === "TimeoutError"
          ? "Meta didn't answer in time"
          : "Couldn't reach Meta",
        0,
        null,
        "transient",
      );
    }
    const answer = (await response.json().catch(() => null)) as {
      error?: {
        message?: unknown;
        code?: unknown;
        error_subcode?: unknown;
        is_transient?: unknown;
      };
    } | null;
    if (response.ok) return answer;
    const code =
      typeof answer?.error?.code === "number" ? answer.error.code : null;
    const subcode =
      typeof answer?.error?.error_subcode === "number"
        ? answer.error.error_subcode
        : null;
    const message =
      typeof answer?.error?.message === "string"
        ? answer.error.message.slice(0, 300)
        : `Meta answered ${response.status}`;
    throw new MetaGraphError(
      message,
      response.status,
      code,
      metaErrorKind({
        status: response.status,
        code,
        subcode,
        transient: answer?.error?.is_transient === true,
      }),
    );
  };
}

/** Meta's Graph API over fetch; null when there's no token to call it with. */
export function createMetaGraph(
  config: MetaConfig,
  options: { fetch?: typeof fetch; timeoutMs?: number } = {},
): MetaGraph | null {
  const { accessToken } = config;
  if (!accessToken) return null;
  const call = createGraphCaller(
    { accessToken, graphVersion: config.graphVersion },
    options,
  );
  return {
    async sendEvents({ events, testEventCode }) {
      if (!config.datasetId)
        throw new MetaGraphError("No dataset id", 0, null, "auth");
      await call("POST", `${config.datasetId}/events`, {
        data: events,
        ...(testEventCode ? { test_event_code: testEventCode } : {}),
      });
    },
    async itemsBatch(requests) {
      if (!config.catalogId)
        throw new MetaGraphError("No catalogue id", 0, null, "auth");
      const answer = (await call("POST", `${config.catalogId}/items_batch`, {
        item_type: "PRODUCT_ITEM",
        requests,
      })) as { handles?: unknown } | null;
      return Array.isArray(answer?.handles)
        ? answer.handles.filter(
            (handle): handle is string => typeof handle === "string",
          )
        : [];
    },
    async batchStatus(handle) {
      if (!config.catalogId)
        throw new MetaGraphError("No catalogue id", 0, null, "auth");
      const answer = (await call(
        "GET",
        `${config.catalogId}/check_batch_request_status?handle=${encodeURIComponent(handle)}`,
      )) as { data?: unknown } | null;
      return batchStatusOf(answer?.data);
    },
  };
}

/** check_batch_request_status's answer, read defensively. */
export function batchStatusOf(data: unknown): CatalogBatchStatus {
  const first = (Array.isArray(data) ? data[0] : null) as {
    status?: unknown;
    errors?: unknown;
    errors_total_count?: unknown;
    warnings_total_count?: unknown;
  } | null;
  const status = typeof first?.status === "string" ? first.status : "";
  // In progress until Meta says it's finished (or gave up on it).
  if (!first || !["finished", "error", "canceled"].includes(status))
    return { done: false, errors: [], errorCount: 0, warningCount: 0 };
  const errors = (Array.isArray(first.errors) ? first.errors : []).flatMap(
    (each: unknown) => {
      const error = each as { id?: unknown; message?: unknown } | null;
      return typeof error?.message === "string"
        ? [
            {
              id:
                typeof error.id === "string" || typeof error.id === "number"
                  ? String(error.id)
                  : null,
              message: error.message.slice(0, 200),
            },
          ]
        : [];
    },
  );
  const count = (value: unknown, fallback: number) =>
    typeof value === "number" && Number.isFinite(value) ? value : fallback;
  return {
    done: true,
    errors,
    errorCount: count(first.errors_total_count, errors.length),
    warningCount: count(first.warnings_total_count, 0),
  };
}
