/** A Mac, an iPhone or an iPad: ⌘ rather than Ctrl. */
export function isMac() {
  if (typeof navigator === "undefined") return true;
  const platform =
    (navigator as { userAgentData?: { platform?: string } }).userAgentData
      ?.platform ?? navigator.platform;
  return /mac|iphone|ipad|ipod/i.test(platform || navigator.userAgent);
}
