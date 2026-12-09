BEGIN;
SET LOCAL search_path = campus, pg_catalog;

-- Defaults also give existing schools and shared desks distinct printable codes.
CREATE SEQUENCE campus.school_code_sequence;
CREATE SEQUENCE campus.desk_code_sequence;
CREATE FUNCTION campus.next_school_code() RETURNS text
LANGUAGE sql VOLATILE SET search_path = pg_catalog
AS $$ SELECT 'S' || nextval('campus.school_code_sequence')::text $$;
CREATE FUNCTION campus.next_desk_code() RETURNS text
LANGUAGE sql VOLATILE SET search_path = pg_catalog
AS $$ SELECT 'D' || nextval('campus.desk_code_sequence')::text $$;

-- CreateEnum
CREATE TYPE "AccountTokenPurpose" AS ENUM ('VERIFY_EMAIL', 'RESET_PASSWORD', 'OPERATOR_INVITE');

-- CreateEnum
CREATE TYPE "HandInMethod" AS ENUM ('HAND_TO_ADMIN', 'LEFT_UNATTENDED');

-- CreateEnum
CREATE TYPE "SightingResult" AS ENUM ('STILL_THERE', 'GONE');

-- CreateEnum
CREATE TYPE "InboxType" AS ENUM ('MATCH', 'DROPOFF_CONFIRMED', 'DROPOFF_NOT_FOUND', 'REQUEST_EXPIRING', 'REQUEST_EXPIRED', 'CLAIM_FULFILLED', 'CLAIM_CLOSED', 'HANDOVER_CORRECTED');

-- CreateEnum
CREATE TYPE "JobStatus" AS ENUM ('QUEUED', 'COMPLETED', 'FAILED');

-- CreateEnum
CREATE TYPE "UploadPurpose" AS ENUM ('FOUND', 'LOST');

-- AlterEnum
ALTER TYPE "EmailStatus" ADD VALUE 'SUPPRESSED';

-- AlterTable
ALTER TABLE "School" ADD COLUMN "code" TEXT NOT NULL DEFAULT campus.next_school_code();

-- AlterTable
ALTER TABLE "Desk" ADD COLUMN "code" TEXT NOT NULL DEFAULT campus.next_desk_code();

-- AlterTable
ALTER TABLE "Category" ADD COLUMN "icon" TEXT;

-- AlterTable
ALTER TABLE "LostRequestArea" ADD COLUMN "note" TEXT;

-- AlterTable
ALTER TABLE "FoundItem" ADD COLUMN "handInMethod" "HandInMethod",
ADD COLUMN "locationNote" TEXT,
ADD COLUMN "mergedIntoId" UUID,
ADD COLUMN "photoRevision" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN "physicalTag" TEXT,
ADD COLUMN "predictedAt" TIMESTAMPTZ(3),
ADD COLUMN "predictedCategoryId" UUID,
ADD COLUMN "predictionConfidence" DOUBLE PRECISION,
ADD COLUMN "predictionModel" TEXT,
ADD COLUMN "safeDisplayText" VARCHAR(500),
ADD COLUMN "shelf" TEXT;

-- AlterTable
ALTER TABLE "Handover" ADD COLUMN "decisionSnapshot" JSONB,
ADD COLUMN "note" TEXT,
ADD COLUMN "replacesHandoverId" UUID;

-- AlterTable
ALTER TABLE "AuditEvent" ADD COLUMN "actorRole" "UserRole",
ADD COLUMN "deskId" UUID;

-- CreateTable
CREATE TABLE "AccountToken" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "userId" UUID NOT NULL,
    "purpose" "AccountTokenPurpose" NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "usedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AccountToken_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SessionFamily" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastActivityAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "absoluteExpiresAt" TIMESTAMPTZ(3),
    "lockedAt" TIMESTAMPTZ(3),

    CONSTRAINT "SessionFamily_pkey" PRIMARY KEY ("id","userId")
);

-- CreateTable
CREATE TABLE "RateLimitBucket" (
    "key" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "blockedUntil" TIMESTAMPTZ(3),

    CONSTRAINT "RateLimitBucket_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "DeskServiceLocation" (
    "deskId" UUID NOT NULL,
    "locationId" UUID NOT NULL,
    "removedAt" TIMESTAMPTZ(3),

    CONSTRAINT "DeskServiceLocation_pkey" PRIMARY KEY ("deskId","locationId")
);

