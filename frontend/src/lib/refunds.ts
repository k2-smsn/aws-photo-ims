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
