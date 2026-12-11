import { Router } from "express";
import { prisma } from "../../../config/prisma.js";
import { authenticate } from "../../../middleware/auth.js";
import { lostRequestFilters } from "../../lost-requests/validation/lost-request.validation.js";

const router = Router();
const filters = {
  lostRequests: lostRequestFilters,
  browse: { type: ["in_place", "at_desk"], since: ["24h", "7d", "30d"], sort: ["newest", "oldest"] },
};

router.get("/reference", authenticate, async (_req, res) => {
  const activeByName = { where: { isActive: true }, orderBy: [{ name: "asc" }, { id: "asc" }] };
  const label = { id: true, name: true };
  const school = { select: label };
  const [categories, schools, locations, desks] = await Promise.all([
    prisma.category.findMany({ ...activeByName, select: { id: true, name: true, icon: true } }),
    prisma.school.findMany({ ...activeByName, select: label }),
    prisma.location.findMany({ ...activeByName, select: { ...label, schoolId: true, school } }),
    prisma.desk.findMany({
      ...activeByName,
      select: { ...label, schoolId: true, school, locationId: true, location: { select: label } },
    }),
  ]);

  res.set("Cache-Control", "no-store");
  res.json({ data: { categories, schools, locations, desks, filters } });
});

export default router;
