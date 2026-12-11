import { randomUUID } from "node:crypto";

const matches = (row, where = {}) => Object.entries(where).every(([key, value]) => {
  if (key === "id_userId") return row.id === value.id && row.userId === value.userId;
  if (value && typeof value === "object" && "gt" in value) return row[key] > value.gt;
  if (value === null) return row[key] == null;
  return row[key] === value;
});

export function createAuthMemoryDb() {
  const rows = {
    user: [],
    rateLimitBucket: [],
    accountToken: [],
    outboxJob: [],
    auditEvent: [],
    sessionFamily: [],
    refreshToken: [],
  };

  const db = {};
  for (const model of Object.keys(rows)) {
    db[model] = {
      findUnique: async ({ where, include } = {}) => {
        const row = rows[model].find((candidate) => matches(candidate, where));
        if (!row) return null;
        if (model === "accountToken" && include?.user) {
          return { ...row, user: rows.user.find((candidate) => candidate.id === row.userId) };
        }
        if (model === "refreshToken" && include?.user) {
          return {
            ...row,
            user: rows.user.find((candidate) => candidate.id === row.userId),
            family: rows.sessionFamily.find((candidate) => candidate.id === row.familyId && candidate.userId === row.userId),
          };
        }
        return row;
      },
      findFirst: async ({ where } = {}) => rows[model].find((candidate) => matches(candidate, where)) ?? null,
      create: async ({ data }) => {
        const row = { id: randomUUID(), createdAt: new Date(), ...data };
        if (model === "user") Object.assign(row, { authVersion: 0, emailVerifiedAt: null, deskAssignments: [] });
        if (model === "sessionFamily") Object.assign(row, { lockedAt: null });
        rows[model].push(row);
        return row;
      },
      update: async ({ where, data }) => {
        const row = rows[model].find((candidate) => matches(candidate, where));
        if (!row) throw new Error(`Missing ${model} row`);
        for (const [key, value] of Object.entries(data)) {
          if (value && typeof value === "object" && "increment" in value) row[key] = (row[key] ?? 0) + value.increment;
          else row[key] = value;
        }
        return row;
      },
      updateMany: async ({ where, data }) => {
        const found = rows[model].filter((candidate) => matches(candidate, where));
        for (const row of found) {
          for (const [key, value] of Object.entries(data)) row[key] = value;
        }
        return { count: found.length };
      },
      upsert: async ({ where, create, update }) => {
        const row = rows[model].find((candidate) => matches(candidate, where));
        if (!row) return db[model].create({ data: create });
        Object.assign(row, update);
        return row;
      },
      deleteMany: async ({ where } = {}) => {
        const before = rows[model].length;
        rows[model] = rows[model].filter((candidate) => !matches(candidate, where));
        return { count: before - rows[model].length };
      },
    };
  }
  db.$transaction = async (callback) => callback(db);
  db.rows = rows;
  return db;
}