-- CreateTable
CREATE TABLE "DeskTagCounter" (
    "deskId" UUID NOT NULL,
    "month" DATE NOT NULL,
    "lastNumber" INTEGER NOT NULL,

    CONSTRAINT "DeskTagCounter_pkey" PRIMARY KEY ("deskId","month")
);

-- CreateTable
CREATE TABLE "Sighting" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "foundItemId" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "result" "SightingResult" NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Sighting_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DismissedMatch" (
    "lostRequestId" UUID NOT NULL,
    "foundItemId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DismissedMatch_pkey" PRIMARY KEY ("lostRequestId","foundItemId")
);

-- CreateTable
CREATE TABLE "InternalNote" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "authorId" UUID NOT NULL,
    "foundItemId" UUID,
    "lostRequestId" UUID,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InternalNote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserFlag" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "userId" UUID NOT NULL,
    "deskId" UUID NOT NULL,
    "authorId" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMPTZ(3),
    "resolvedById" UUID,
    "resolution" TEXT,

    CONSTRAINT "UserFlag_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InboxEntry" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "userId" UUID NOT NULL,
    "type" "InboxType" NOT NULL,
    "sourceKey" TEXT NOT NULL,
    "target" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "readAt" TIMESTAMPTZ(3),

    CONSTRAINT "InboxEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OutboxJob" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "eventKey" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "status" "JobStatus" NOT NULL DEFAULT 'QUEUED',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "leaseUntil" TIMESTAMPTZ(3),
    "leaseToken" UUID,
    "completedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OutboxJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CommandResult" (
    "actorId" UUID NOT NULL,
    "route" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "requestHash" TEXT NOT NULL,
    "statusCode" INTEGER NOT NULL,
    "response" JSONB,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CommandResult_pkey" PRIMARY KEY ("actorId","route","key")
);

-- CreateTable
CREATE TABLE "StagedUpload" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "uploaderId" UUID NOT NULL,
    "purpose" "UploadPurpose" NOT NULL,
    "storagePath" TEXT NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "consumedAt" TIMESTAMPTZ(3),
    "photoId" UUID,

    CONSTRAINT "StagedUpload_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CampusSettings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "version" INTEGER NOT NULL DEFAULT 1,
    "visibilityDays" INTEGER NOT NULL DEFAULT 30,
    "requestDays" INTEGER NOT NULL DEFAULT 60,
    "reminderDays" INTEGER NOT NULL DEFAULT 5,
    "pendingWarningHours" INTEGER NOT NULL DEFAULT 24,
    "pendingUrgentHours" INTEGER NOT NULL DEFAULT 48,
    "maxOpenLosses" INTEGER NOT NULL DEFAULT 10,
    "maxDailyFinds" INTEGER NOT NULL DEFAULT 20,
    "maxActiveClaims" INTEGER NOT NULL DEFAULT 5,
    "confidenceThreshold" DOUBLE PRECISION NOT NULL DEFAULT 0.55,

    CONSTRAINT "CampusSettings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AccountToken_tokenHash_key" ON "AccountToken"("tokenHash");

-- CreateIndex
CREATE INDEX "AccountToken_userId_purpose_idx" ON "AccountToken"("userId", "purpose");

-- CreateIndex
CREATE INDEX "AccountToken_expiresAt_idx" ON "AccountToken"("expiresAt");

-- CreateIndex
CREATE INDEX "SessionFamily_userId_idx" ON "SessionFamily"("userId");

-- CreateIndex
CREATE INDEX "RateLimitBucket_expiresAt_idx" ON "RateLimitBucket"("expiresAt");

-- CreateIndex
CREATE INDEX "DeskServiceLocation_locationId_removedAt_idx" ON "DeskServiceLocation"("locationId", "removedAt");

-- CreateIndex
CREATE INDEX "Sighting_foundItemId_actorId_createdAt_idx" ON "Sighting"("foundItemId", "actorId", "createdAt");

-- CreateIndex
CREATE INDEX "Sighting_foundItemId_createdAt_idx" ON "Sighting"("foundItemId", "createdAt");

-- CreateIndex
CREATE INDEX "InternalNote_foundItemId_createdAt_idx" ON "InternalNote"("foundItemId", "createdAt");

-- CreateIndex
CREATE INDEX "InternalNote_lostRequestId_createdAt_idx" ON "InternalNote"("lostRequestId", "createdAt");

-- CreateIndex
CREATE INDEX "UserFlag_userId_resolvedAt_idx" ON "UserFlag"("userId", "resolvedAt");

-- CreateIndex
CREATE INDEX "UserFlag_deskId_createdAt_idx" ON "UserFlag"("deskId", "createdAt");

