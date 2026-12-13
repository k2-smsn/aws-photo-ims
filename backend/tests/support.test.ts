import { describe, expect, it } from "vitest";
import { getPool } from "../src/db/pool.ts";
import { queryOne } from "../src/db/query.ts";
import { createAndLogin, createApprovedBooking, createJobInPostProcessing } from "./helpers.ts";

async function supportStatus(ticketId: number): Promise<string> {
  const row = await queryOne<{ TicketStatus: string }>(
    getPool(),
    "SELECT TicketStatus FROM SUPPORT_TICKETS WHERE SupportTicketID = ?",
    [ticketId],
  );
  return row!.TicketStatus;
}

async function openTicket() {
  const customer = await createAndLogin("CUSTOMER");
  const manager = await createAndLogin("MANAGER");
  const response = await customer.agent
    .post("/api/support-tickets")
    .send({ subject: "Album question", description: "How many pages?" });
  expect(response.status).toBe(201);
  return { customer, manager, ticketId: response.body.ticketId as number };
}

describe("support tickets", () => {
  it("lets only the customer, the assignee and managers read a ticket", async () => {
    const { customer, manager, ticketId } = await openTicket();
    const assignee = await createAndLogin("EMPLOYEE");
    const otherEmployee = await createAndLogin("EMPLOYEE");
    const otherCustomer = await createAndLogin("CUSTOMER");

    const beforeAssign = await assignee.agent.get(`/api/support-tickets/${ticketId}`);
    await manager.agent.post(`/api/support-tickets/${ticketId}/assign`).send({ userId: assignee.userId });
    const reads = await Promise.all([
      customer.agent.get(`/api/support-tickets/${ticketId}`),
      assignee.agent.get(`/api/support-tickets/${ticketId}`),
      manager.agent.get(`/api/support-tickets/${ticketId}`),
      otherEmployee.agent.get(`/api/support-tickets/${ticketId}`),
      otherCustomer.agent.get(`/api/support-tickets/${ticketId}`),
    ]);
    const othersReply = await otherEmployee.agent
      .post(`/api/support-tickets/${ticketId}/messages`)
      .send({ message: "Hi" });

    expect(beforeAssign.status).toBe(404);
    expect(reads.map((response) => response.status)).toEqual([200, 200, 200, 404, 404]);
    expect(othersReply.status).toBe(404);
    expect(await supportStatus(ticketId)).toBe("IN_PROGRESS");
  });

  it("runs a conversation through resolve, reopen and close", async () => {
    const { customer, manager, ticketId } = await openTicket();
    const assignee = await createAndLogin("EMPLOYEE");
    await manager.agent.post(`/api/support-tickets/${ticketId}/assign`).send({ userId: assignee.userId });

    await assignee.agent.post(`/api/support-tickets/${ticketId}/messages`).send({ message: "Twenty pages." });
    const customerResolve = await customer.agent.post(`/api/support-tickets/${ticketId}/resolve`);
    await assignee.agent.post(`/api/support-tickets/${ticketId}/resolve`);
    const resolved = await supportStatus(ticketId);
    await customer.agent
      .post(`/api/support-tickets/${ticketId}/messages`)
      .send({ message: "Can I get thirty?" });
    const reopened = await supportStatus(ticketId);
    await customer.agent.post(`/api/support-tickets/${ticketId}/close`);
    const afterClose = await assignee.agent
      .post(`/api/support-tickets/${ticketId}/messages`)
      .send({ message: "Late reply" });
    const detail = await customer.agent.get(`/api/support-tickets/${ticketId}`);

    expect(customerResolve.status).toBe(403);
    expect(resolved).toBe("RESOLVED");
    expect(reopened).toBe("IN_PROGRESS");
    expect(afterClose.body.error.code).toBe("TICKET_CLOSED");
    expect(detail.body.messages.map((message: { MessageContent: string }) => message.MessageContent)).toEqual(
      ["Twenty pages.", "Can I get thirty?"],
    );
    expect(detail.body.ticket.TicketStatus).toBe("CLOSED");
  });

  it("refuses assignment to someone who cannot handle tickets, and a link to another customer's transaction", async () => {
    const { manager, ticketId } = await openTicket();
    const customer = await createAndLogin("CUSTOMER");
    const { transactionId } = await createApprovedBooking();

    const badAssignee = await manager.agent
      .post(`/api/support-tickets/${ticketId}/assign`)
      .send({ userId: customer.userId });
    const foreignLink = await customer.agent
      .post("/api/support-tickets")
      .send({ subject: "x", description: "y", transactionId });

    expect(badAssignee.body.error.code).toBe("CANNOT_HANDLE");
    expect(foreignLink.status).toBe(404);
  });

  it("lists tickets for each side", async () => {
    const { customer, manager, ticketId } = await openTicket();
    const assignee = await createAndLogin("EMPLOYEE");
    await manager.agent.post(`/api/support-tickets/${ticketId}/assign`).send({ userId: assignee.userId });

    const mine = await customer.agent.get("/api/support-tickets/mine");
    const assigned = await assignee.agent.get("/api/support-tickets/assigned");
    const all = await manager.agent.get("/api/support-tickets").query({ status: "IN_PROGRESS" });
    const denied = await assignee.agent.get("/api/support-tickets");

    for (const list of [mine, assigned, all]) {
      expect(list.body.some((row: { SupportTicketID: number }) => row.SupportTicketID === ticketId)).toBe(
        true,
      );
    }
    expect(denied.status).toBe(403);
  });
});

