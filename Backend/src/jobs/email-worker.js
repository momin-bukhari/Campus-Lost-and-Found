import { setTimeout as sleep } from "node:timers/promises";
import { z } from "zod";
import "../config/env.js";
import { prisma } from "../config/prisma.js";
import { createResendSender } from "../services/email/resend.js";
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
const processNext = createAuthEmailWorker({
  db: prisma,
  appOrigin: APP_ORIGIN,
  sendEmail: createResendSender({ apiKey: RESEND_API_KEY, from: MAIL_FROM }),
});

let running = true;
process.once("SIGINT", () => { running = false; });
process.once("SIGTERM", () => { running = false; });

console.log("Account email worker started.");
try {
  while (running) {
    try {
      const result = await processNext();
      if (result) {
        const log = result.outcome === "sent" ? console.log : console.warn;
        log(`Account email job ${result.jobId}: ${result.outcome}`);
      }
      if (running) await sleep(result ? 500 : 2_000);
    } catch {
      console.error("Account email worker could not process a job. It will poll again.");
      if (running) await sleep(5_000);
    }
  }
} finally {
  await prisma.$disconnect();
}