-- CreateIndex
CREATE INDEX "InboxEntry_userId_createdAt_idx" ON "InboxEntry"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "InboxEntry_userId_readAt_idx" ON "InboxEntry"("userId", "readAt");

-- CreateIndex
CREATE UNIQUE INDEX "InboxEntry_userId_type_sourceKey_key" ON "InboxEntry"("userId", "type", "sourceKey");

-- CreateIndex
CREATE UNIQUE INDEX "OutboxJob_eventKey_key" ON "OutboxJob"("eventKey");

-- CreateIndex
CREATE INDEX "OutboxJob_status_nextAttemptAt_idx" ON "OutboxJob"("status", "nextAttemptAt");

-- CreateIndex
CREATE UNIQUE INDEX "StagedUpload_storagePath_key" ON "StagedUpload"("storagePath");

-- CreateIndex
CREATE UNIQUE INDEX "StagedUpload_photoId_key" ON "StagedUpload"("photoId");

-- CreateIndex
CREATE INDEX "StagedUpload_consumedAt_expiresAt_idx" ON "StagedUpload"("consumedAt", "expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "School_code_key" ON "School"("code");

-- CreateIndex
CREATE UNIQUE INDEX "Desk_code_key" ON "Desk"("code");

-- CreateIndex
CREATE UNIQUE INDEX "FoundItem_physicalTag_key" ON "FoundItem"("physicalTag");

-- CreateIndex
CREATE UNIQUE INDEX "Handover_id_foundItemId_key" ON "Handover"("id", "foundItemId");

-- CreateIndex
CREATE UNIQUE INDEX "Handover_replacesHandoverId_key" ON "Handover"("replacesHandoverId");

-- CreateIndex
CREATE INDEX "AuditEvent_deskId_createdAt_idx" ON "AuditEvent"("deskId", "createdAt");

-- Each existing rotation family keeps its original start time. A refresh or
-- background poll is not evidence of human activity.
INSERT INTO "SessionFamily" ("id", "userId", "createdAt", "lastActivityAt", "absoluteExpiresAt")
SELECT t."familyId", t."userId", min(t."createdAt"), min(t."createdAt"),
       CASE WHEN u.role IN ('DESK_OPERATOR', 'SUPER_ADMIN')
            THEN min(t."createdAt") + interval '8 hours' END
FROM "RefreshToken" t JOIN "User" u ON u.id = t."userId"
GROUP BY t."familyId", t."userId", u.role;

-- AddForeignKey
ALTER TABLE "RefreshToken" ADD CONSTRAINT "RefreshToken_familyId_userId_fkey" FOREIGN KEY ("familyId", "userId") REFERENCES "SessionFamily"("id", "userId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FoundItem" ADD CONSTRAINT "FoundItem_predictedCategoryId_fkey" FOREIGN KEY ("predictedCategoryId") REFERENCES "Category"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FoundItem" ADD CONSTRAINT "FoundItem_mergedIntoId_fkey" FOREIGN KEY ("mergedIntoId") REFERENCES "FoundItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Handover" ADD CONSTRAINT "Handover_replacesHandoverId_foundItemId_fkey" FOREIGN KEY ("replacesHandoverId", "foundItemId") REFERENCES "Handover"("id", "foundItemId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditEvent" ADD CONSTRAINT "AuditEvent_deskId_fkey" FOREIGN KEY ("deskId") REFERENCES "Desk"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccountToken" ADD CONSTRAINT "AccountToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SessionFamily" ADD CONSTRAINT "SessionFamily_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeskServiceLocation" ADD CONSTRAINT "DeskServiceLocation_deskId_fkey" FOREIGN KEY ("deskId") REFERENCES "Desk"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeskServiceLocation" ADD CONSTRAINT "DeskServiceLocation_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "Location"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeskTagCounter" ADD CONSTRAINT "DeskTagCounter_deskId_fkey" FOREIGN KEY ("deskId") REFERENCES "Desk"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Sighting" ADD CONSTRAINT "Sighting_foundItemId_fkey" FOREIGN KEY ("foundItemId") REFERENCES "FoundItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Sighting" ADD CONSTRAINT "Sighting_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DismissedMatch" ADD CONSTRAINT "DismissedMatch_lostRequestId_fkey" FOREIGN KEY ("lostRequestId") REFERENCES "LostRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DismissedMatch" ADD CONSTRAINT "DismissedMatch_foundItemId_fkey" FOREIGN KEY ("foundItemId") REFERENCES "FoundItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InternalNote" ADD CONSTRAINT "InternalNote_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InternalNote" ADD CONSTRAINT "InternalNote_foundItemId_fkey" FOREIGN KEY ("foundItemId") REFERENCES "FoundItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InternalNote" ADD CONSTRAINT "InternalNote_lostRequestId_fkey" FOREIGN KEY ("lostRequestId") REFERENCES "LostRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserFlag" ADD CONSTRAINT "UserFlag_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserFlag" ADD CONSTRAINT "UserFlag_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserFlag" ADD CONSTRAINT "UserFlag_resolvedById_fkey" FOREIGN KEY ("resolvedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserFlag" ADD CONSTRAINT "UserFlag_deskId_fkey" FOREIGN KEY ("deskId") REFERENCES "Desk"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InboxEntry" ADD CONSTRAINT "InboxEntry_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommandResult" ADD CONSTRAINT "CommandResult_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StagedUpload" ADD CONSTRAINT "StagedUpload_uploaderId_fkey" FOREIGN KEY ("uploaderId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StagedUpload" ADD CONSTRAINT "StagedUpload_photoId_fkey" FOREIGN KEY ("photoId") REFERENCES "ReportPhoto"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Core clients may still create a refresh token with its default family UUID.
-- Rotation reuses the family and cannot reset its idle or absolute deadline.
CREATE FUNCTION campus.ensure_session_family() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, campus, pg_temp AS $$
BEGIN
  INSERT INTO "SessionFamily" ("id", "userId", "createdAt", "lastActivityAt", "absoluteExpiresAt")
  SELECT NEW."familyId", u.id, NEW."createdAt", NEW."createdAt",
         CASE WHEN u.role IN ('DESK_OPERATOR', 'SUPER_ADMIN')
              THEN NEW."createdAt" + interval '8 hours' END
  FROM "User" u WHERE u.id = NEW."userId"
  ON CONFLICT ("id", "userId") DO NOTHING;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "RefreshToken_ensure_family" BEFORE INSERT ON "RefreshToken"
  FOR EACH ROW EXECUTE FUNCTION campus.ensure_session_family();

ALTER TABLE "AccountToken" ADD CHECK (
  btrim("tokenHash") <> '' AND "expiresAt" > "createdAt"
  AND ("usedAt" IS NULL OR ("usedAt" >= "createdAt" AND "usedAt" < "expiresAt"))
);
ALTER TABLE "RateLimitBucket" ADD CHECK (
  btrim("key") <> '' AND attempts >= 0 AND ("blockedUntil" IS NULL OR "blockedUntil" <= "expiresAt")
);
ALTER TABLE "SessionFamily" ADD CHECK (
  "lastActivityAt" >= "createdAt" AND "absoluteExpiresAt" > "createdAt"
);
ALTER TABLE "School" ADD CHECK (code ~ '^[A-Z0-9]+$');
ALTER TABLE "Desk" ADD CHECK (code ~ '^[A-Z0-9]+$');

-- A desk always serves its current pickup location (Desk.locationId). Store
-- additional coverage only when configured; never infer it from school membership.
ALTER TABLE "DeskTagCounter" ADD CHECK (
  extract(day FROM month) = 1 AND "lastNumber" > 0
);
ALTER TABLE "FoundItem"
  ADD CHECK ("photoRevision" > 0),
  ADD CHECK ("handInMethod" IS NULL OR "deskId" IS NOT NULL),
  ADD CHECK ("mergedIntoId" IS NULL OR ("mergedIntoId" <> id AND status = 'WITHDRAWN')),
  ADD CHECK (num_nonnulls("predictedCategoryId", "predictionConfidence", "predictionModel", "predictedAt") IN (0, 4)
    AND "predictionConfidence" BETWEEN 0 AND 1 AND btrim("predictionModel") <> '');
ALTER TABLE "Handover" ADD CHECK ("replacesHandoverId" <> id);
ALTER TABLE "InternalNote" ADD CHECK (
  num_nonnulls("foundItemId", "lostRequestId") = 1 AND btrim(body) <> ''
);
ALTER TABLE "UserFlag" ADD CHECK (
  btrim(reason) <> '' AND num_nonnulls("resolvedAt", "resolvedById", resolution) IN (0, 3)
  AND btrim(resolution) <> '' AND "resolvedAt" >= "createdAt"
);
ALTER TABLE "InboxEntry" ADD CHECK (btrim("sourceKey") <> '' AND "readAt" >= "createdAt");
ALTER TABLE "OutboxJob" ADD CHECK (
  btrim("eventKey") <> '' AND btrim(kind) <> '' AND attempts >= 0
  AND ("leaseToken" IS NULL) = ("leaseUntil" IS NULL)
  AND (status = 'QUEUED' OR "leaseToken" IS NULL)
  AND (status = 'COMPLETED') = ("completedAt" IS NOT NULL)
);
ALTER TABLE "CommandResult" ADD CHECK (
  btrim(route) <> '' AND btrim(key) <> '' AND btrim("requestHash") <> ''
  AND "statusCode" BETWEEN 100 AND 599
);
ALTER TABLE "StagedUpload" ADD CHECK (
  btrim("storagePath") <> '' AND "expiresAt" > "createdAt"
  AND ("consumedAt" IS NULL) = ("photoId" IS NULL)
  AND ("consumedAt" IS NULL OR ("consumedAt" >= "createdAt" AND "consumedAt" < "expiresAt"))
);
ALTER TABLE "CampusSettings" ADD CHECK (
  id = 1 AND version > 0 AND "visibilityDays" > 0
  AND "requestDays" > "reminderDays" AND "reminderDays" > 0
  AND "pendingUrgentHours" > "pendingWarningHours" AND "pendingWarningHours" > 0
  AND least("maxOpenLosses", "maxDailyFinds", "maxActiveClaims") > 0
  AND "confidenceThreshold" BETWEEN 0 AND 1
);
INSERT INTO "CampusSettings" DEFAULT VALUES;

-- Serialize numbering by desk and campus calendar month, including simultaneous
-- receipts. Print the same tag after a recovery, correction or re-verification.
CREATE FUNCTION campus.assign_physical_tag() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, campus, pg_temp AS $$
DECLARE
  tag_month date;
  tag_number integer;
  desk_code text;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW."physicalTag" IS DISTINCT FROM OLD."physicalTag" THEN
      RAISE EXCEPTION 'Physical tags are database-assigned and immutable' USING ERRCODE = '23514';
    END IF;
  ELSIF NEW."physicalTag" IS NOT NULL THEN
    RAISE EXCEPTION 'Physical tags are database-assigned' USING ERRCODE = '23514';
  END IF;

  IF NEW."physicalTag" IS NULL AND NEW.status IN ('HELD_AT_DESK', 'COLLECTED') THEN
    tag_month := date_trunc('month', NEW."verifiedAt" AT TIME ZONE 'Asia/Karachi')::date;
    SELECT code INTO STRICT desk_code FROM "Desk" WHERE id = NEW."deskId";
    INSERT INTO "DeskTagCounter" ("deskId", month, "lastNumber")
    VALUES (NEW."deskId", tag_month, 1)
    ON CONFLICT ("deskId", month) DO UPDATE SET "lastNumber" = "DeskTagCounter"."lastNumber" + 1
    RETURNING "lastNumber" INTO tag_number;
    NEW."physicalTag" := desk_code || '-' || to_char(tag_month, 'YYMM') || '-' ||
                         lpad(tag_number::text, greatest(4, length(tag_number::text)), '0');
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "FoundItem_assign_tag" BEFORE INSERT OR UPDATE OF "status", "physicalTag" ON "FoundItem"
  FOR EACH ROW EXECUTE FUNCTION campus.assign_physical_tag();

-- Legacy reports did not record hand-in method, prediction or decision snapshot.
-- Keep those facts unknown. Allocate inventory labels only where custody is known.
WITH tagged AS (
  UPDATE "FoundItem" SET "physicalTag" = NULL WHERE status IN ('HELD_AT_DESK', 'COLLECTED')
  RETURNING id, "deskId", "physicalTag"
)
INSERT INTO "AuditEvent" (action, "subjectType", "subjectId", "deskId", details)
SELECT 'inventory_tag_assigned', 'FoundItem', id, "deskId", jsonb_build_object('physicalTag', "physicalTag")
FROM tagged;

-- Durable domain histories follow the core migration's soft-removal policy.
-- Expiring tokens, temporary uploads and worker jobs have independent retention.
DO $$
DECLARE
  table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'DeskServiceLocation', 'DeskTagCounter', 'Sighting', 'DismissedMatch', 'InternalNote',
    'UserFlag', 'InboxEntry', 'CampusSettings'
  ] LOOP
    EXECUTE format('CREATE TRIGGER protect_history BEFORE DELETE OR TRUNCATE ON campus.%I
      FOR EACH STATEMENT EXECUTE FUNCTION campus.protect_history()', table_name);
  END LOOP;
END;
$$;

COMMIT;
