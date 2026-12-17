ALTER TABLE campus."MatchNotification"
  ADD COLUMN "leaseToken" uuid,
  ADD COLUMN "deliveryStartedAt" timestamptz(3),
  ADD COLUMN "deliveryPayload" jsonb;

CREATE INDEX "LostRequest_status_expiresAt_idx" ON campus."LostRequest" (status, "expiresAt");
CREATE INDEX "FoundItem_status_createdAt_idx" ON campus."FoundItem" (status, "createdAt");
CREATE INDEX "Handover_recipientId_reversedAt_idx" ON campus."Handover" ("recipientId", "reversedAt");
CREATE UNIQUE INDEX "AuditEvent_pending_urgent_once" ON campus."AuditEvent" ("subjectId")
  WHERE "subjectType" = 'FOUND_ITEM' AND action = 'found_item.pending_urgent';

-- A mutation and its matching intent commit together. Area replacement can
-- touch several rows for the same loss, so coalesce within the transaction.
CREATE FUNCTION campus.queue_match_refresh() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, campus, pg_temp
AS $$
DECLARE
  subject_id uuid;
  subject_kind text;
BEGIN
  IF TG_TABLE_NAME = 'FoundItem' THEN
    subject_kind := 'item';
    subject_id := NEW.id;
    IF NEW."categoryId" IS NULL OR NEW.status NOT IN ('IN_PLACE', 'PENDING_DESK', 'HELD_AT_DESK') THEN
      RETURN NEW;
    END IF;
  ELSE
    subject_kind := 'loss';
    IF TG_TABLE_NAME = 'LostRequestArea' THEN
      subject_id := NEW."lostRequestId";
    ELSE
      subject_id := NEW.id;
      IF NEW.status <> 'OPEN' THEN RETURN NEW; END IF;
    END IF;
  END IF;

  INSERT INTO campus."OutboxJob" ("eventKey", kind, payload)
  VALUES (
    'match.refresh:' || subject_kind || ':' || subject_id || ':' || pg_current_xact_id(),
    'REFRESH_MATCHES', jsonb_build_object('subject', subject_kind, 'id', subject_id)
  ) ON CONFLICT ("eventKey") DO NOTHING;
  RETURN NEW;
END;
$$;

CREATE TRIGGER match_found_item_insert AFTER INSERT ON campus."FoundItem"
FOR EACH ROW EXECUTE FUNCTION campus.queue_match_refresh();
CREATE TRIGGER match_found_item_update
AFTER UPDATE OF "categoryId", "foundLocationId", status, "visibleUntil", "foundAt", "mergedIntoId" ON campus."FoundItem"
FOR EACH ROW
WHEN (ROW(OLD."categoryId", OLD."foundLocationId", OLD.status, OLD."visibleUntil", OLD."foundAt", OLD."mergedIntoId")
  IS DISTINCT FROM ROW(NEW."categoryId", NEW."foundLocationId", NEW.status, NEW."visibleUntil", NEW."foundAt", NEW."mergedIntoId"))
EXECUTE FUNCTION campus.queue_match_refresh();

CREATE TRIGGER match_loss_insert AFTER INSERT ON campus."LostRequest"
FOR EACH ROW EXECUTE FUNCTION campus.queue_match_refresh();
CREATE TRIGGER match_loss_update
AFTER UPDATE OF "categoryId", status, "expiresAt", "approximateLoss", "requesterId", "contactEmail" ON campus."LostRequest"
FOR EACH ROW
WHEN (ROW(OLD."categoryId", OLD.status, OLD."expiresAt", OLD."approximateLoss", OLD."requesterId", OLD."contactEmail")
  IS DISTINCT FROM ROW(NEW."categoryId", NEW.status, NEW."expiresAt", NEW."approximateLoss", NEW."requesterId", NEW."contactEmail"))
EXECUTE FUNCTION campus.queue_match_refresh();
CREATE TRIGGER match_area_change AFTER INSERT OR UPDATE OF "schoolId", "locationId", "removedAt" ON campus."LostRequestArea"
FOR EACH ROW EXECUTE FUNCTION campus.queue_match_refresh();

-- Handover and missing-stock commands can write ordinary claim transitions.
-- The inbox event is committed with the transition, including future corrections.
CREATE FUNCTION campus.record_claim_outcome() RETURNS trigger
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
  WHERE id = NEW."reporterId" AND "emailVerifiedAt" IS NOT NULL AND status <> 'DISABLED'
  ON CONFLICT ("userId", type, "sourceKey") DO NOTHING;
  RETURN NEW;
END;
$$;

CREATE TRIGGER claim_outcome AFTER UPDATE OF status ON campus."Claim"
FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status AND NEW.status IN ('FULFILLED', 'CLOSED'))
EXECUTE FUNCTION campus.record_claim_outcome();

INSERT INTO campus."OutboxJob" ("eventKey", kind, payload)
SELECT 'match.refresh:initial:' || id, 'REFRESH_MATCHES', jsonb_build_object('subject', 'item', 'id', id)
FROM campus."FoundItem"
WHERE "categoryId" IS NOT NULL AND status IN ('IN_PLACE', 'PENDING_DESK', 'HELD_AT_DESK')
  AND "visibleUntil" > CURRENT_TIMESTAMP AND "mergedIntoId" IS NULL;
