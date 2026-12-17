import "dotenv/config";
import { createInterface } from "node:readline/promises";
import argon2 from "argon2";
import { prisma } from "../../config/prisma.js";
import { signupSchema } from "../../modules/auth/validation/auth.validation.js";
import { audit, change, conflict } from "../../modules/admin/admin.shared.js";

try {
  const [name, email] = process.argv.slice(2);
  const input = createInterface({ input: process.stdin, terminal: false });
  let password;
  try {
    for await (const line of input) {
      password = line;
      break;
    }
  } finally {
    input.close();
  }
  const account = signupSchema.parse({ name, email, password });
  const passwordHash = await argon2.hash(account.password);
  await change(async (tx) => {
    if (await tx.user.count({ where: { role: "SUPER_ADMIN" } })) {
      throw conflict("A superadmin already exists.");
    }
    const user = await tx.user.create({ data: {
      name: account.name, email: account.email, passwordHash, role: "SUPER_ADMIN", emailVerifiedAt: new Date(),
    } });
    await audit(tx, null, "admin.bootstrap", "USER", user.id, {});
  });
  console.log("First superadmin created.");
} catch (error) {
  console.error(error.issues ? "Provide a name, valid email, and password of 12–128 characters on stdin." : error.message);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
