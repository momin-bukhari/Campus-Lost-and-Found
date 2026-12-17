import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";

export async function leaseOutboxJob(db, kinds, now) {
  const [job] = await db.$queryRaw`
    WITH next_job AS (
      SELECT id FROM campus."OutboxJob"
      WHERE status = 'QUEUED' AND kind IN (${Prisma.join(kinds)})
        AND "nextAttemptAt" <= ${now} AND ("leaseUntil" IS NULL OR "leaseUntil" <= ${now})
      ORDER BY "nextAttemptAt", id
      LIMIT 1 FOR UPDATE SKIP LOCKED
    )
    UPDATE campus."OutboxJob" AS job
    SET "leaseToken" = ${randomUUID()}::uuid, "leaseUntil" = ${new Date(now.getTime() + 60_000)}
    FROM next_job WHERE job.id = next_job.id
    RETURNING job.id, job."leaseToken", job.kind, job."eventKey", job.payload, job.attempts`;
  return job;
}
