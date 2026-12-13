import { useState } from "react";
import { Link } from "react-router";
import { api } from "../../api/client.ts";
import { PriceTag } from "../../components/PriceTag.tsx";
import { Card, ErrorAlert, PageTitle, Select } from "../../components/ui.tsx";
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
    <div className="space-y-6">
      <PageTitle
        action={
          <Select value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
            <option value="">All categories</option>
            {categories.data?.map((category) => (
              <option key={category.CategoryID} value={category.CategoryID}>
                {category.CategoryName}
              </option>
            ))}
          </Select>
        }
      >
        Services
      </PageTitle>
      <ErrorAlert error={services.error ?? categories.error} />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {services.data?.map((service) => (
          <Card key={service.ServiceID} className="flex flex-col gap-2">
            <span className="text-xs uppercase tracking-wide text-gray-500">{service.CategoryName}</span>
            <h2 className="text-lg font-semibold">{service.ServiceName}</h2>
            <p className="line-clamp-3 flex-1 text-sm text-gray-600">{service.Description}</p>
            <PriceTag price={service.BasePrice} pricingType={service.PricingType} />
            <Link to={`/services/${service.ServiceID}`} className="text-sm text-blue-700 underline">
              View details
            </Link>
          </Card>
        ))}
      </div>
      {services.data?.length === 0 && <p className="text-gray-500">No services in this category yet.</p>}
      <Card>
        <h2 className="font-semibold">Need something else?</h2>
        <p className="text-sm text-gray-600">
          Describe what you need and we will prepare a quotation.{" "}
          <Link to="/bookings/new?type=custom" className="text-blue-700 underline">
            Send a custom request
          </Link>
        </p>
      </Card>
    </div>
  );
}
