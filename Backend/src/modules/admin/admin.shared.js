import { z } from "zod";
import { prisma } from "../../config/prisma.js";
import { AppError } from "../../middleware/errors.js";

export const uuid = z.string().uuid();
export const idParams = z.object({ id: uuid });
export const reason = z.string().trim().min(1).max(500);
export const missing = () => new AppError(404, "NOT_FOUND", "The requested resource was not found.");
export const conflict = (message) => new AppError(409, "CONFLICT", message);
export const invalid = (message) => new AppError(422, "VALIDATION_ERROR", message);
export const send = (handler, status = 200) => async (req, res) => {
  res.set("Cache-Control", "no-store").status(status).json({ data: await handler(req) });
};

export async function change(handler) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await prisma.$transaction(handler, { isolationLevel: "Serializable" });
    } catch (error) {
      if (error.code === "P2034" && attempt < 2) continue;
      if (["P2002", "P2034"].includes(error.code)) throw conflict("The change conflicts with an existing or concurrent record. Refresh and try again.");
      throw error;
    }
  }
}

export function audit(tx, actor, action, subjectType, subjectId, details, deskId = null) {
  return tx.auditEvent.create({ data: {
    actorId: actor?.id, actorRole: actor?.role, action, subjectType, subjectId, details, deskId,
  } });
}

export const page = {
  limit: z.coerce.number().int().min(1).max(100).default(25),
  offset: z.coerce.number().int().min(0).max(100_000).default(0),
};
