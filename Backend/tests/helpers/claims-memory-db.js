import { randomUUID } from "node:crypto";

function getRelated(row, key, tables) {
  if (key === "foundItem") return tables.foundItem.find((item) => item.id === row.foundItemId) ?? null;
  if (key === "reporter") return tables.user.find((user) => user.id === row.reporterId) ?? null;
  if (key === "desk") return tables.desk.find((desk) => desk.id === row.deskId) ?? null;
  return undefined;
}

function matches(row, where = {}, tables) {
  return Object.entries(where).every(([key, expected]) => {
    if (key === "OR") return expected.some((clause) => matches(row, clause, tables));
    if (key === "AND") return expected.every((clause) => matches(row, clause, tables));
    if (key === "deskId_userId") return row.deskId === expected.deskId && row.userId === expected.userId;
    if (key === "actorId_route_key") return row.actorId === expected.actorId && row.route === expected.route && row.key === expected.key;
    const relation = getRelated(row, key, tables);
    if (relation !== undefined) return relation !== null && matches(relation, expected, tables);
    const actual = row[key];
    if (expected && typeof expected === "object" && !(expected instanceof Date)) {
      if ("not" in expected && actual === expected.not) return false;
      if ("in" in expected && !expected.in.includes(actual)) return false;
      if ("contains" in expected) {
        const haystack = String(actual ?? ""); const needle = String(expected.contains);
        return expected.mode === "insensitive" ? haystack.toLowerCase().includes(needle.toLowerCase()) : haystack.includes(needle);
      }
      if ("lte" in expected && !(actual <= expected.lte)) return false;
      if ("lt" in expected && !(actual < expected.lt)) return false;
      if ("gte" in expected && !(actual >= expected.gte)) return false;
      if ("gt" in expected && !(actual > expected.gt)) return false;
      return true;
    }
    return actual instanceof Date && expected instanceof Date ? actual.getTime() === expected.getTime() : actual === expected;
  });
}

function project(row, args, model, tables) {
  if (!row) return null;
  const result = { ...row };
  if (model === "claim") {
    for (const relation of ["foundItem", "reporter"]) {
      const selection = args.select?.[relation];
      if (!selection) continue;
      const related = getRelated(row, relation, tables);
      if (!related) { result[relation] = null; continue; }
      const projected = { ...related };
      if (relation === "foundItem" && selection.select?.category) {
        projected.category = tables.category.find((category) => category.id === related.categoryId) ?? null;
        if (selection.select.category.select) projected.category = project(projected.category, { select: selection.select.category.select }, "category", tables);
      }
      if (relation === "foundItem" && selection.select?.desk) {
        projected.desk = tables.desk.find((desk) => desk.id === related.deskId) ?? null;
        if (projected.desk && selection.select.desk.select) projected.desk = project(projected.desk, { select: selection.select.desk.select }, "desk", tables);
      }
      if (selection.select) result[relation] = Object.fromEntries(Object.keys(selection.select).map((field) => [field, projected[field]]));
      else result[relation] = projected;
    }
  }
  if (args.select) return Object.fromEntries(Object.keys(args.select).map((key) => [key, result[key]]));
  return result;
}

export function createClaimsMemoryDb(seed = {}, now = () => new Date()) {
  const tables = {
    campusSettings: [{ id: 1, maxActiveClaims: 5 }],
    user: [], desk: [], deskAssignment: [], category: [], foundItem: [], claim: [], auditEvent: [], commandResult: [], ...seed,
  };
  const db = {};
  for (const model of Object.keys(tables)) {
    db[model] = {
      findUnique: async (args = {}) => project(tables[model].find((row) => matches(row, args.where, tables)), args, model, tables),
      findFirst: async (args = {}) => project(tables[model].find((row) => matches(row, args.where, tables)), args, model, tables),
      findMany: async (args = {}) => {
        let rows = tables[model].filter((row) => matches(row, args.where, tables));
        if (args.orderBy) rows = rows.slice().sort((a, b) => {
          for (const order of [args.orderBy].flat()) for (const [field, direction] of Object.entries(order)) {
            const av = a[field] instanceof Date ? a[field].getTime() : a[field];
            const bv = b[field] instanceof Date ? b[field].getTime() : b[field];
            if (av !== bv) return (av < bv ? -1 : 1) * (direction === "desc" ? -1 : 1);
          }
          return 0;
        });
        rows = rows.slice(args.skip ?? 0, (args.skip ?? 0) + (args.take ?? rows.length));
        return rows.map((row) => project(row, args, model, tables));
      },
      count: async ({ where } = {}) => tables[model].filter((row) => matches(row, where, tables)).length,
      create: async ({ data, ...args } = {}) => {
        const row = { id: randomUUID(), createdAt: now(), ...data };
        tables[model].push(row);
        return project(row, args, model, tables);
      },
      update: async ({ where, data, ...args } = {}) => {
        const row = tables[model].find((entry) => matches(entry, where, tables));
        if (!row) throw new Error(`Missing ${model} row`);
        for (const [field, value] of Object.entries(data)) {
          row[field] = value?.increment === undefined ? value : (row[field] ?? 1) + value.increment;
        }
        return project(row, args, model, tables);
      },
    };
  }
  db.$queryRaw = async () => []; // Memory commands run serially without PostgreSQL row locks.
  db.$transaction = async (callback) => callback(db);
  db.rows = tables;
  return db;
}
