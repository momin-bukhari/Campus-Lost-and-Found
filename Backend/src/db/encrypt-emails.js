import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { emailStorage } from "../config/email-storage.js";

const storage = emailStorage(process.env.EMAIL_ENCRYPTION_KEY);
const db = new PrismaClient();
try {
  await db.$transaction(async (tx) => {
    await tx.$executeRaw`LOCK TABLE campus."User", campus."FoundItem", campus."LostRequest",
      campus."MatchNotification", campus."CommandResult" IN SHARE ROW EXCLUSIVE MODE`;
    for (const [model, field] of [
      ["user", "email"], ["foundItem", "contactEmail"], ["lostRequest", "contactEmail"],
      ["matchNotification", "recipientEmail"],
    ]) {
      const rows = await tx[model].findMany({ select: { id: true, [field]: true } });
      for (const row of rows) {
        const encrypted = storage.migrate(row)[field];
        if (encrypted !== row[field]) {
          await tx[model].update({ where: { id: row.id }, data: { [field]: encrypted } });
        }
      }
    }
    const commands = await tx.commandResult.findMany({ select: { actorId: true, route: true, key: true, response: true } });
    for (const { response, ...identity } of commands) {
      const encrypted = storage.migrate(response);
      if (JSON.stringify(response) !== JSON.stringify(encrypted)) {
        await tx.commandResult.update({ where: { actorId_route_key: identity }, data: { response: encrypted } });
      }
    }
  }, { timeout: 120_000 });
} finally {
  await db.$disconnect();
}
