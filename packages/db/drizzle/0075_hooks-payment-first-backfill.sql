-- Hooks (PRD 105): payment.first happens once per organisation, for hooks
-- as for webhooks. Copy every organisation webhooks already marked as paid
-- into the app's events, so their next invoice doesn't run payment.first
-- hooks. A marker is a keyed event with no runs; no hook ever runs it.
INSERT INTO "app_events" ("id", "name", "key", "payload", "test", "occurred_at")
SELECT
  'aev_' || md5("key"),
  'payment.first',
  "key",
  jsonb_build_object(
    'organization', "payload" -> 'data' -> 'organization',
    'backfilled', true
  ),
  false,
  "created_at"
FROM "webhook_events"
WHERE "key" LIKE 'payment.first:%'
ON CONFLICT ("key") DO NOTHING;
