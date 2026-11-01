// How many decimals Stripe's amounts have in a currency. Stripe sends amounts
// in the smallest unit, and its list differs from ISO 4217 (and from Intl):
// ISK and UGX have no minor unit any more, but Stripe still writes them with
// two decimals that are always 00, so 500 is 5 ISK.
// https://docs.stripe.com/currencies#zero-decimal
const zeroDecimal = new Set([
  "bif",
  "clp",
  "djf",
  "gnf",
  "jpy",
  "kmf",
  "krw",
  "mga",
  "pyg",
  "rwf",
  "vnd",
  "vuv",
  "xaf",
  "xof",
  "xpf",
]);
// Stripe takes these in thousandths, rounded to the nearest ten.
const threeDecimal = new Set(["bhd", "jod", "kwd", "omr", "tnd"]);

export function currencyDecimals(currency: string) {
  const code = currency.toLowerCase();
  if (zeroDecimal.has(code)) return 0;
  if (threeDecimal.has(code)) return 3;
  return 2;
}
