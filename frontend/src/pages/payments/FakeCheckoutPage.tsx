import { useNavigate, useSearchParams } from "react-router";
import { api } from "../../api/client.ts";
import { Alert, Button, Card, ErrorAlert, PageTitle } from "../../components/ui.tsx";
import { formatMoney } from "../../lib/format.ts";
import type { PaymentStatus } from "../../lib/transaction-types.ts";
import { useAsync } from "../../lib/useAsync.ts";
import { useSubmit } from "../../lib/useSubmit.ts";

// Stands in for the PayMongo checkout page when the API runs without a PayMongo key. "Pay" plays PayMongo's
// webhook through the same handler, so the rest of the flow behaves as it would with real test payments.
export function FakeCheckoutPage() {
  const [search] = useSearchParams();
  const navigate = useNavigate();
  const paymentId = search.get("payment");
  const payment = useAsync(() => api.get<PaymentStatus>(`/payments/${paymentId}`), [paymentId]);
  const action = useSubmit();

  async function pay() {
    if (await action.run(() => api.post(`/payments/${paymentId}/simulate-paid`)))
      navigate(`/payments/result?payment=${paymentId}`);
  }

  return (
    <div className="mx-auto max-w-md space-y-6">
      <PageTitle>Test checkout</PageTitle>
      <Alert kind="info">
        Local test checkout. No PayMongo key is set, so no real or test charge is made.
      </Alert>
      <ErrorAlert error={payment.error ?? action.error} />
      {payment.data && (
        <Card className="space-y-4">
          <p className="text-2xl font-semibold">{formatMoney(payment.data.PaymentAmount)}</p>
          <p className="text-sm text-gray-500">
            Payment #{payment.data.PaymentID}, status {payment.data.PaymentStatus}
          </p>
          <div className="flex gap-2">
            <Button disabled={action.pending || payment.data.PaymentStatus !== "PENDING"} onClick={pay}>
              Pay
            </Button>
            <Button
              variant="secondary"
              onClick={() => navigate(`/invoices/${payment.data!.InvoiceID}?cancelled=1`)}
            >
              Cancel
            </Button>
          </div>
        </Card>
      )}
    </div>
  );
}
