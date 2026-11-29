-- Outbound webhooks (PRD 67): mark organisations that had already paid
-- before webhooks shipped, so their next renewal doesn't send payment.first.
-- A marker is a keyed event with no deliveries; it's never sent. Paid means
-- a subscription past trial or incomplete (an organisation on a 100%-off
-- coupon counts), or a referred payment with money in it.
INSERT INTO "webhook_events" ("id", "type", "key", "payload", "created_at")
SELECT
  'evt_' || md5('payment.first:' || paid.organization_id),
  'payment.first',
  'payment.first:' || paid.organization_id,
  jsonb_build_object(
    'id', 'evt_' || md5('payment.first:' || paid.organization_id),
    'type', 'payment.first',
    'created', floor(extract(epoch FROM now()))::bigint,
    'data', jsonb_build_object(
      'organization', jsonb_build_object('id', paid.organization_id),
      'backfilled', true
    )
  ),
  now()
FROM (
  SELECT "organization_id" FROM "subscriptions"
  WHERE "status" NOT IN ('trialing', 'incomplete', 'incomplete_expired')
  UNION
  SELECT "organization_id" FROM "affiliate_referred_payments"
  WHERE "amount_paid" > 0 AND "organization_id" IS NOT NULL
) AS paid
ON CONFLICT ("key") DO NOTHING;
