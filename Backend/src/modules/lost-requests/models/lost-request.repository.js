async function getPrisma() {
  const { prisma } = await import("../../../config/prisma.js");
  return prisma;
}

export const lostRequestRepository = new Proxy({}, {
  get(_target, property) {
    if (property === "$transaction") {
      return async (...args) => {
        const prisma = await getPrisma();
        return prisma.$transaction(...args);
      };
    }
    return new Proxy({}, {
      get(_delegate, method) {
        return async (...args) => {
          const prisma = await getPrisma();
          return prisma[property][method](...args);
        };
      },
    });
  },
});
