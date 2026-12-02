/*
 * Meta's Graph API (PRD 103, part A): Conversions API events to the dataset
 * and changed rows to the catalogue. The only code that talks to Meta; tests
 * pass a fake. The access token goes in the request body, never the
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

export type MetaGraph = {
  sendEvents(input: {
    events: MetaServerEvent[];
    testEventCode?: string;
  }): Promise<void>;
  itemsBatch(requests: CatalogRequest[]): Promise<void>;
};

/** What Meta said no with; `retryable` when trying later may work. */
export class MetaGraphError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: number | null,
    readonly retryable: boolean,
  ) {
    super(message);
    this.name = "MetaGraphError";
  }
}

// Graph error codes that mean "later": unknown, service, too many calls,
// rate limits, and the catalogue batch's own (80014).
const transientCodes = new Set([1, 2, 4, 17, 32, 341, 613, 80014]);

export type MetaConfig = {
  datasetId: string | null;
  catalogId: string | null;
  accessToken: string | null;
  graphVersion: string;
};

export function metaConfig(env: Environment): MetaConfig {
  return {
    datasetId: env.META_DATASET_ID ?? null,
    catalogId: env.META_CATALOG_ID ?? null,
    accessToken: env.META_CAPI_ACCESS_TOKEN ?? null,
    graphVersion: env.META_GRAPH_VERSION,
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

/** Meta's Graph API over fetch; null when there's no token to call it with. */
export function createMetaGraph(
  config: MetaConfig,
  options: { fetch?: typeof fetch; timeoutMs?: number } = {},
): MetaGraph | null {
  const { accessToken } = config;
  if (!accessToken) return null;
  const request = options.fetch ?? fetch;
  const timeoutMs = options.timeoutMs ?? 10_000;
  async function post(path: string, body: Record<string, unknown>) {
    let response: Response;
    try {
      response = await request(
        `https://graph.facebook.com/${config.graphVersion}/${path}`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ ...body, access_token: accessToken }),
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
        true,
      );
    }
    if (response.ok) return;
    const answer = (await response.json().catch(() => null)) as {
      error?: { message?: unknown; code?: unknown; is_transient?: unknown };
    } | null;
    const code =
      typeof answer?.error?.code === "number" ? answer.error.code : null;
    const message =
      typeof answer?.error?.message === "string"
        ? answer.error.message.slice(0, 300)
        : `Meta answered ${response.status}`;
    throw new MetaGraphError(
      message,
      response.status,
      code,
      response.status >= 500 ||
        response.status === 429 ||
        answer?.error?.is_transient === true ||
        (code !== null && transientCodes.has(code)),
    );
  }
  return {
    async sendEvents({ events, testEventCode }) {
      if (!config.datasetId)
        throw new MetaGraphError("No dataset id", 0, null, false);
      await post(`${config.datasetId}/events`, {
        data: events,
        ...(testEventCode ? { test_event_code: testEventCode } : {}),
      });
    },
    async itemsBatch(requests) {
      if (!config.catalogId)
        throw new MetaGraphError("No catalogue id", 0, null, false);
      await post(`${config.catalogId}/items_batch`, {
        item_type: "PRODUCT_ITEM",
        requests,
      });
    },
  };
}
