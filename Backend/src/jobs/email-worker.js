import { setTimeout as sleep } from "node:timers/promises";
import { z } from "zod";
import "../config/env.js";
import { prisma } from "../config/prisma.js";
import { createResendSender } from "../services/email/resend.js";
import { checkLostDeadlines, checkPendingAge, visibilityMetrics } from "./activity-maintenance.js";
import { createActivityOutboxWorkers } from "./activity-outbox.js";
import { createMatchDeliveryWorker } from "./match-delivery.js";
import { createAuthEmailWorker } from "./auth-email-outbox.js";

const settings = z.object({
  RESEND_API_KEY: z.string().trim().min(1),
  MAIL_FROM: z.string().trim().min(1),
  APP_ORIGIN: z.string().url().pipe(z.string().refine((value) => {
    const url = new URL(value);
    const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    const allowedProtocol = url.protocol === "https:"
      || (url.protocol === "http:" && loopback && process.env.NODE_ENV !== "production");
    return allowedProtocol && (value === url.origin || value === `${url.origin}/`);
  })),
}).safeParse(process.env);

if (!settings.success) {
  const invalid = settings.error.issues.map(({ path }) => path[0]).join(", ");
  throw new Error(`Set valid email worker configuration for ${invalid}.`);
}

const { RESEND_API_KEY, MAIL_FROM, APP_ORIGIN } = settings.data;
const options = {
  db: prisma,
  appOrigin: APP_ORIGIN,
  sendEmail: createResendSender({ apiKey: RESEND_API_KEY, from: MAIL_FROM }),
};
const { processMatchRefresh, processNotificationMail } = createActivityOutboxWorkers(options);
const jobs = [createAuthEmailWorker(options), processMatchRefresh, createMatchDeliveryWorker(options), processNotificationMail];
let nextMaintenance = 0;
let nextMetrics = 0;

let running = true;
process.once("SIGINT", () => { running = false; });
process.once("SIGTERM", () => { running = false; });

console.log("Email and reporter activity worker started.");
try {
  while (running) {
    let worked = false;
    for (const processJob of jobs) {
      if (!running) break;
      try {
        const result = await processJob();
        if (result) {
          worked = true;
          console.log(`Worker job ${result.jobId}: ${result.outcome}`);
        }
      } catch {
        console.error("A worker job could not complete. The queue will be polled again.");
      }
    }

    const now = new Date();
    if (running && now.getTime() >= nextMaintenance) {
      try {
        await checkLostDeadlines(prisma, now);
        await checkPendingAge(prisma, now);
        nextMaintenance = now.getTime() + 24 * 3_600_000;
      } catch {
        console.error("The daily report sweep could not complete. It will retry.");
        nextMaintenance = now.getTime() + 60_000;
      }
    }
    if (running && now.getTime() >= nextMetrics) {
      try {
        console.log("Visibility counts", await visibilityMetrics(prisma, now));
        nextMetrics = now.getTime() + 3_600_000;
      } catch {
        console.error("Visibility counts could not be refreshed. They will retry.");
        nextMetrics = now.getTime() + 60_000;
      }
    }
    if (running) await sleep(worked ? 500 : 2_000);
  }
} finally {
  await prisma.$disconnect();
}
