/**
 * Posts JSON to one of the app's own endpoints so it outlives the page: as
 * a beacon when `beacon` is on (the default) and the browser takes it,
 * else as a keepalive fetch with the cookies. Failures are dropped.
 */
export function postJson(endpoint: string, body: unknown, beacon = true) {
  const json = JSON.stringify(body);
  if (
    beacon &&
    typeof navigator !== "undefined" &&
    navigator.sendBeacon?.(
      endpoint,
      new Blob([json], { type: "application/json" }),
    )
  )
    return;
  void fetch(endpoint, {
    method: "POST",
    body: json,
    keepalive: true,
    credentials: "include",
    headers: { "Content-Type": "application/json" },
  }).catch(() => {});
}
