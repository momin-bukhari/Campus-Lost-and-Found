import "dotenv/config";
import { emailStorage } from "./email-storage.js";
import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis;

export const prisma = globalForPrisma.prisma ?? new PrismaClient().$extends(emailStorage(process.env.EMAIL_ENCRYPTION_KEY).extension);

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}
