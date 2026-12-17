async function getPrisma() { return (await import("../../../config/prisma.js")).prisma; }
export const claimsRepository = new Proxy({}, { get(_target, property) {
  if (property === "$transaction") return async (...args) => (await getPrisma()).$transaction(...args);
  return new Proxy({}, { get(_delegate, method) { return async (...args) => (await getPrisma())[property][method](...args); } });
} });
