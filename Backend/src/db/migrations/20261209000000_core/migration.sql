BEGIN;
CREATE SCHEMA IF NOT EXISTS campus;
SET LOCAL search_path = campus, pg_catalog;
-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('REPORTER', 'DESK_OPERATOR', 'SUPER_ADMIN');

-- CreateEnum
CREATE TYPE "UserStatus" AS ENUM ('ACTIVE', 'RESTRICTED', 'DISABLED');

-- CreateEnum
CREATE TYPE "ParticipantType" AS ENUM ('STUDENT', 'FACULTY_OR_STAFF', 'VISITOR');

-- CreateEnum
CREATE TYPE "LostRequestStatus" AS ENUM ('OPEN', 'CLOSED_FOUND', 'CLOSED_COLLECTED', 'CLOSED_NOT_NEEDED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "FoundItemStatus" AS ENUM ('IN_PLACE', 'GONE', 'PENDING_DESK', 'HELD_AT_DESK', 'NOT_FOUND_AT_DESK', 'COLLECTED', 'WITHDRAWN');

-- CreateEnum
CREATE TYPE "ClassificationStatus" AS ENUM ('PENDING', 'CLASSIFIED', 'UNCERTAIN', 'CORRECTED');

-- CreateEnum
CREATE TYPE "ClaimStatus" AS ENUM ('ACTIVE', 'WITHDRAWN', 'FULFILLED', 'CLOSED');

-- CreateEnum
CREATE TYPE "EmailStatus" AS ENUM ('QUEUED', 'SENT', 'FAILED');

-- CreateTable
CREATE TABLE "User" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "emailVerifiedAt" TIMESTAMPTZ(3),
    "authVersion" INTEGER NOT NULL DEFAULT 0,
    "role" "UserRole" NOT NULL DEFAULT 'REPORTER',
    "status" "UserStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RefreshToken" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "userId" UUID NOT NULL,
    "familyId" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "rotatedAt" TIMESTAMPTZ(3),
    "revokedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RefreshToken_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "School" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "name" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "School_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Location" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "name" TEXT NOT NULL,
    "schoolId" UUID,
    "isActive" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "Location_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Desk" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "name" TEXT NOT NULL,
    "locationId" UUID NOT NULL,
    "schoolId" UUID,
    "isActive" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "Desk_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DeskAssignment" (
    "deskId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "removedAt" TIMESTAMPTZ(3),

    CONSTRAINT "DeskAssignment_pkey" PRIMARY KEY ("deskId","userId")
);

-- CreateTable
CREATE TABLE "Category" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "name" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "Category_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LostRequest" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "referenceNumber" SERIAL NOT NULL,
    "requesterId" UUID,
    "filedById" UUID NOT NULL,
    "filedAtDeskId" UUID,
    "participantType" "ParticipantType",
    "contactName" TEXT,
    "contactEmail" TEXT,
    "contactPhone" TEXT,
    "categoryId" UUID NOT NULL,
    "description" VARCHAR(500),
    "proofDetail" VARCHAR(300),
    "approximateLoss" TIMESTAMPTZ(3),
    "status" "LostRequestStatus" NOT NULL DEFAULT 'OPEN',
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "LostRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LostRequestArea" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "lostRequestId" UUID NOT NULL,
    "schoolId" UUID,
    "locationId" UUID,
    "removedAt" TIMESTAMPTZ(3),

    CONSTRAINT "LostRequestArea_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FoundItem" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "referenceNumber" SERIAL NOT NULL,
    "finderId" UUID,
    "filedById" UUID NOT NULL,
    "filedAtDeskId" UUID,
    "participantType" "ParticipantType",
    "contactName" TEXT,
    "contactEmail" TEXT,
    "contactPhone" TEXT,
    "categoryId" UUID,
    "classificationStatus" "ClassificationStatus" NOT NULL DEFAULT 'PENDING',
    "foundLocationId" UUID NOT NULL,
    "deskId" UUID,
    "description" VARCHAR(500),
    "status" "FoundItemStatus" NOT NULL,
    "foundAt" TIMESTAMPTZ(3) NOT NULL,
    "verifiedAt" TIMESTAMPTZ(3),
    "visibleUntil" TIMESTAMPTZ(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "FoundItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReportPhoto" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "foundItemId" UUID,
    "lostRequestId" UUID,
    "storagePath" TEXT NOT NULL,
    "slot" INTEGER NOT NULL,
    "removedAt" TIMESTAMPTZ(3),

    CONSTRAINT "ReportPhoto_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Claim" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "foundItemId" UUID NOT NULL,
    "reporterId" UUID NOT NULL,
    "proof" VARCHAR(300) NOT NULL,
    "status" "ClaimStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Claim_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Handover" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "foundItemId" UUID NOT NULL,
    "claimId" UUID,
    "operatorId" UUID NOT NULL,
    "recipientId" UUID,
    "participantType" "ParticipantType",
    "recipientName" TEXT NOT NULL,
    "recipientIdType" TEXT,
    "recipientIdNumber" TEXT,
    "handedOverAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reversedAt" TIMESTAMPTZ(3),

    CONSTRAINT "Handover_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MatchNotification" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "foundItemId" UUID NOT NULL,
    "recipientEmail" TEXT NOT NULL,
    "emailStatus" "EmailStatus" NOT NULL DEFAULT 'QUEUED',
    "sendAttempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "leaseUntil" TIMESTAMPTZ(3),
    "sentAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MatchNotification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditEvent" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "actorId" UUID,
    "action" TEXT NOT NULL,
    "subjectType" TEXT NOT NULL,
    "subjectId" UUID NOT NULL,
    "details" JSONB,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "_MatchedLostRequests" (
    "A" UUID NOT NULL,
    "B" UUID NOT NULL,

    CONSTRAINT "_MatchedLostRequests_AB_pkey" PRIMARY KEY ("A","B")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "RefreshToken_tokenHash_key" ON "RefreshToken"("tokenHash");

-- CreateIndex
CREATE INDEX "RefreshToken_userId_idx" ON "RefreshToken"("userId");

-- CreateIndex
CREATE INDEX "RefreshToken_familyId_idx" ON "RefreshToken"("familyId");

-- CreateIndex
CREATE UNIQUE INDEX "School_name_key" ON "School"("name");

-- CreateIndex
CREATE INDEX "Location_schoolId_idx" ON "Location"("schoolId");

-- CreateIndex
CREATE UNIQUE INDEX "Desk_locationId_name_key" ON "Desk"("locationId", "name");

-- CreateIndex
CREATE INDEX "DeskAssignment_userId_idx" ON "DeskAssignment"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "Category_name_key" ON "Category"("name");

-- CreateIndex
CREATE UNIQUE INDEX "LostRequest_referenceNumber_key" ON "LostRequest"("referenceNumber");

-- CreateIndex
CREATE INDEX "LostRequest_requesterId_status_idx" ON "LostRequest"("requesterId", "status");

-- CreateIndex
CREATE INDEX "LostRequest_filedAtDeskId_status_idx" ON "LostRequest"("filedAtDeskId", "status");

-- CreateIndex
CREATE INDEX "LostRequest_categoryId_status_expiresAt_idx" ON "LostRequest"("categoryId", "status", "expiresAt");

-- CreateIndex
CREATE INDEX "LostRequestArea_lostRequestId_idx" ON "LostRequestArea"("lostRequestId");

-- CreateIndex
CREATE INDEX "LostRequestArea_schoolId_idx" ON "LostRequestArea"("schoolId");

-- CreateIndex
CREATE INDEX "LostRequestArea_locationId_idx" ON "LostRequestArea"("locationId");

-- CreateIndex
CREATE UNIQUE INDEX "FoundItem_referenceNumber_key" ON "FoundItem"("referenceNumber");

-- CreateIndex
CREATE INDEX "FoundItem_deskId_status_createdAt_idx" ON "FoundItem"("deskId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "FoundItem_categoryId_foundLocationId_status_visibleUntil_idx" ON "FoundItem"("categoryId", "foundLocationId", "status", "visibleUntil");

-- CreateIndex
CREATE INDEX "FoundItem_finderId_createdAt_idx" ON "FoundItem"("finderId", "createdAt");

-- CreateIndex
CREATE INDEX "ReportPhoto_foundItemId_idx" ON "ReportPhoto"("foundItemId");

-- CreateIndex
CREATE INDEX "ReportPhoto_lostRequestId_idx" ON "ReportPhoto"("lostRequestId");

-- CreateIndex
CREATE INDEX "Claim_foundItemId_status_idx" ON "Claim"("foundItemId", "status");

-- CreateIndex
CREATE INDEX "Claim_reporterId_status_idx" ON "Claim"("reporterId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "Claim_id_foundItemId_key" ON "Claim"("id", "foundItemId");

-- CreateIndex
CREATE INDEX "Handover_foundItemId_handedOverAt_idx" ON "Handover"("foundItemId", "handedOverAt");

-- CreateIndex
CREATE INDEX "MatchNotification_emailStatus_nextAttemptAt_idx" ON "MatchNotification"("emailStatus", "nextAttemptAt");

-- CreateIndex
CREATE UNIQUE INDEX "MatchNotification_foundItemId_recipientEmail_key" ON "MatchNotification"("foundItemId", "recipientEmail");

-- CreateIndex
CREATE INDEX "AuditEvent_subjectType_subjectId_createdAt_idx" ON "AuditEvent"("subjectType", "subjectId", "createdAt");

-- CreateIndex
CREATE INDEX "_MatchedLostRequests_B_index" ON "_MatchedLostRequests"("B");

-- AddForeignKey
ALTER TABLE "RefreshToken" ADD CONSTRAINT "RefreshToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Location" ADD CONSTRAINT "Location_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Desk" ADD CONSTRAINT "Desk_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "Location"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Desk" ADD CONSTRAINT "Desk_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeskAssignment" ADD CONSTRAINT "DeskAssignment_deskId_fkey" FOREIGN KEY ("deskId") REFERENCES "Desk"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeskAssignment" ADD CONSTRAINT "DeskAssignment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LostRequest" ADD CONSTRAINT "LostRequest_requesterId_fkey" FOREIGN KEY ("requesterId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LostRequest" ADD CONSTRAINT "LostRequest_filedById_fkey" FOREIGN KEY ("filedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LostRequest" ADD CONSTRAINT "LostRequest_filedAtDeskId_fkey" FOREIGN KEY ("filedAtDeskId") REFERENCES "Desk"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LostRequest" ADD CONSTRAINT "LostRequest_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LostRequestArea" ADD CONSTRAINT "LostRequestArea_lostRequestId_fkey" FOREIGN KEY ("lostRequestId") REFERENCES "LostRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LostRequestArea" ADD CONSTRAINT "LostRequestArea_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LostRequestArea" ADD CONSTRAINT "LostRequestArea_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "Location"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FoundItem" ADD CONSTRAINT "FoundItem_finderId_fkey" FOREIGN KEY ("finderId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FoundItem" ADD CONSTRAINT "FoundItem_filedById_fkey" FOREIGN KEY ("filedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FoundItem" ADD CONSTRAINT "FoundItem_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FoundItem" ADD CONSTRAINT "FoundItem_foundLocationId_fkey" FOREIGN KEY ("foundLocationId") REFERENCES "Location"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FoundItem" ADD CONSTRAINT "FoundItem_filedAtDeskId_fkey" FOREIGN KEY ("filedAtDeskId") REFERENCES "Desk"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FoundItem" ADD CONSTRAINT "FoundItem_deskId_fkey" FOREIGN KEY ("deskId") REFERENCES "Desk"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReportPhoto" ADD CONSTRAINT "ReportPhoto_foundItemId_fkey" FOREIGN KEY ("foundItemId") REFERENCES "FoundItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReportPhoto" ADD CONSTRAINT "ReportPhoto_lostRequestId_fkey" FOREIGN KEY ("lostRequestId") REFERENCES "LostRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Claim" ADD CONSTRAINT "Claim_foundItemId_fkey" FOREIGN KEY ("foundItemId") REFERENCES "FoundItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Claim" ADD CONSTRAINT "Claim_reporterId_fkey" FOREIGN KEY ("reporterId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Handover" ADD CONSTRAINT "Handover_foundItemId_fkey" FOREIGN KEY ("foundItemId") REFERENCES "FoundItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Handover" ADD CONSTRAINT "Handover_claimId_foundItemId_fkey" FOREIGN KEY ("claimId", "foundItemId") REFERENCES "Claim"("id", "foundItemId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Handover" ADD CONSTRAINT "Handover_operatorId_fkey" FOREIGN KEY ("operatorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Handover" ADD CONSTRAINT "Handover_recipientId_fkey" FOREIGN KEY ("recipientId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MatchNotification" ADD CONSTRAINT "MatchNotification_foundItemId_fkey" FOREIGN KEY ("foundItemId") REFERENCES "FoundItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditEvent" ADD CONSTRAINT "AuditEvent_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_MatchedLostRequests" ADD CONSTRAINT "_MatchedLostRequests_A_fkey" FOREIGN KEY ("A") REFERENCES "LostRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_MatchedLostRequests" ADD CONSTRAINT "_MatchedLostRequests_B_fkey" FOREIGN KEY ("B") REFERENCES "MatchNotification"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- PostgreSQL rules that are outside the Prisma data model.
ALTER TABLE "User" ADD CONSTRAINT "User_normalized_email"
  CHECK ("email" <> '' AND "email" = lower(btrim("email")));
ALTER TABLE "LostRequest" ADD CONSTRAINT "LostRequest_contact_and_dates" CHECK (
  ("filedAtDeskId" IS NOT NULL OR "requesterId" IS NOT DISTINCT FROM "filedById")
  AND ("requesterId" IS NOT NULL OR nullif(btrim("contactName"), '') IS NOT NULL)
  AND ("contactEmail" IS NULL OR ("contactEmail" <> '' AND "contactEmail" = lower(btrim("contactEmail"))))
  AND "expiresAt" > "createdAt"
);
ALTER TABLE "LostRequestArea" ADD CONSTRAINT "LostRequestArea_one_scope"
  CHECK (num_nonnulls("schoolId", "locationId") = 1);
CREATE UNIQUE INDEX "LostRequestArea_unique_active_school"
  ON "LostRequestArea" ("lostRequestId", "schoolId") WHERE "schoolId" IS NOT NULL AND "removedAt" IS NULL;
CREATE UNIQUE INDEX "LostRequestArea_unique_active_location"
  ON "LostRequestArea" ("lostRequestId", "locationId") WHERE "locationId" IS NOT NULL AND "removedAt" IS NULL;

ALTER TABLE "FoundItem"
  ADD CONSTRAINT "FoundItem_custody" CHECK (
    ("status" IN ('IN_PLACE', 'GONE') AND "deskId" IS NULL AND "verifiedAt" IS NULL)
    OR ("status" = 'PENDING_DESK' AND "deskId" IS NOT NULL AND "verifiedAt" IS NULL)
    OR ("status" IN ('HELD_AT_DESK', 'NOT_FOUND_AT_DESK', 'COLLECTED')
      AND "deskId" IS NOT NULL AND "verifiedAt" IS NOT NULL)
    OR ("status" = 'WITHDRAWN' AND ("verifiedAt" IS NULL OR "deskId" IS NOT NULL))
  ),
  ADD CONSTRAINT "FoundItem_category" CHECK (
    ("categoryId" IS NOT NULL) = ("classificationStatus" IN ('CLASSIFIED', 'CORRECTED'))
  ),
  ADD CONSTRAINT "FoundItem_contact_and_dates" CHECK (
    ("filedAtDeskId" IS NOT NULL OR "finderId" IS NOT DISTINCT FROM "filedById")
    AND ("contactEmail" IS NULL OR ("contactEmail" <> '' AND "contactEmail" = lower(btrim("contactEmail"))))
    AND "visibleUntil" > "createdAt" AND "version" > 0
  );

ALTER TABLE "ReportPhoto" ADD CONSTRAINT "ReportPhoto_owner_and_slot" CHECK (
  num_nonnulls("foundItemId", "lostRequestId") = 1
  AND "slot" BETWEEN 1 AND CASE WHEN "foundItemId" IS NOT NULL THEN 5 ELSE 3 END
  AND btrim("storagePath") <> ''
);
CREATE UNIQUE INDEX "ReportPhoto_active_found_slot"
  ON "ReportPhoto" ("foundItemId", "slot") WHERE "foundItemId" IS NOT NULL AND "removedAt" IS NULL;
CREATE UNIQUE INDEX "ReportPhoto_active_lost_slot"
  ON "ReportPhoto" ("lostRequestId", "slot") WHERE "lostRequestId" IS NOT NULL AND "removedAt" IS NULL;

ALTER TABLE "Claim" ADD CONSTRAINT "Claim_proof_length"
  CHECK (char_length(btrim("proof")) BETWEEN 10 AND 300);
CREATE UNIQUE INDEX "Claim_one_active_per_reporter"
  ON "Claim" ("foundItemId", "reporterId") WHERE "status" = 'ACTIVE';

ALTER TABLE "Handover" ADD CONSTRAINT "Handover_recipient" CHECK (
  btrim("recipientName") <> ''
  AND ("claimId" IS NULL OR "recipientId" IS NOT NULL)
  AND num_nonnulls("recipientIdType", "recipientIdNumber") IN (0, 2)
);
CREATE UNIQUE INDEX "Handover_one_current_per_item"
  ON "Handover" ("foundItemId") WHERE "reversedAt" IS NULL;

ALTER TABLE "MatchNotification" ADD CONSTRAINT "MatchNotification_delivery" CHECK (
  "recipientEmail" <> '' AND "recipientEmail" = lower(btrim("recipientEmail"))
  AND ("emailStatus" = 'SENT') = ("sentAt" IS NOT NULL)
  AND "sendAttempts" >= 0
);

-- Validate minimum counts at commit so a report and its children can be created together.
CREATE FUNCTION campus.require_report_children() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, campus, pg_temp
AS $$
DECLARE
  parent_id uuid;
BEGIN
  CASE TG_TABLE_NAME
    WHEN 'FoundItem' THEN parent_id := NEW.id;
    WHEN 'ReportPhoto' THEN parent_id := OLD."foundItemId";
    WHEN 'LostRequest' THEN parent_id := NEW.id;
    WHEN 'LostRequestArea' THEN parent_id := OLD."lostRequestId";
  END CASE;

  IF TG_TABLE_NAME IN ('FoundItem', 'ReportPhoto') THEN
    IF parent_id IS NULL THEN RETURN NULL; END IF;
    PERFORM 1 FROM "FoundItem" WHERE id = parent_id FOR UPDATE;
    IF NOT EXISTS (SELECT 1 FROM "ReportPhoto" WHERE "foundItemId" = parent_id AND "removedAt" IS NULL) THEN
      RAISE EXCEPTION 'Found item % requires an active photo', parent_id USING ERRCODE = '23514';
    END IF;
  ELSE
    PERFORM 1 FROM "LostRequest" WHERE id = parent_id FOR UPDATE;
    IF NOT EXISTS (SELECT 1 FROM "LostRequestArea" WHERE "lostRequestId" = parent_id AND "removedAt" IS NULL) THEN
      RAISE EXCEPTION 'Lost request % requires an active area', parent_id USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER "FoundItem_require_photo" AFTER INSERT ON "FoundItem"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION campus.require_report_children();
CREATE CONSTRAINT TRIGGER "ReportPhoto_keep_photo" AFTER UPDATE OF "foundItemId", "removedAt" ON "ReportPhoto"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION campus.require_report_children();
CREATE CONSTRAINT TRIGGER "LostRequest_require_area" AFTER INSERT ON "LostRequest"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION campus.require_report_children();
CREATE CONSTRAINT TRIGGER "LostRequestArea_keep_area" AFTER UPDATE OF "lostRequestId", "removedAt" ON "LostRequestArea"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION campus.require_report_children();

CREATE FUNCTION campus.protect_history() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  RAISE EXCEPTION '% is prohibited on %.%', TG_OP, TG_TABLE_SCHEMA, TG_TABLE_NAME
    USING ERRCODE = '23514';
END;
$$;

CREATE TRIGGER "AuditEvent_no_update" BEFORE UPDATE ON "AuditEvent"
  FOR EACH STATEMENT EXECUTE FUNCTION campus.protect_history();

REVOKE ALL ON SCHEMA campus FROM PUBLIC;

DO $$
DECLARE
  table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'User', 'School', 'Location', 'Desk', 'DeskAssignment', 'Category', 'LostRequest',
    'LostRequestArea', 'FoundItem', 'ReportPhoto', 'Claim', 'Handover', 'MatchNotification',
    '_MatchedLostRequests', 'AuditEvent'
  ] LOOP
    EXECUTE format(
      'CREATE TRIGGER protect_history BEFORE DELETE OR TRUNCATE ON campus.%I
       FOR EACH STATEMENT EXECUTE FUNCTION campus.protect_history()', table_name
    );
  END LOOP;
END;
$$;

COMMIT;
