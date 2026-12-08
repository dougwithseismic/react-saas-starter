/*
 * Limits on customers' uploads to support chat (PRD 140, part B2), per
 * server, in memory; the numbers are in supportFileLimits. By customer
 * (their account, their visitor cookie, or their address when they have
 * neither): files in ten minutes, and at once. By address, whatever cookies
 * it sends, so fresh cookies don't buy more: files in ten minutes, at once,
 * and bytes kept in a day.
 */
import { supportFileLimits } from "@repo/contracts";
import { fixedWindow } from "../../middleware/rate-limit.js";

const tenMinutes = 10 * 60_000;
const day = 86_400_000;

type Started =
  | {
      ok: true;
      /** The upload's over: `kept` is the bytes stored (0 when it failed). */
      finish: (kept: number) => void;
    }
  | { ok: false; retryAfter: number; message: string };

export function createUploadLimits({ now = Date.now } = {}) {
  const limits = supportFileLimits;
  const byCustomer = fixedWindow({
    limit: limits.perTenMinutes,
    windowMs: tenMinutes,
    now,
  });
  const byAddress = fixedWindow({
    limit: limits.fromAddress.perTenMinutes,
    windowMs: tenMinutes,
    now,
  });
  const uploading = new Map<string, number>();
  let dayStart = now();
  let kept = new Map<string, number>();

  const count = (key: string, by: number) => {
    const next = (uploading.get(key) ?? 0) + by;
    if (next > 0) uploading.set(key, next);
    else uploading.delete(key);
  };
  const refused = (retryAfter: number, message: string): Started => ({
    ok: false,
    retryAfter: Math.max(1, Math.ceil(retryAfter)),
    message,
  });

  return {
    /** An upload of up to `declared` bytes (0: not said) may start, or why not. */
    start(customer: string, address: string, declared: number): Started {
      const at = now();
      if (at - dayStart >= day) {
        dayStart = at;
        kept = new Map();
      }
      const mine = `customer:${customer}`;
      const theirs = `address:${address}`;
      if (
        (uploading.get(mine) ?? 0) >= limits.atOnce ||
        (uploading.get(theirs) ?? 0) >= limits.fromAddress.atOnce
      )
        return refused(5, "A file is still uploading. Try again once it's in.");
      const most =
        declared > 0 ? Math.min(declared, limits.bytes) : limits.bytes;
      if ((kept.get(address) ?? 0) + most > limits.fromAddress.bytesPerDay)
        return refused(
          (dayStart + day - at) / 1000,
          "That's a lot of files for one day. Write it in words, or try again tomorrow.",
        );
      const window = byCustomer.take(customer);
      const taken = window.ok ? byAddress.take(address) : window;
      if (!taken.ok)
        return refused(
          taken.retryAfter,
          "That's a lot of files at once. Wait a little and try again.",
        );
      count(mine, 1);
      count(theirs, 1);
      let over = false;
      return {
        ok: true,
        finish(bytes) {
          if (over) return;
          over = true;
          count(mine, -1);
          count(theirs, -1);
          if (bytes > 0) kept.set(address, (kept.get(address) ?? 0) + bytes);
        },
      };
    },
  };
}
