import { Link, useParams } from "react-router";
import { api } from "../../api/client.ts";
import { PriceTag } from "../../components/PriceTag.tsx";
import { Card, ErrorAlert, PageTitle } from "../../components/ui.tsx";
import type { Service } from "../../lib/catalog-types.ts";
import { useAsync } from "../../lib/useAsync.ts";

export function ServiceDetailPage() {
  const { id } = useParams();
  const service = useAsync(() => api.get<Service>(`/catalog/services/${id}`), [id]);

  if (service.error) return <ErrorAlert error={service.error} />;
  if (!service.data) return <p className="text-gray-500">Loading...</p>;
  const { data } = service;

  return (
    <div className="space-y-6">
      <Link to="/services" className="text-sm text-blue-700 underline">
        All services
      </Link>
      <PageTitle>{data.ServiceName}</PageTitle>
      <Card className="space-y-4">
        <span className="text-xs uppercase tracking-wide text-gray-500">{data.CategoryName}</span>
        <p className="whitespace-pre-line text-gray-700">{data.Description}</p>
        <p className="text-xl">
          <PriceTag price={data.BasePrice} pricingType={data.PricingType} />
        </p>
        {data.PricingType === "STARTING_AT" && (
          <p className="text-sm text-gray-500">
            The final price is set in a quotation after we review your booking.
          </p>
        )}
        <Link
          to={`/bookings/new?serviceId=${data.ServiceID}`}
          className="inline-block rounded-md bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800"
        >
          Book this service
        </Link>
      </Card>
    </div>
  );
}
