import { randomUUID } from "node:crypto";
import { deserialize, serialize as v8Serialize } from "node:v8";
const clone = (value) => deserialize(v8Serialize(value));

function related(model, row, state, key) {
  if (key === "foundItem") return state.foundItem.find((entry) => entry.id === row.foundItemId) ?? null;
  if (key === "operator") return state.user.find((entry) => entry.id === row.operatorId) ?? null;
  if (key === "recipient") return state.user.find((entry) => entry.id === row.recipientId) ?? null;
  if (key === "category") return state.category.find((entry) => entry.id === row.categoryId) ?? null;
  if (key === "desk") return state.desk.find((entry) => entry.id === row.deskId) ?? null;
  if (key === "areas") return state.lostRequestArea.filter((entry) => entry.lostRequestId === row.id);
  if (key === "location") return state.location.find((entry) => entry.id === row.locationId) ?? null;
  return undefined;
}
function matches(model, row, where = {}, state) {
  return Object.entries(where).every(([key, expected]) => {
    if (key === "OR") return expected.some((part) => matches(model, row, part, state));
    if (key === "AND") return expected.every((part) => matches(model, row, part, state));
    if (key === "deskId_userId") return row.deskId === expected.deskId && row.userId === expected.userId;
    if (key === "actorId_route_key") return row.actorId === expected.actorId && row.route === expected.route && row.key === expected.key;
    const rel = related(model, row, state, key);
    if (rel !== undefined) {
      if (Array.isArray(rel)) return expected.some ? rel.some((entry) => matches(key, entry, expected.some, state)) : true;
      return rel !== null && matches(key, rel, expected, state);
    }
    const actual = row[key];
    if (expected && typeof expected === "object" && !(expected instanceof Date)) {
      if ("not" in expected && actual === expected.not) return false;
      if ("in" in expected && !expected.in.includes(actual)) return false;
      if ("contains" in expected) return String(actual ?? "").toLowerCase().includes(String(expected.contains).toLowerCase());
      for (const [op, fn] of [["gte", (a,b)=>a>=b],["lte",(a,b)=>a<=b],["gt",(a,b)=>a>b],["lt",(a,b)=>a<b]]) if (op in expected && !fn(actual, expected[op])) return false;
      return true;
    }
    if (expected === null) return actual == null;
    return actual instanceof Date && expected instanceof Date ? actual.getTime() === expected.getTime() : actual === expected;
  });
}
function project(model, row, select, state) {
  if (!row) return null;
  const result = { ...row };
  if (select) for (const [key, spec] of Object.entries(select)) if (spec && typeof spec === "object" && spec.select) {
    const rel = related(model, row, state, key); result[key] = rel ? project(key, rel, spec.select, state) : null;
  }
  return select ? Object.fromEntries(Object.keys(select).map((key) => [key, result[key]])) : result;
}
export function createHandoversMemoryDb(seed = {}, now = () => new Date()) {
  let state = clone({ user: [], userFlag: [], desk: [], deskAssignment: [], location: [], deskServiceLocation: [], category: [], foundItem: [], claim: [], lostRequest: [], lostRequestArea: [], handover: [], auditEvent: [], inboxEntry: [], commandResult: [], ...seed });
  let txActive = false;
  const db = {};
  for (const model of Object.keys(state)) db[model] = {
    findUnique: async ({ where, select } = {}) => project(model, state[model].find((row) => matches(model, row, where, state)), select, state),
    findFirst: async ({ where, select } = {}) => project(model, state[model].find((row) => matches(model, row, where, state)), select, state),
    findMany: async ({ where, select, orderBy, skip = 0, take } = {}) => {
      let rows = state[model].filter((row) => matches(model, row, where, state));
      if (orderBy) rows = rows.slice().sort((a,b) => { for (const part of [orderBy].flat()) for (const [key, dir] of Object.entries(part)) if (a[key] !== b[key]) return (a[key] < b[key] ? -1 : 1) * (dir === "desc" ? -1 : 1); return 0; });
      return rows.slice(skip, take == null ? undefined : skip + take).map((row) => project(model, row, select, state));
    },
    count: async ({ where } = {}) => state[model].filter((row) => matches(model, row, where, state)).length,
    create: async ({ data, select } = {}) => { const row = { id: randomUUID(), createdAt: now(), ...data }; state[model].push(row); return project(model, row, select, state); },
    update: async ({ where, data, select } = {}) => {
      const row = state[model].find((entry) => matches(model, entry, where, state)); if (!row) throw new Error(`Missing ${model} row`);
      for (const [key, value] of Object.entries(data)) row[key] = value && typeof value === "object" && "increment" in value ? (row[key] ?? 0) + value.increment : value;
      return project(model, row, select, state);
    },
  };
  db.$queryRaw = async (_strings, ...values) => state.foundItem.some((item) => item.id === values[0]) ? [{ id: values[0] }] : [];
  db.$transaction = async (callback) => {
    if (txActive) return callback(db);
    const previous = state; state = clone(previous); txActive = true;
    try { const result = await callback(db); txActive = false; return result; }
    catch (error) { state = previous; txActive = false; throw error; }
  };
  Object.defineProperty(db, "rows", { get: () => state });
  return db;
}
