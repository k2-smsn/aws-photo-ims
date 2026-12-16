import { useState } from "react";
import { Link } from "react-router";
import { api } from "../../api/client.ts";
import { useCanBook } from "../../auth/useCanBook.ts";
import { PriceTag } from "../../components/PriceTag.tsx";
import { Card, ErrorAlert, Loading, PageTitle, Select } from "../../components/ui.tsx";
import type { Category, Service } from "../../lib/catalog-types.ts";
import { useAsync } from "../../lib/useAsync.ts";

export function CatalogPage() {
  const [categoryId, setCategoryId] = useState("");
  const categories = useAsync(() => api.get<Category[]>("/catalog/categories"));
  const services = useAsync(
    () => api.get<Service[]>(`/catalog/services${categoryId ? `?categoryId=${categoryId}` : ""}`),
    [categoryId],
  );

  return (
    <div className="space-y-8">
      <PageTitle
        action={
          <div className="w-56">
            <Select aria-label="Category" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
              <option value="">All categories</option>
              {categories.data?.map((category) => (
                <option key={category.CategoryID} value={category.CategoryID}>
                  {category.CategoryName}
                </option>
              ))}
            </Select>
          </div>
        }
      >
        Services
      </PageTitle>
      <ErrorAlert error={services.error ?? categories.error} />
      {!services.data && services.loading && <Loading />}
      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {services.data?.map((service) => (
          <ServiceCard key={service.ServiceID} service={service} />
        ))}
      </div>
      {services.data?.length === 0 && <p className="text-snow-500">No services in this category yet.</p>}
      <CustomRequest />
    </div>
  );
}

function ServiceCard({ service }: { service: Service }) {
  return (
    <Link
      to={`/services/${service.ServiceID}`}
      className="group relative flex flex-col gap-3 overflow-hidden rounded-2xl border border-white/80 bg-white/90 p-6 shadow-soft ring-1 ring-snow-200/70 transition duration-200 hover:-translate-y-0.5 hover:shadow-lift"
    >
      <span
        className="absolute inset-x-0 top-0 h-1 bg-linear-to-r from-glacier-400 via-glacier-300 to-dusk-300"
        aria-hidden="true"
      />
      <span className="text-xs font-semibold uppercase tracking-[0.2em] text-dusk-700">
        {service.CategoryName}
      </span>
      <h2 className="font-display text-xl font-semibold text-snow-900">{service.ServiceName}</h2>
      <p className="line-clamp-3 flex-1 text-sm leading-relaxed text-snow-600">{service.Description}</p>
      <div className="flex items-center justify-between border-t border-snow-100 pt-3">
        <span className="text-snow-900">
          <PriceTag price={service.BasePrice} pricingType={service.PricingType} />
        </span>
        <span className="text-sm font-medium text-glacier-700 group-hover:underline">View details</span>
      </div>
    </Link>
  );
}

function CustomRequest() {
  const canBook = useCanBook();
  if (!canBook) return null;
  return (
    <Card className="flex flex-wrap items-center justify-between gap-4 bg-linear-to-r from-dusk-50 via-white to-glacier-50">
      <div>
        <h2 className="font-display text-xl font-semibold text-snow-900">Need something else?</h2>
        <p className="text-sm text-snow-600">Describe what you need and we will prepare a quotation.</p>
      </div>
      <Link to="/bookings/new?type=custom" className="link text-sm">
        Send a custom request
      </Link>
    </Card>
  );
}
