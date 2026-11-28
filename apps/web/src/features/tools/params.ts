import { z } from "zod";

/**
 * A number search param: coerced from the URL, clamped into its range and
 * rounded to `digits` decimals. Anything unreadable is the default, so a
 * mangled link still opens a working tool.
 */
export function numberParam(
  range: { min: number; max: number },
  fallback: number,
  digits = 2,
) {
  return z
    .preprocess(
      // A blank value ("?rate=") is missing, not zero.
      (value) => (value === "" || value === null ? undefined : value),
      z.coerce
        .number()
        .refine(Number.isFinite)
        .transform((value) => {
          const clamped = Math.min(range.max, Math.max(range.min, value));
          const factor = 10 ** digits;
          return Math.round(clamped * factor) / factor;
        }),
    )
    .catch(fallback);
}

/**
 * The search a tool route keeps: only the keys the address has, each cleaned.
 * The page fills in the defaults. Writing them into the address would make a
 * bare link differ from its validated search, and TanStack redirects a server
 * render whose search changed, so `/tools/<slug>` would render nothing.
 */
export function presentSearch<T extends Record<string, number>>(
  schema: z.ZodType<T>,
  search: Record<string, unknown>,
): Partial<T> {
  return Object.fromEntries(
    Object.entries(schema.parse(search)).filter(([key]) => key in search),
  ) as Partial<T>;
}
