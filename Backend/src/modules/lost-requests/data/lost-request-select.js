export const includeRequest = {
  category: { select: { id: true, name: true, icon: true } },
  photos: { where: { removedAt: null }, orderBy: { slot: "asc" }, select: { id: true, slot: true } },
  areas: {
    where: { removedAt: null },
    include: {
      school: { select: { id: true, name: true, code: true } },
      location: { select: { id: true, name: true, schoolId: true } },
    },
  },
};
