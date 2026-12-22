import express from "express";
import morgan from "morgan";
import accountsRoutes from "./modules/admin/routes/accounts.routes.js";
import setupRoutes from "./modules/admin/routes/setup.routes.js";
import { campusRecordsRoutes, deskRecordsRoutes } from "./modules/admin/routes/records.routes.js";
import { authenticate, requireRole } from "./middleware/auth.js";
import { errorHandler, notFound } from "./middleware/errors.js";
import { requestId } from "./middleware/request-id.js";
import authRoutes from "./modules/auth/routes/auth.routes.js";
import accountLookupRoutes from "./modules/directory/routes/account-lookup.routes.js";
import deskFoundItemRoutes from "./modules/found-items/routes/desk-found-item.routes.js";
import foundItemRoutes from "./modules/found-items/routes/found-item.routes.js";
import lostRequestRoutes from "./modules/lost-requests/routes/lost-request.routes.js";
import referenceRoutes from "./modules/reference-data/routes/reference.routes.js";
import { createUploadRouter } from "./modules/uploads/routes/uploads.routes.js";
import claimsRoutes from "./modules/claims/routes/claims.routes.js";
import handoversRoutes from "./modules/handovers/routes/handovers.routes.js";

import activityRoutes from "./modules/reporter-activity/routes/activity.routes.js";
import matchingRoutes from "./modules/matching/routes/matching.routes.js";

morgan.token("path", (req) => req.originalUrl.split("?", 1)[0]);

export function createApp({ photoStore } = {}) {
  const app = express();

  app.disable("x-powered-by");
  app.set("trust proxy", 1);
  app.use(requestId);
  app.use(morgan(":method :path :status :response-time ms requestId=:res[x-request-id]"));
  app.use(express.json({ limit: "1mb" }));
  app.use("/api/v1", authRoutes);
  app.use("/api/v1", lostRequestRoutes);
  app.use("/api/v1", claimsRoutes);
  app.use("/api/v1", handoversRoutes);
  app.use("/api/v1", matchingRoutes);
  app.use("/api/v1", activityRoutes);
  app.use("/api/v1", foundItemRoutes);
  app.use("/api/v1", accountLookupRoutes);
  app.use("/api/v1", deskFoundItemRoutes);
  app.use("/api/v1", referenceRoutes);
  app.use("/api/v1", createUploadRouter({ store: photoStore }));

  app.use("/api/v1/super", authenticate, requireRole("SUPER_ADMIN"), accountsRoutes, setupRoutes, campusRecordsRoutes);
  app.use("/api/v1", deskRecordsRoutes);

  app.get("/health", (_req, res) => {
    res.status(200).json({ data: { status: "ok" } });
  });

  app.use(notFound);
  app.use(errorHandler);
  return app;
}

const app = createApp();
export default app;
