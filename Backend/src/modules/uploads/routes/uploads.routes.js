import { requestSuggestion } from "../../../services/classification/photo-suggestion.js";
import { Router } from "express";
import multer from "multer";
import { z } from "zod";
import { prisma } from "../../../config/prisma.js";
import { authenticate, requireActive, requireRole } from "../../../middleware/auth.js";
import { AppError } from "../../../middleware/errors.js";
import { validate } from "../../../middleware/validate.js";
import { createPhotoStore } from "../../../services/file-storage/photo-store.js";
import { sanitizePhoto } from "../../../services/file-storage/sanitize-photo.js";
import { readPhoto } from "../../../services/file-storage/photo-access.js";
import { visibleItemWhere } from "../../matching/services/catalogue.js";
import { stagePhoto } from "../../../services/file-storage/staged-photos.js";

const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;
const receiveFile = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES + 1, files: 1, fields: 1, parts: 3, fieldSize: 16 },
}).single("file");
const purposeSchema = z.object({ purpose: z.enum(["lost", "found"]).transform((purpose) => purpose.toUpperCase()) }).strict();
const photoParams = z.object({ id: z.string().uuid() }).strict();
const photoQuery = z.object({ size: z.enum(["thumb", "full"]).default("full"), deskId: z.string().uuid().optional() }).strict();

export function createUploadRouter({ db = prisma, store = createPhotoStore() } = {}) {
  const router = Router();
  const authorized = requireRole("REPORTER", "DESK_OPERATOR", "SUPER_ADMIN");
  let activeUploads = 0;

  router.post("/uploads", authenticate, authorized, requireActive, async (req, res) => {
    res.set("Cache-Control", "no-store");
    if (!req.is("multipart/form-data")) throw new AppError(415, "UNSUPPORTED_MEDIA_TYPE", "Use multipart/form-data to upload a photo.");
    if (activeUploads >= 4) throw new AppError(503, "UPLOADS_BUSY", "Photo uploads are busy. Please try again.");
    activeUploads++;
    try {
      await new Promise((resolve, reject) => receiveFile(req, res, (error) => {
        if (!error) resolve();
        else if (error instanceof multer.MulterError) reject(error);
        else reject(new AppError(422, "INVALID_UPLOAD", "The multipart photo upload could not be read."));
      }));
      const parsed = purposeSchema.safeParse(req.body);
      if (!req.file || !parsed.success) throw new AppError(422, "INVALID_UPLOAD", "Send one file and a purpose of lost or found.");
      if (req.file.size > MAX_UPLOAD_BYTES) throw new AppError(413, "PAYLOAD_TOO_LARGE", "Photos must be 8 MB or smaller.");
      const images = await sanitizePhoto(req.file.buffer);
      const data = await stagePhoto({ db, store, images, user: req.user, purpose: parsed.data.purpose });
      res.status(201).json({ data });
    } catch (error) {
      if (error instanceof multer.MulterError) {
        if (error.code === "LIMIT_FILE_SIZE") throw new AppError(413, "PAYLOAD_TOO_LARGE", "Photos must be 8 MB or smaller.");
        throw new AppError(422, "INVALID_UPLOAD", "Send one file and a purpose of lost or found.");
      }
      throw error;
    } finally {
      activeUploads--;
    }
  });

  router.post("/uploads/:id/suggestion", authenticate, authorized, requireActive, validate(photoParams, "params"), async (req, res) => {
    res.set("Cache-Control", "no-store");
    const data = await requestSuggestion(db, req.user.id, req.params.id.toLowerCase());
    res.json({ data });
  });

  router.get("/photos/:id", authenticate, authorized, validate(photoParams, "params"), validate(photoQuery, "query"), async (req, res) => {
    res.set({ "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
    const bytes = await readPhoto({ db, store, user: req.user, photoId: req.params.id, ...req.validatedQuery });
    res.type("image/jpeg").send(bytes);
  });

  router.get("/items/:itemId/photos/:id", authenticate, requireRole("REPORTER"),
    validate(photoParams.extend({ itemId: z.string().uuid() }), "params"),
    validate(photoQuery.omit({ deskId: true }), "query"), async (req, res) => {
      const missing = new AppError(404, "NOT_FOUND", "The requested photo was not found.");
      const photo = await db.reportPhoto.findFirst({
        where: {
          id: req.params.id, foundItemId: req.params.itemId, removedAt: null,
          foundItem: visibleItemWhere(new Date()),
        },
        select: { storagePath: true },
      });
      if (!photo) throw missing;
      try {
        const bytes = await store.read(photo.storagePath, req.validatedQuery.size);
        res.set({ "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" }).type("image/jpeg").send(bytes);
      } catch (error) {
        if (error.code === "ENOENT") throw missing;
        throw error;
      }
    });

  return router;
}
