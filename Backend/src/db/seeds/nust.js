// H-12 demo data only. Keep shared destinations outside school-wide searches.
const schools = ["SEECS", "SMME", "NBS", "S3H", "SADA", "SCME", "SCEE", "SNS", "ASAB", "SINES"];
const shared = ["Central Library", "C1 Cafeteria", "C2 Cafeteria", "Jinnah Auditorium",
  "Convocation Ground", "Sports Ground", "Gate 1", "Gate 2", "Gate 10", "Other"];

export async function seedNustLocations(db) {
  await db.school.createMany({ data: schools.map((name) => ({ name })), skipDuplicates: true });
  const active = await db.school.findMany({ where: { name: { in: schools }, isActive: true } });
  const places = shared.map((name) => ({ name, schoolId: null }));
  for (const school of active) {
    places.push({ name: school.name + " Main Building", schoolId: school.id });
    if (school.name === "NBS") places.push({ name: "NBS Ground", schoolId: school.id });
  }

  const where = { OR: places };
  const existing = await db.location.findMany({ where });
  const missing = places.filter((place) => !existing.some(
    (row) => row.name === place.name && row.schoolId === place.schoolId,
  ));
  if (missing.length) await db.location.createMany({ data: missing });
  return db.location.findMany({ where: { ...where, isActive: true } });
}
