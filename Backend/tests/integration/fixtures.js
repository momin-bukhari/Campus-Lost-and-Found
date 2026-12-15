import argon2 from "argon2";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

export function requireIntegrationDatabase() {
  assert.equal(process.env.NODE_ENV, "test", "Run the suite with npm run test:integration");
  assert.equal(process.env.DATABASE_URL, process.env.DIRECT_URL);
  const database = new URL(process.env.DATABASE_URL);
  assert.equal(database.protocol, "postgresql:");
  assert.equal(database.hostname, "127.0.0.1");
  assert.match(database.pathname, /^\/foundry_integration_[a-f0-9]{16}$/);
  assert.equal(database.search, "?schema=campus");
}

export async function seedIntegrationFixtures(prisma, namespace = "") {
  const password = randomBytes(18).toString("hex");
  const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
  const verifiedAt = new Date();

  return prisma.$transaction(async (db) => {
    function createUser(name, role, status = "ACTIVE", emailVerifiedAt = verifiedAt) {
      return db.user.create({
        data: { name, email: `${namespace}${name.toLowerCase()}@example.test`, passwordHash, role, status, emailVerifiedAt },
        select: { id: true, email: true },
      });
    }

    const reporter = await createUser("Reporter", "REPORTER");
    const restricted = await createUser("Restricted", "REPORTER", "RESTRICTED");
    const disabled = await createUser("Disabled", "REPORTER", "DISABLED");
    const unverified = await createUser("Unverified", "REPORTER", "ACTIVE", null);
    const sharedOperator = await createUser("Shared", "DESK_OPERATOR");
    const overlappingOperator = await createUser("Overlapping", "DESK_OPERATOR");
    const otherOperator = await createUser("Other", "DESK_OPERATOR");
    const superAdmin = await createUser("Superadmin", "SUPER_ADMIN");

    const category = await db.category.create({ data: { name: `${namespace}Keys` } });
    const school = await db.school.create({ data: { name: `${namespace}Engineering` } });
    const lossLocation = await db.location.create({ data: { name: "Workshop", schoolId: school.id } });
    const library = await db.location.create({ data: { name: "Campus Library" } });
    const hall = await db.location.create({ data: { name: "Engineering Hall", schoolId: school.id } });
    const sharedDesk = await db.desk.create({ data: { name: "Shared Library Desk", locationId: library.id } });
    const otherDesk = await db.desk.create({ data: { name: "Engineering Desk", locationId: hall.id, schoolId: school.id } });

    await db.deskServiceLocation.create({ data: { deskId: sharedDesk.id, locationId: lossLocation.id } });
    await db.deskAssignment.createMany({ data: [
      { deskId: sharedDesk.id, userId: sharedOperator.id },
      { deskId: sharedDesk.id, userId: overlappingOperator.id },
      { deskId: otherDesk.id, userId: overlappingOperator.id },
      { deskId: otherDesk.id, userId: otherOperator.id },
    ] });

    return {
      password, reporter, restricted, disabled, unverified, sharedOperator, overlappingOperator, otherOperator,
      superAdmin, category, lossLocation, sharedDesk, otherDesk,
    };
  });
}
