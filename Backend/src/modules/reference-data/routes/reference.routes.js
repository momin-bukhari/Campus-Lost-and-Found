import { Router } from "express";
import { prisma } from "../../../config/prisma.js";
import { authenticate } from "../../../middleware/auth.js";

const router = Router();

router.get("/reference", authenticate, async (_req, res) => {
  const activeByName = { where: { isActive: true }, orderBy: [{ name: "asc" }, { id: "asc" }] };
  const [categories, schools, locations] = await Promise.all([
    prisma.category.findMany({ ...activeByName, select: { id: true, name: true, icon: true } }),
    prisma.school.findMany({ ...activeByName, select: { id: true, name: true } }),
    prisma.location.findMany({ ...activeByName, select: { id: true, name: true, schoolId: true } }),
  ]);

  res.set("Cache-Control", "no-store");
  res.json({ data: { categories, schools, locations } });
});

export default router;
