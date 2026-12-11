import express from "express";
import { errorHandler, notFound } from "./middleware/errors.js";
import { requestId } from "./middleware/request-id.js";
import authRoutes from "./modules/auth/routes/auth.routes.js";

export function createApp() {
  const app = express();

  app.disable("x-powered-by");
  app.set("trust proxy", 1);
  app.use(requestId);
  app.use(express.json({ limit: "1mb" }));
  app.use("/api/v1", authRoutes);

  app.get("/health", (_req, res) => {
    res.status(200).json({ data: { status: "ok" } });
  });

  app.use(notFound);
  app.use(errorHandler);
  return app;
}

const app = createApp();
export default app;
