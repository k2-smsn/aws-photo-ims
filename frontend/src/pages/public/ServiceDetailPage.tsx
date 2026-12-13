import { Link, useParams } from "react-router";
import { api } from "../../api/client.ts";
import { useCanBook } from "../../auth/useCanBook.ts";
import { PriceTag } from "../../components/PriceTag.tsx";
import { buttonClass, Card, ErrorAlert, PageTitle } from "../../components/ui.tsx";
import type { Service } from "../../lib/catalog-types.ts";
import { useAsync } from "../../lib/useAsync.ts";

export function ServiceDetailPage() {
  const { id } = useParams();
  const service = useAsync(() => api.get<Service>(`/catalog/services/${id}`), [id]);
  const canBook = useCanBook();

  if (service.error) return <ErrorAlert error={service.error} />;
  if (!service.data) return <p className="text-snow-500">Loading...</p>;
  const { data } = service;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Link to="/services" className="link text-sm">
        All services
      </Link>
      <div>
        <span className="text-xs font-semibold uppercase tracking-[0.2em] text-dusk-700">
          {data.CategoryName}
        </span>
        <PageTitle>{data.ServiceName}</PageTitle>
      </div>
      <Card className="space-y-6">
        <p className="whitespace-pre-line leading-relaxed text-snow-700">{data.Description}</p>
        <div className="flex flex-wrap items-center justify-between gap-4 border-t border-snow-200 pt-6">
          <div>
            <p className="font-display text-2xl text-snow-900">
              <PriceTag price={data.BasePrice} pricingType={data.PricingType} />
            </p>
            {data.PricingType === "STARTING_AT" && (
              <p className="mt-1 text-sm text-snow-500">
                The final price is set in a quotation after we review your booking.
              </p>
            )}
          </div>
          {canBook && (
            <Link
              to={`/bookings/new?serviceId=${data.ServiceID}`}
              className={buttonClass("primary", "px-6 py-3")}
            >
              Book this service
            </Link>
          )}
        </div>
      </Card>
    </div>
  );
}
