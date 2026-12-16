import { useState, type FormEvent } from "react";
import { Form } from "../../components/form.tsx";
import { useDialog } from "../../components/dialog-context.ts";
import { api } from "../../api/client.ts";
import { PriceTag } from "../../components/PriceTag.tsx";
import {
  Button,
  Card,
  ErrorAlert,
  Field,
  Input,
  PageTitle,
  Select,
  Table,
  Td,
  TextArea,
} from "../../components/ui.tsx";
import type { Category, Service } from "../../lib/catalog-types.ts";
import { useAsync } from "../../lib/useAsync.ts";
import { useSubmit } from "../../lib/useSubmit.ts";

interface ServiceForm {
  categoryId: string;
  serviceName: string;
  description: string;
  basePrice: string;
  pricingType: "FIXED" | "STARTING_AT";
}

const EMPTY_SERVICE: ServiceForm = {
  categoryId: "",
  serviceName: "",
  description: "",
  basePrice: "",
  pricingType: "FIXED",
};

export function CatalogManagePage() {
  const categories = useAsync(() => api.get<Category[]>("/services/categories"));
  const services = useAsync(() => api.get<Service[]>("/services"));
  const action = useSubmit();
  const [editing, setEditing] = useState<number | "new" | null>(null);

  async function reloadAll() {
    await Promise.all([categories.reload(), services.reload()]);
  }

  async function toggleService(service: Service) {
    await action.run(() =>
      api.patch(`/services/${service.ServiceID}/status`, { isActive: !service.IsActive }),
    );
    await services.reload();
  }

  return (
    <div className="space-y-8">
      <PageTitle action={<Button onClick={() => setEditing("new")}>New service</Button>}>
        Service catalog
      </PageTitle>
      <ErrorAlert error={action.error ?? services.error ?? categories.error} />
      {editing !== null && (
        <ServiceEditor
          categories={categories.data ?? []}
          service={editing === "new" ? null : (services.data?.find((s) => s.ServiceID === editing) ?? null)}
          onDone={async () => {
            setEditing(null);
            await services.reload();
          }}
        />
      )}
      <Table headers={["Service", "Category", "Price", "Status", ""]} loading={services.loading}>
        {services.data?.map((service) => (
          <tr key={service.ServiceID} className={service.IsActive ? "" : "text-snow-400"}>
            <Td>{service.ServiceName}</Td>
            <Td>{service.CategoryName}</Td>
            <Td>
              <PriceTag price={service.BasePrice} pricingType={service.PricingType} />
            </Td>
            <Td>{service.IsActive ? "Active" : "Inactive"}</Td>
            <Td className="space-x-2 whitespace-nowrap">
              <Button variant="secondary" onClick={() => setEditing(service.ServiceID)}>
                Edit
              </Button>
              <Button
                variant={service.IsActive ? "danger" : "secondary"}
                onClick={() => toggleService(service)}
              >
                {service.IsActive ? "Deactivate" : "Activate"}
              </Button>
            </Td>
          </tr>
        ))}
      </Table>
      <CategoryManager categories={categories.data} loading={categories.loading} onChanged={reloadAll} />
    </div>
  );
}

