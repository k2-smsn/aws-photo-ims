import express, { type Express } from "express";
import helmet from "helmet";
import { getConfig } from "./config/env.ts";
import { errorHandler, notFoundHandler } from "./middleware/error-handler.ts";
import { requestLogger } from "./middleware/request-logger.ts";
import { healthRouter } from "./modules/health/routes.ts";

// Builds the Express application without starting a server, so tests can call it through supertest.
export function createApp(): Express {
  const app = express();
  addBaseMiddleware(app);
  addRoutes(app);
  addErrorHandling(app);
  return app;
}

function addBaseMiddleware(app: Express): void {
  app.disable("x-powered-by");
  app.set("trust proxy", 1);
  app.use(helmet());
  if (getConfig().NODE_ENV !== "test") app.use(requestLogger);
  app.use(express.json({ limit: "1mb" }));
}

function addRoutes(app: Express): void {
  app.use("/api/health", healthRouter);
}

function addErrorHandling(app: Express): void {
  app.use("/api", notFoundHandler);
  app.use(errorHandler);
}
