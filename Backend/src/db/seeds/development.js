import argon2 from "argon2";
import { env } from "../../config/env.js";
import { prisma } from "../../config/prisma.js";

const email = "reporter@example.test";
const password = process.env.DEV_REPORTER_PASSWORD;
const loopbackHosts = ["localhost", "127.0.0.1", "[::1]"];

async function seed() {
  if (env.NODE_ENV !== "development" || !loopbackHosts.includes(new URL(env.DATABASE_URL).hostname)) {
    throw new Error("The development seed requires NODE_ENV=development and a loopback database URL.");
  }
  if (!password || password.length < 12 || password.length > 128) {
    throw new Error("Set DEV_REPORTER_PASSWORD in Backend/.env to a 12–128 character password.");
  }

  const reporter = await prisma.user.upsert({
    where: { email },
    update: {},
    create: {
      email,
      name: "Development Reporter",
      role: "REPORTER",
      emailVerifiedAt: new Date(),
      passwordHash: await argon2.hash(password, { type: argon2.argon2id }),
    },
  });
  if (reporter.role !== "REPORTER" || reporter.status !== "ACTIVE" || !reporter.emailVerifiedAt
    || !await argon2.verify(reporter.passwordHash, password)) {
    throw new Error("The existing development reporter does not match the configured credentials or account state.");
  }

  await prisma.$transaction(async (db) => {
    for (const name of ["Electronics", "Keys", "Stationery"]) {
      await db.category.upsert({ where: { name }, create: { name }, update: {} });
    }

    const school = await db.school.upsert({
      where: { name: "SEECS" },
      create: { name: "SEECS" },
      update: {},
    });
    const locations = [
      { name: "Central Library", schoolId: null },
      { name: "SEECS Main Building", schoolId: school.id },
    ];
    for (const data of locations) {
      if (!await db.location.findFirst({ where: data, select: { id: true } })) {
        await db.location.create({ data });
      }
    }
  });

  console.log(`Development reporter ready: ${email}`);
}

try {
  await seed();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