function ServiceEditor({
  categories,
  service,
  onDone,
}: {
  categories: Category[];
  service: Service | null;
  onDone: () => Promise<void>;
}) {
  const [form, setForm] = useState<ServiceForm>(
    service
      ? {
          categoryId: String(service.CategoryID),
          serviceName: service.ServiceName,
          description: service.Description ?? "",
          basePrice: service.BasePrice,
          pricingType: service.PricingType,
        }
      : EMPTY_SERVICE,
  );
  const { pending, error, run } = useSubmit();

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const body = { ...form, categoryId: Number(form.categoryId) };
    const saved = await run(() =>
      service ? api.put(`/services/${service.ServiceID}`, body) : api.post("/services", body),
    );
    if (saved) await onDone();
  }

  return (
    <Card>
      <h2 className="mb-4 text-lg font-semibold">
        {service ? `Edit ${service.ServiceName}` : "New service"}
      </h2>
      <Form error={error} className="grid gap-4 sm:grid-cols-2" onSubmit={onSubmit}>
        <div className="sm:col-span-2">
          <ErrorAlert error={error} />
        </div>
        <Field label="Name">
          <Input
            name="serviceName"
            maxLength={150}
            required
            value={form.serviceName}
            onChange={(e) => setForm({ ...form, serviceName: e.target.value })}
          />
        </Field>
        <Field label="Category">
          <Select
            name="categoryId"
            required
            value={form.categoryId}
            onChange={(e) => setForm({ ...form, categoryId: e.target.value })}
          >
            <option value="">Choose...</option>
            {categories.map((category) => (
              <option key={category.CategoryID} value={category.CategoryID}>
                {category.CategoryName}
                {category.IsActive ? "" : " (inactive)"}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Price (PHP)">
          <Input
            name="basePrice"
            maxLength={12}
            pattern="\d+(\.\d{1,2})?"
            title="An amount such as 1500 or 1500.00"
            required
            inputMode="decimal"
            value={form.basePrice}
            onChange={(e) => setForm({ ...form, basePrice: e.target.value })}
          />
        </Field>
        <Field label="Pricing">
          <Select
            value={form.pricingType}
            onChange={(e) => setForm({ ...form, pricingType: e.target.value as ServiceForm["pricingType"] })}
          >
            <option value="FIXED">Fixed price</option>
            <option value="STARTING_AT">Starting price (needs a quotation)</option>
          </Select>
        </Field>
        <div className="sm:col-span-2">
          <Field label="Description">
            <TextArea
              name="description"
              maxLength={5000}
              rows={4}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
            />
          </Field>
        </div>
        <div className="space-x-2 sm:col-span-2">
          <Button type="submit" disabled={pending}>
            Save
          </Button>
          <Button type="button" variant="secondary" onClick={() => void onDone()}>
            Cancel
          </Button>
        </div>
      </Form>
    </Card>
  );
}

function CategoryManager({
  categories,
  loading,
  onChanged,
}: {
  categories: Category[] | undefined;
  loading: boolean;
  onChanged: () => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const action = useSubmit();
  const dialog = useDialog();

  async function create(event: FormEvent) {
    event.preventDefault();
    if (await action.run(() => api.post("/services/categories", { categoryName: name, description }))) {
      setName("");
      setDescription("");
      await onChanged();
    }
  }

  async function rename(category: Category) {
    const categoryName = await dialog.prompt({
      title: "Rename category",
      label: "New category name",
      maxLength: 100,
      defaultValue: category.CategoryName,
      required: true,
      confirmLabel: "Rename",
    });
    if (!categoryName) return;
    await action.run(() =>
      api.put(`/services/categories/${category.CategoryID}`, {
        categoryName,
        description: category.Description,
      }),
    );
    await onChanged();
  }

  async function toggle(category: Category) {
    await action.run(() =>
      api.patch(`/services/categories/${category.CategoryID}/status`, { isActive: !category.IsActive }),
    );
    await onChanged();
  }

  return (
    <section className="space-y-4">
      <h2 className="text-lg font-semibold">Categories</h2>
      <ErrorAlert error={action.error} />
      <Form error={action.error} className="flex flex-wrap items-end gap-3" onSubmit={create}>
        <Field label="Name">
          <Input
            name="categoryName"
            required
            maxLength={100}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
        <Field label="Description">
          <Input
            name="description"
            maxLength={500}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </Field>
        <Button type="submit" variant="secondary">
          Add category
        </Button>
      </Form>
      <Table headers={["Category", "Description", "Status", ""]} loading={loading}>
        {categories?.map((category) => (
          <tr key={category.CategoryID} className={category.IsActive ? "" : "text-snow-400"}>
            <Td>{category.CategoryName}</Td>
            <Td>{category.Description}</Td>
            <Td>{category.IsActive ? "Active" : "Inactive"}</Td>
            <Td className="space-x-2 whitespace-nowrap">
              <Button variant="secondary" onClick={() => rename(category)}>
                Rename
              </Button>
              <Button variant={category.IsActive ? "danger" : "secondary"} onClick={() => toggle(category)}>
                {category.IsActive ? "Deactivate" : "Activate"}
              </Button>
            </Td>
          </tr>
        ))}
      </Table>
    </section>
  );
}