describe("feedback", () => {
  it("accepts one rating per completed transaction from its customer", async () => {
    const job = await createJobInPostProcessing();
    const other = await createAndLogin("CUSTOMER");
    const early = await job.customer.agent
      .post(`/api/transactions/${job.jobId}/feedback`)
      .send({ rating: 5 });
    await job.employee.agent
      .post(`/api/jobs/${job.jobId}/deliveries`)
      .send({ deliveryUrl: "https://drive.example.com/a" });
    const delivery = await queryOne<{ DeliveryID: number }>(
      getPool(),
      "SELECT DeliveryID FROM DELIVERIES WHERE TransactionID = ?",
      [job.jobId],
    );
    await job.manager.agent
      .post(`/api/deliveries/${delivery!.DeliveryID}/release`)
      .send({ override: true, reason: "Trusted" });

    const foreign = await other.agent.post(`/api/transactions/${job.jobId}/feedback`).send({ rating: 1 });
    const outOfRange = await job.customer.agent
      .post(`/api/transactions/${job.jobId}/feedback`)
      .send({ rating: 6 });
    const first = await job.customer.agent
      .post(`/api/transactions/${job.jobId}/feedback`)
      .send({ rating: 5, comment: "Lovely photos" });
    const second = await job.customer.agent
      .post(`/api/transactions/${job.jobId}/feedback`)
      .send({ rating: 4 });
    const detail = await job.customer.agent.get(`/api/bookings/${job.bookingId}`);
    const managerList = await job.manager.agent.get("/api/feedback");

    expect(early.body.error.code).toBe("NOT_COMPLETED");
    expect(foreign.status).toBe(404);
    expect(outOfRange.status).toBe(400);
    expect(first.status).toBe(201);
    expect(second.body.error.code).toBe("FEEDBACK_EXISTS");
    expect(detail.body.feedback).toMatchObject({ Rating: 5, Comment: "Lovely photos" });
    expect(managerList.body.some((row: { TransactionID: number }) => row.TransactionID === job.jobId)).toBe(
      true,
    );
  });
});

describe("notifications", () => {
  it("counts unread notifications and marks them read, only for their owner", async () => {
    const { customer, manager, ticketId } = await openTicket();
    await manager.agent.post(`/api/support-tickets/${ticketId}/messages`).send({ message: "We will check." });
    await manager.agent.post(`/api/support-tickets/${ticketId}/resolve`);

    const list = await customer.agent.get("/api/notifications");
    const first = list.body.items[0].NotificationID as number;
    const byOther = await manager.agent.post(`/api/notifications/${first}/read`);
    const stillUnread = await customer.agent.get("/api/notifications/unread-count");
    const readOne = await customer.agent.post(`/api/notifications/${first}/read`);
    await customer.agent.post("/api/notifications/read-all");
    const after = await customer.agent.get("/api/notifications").query({ unreadOnly: "true" });

    expect(list.body.unreadCount).toBe(2);
    expect(byOther.status).toBe(200);
    expect(stillUnread.body.unreadCount).toBe(2);
    expect(readOne.body.unreadCount).toBe(1);
    expect(after.body).toEqual({ unreadCount: 0, items: [] });
  });
});
