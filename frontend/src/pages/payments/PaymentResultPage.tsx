import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { api } from "../../api/client.ts";
import { Alert, Card, ErrorAlert, PageTitle } from "../../components/ui.tsx";
import { formatMoney } from "../../lib/format.ts";
import type { PaymentStatus } from "../../lib/transaction-types.ts";

const POLL_MS = 2000;
const GIVE_UP_AFTER_MS = 120000;

// Where PayMongo sends the customer after paying. The payment only counts once the webhook marks it PAID, so this
// page asks for the status every few seconds instead of trusting the redirect.
export function PaymentResultPage() {
  const [search] = useSearchParams();
  const paymentId = search.get("payment");
  const { payment, error, timedOut } = usePaymentStatus(paymentId);

  return (
    <div className="mx-auto max-w-lg space-y-6">
      <PageTitle>Payment</PageTitle>
      <ErrorAlert error={error} />
      <Card className="space-y-3">
        {!payment || payment.PaymentStatus === "PENDING" ? (
          <p>
            {timedOut
              ? "Still waiting for PayMongo to confirm the payment. Check your invoice again in a few minutes."
              : "Processing your payment. This page updates on its own."}
          </p>
        ) : payment.PaymentStatus === "PAID" ? (
          <Alert kind="success">Payment of {formatMoney(payment.PaymentAmount)} received. Thank you!</Alert>
        ) : (
          <Alert kind="error">
            This payment is {payment.PaymentStatus.toLowerCase()}. Nothing was applied to the invoice.
          </Alert>
        )}
        {payment && (
          <Link to={`/invoices/${payment.InvoiceID}`} className="text-blue-700 underline">
            Back to the invoice
          </Link>
        )}
      </Card>
    </div>
  );
}

function usePaymentStatus(paymentId: string | null) {
  const [payment, setPayment] = useState<PaymentStatus>();
  const [error, setError] = useState<unknown>(null);
  const [timedOut, setTimedOut] = useState(false);

  useEffect(() => {
    if (!paymentId) return;
    const startedAt = Date.now();
    let timer: number | undefined;
    let stopped = false;
    const check = async () => {
      try {
        const status = await api.get<PaymentStatus>(`/payments/${paymentId}`);
        if (stopped) return;
        setPayment(status);
        if (status.PaymentStatus !== "PENDING") return;
      } catch (caught) {
        if (!stopped) setError(caught);
        return;
      }
      if (Date.now() - startedAt > GIVE_UP_AFTER_MS) setTimedOut(true);
      else timer = window.setTimeout(check, POLL_MS);
    };
    void check();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [paymentId]);

  return { payment, error, timedOut };
}
