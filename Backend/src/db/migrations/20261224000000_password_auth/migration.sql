CREATE OR REPLACE FUNCTION campus.record_claim_outcome() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, campus, pg_temp
AS $$
BEGIN
  INSERT INTO campus."InboxEntry" ("userId", type, "sourceKey", target)
  SELECT NEW."reporterId",
    CASE NEW.status WHEN 'FULFILLED' THEN 'CLAIM_FULFILLED'::campus."InboxType"
      ELSE 'CLAIM_CLOSED'::campus."InboxType" END,
    'claim.outcome:' || NEW.id || ':' || pg_current_xact_id(),
    jsonb_build_object('claimId', NEW.id, 'foundItemId', NEW."foundItemId")
  FROM campus."User"
  WHERE id = NEW."reporterId" AND status <> 'DISABLED'
  ON CONFLICT ("userId", type, "sourceKey") DO NOTHING;
  RETURN NEW;
END;
$$;

UPDATE campus."OutboxJob" SET status = 'FAILED', payload = '{"reason":"password_auth"}',
  "leaseUntil" = NULL, "leaseToken" = NULL
WHERE kind IN ('EMAIL_VERIFY', 'EMAIL_OPERATOR_INVITE', 'EMAIL_PASSWORD_RESET') AND status = 'QUEUED';
UPDATE campus."AccountToken" SET "usedAt" = CURRENT_TIMESTAMP WHERE "usedAt" IS NULL AND "expiresAt" > CURRENT_TIMESTAMP AND "createdAt" <= CURRENT_TIMESTAMP;
