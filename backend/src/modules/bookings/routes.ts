import { Router } from "express";
import { z } from "zod";
import { getPool } from "../../db/pool.ts";
import { moneySchema } from "../../lib/money.ts";
import { idParamSchema, optionalText, requiredText } from "../../lib/schemas.ts";
import { eventDateSchema, timeOfDaySchema } from "../../lib/time.ts";
import { getAuth, requireAuth, requirePermission } from "../../middleware/auth.ts";
import { parseBody, parseParams, parseQuery } from "../../middleware/validate.ts";
import { STAFF_BOOKING_PERMISSIONS } from "./access.ts";
import { createBooking, respondToQuotation, respondToSchedule, withdrawBooking } from "./customer-service.ts";
import { getBookingDetail } from "./detail.ts";
import { EVENT_TYPES } from "./event-types.ts";
import { createQuotation, sendQuotation } from "./quotation-service.ts";
import { listBookings } from "./repo.ts";
import { approveBooking, proposeSchedule, rejectBooking } from "./review-service.ts";

// BOOKING ROUTES
export const bookingsRouter = Router();
bookingsRouter.use(requireAuth);

const bookingSchema = z
  .object({
    bookingType: z.enum(["CATALOG", "CUSTOM"]),
    serviceId: z.coerce
      .number()
      .int()
      .positive()
      .nullish()
      .transform((value) => value ?? null),
    customRequestDescription: optionalText(5000),
    eventType: z.enum(EVENT_TYPES),
    eventDate: eventDateSchema,
    preferredStartTime: timeOfDaySchema,
    preferredEndTime: timeOfDaySchema,
    eventLocation: requiredText(255),
    participantCount: z.coerce
      .number()
      .int()
      .positive()
      .max(100000)
      .nullish()
      .transform((value) => value ?? null),
    customerInstructions: optionalText(5000),
  })
  .refine((value) => value.preferredEndTime > value.preferredStartTime, {
    path: ["preferredEndTime"],
    message: "The end time must be after the start time",
  })
  .refine((value) => value.bookingType !== "CATALOG" || value.serviceId !== null, {
    path: ["serviceId"],
    message: "Choose a service",
  })
  .refine((value) => value.bookingType !== "CUSTOM" || value.customRequestDescription !== null, {
    path: ["customRequestDescription"],
    message: "Describe what you need",
  });

const listQuerySchema = z.object({
  status: z
    .string()
    .regex(/^[A-Z_]{1,30}$/)
    .optional(),
  search: z
    .string()
    .trim()
    .max(100)
    .optional()
    .transform((value) => value || undefined),
});
const answerSchema = z.object({ accept: z.boolean(), reason: optionalText(500) });
const quotationParamsSchema = z.object({
  id: z.coerce.number().int().positive(),
  quotationId: z.coerce.number().int().positive(),
});
const rejectSchema = z.object({ reason: requiredText(500) });
const scheduleSchema = z
  .object({ eventDate: eventDateSchema, startTime: timeOfDaySchema, endTime: timeOfDaySchema })
  .refine((value) => value.endTime > value.startTime, {
    path: ["endTime"],
    message: "The end time must be after the start time",
  });
const quotationSchema = z.object({
  items: z
    .array(
      z.object({
        description: requiredText(255),
        quantity: z.coerce.number().int().positive().max(10000),
        unitPrice: moneySchema,
      }),
    )
    .min(1, "Add at least one item")
    .max(50),
});

bookingsRouter.post("/", requirePermission("booking.create.own"), async (req, res) => {
  const bookingId = await createBooking(getAuth(req), parseBody(req, bookingSchema));
  res.status(201).json({ bookingId });
});

bookingsRouter.get("/mine", requirePermission("booking.view.own"), async (req, res) => {
  const { status } = parseQuery(req, listQuerySchema);
  res.json(await listBookings(getPool(), { customerId: getAuth(req).customerId ?? -1, status }));
});

bookingsRouter.get("/", requirePermission(...STAFF_BOOKING_PERMISSIONS), async (req, res) => {
  res.json(await listBookings(getPool(), parseQuery(req, listQuerySchema)));
});

bookingsRouter.get("/:id", async (req, res) => {
  res.json(await getBookingDetail(getPool(), getAuth(req), parseParams(req, idParamSchema).id));
});

bookingsRouter.post("/:id/withdraw", requirePermission("booking.create.own"), async (req, res) => {
  await withdrawBooking(getAuth(req), parseParams(req, idParamSchema).id);
  res.json({ message: "Booking withdrawn" });
});

bookingsRouter.post("/:id/schedule/respond", requirePermission("schedule.respond.own"), async (req, res) => {
  await respondToSchedule(
    getAuth(req),
    parseParams(req, idParamSchema).id,
    parseBody(req, answerSchema).accept,
  );
  res.json({ message: "Answer saved" });
});

bookingsRouter.post(
  "/:id/quotations/:quotationId/respond",
  requirePermission("quotation.respond.own"),
  async (req, res) => {
    const { id, quotationId } = parseParams(req, quotationParamsSchema);
    const { accept, reason } = parseBody(req, answerSchema);
    await respondToQuotation(getAuth(req), id, quotationId, accept, reason);
    res.json({ message: "Answer saved" });
  },
);

bookingsRouter.post("/:id/approve", requirePermission("booking.review"), async (req, res) => {
  await approveBooking(getAuth(req).userId, parseParams(req, idParamSchema).id);
  res.json({ message: "Booking approved" });
});

bookingsRouter.post("/:id/reject", requirePermission("booking.review"), async (req, res) => {
  await rejectBooking(
    getAuth(req).userId,
    parseParams(req, idParamSchema).id,
    parseBody(req, rejectSchema).reason,
  );
  res.json({ message: "Booking rejected" });
});

bookingsRouter.post("/:id/propose-schedule", requirePermission("booking.review"), async (req, res) => {
  await proposeSchedule(
    getAuth(req).userId,
    parseParams(req, idParamSchema).id,
    parseBody(req, scheduleSchema),
  );
  res.json({ message: "Schedule proposed" });
});

bookingsRouter.post("/:id/quotations", requirePermission("quotation.manage"), async (req, res) => {
  const { items } = parseBody(req, quotationSchema);
  res.status(201).json(await createQuotation(getAuth(req).userId, parseParams(req, idParamSchema).id, items));
});

bookingsRouter.post("/quotations/:id/send", requirePermission("quotation.manage"), async (req, res) => {
  await sendQuotation(getAuth(req).userId, parseParams(req, idParamSchema).id);
  res.json({ message: "Quotation sent" });
});
