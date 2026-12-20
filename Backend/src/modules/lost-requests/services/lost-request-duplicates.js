export async function similarOpenLoss(tx, requesterId, categoryId, areas, now) {
  if (!requesterId) return false;
  const locationIds = areas.map((area) => area.locationId).filter(Boolean);
  const schoolIds = areas.map((area) => area.schoolId).filter(Boolean);
  const locations = await tx.location.findMany({ where: { id: { in: locationIds } }, select: { schoolId: true } });
  const coveredSchools = [...new Set([...schoolIds, ...locations.map((site) => site.schoolId).filter(Boolean)])];
  const conflict = await tx.lostRequest.findFirst({
    where: { requesterId, categoryId, status: "OPEN", expiresAt: { gt: now },
      areas: { some: { removedAt: null, OR: [
        { locationId: { in: locationIds } }, { schoolId: { in: coveredSchools } },
        { location: { schoolId: { in: schoolIds } } },
      ] } },
    }, select: { id: true },
  });
  return Boolean(conflict);
}
