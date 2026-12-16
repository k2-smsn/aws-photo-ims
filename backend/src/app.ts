import express, { type Express, type RequestHandler } from "express";
import helmet from "helmet";
import { getConfig } from "./config/env.ts";
import { apiLimiter } from "./middleware/api-limit.ts";
import { errorHandler, notFoundHandler } from "./middleware/error-handler.ts";
import { requestLogger } from "./middleware/request-logger.ts";
import { requireSameOrigin } from "./middleware/same-origin.ts";
import { adminRouter } from "./modules/admin/routes.ts";
import { authRouter } from "./modules/auth/routes.ts";
import { bookingsRouter } from "./modules/bookings/routes.ts";
import { manageCatalogRouter, publicCatalogRouter } from "./modules/catalog/routes.ts";
import { employeeRequestsRouter } from "./modules/employee-requests/routes.ts";
import { healthRouter } from "./modules/health/routes.ts";
import { cancellationsRouter, transactionCancellationsRouter } from "./modules/cancellations/routes.ts";
import { auditRouter } from "./modules/audit/routes.ts";
import { reportsRouter } from "./modules/reports/routes.ts";
import { feedbackRouter, transactionFeedbackRouter } from "./modules/feedback/routes.ts";
import { notificationsRouter } from "./modules/notifications/routes.ts";
import { supportRouter } from "./modules/support/routes.ts";
import { deliveriesRouter, jobDeliveriesRouter } from "./modules/deliveries/routes.ts";
import { jobsRouter } from "./modules/jobs/routes.ts";
import { refundTicketsRouter } from "./modules/refunds/routes.ts";
import { localStorageRouter } from "./modules/storage/routes.ts";
import { invoicePaymentsRouter, paymentsRouter, paymentTicketsRouter } from "./modules/payments/routes.ts";
import { webhooksRouter } from "./modules/payments/webhook-routes.ts";
import { invoicesRouter, transactionsRouter } from "./modules/transactions/routes.ts";

// Builds the Express application without starting a server, so tests can call it through supertest.
export function createApp(): Express {
  const app = express();
  addBaseMiddleware(app);
  addRawBodyRoutes(app);
  app.use("/api", requireSameOrigin);
  app.use(express.json({ limit: "1mb" }));
  addRoutes(app);
  addErrorHandling(app);
  return app;
}

function addBaseMiddleware(app: Express): void {
  app.disable("x-powered-by");
  app.set("trust proxy", getConfig().TRUST_PROXY_HOPS);
  app.use(helmet());
  app.use(denyBrowserFeatures);
  if (getConfig().NODE_ENV !== "test") app.use(requestLogger);
  app.use("/api", apiLimiter.middleware);
}

// Helmet leaves out `Permissions-Policy`. The API never needs the camera, microphone, location or payment APIs,
// so the header turns them off for anything it serves.
const denyBrowserFeatures: RequestHandler = (_req, res, next) => {
  res.setHeader("Permissions-Policy", PERMISSIONS_POLICY);
  next();
};

const PERMISSIONS_POLICY = "camera=(), microphone=(), geolocation=(), payment=(), usb=()";

// Webhooks verify signatures on the exact bytes received and local uploads arrive as raw bytes, so both are
// mounted before the JSON parser. Both are exempt from the cross-site check: PayMongo calls from its servers, and
// a local upload is the browser sending to a signed link.
function addRawBodyRoutes(app: Express): void {
  app.use("/api/webhooks", webhooksRouter);
  if (getConfig().STORAGE_DRIVER === "local") app.use("/api/storage", localStorageRouter);
}

function addRoutes(app: Express): void {
  app.use("/api/health", healthRouter);
  app.use("/api/auth", authRouter);
  app.use("/api/employee-requests", employeeRequestsRouter);
  app.use("/api/admin", adminRouter);
  app.use("/api/catalog", publicCatalogRouter);
  app.use("/api/services", manageCatalogRouter);
  app.use("/api/bookings", bookingsRouter);
  app.use("/api/transactions", transactionsRouter);
  app.use("/api/invoices", invoicesRouter);
  app.use("/api/invoices", invoicePaymentsRouter);
  app.use("/api/payments", paymentsRouter);
  app.use("/api/payment-tickets", paymentTicketsRouter);
  app.use("/api/jobs", jobsRouter);
  app.use("/api/jobs", jobDeliveriesRouter);
  app.use("/api/deliveries", deliveriesRouter);
  app.use("/api/transactions", transactionCancellationsRouter);
  app.use("/api/cancellations", cancellationsRouter);
  app.use("/api/refund-tickets", refundTicketsRouter);
  app.use("/api/support-tickets", supportRouter);
  app.use("/api/transactions", transactionFeedbackRouter);
  app.use("/api/feedback", feedbackRouter);
  app.use("/api/notifications", notificationsRouter);
  app.use("/api/reports", reportsRouter);
  app.use("/api/audit-logs", auditRouter);
}

function addErrorHandling(app: Express): void {
  app.use("/api", notFoundHandler);
  app.use(errorHandler);
}
