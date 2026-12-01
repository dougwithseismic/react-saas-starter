/**
 * A client address no recent request in this test run has used.
 *
 * Auth's rate limits are kept in the test database, keyed by address, and
 * outlive each test file. Files that picked random addresses from a small
 * range sometimes reused one within the limit's window, and a sign-up got a
 * 429. Each test file runs in its own process, so the process id picks one
 * of 128 blocks of 1,024 addresses in 198.18.0.0/15 (set aside for testing,
 * and never read as a private proxy hop) and a counter walks it.
 */
const block = process.pid % 128;
let next = 0;

export function testIp(): string {
  const n = block * 1024 + (next++ % 1024);
  return `198.${18 + (n >> 16)}.${(n >> 8) & 255}.${n & 255}`;
}
