import { fromCentavos, toCentavos } from "./money.ts";
import type { RefundTicket } from "./transaction-types.ts";

// Money that went back to the customer: refunds that succeeded.
export function refundedTotal(tickets: RefundTicket[]): string {
  const centavos = tickets
    .filter((ticket) => ticket.RefundStatus === "SUCCEEDED")
    .reduce((sum, ticket) => sum + toCentavos(ticket.RequestedAmount), 0);
  return fromCentavos(centavos);
}

// Simulated PayMongo refunds carry a `TEST-REFUND-` reference and are labelled as test mode.
export function isTestRefund(ticket: RefundTicket): boolean {
  return ticket.RefundReference?.startsWith("TEST-REFUND-") ?? false;
}

// What a refund that is not finished yet waits on, for a line under its status. Null when nothing is open.
export function refundProgressNote(ticket: RefundTicket, audience: "staff" | "customer"): string | null {
  if (ticket.RefundStatus === "FAILED")
    return audience === "staff"
      ? "PayMongo did not complete this refund. Retry it, or hand the money over in cash and record the receipt."
      : "The refund did not go through yet. The studio will try again or return the money another way.";
  if (ticket.RefundStatus === "PENDING" && ticket.RefundReference)
    return "PayMongo is processing this refund. The status updates by itself within a few minutes.";
  return null;
}
