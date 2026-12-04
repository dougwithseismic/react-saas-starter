/*
 * Exchange rates for ad spend and revenue in other currencies than the
 * store's (PRD 103, part B): the European Central Bank's daily reference
 * rates, through Frankfurter (keyless, https://frankfurter.dev). Fetched
 * only by the ad spend import, and only when some spend or revenue isn't
 * in the store's currency; tests pass a fake. A day without a fixing (a
 * weekend, a holiday) converts at the latest one before it.
 */
import { currencyDecimals } from "@repo/contracts";

export type DailyRate = { day: string; currency: string; perEuro: number };

export type RateSource = {
  /** Each fixing from `since` to `until`, as euros' worth of each currency. */
  daily(range: { since: string; until: string }): Promise<DailyRate[]>;
};

export function createFrankfurter(
  options: { fetch?: typeof fetch; url?: string; timeoutMs?: number } = {},
): RateSource {
  const request = options.fetch ?? fetch;
  const url = options.url ?? "https://api.frankfurter.dev/v1";
  return {
    async daily({ since, until }) {
      const response = await request(`${url}/${since}..${until}`, {
        signal: AbortSignal.timeout(options.timeoutMs ?? 15_000),
      });
      if (!response.ok)
        throw new Error(`The exchange rates answered ${response.status}`);
      const answer = (await response.json()) as { rates?: unknown };
      const rates: DailyRate[] = [];
      for (const [day, quotes] of Object.entries(
        (answer.rates ?? {}) as Record<string, Record<string, unknown>>,
      )) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) continue;
        rates.push({ day, currency: "EUR", perEuro: 1 });
        for (const [currency, perEuro] of Object.entries(quotes ?? {}))
          if (
            /^[A-Z]{3}$/.test(currency) &&
            typeof perEuro === "number" &&
            perEuro > 0
          )
            rates.push({ day, currency, perEuro });
      }
      return rates;
    },
  };
}

/**
 * Converts amounts between currencies on a day, from the rates given
 * (each currency's fixings, any order). Null when either currency has no
 * fixing on or before the day.
 */
export function converter(rates: DailyRate[]) {
  const byCurrency = new Map<string, DailyRate[]>();
  for (const rate of rates) {
    const list = byCurrency.get(rate.currency) ?? [];
    list.push(rate);
    byCurrency.set(rate.currency, list);
  }
  for (const list of byCurrency.values())
    list.sort((a, b) => a.day.localeCompare(b.day));
  function perEuro(currency: string, day: string) {
    if (currency === "EUR") return 1;
    const list = byCurrency.get(currency);
    if (!list) return null;
    let found: number | null = null;
    for (const rate of list) {
      if (rate.day > day) break;
      found = rate.perEuro;
    }
    return found;
  }
  /** `amount` (smallest unit of `from`) in `to`'s smallest unit on `day`. */
  return function convert(
    amount: number,
    from: string,
    to: string,
    day: string,
  ): number | null {
    const source = from.toUpperCase();
    const target = to.toUpperCase();
    if (source === target) return amount;
    const fromRate = perEuro(source, day);
    const toRate = perEuro(target, day);
    if (!fromRate || !toRate) return null;
    const major = amount / 10 ** currencyDecimals(source);
    return Math.round(
      (major / fromRate) * toRate * 10 ** currencyDecimals(target),
    );
  };
}
export type Convert = ReturnType<typeof converter>;
