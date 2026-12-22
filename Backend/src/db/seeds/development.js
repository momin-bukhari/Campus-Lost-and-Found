import argon2 from "argon2";
import { env } from "../../config/env.js";
import { prisma } from "../../config/prisma.js";

const loopbackHosts = ["localhost", "127.0.0.1", "[::1]"];

async function seedAccount(db, { email, name, role, password }) {
  const user = await db.user.upsert({
    where: { email },
    update: {},
    create: {
      email,
      name,
      role,
      emailVerifiedAt: new Date(),
      passwordHash: await argon2.hash(password, { type: argon2.argon2id }),
    },
  });
  if (user.role !== role || user.status !== "ACTIVE" || !user.emailVerifiedAt
    || !await argon2.verify(user.passwordHash, password)) {
    throw new Error(`The existing development account ${email} does not match the configured credentials or account state.`);
  }
  return user;
}

async function seed() {
  const databaseUrls = [env.DATABASE_URL, env.DIRECT_URL].filter(Boolean);
  if (env.NODE_ENV !== "development" || !databaseUrls.every((url) => loopbackHosts.includes(new URL(url).hostname))) {
    throw new Error("The development seed requires NODE_ENV=development and loopback database URLs.");
  }
  const reporterPassword = process.env.DEV_REPORTER_PASSWORD;
  const staffPassword = process.env.DEV_STAFF_PASSWORD;
  for (const [name, password] of [
    ["DEV_REPORTER_PASSWORD", reporterPassword],
    ...(staffPassword ? [["DEV_STAFF_PASSWORD", staffPassword]] : []),
  ]) {
    if (!password || password.length < 12 || password.length > 128) {
      throw new Error(`Set ${name} to a 12–128 character password in the development environment.`);
    }
  }

  const emails = await prisma.$transaction(async (db) => {
    const reporter = await seedAccount(db, {
      email: "reporter@example.test", name: "Development Reporter", role: "REPORTER", password: reporterPassword,
    });
    for (const name of ["Electronics", "Keys", "Stationery"]) {
      await db.category.upsert({ where: { name }, create: { name }, update: {} });
    }

    const school = await db.school.upsert({
      where: { name: "SEECS" },
      create: { name: "SEECS" },
      update: {},
    });
    const library = { name: "Central Library", schoolId: null };
    const mainBuilding = { name: "SEECS Main Building", schoolId: school.id };
    const libraryLocation = await db.location.findFirst({ where: library }) ?? await db.location.create({ data: library });
    const schoolLocation = await db.location.findFirst({ where: mainBuilding }) ?? await db.location.create({ data: mainBuilding });
    if (!staffPassword) return [reporter.email];

    const operator = await seedAccount(db, {
      email: "desk@example.test", name: "Development Desk Operator", role: "DESK_OPERATOR", password: staffPassword,
    });
    const admin = await seedAccount(db, {
      email: "admin@example.test", name: "Development Superadmin", role: "SUPER_ADMIN", password: staffPassword,
    });
    const desk = await db.desk.upsert({
      where: { locationId_name: { locationId: libraryLocation.id, name: "Library Lost & Found" } },
      create: { name: "Library Lost & Found", locationId: libraryLocation.id },
      update: {},
    });
    const assignment = { deskId: desk.id, userId: operator.id };
    await db.deskAssignment.upsert({
      where: { deskId_userId: assignment }, create: assignment, update: {},
    });
    await db.deskServiceLocation.createMany({
      data: [libraryLocation, schoolLocation].map(({ id }) => ({ deskId: desk.id, locationId: id })),
      skipDuplicates: true,
    });
    return [reporter.email, operator.email, admin.email];
  });

  console.log(`Development accounts seeded: ${emails.join(", ")}`);
}

try {
  await seed();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
