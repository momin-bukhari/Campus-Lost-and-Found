import { randomUUID } from "node:crypto";

const compare = (actual, expected) => {
  if (expected && typeof expected === "object" && !(expected instanceof Date)) {
    if ("gt" in expected && !(actual > expected.gt)) return false;
    if ("gte" in expected && !(actual >= expected.gte)) return false;
    if ("lt" in expected && !(actual < expected.lt)) return false;
    if ("lte" in expected && !(actual <= expected.lte)) return false;
    if ("in" in expected && !expected.in.includes(actual)) return false;
    if ("not" in expected && actual === expected.not) return false;
    return true;
  }
  return actual instanceof Date && expected instanceof Date ? actual.getTime() === expected.getTime() : actual === expected;
};

function matches(row, where, tables) {
  return Object.entries(where ?? {}).every(([key, value]) => {
    if (key === "AND") return value.every((clause) => matches(row, clause, tables));
    if (key === "OR") return value.some((clause) => matches(row, clause, tables));
    if (key === "deskId_userId") return row.deskId === value.deskId && row.userId === value.userId;
    if (key === "actorId_route_key") return row.actorId === value.actorId && row.route === value.route && row.key === value.key;
    if (key === "location" && value.schoolId) {
      const location = tables.location.find((entry) => entry.id === row.locationId);
      return Boolean(location && compare(location.schoolId, value.schoolId));
    }
    if (key === "areas" && value.some) return tables.lostRequestArea.some((area) => area.lostRequestId === row.id && matches(area, value.some, tables));
    return compare(row[key], value);
  });
}

function project(row, args, model, tables) {
  if (!row) return row;
  const result = { ...row };
  if (model === "lostRequest") {
    if (args.include?.category) result.category = tables.category.find((candidate) => candidate.id === row.categoryId) ?? null;
    if (args.include?.areas) {
      result.areas = tables.lostRequestArea.filter((area) => area.lostRequestId === row.id).map((area) => ({
        ...area,
        school: tables.school.find((school) => school.id === area.schoolId) ?? null,
        location: tables.location.find((location) => location.id === area.locationId) ?? null,
      }));
    }
    if (args.include?.requester) result.requester = tables.user.find((user) => user.id === row.requesterId) ?? null;
  }
  if (model === "deskServiceLocation" && args.select?.location) {
    const location = tables.location.find((candidate) => candidate.id === row.locationId);
    result.location = location ? { schoolId: location.schoolId } : null;
  }
  if (args.select) return Object.fromEntries(Object.entries(args.select).map(([key]) => [key, result[key]]));
  if (args.include) {
    for (const [key, nested] of Object.entries(args.include)) {
      if (result[key] && nested.select) result[key] = Object.fromEntries(Object.keys(nested.select).map((field) => [field, result[key][field]]));
    }
  }
  return result;
}

export function createLostRequestMemoryDb(seed = {}, getNow = () => new Date()) {
  const tables = {
    campusSettings: [{ id: 1, requestDays: 60, maxOpenLosses: 10 }],
    user: [], category: [], school: [], location: [], desk: [], deskAssignment: [], deskServiceLocation: [],
    lostRequest: [], lostRequestArea: [], auditEvent: [], commandResult: [],
    ...seed,
  };
  const db = {};
  for (const model of Object.keys(tables)) {
    db[model] = {
      findUnique: async (args = {}) => {
        const row = tables[model].find((candidate) => matches(candidate, args.where, tables));
        return project(row, args, model, tables);
      },
      findFirst: async (args = {}) => {
        const row = tables[model].find((candidate) => matches(candidate, args.where, tables));
        return project(row, args, model, tables);
      },
      findMany: async (args = {}) => {
        let result = tables[model].filter((candidate) => matches(candidate, args.where, tables));
        if (args.orderBy) {
          const ordering = [args.orderBy].flat().flatMap(Object.entries);
          result = result.slice().sort((left, right) => {
            for (const [field, direction] of ordering) {
              const a = left[field] instanceof Date ? left[field].getTime() : left[field];
              const b = right[field] instanceof Date ? right[field].getTime() : right[field];
              if (a !== b) return (a < b ? -1 : 1) * (direction === "desc" ? -1 : 1);
            }
            return 0;
          });
        }
        result = result.slice(args.skip ?? 0, (args.skip ?? 0) + (args.take ?? result.length));
        return result.map((row) => project(row, args, model, tables));
      },
      count: async ({ where } = {}) => tables[model].filter((candidate) => matches(candidate, where, tables)).length,
      create: async ({ data, include } = {}) => {
        const timestamp = getNow();
        const row = { id: randomUUID(), createdAt: timestamp, updatedAt: timestamp, ...data };
        if (model === "lostRequest") {
          row.referenceNumber = tables[model].length + 1;
          row.status ??= "OPEN";
          const areaInputs = row.areas?.create ?? [];
          delete row.areas;
          tables[model].push(row);
          for (const area of areaInputs) tables.lostRequestArea.push({ id: randomUUID(), lostRequestId: row.id, removedAt: null, ...area });
          return project(row, { include }, model, tables);
        }
        tables[model].push(row);
        return project(row, { include }, model, tables);
      },
      createMany: async ({ data }) => {
        for (const item of data) tables[model].push({ id: randomUUID(), createdAt: getNow(), ...item });
        return { count: data.length };
      },
      update: async ({ where, data }) => {
        const row = tables[model].find((candidate) => matches(candidate, where, tables));
        if (!row) throw new Error(`Missing ${model} row`);
        Object.assign(row, data, ...(model === "lostRequest" ? [{ updatedAt: getNow() }] : []));
        return row;
      },
      updateMany: async ({ where, data }) => {
        const rows = tables[model].filter((candidate) => matches(candidate, where, tables));
        for (const row of rows) Object.assign(row, data, ...(model === "lostRequest" ? [{ updatedAt: getNow() }] : []));
        return { count: rows.length };
      },
    };
  }
  db.$transaction = async (callback) => callback(db);
  db.rows = tables;
  return db;
}
