import { Router } from "express";
import { z } from "zod";
import { getPool } from "../../db/pool.ts";
import { idParamSchema, requiredText } from "../../lib/schemas.ts";
import { getAuth, requireAuth, requirePermission } from "../../middleware/auth.ts";
import { parseBody, parseParams, parseQuery } from "../../middleware/validate.ts";
import { listSupportStaff, listSupportTickets } from "./repo.ts";
import {
  addMessage,
  assignTicket,
  closeTicket,
  getTicketDetail,
  openTicket,
  resolveTicket,
} from "./service.ts";

// SUPPORT ROUTES
export const supportRouter = Router();
supportRouter.use(requireAuth);

const SUPPORT_ROLES = ["support.create.own", "support.handle.assigned", "support.manage"];
const newTicketSchema = z.object({
  subject: requiredText(200),
  description: requiredText(5000),
  transactionId: z.number().int().positive().nullish(),
});
const messageSchema = z.object({ message: requiredText(5000) });
const assignSchema = z.object({ userId: z.number().int().positive() });
const filterSchema = z.object({ status: z.enum(["OPEN", "IN_PROGRESS", "RESOLVED", "CLOSED"]).optional() });

supportRouter.post("/", requirePermission("support.create.own"), async (req, res) => {
  const body = parseBody(req, newTicketSchema);
  res
    .status(201)
    .json({
      ticketId: await openTicket(getAuth(req), { ...body, transactionId: body.transactionId ?? null }),
    });
});

supportRouter.get("/mine", requirePermission("support.create.own"), async (req, res) => {
  res.json(await listSupportTickets(getPool(), { customerId: getAuth(req).customerId ?? -1 }));
});

supportRouter.get(
  "/assigned",
  requirePermission("support.handle.assigned", "support.manage"),
  async (req, res) => {
    res.json(
      await listSupportTickets(getPool(), {
        assignedTo: getAuth(req).userId,
        ...parseQuery(req, filterSchema),
      }),
    );
  },
);

supportRouter.get("/staff", requirePermission("support.manage"), async (_req, res) => {
  res.json(await listSupportStaff(getPool()));
});

supportRouter.get("/", requirePermission("support.manage"), async (req, res) => {
  res.json(await listSupportTickets(getPool(), parseQuery(req, filterSchema)));
});

supportRouter.get("/:id", requirePermission(...SUPPORT_ROLES), async (req, res) => {
  res.json(await getTicketDetail(getAuth(req), parseParams(req, idParamSchema).id));
});

supportRouter.post("/:id/messages", requirePermission(...SUPPORT_ROLES), async (req, res) => {
  await addMessage(getAuth(req), parseParams(req, idParamSchema).id, parseBody(req, messageSchema).message);
  res.status(201).json({ message: "Message sent" });
});

supportRouter.post("/:id/assign", requirePermission("support.manage"), async (req, res) => {
  await assignTicket(getAuth(req), parseParams(req, idParamSchema).id, parseBody(req, assignSchema).userId);
  res.json({ message: "Ticket assigned" });
});

supportRouter.post(
  "/:id/resolve",
  requirePermission("support.handle.assigned", "support.manage"),
  async (req, res) => {
    await resolveTicket(getAuth(req), parseParams(req, idParamSchema).id);
    res.json({ message: "Ticket resolved" });
  },
);

supportRouter.post("/:id/close", requirePermission("support.create.own"), async (req, res) => {
  await closeTicket(getAuth(req), parseParams(req, idParamSchema).id);
  res.json({ message: "Ticket closed" });
});
