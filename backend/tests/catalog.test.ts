import { describe, expect, it } from "vitest";
import { getPool } from "../src/db/pool.ts";
import { execute, queryOne } from "../src/db/query.ts";
import { api, auditRows, createAndLogin, createService, createUser } from "./helpers.ts";

describe("public catalog", () => {
  it("lists active services and hides inactive ones and those in inactive categories", async () => {
    const active = await createService();
    const inactive = await createService({ active: false });
    const hiddenCategory = await createService({ categoryActive: false });

    const response = await api().get("/api/catalog/services");
    const ids = response.body.map((row: { ServiceID: number }) => row.ServiceID);

    expect(response.status).toBe(200);
    expect(ids).toContain(active.serviceId);
    expect(ids).not.toContain(inactive.serviceId);
    expect(ids).not.toContain(hiddenCategory.serviceId);
    expect((await api().get(`/api/catalog/services/${inactive.serviceId}`)).status).toBe(404);
    expect((await api().get(`/api/catalog/services/${active.serviceId}`)).body.BasePrice).toBe("5000.00");
  });

  it("lists only active categories", async () => {
    const hidden = await createService({ categoryActive: false });

    const response = await api().get("/api/catalog/categories");

    expect(response.body.some((row: { CategoryID: number }) => row.CategoryID === hidden.categoryId)).toBe(
      false,
    );
  });
});

describe("catalog management", () => {
  it("lets a manager create a category and a service, with audit rows", async () => {
    const manager = await createAndLogin("MANAGER");

    const category = await manager.agent
      .post("/api/services/categories")
      .send({ categoryName: `Weddings ${Date.now()}`, description: "Full day" });
    const service = await manager.agent.post("/api/services").send({
      categoryId: category.body.categoryId,
      serviceName: "Wedding Gold",
      basePrice: "45000",
      pricingType: "STARTING_AT",
    });
    const publicView = await api().get(`/api/catalog/services/${service.body.serviceId}`);

    expect(category.status).toBe(201);
    expect(service.status).toBe(201);
    expect(publicView.body).toMatchObject({ BasePrice: "45000.00", PricingType: "STARTING_AT" });
    expect((await auditRows("SERVICE_CATEGORIES", "CREATE", category.body.categoryId)).length).toBe(1);
    expect((await auditRows("SERVICES", "CREATE", service.body.serviceId)).length).toBe(1);
  });

  it("refuses a duplicate category name", async () => {
    const manager = await createAndLogin("MANAGER");
    const name = `Duplicate ${Date.now()}`;
    await manager.agent.post("/api/services/categories").send({ categoryName: name });

    const second = await manager.agent.post("/api/services/categories").send({ categoryName: name });

    expect(second.status).toBe(409);
  });

  it("audits a price change with the old and new price", async () => {
    const manager = await createAndLogin("MANAGER");
    const { categoryId, serviceId } = await createService({ price: "5000.00" });

    const response = await manager.agent
      .put(`/api/services/${serviceId}`)
      .send({ categoryId, serviceName: "Renamed", basePrice: "5500.50", pricingType: "FIXED" });
    const audit = (await auditRows("SERVICES", "PRICE_CHANGE", serviceId))[0] as unknown as {
      OldValues: { basePrice: string };
      NewValues: { basePrice: string };
    };

    expect(response.status).toBe(200);
    expect(audit.OldValues.basePrice).toBe("5000.00");
    expect(audit.NewValues.basePrice).toBe("5500.50");
  });

  it("rejects invalid prices", async () => {
    const manager = await createAndLogin("MANAGER");
    const { categoryId } = await createService();

    const negative = await manager.agent
      .post("/api/services")
      .send({ categoryId, serviceName: "Bad", basePrice: "-5", pricingType: "FIXED" });
    const tooPrecise = await manager.agent
      .post("/api/services")
      .send({ categoryId, serviceName: "Bad", basePrice: "5.555", pricingType: "FIXED" });

    expect(negative.status).toBe(400);
    expect(tooPrecise.status).toBe(400);
  });

  it("keeps a deactivated service on an existing booking with its snapshot", async () => {
    const manager = await createAndLogin("MANAGER");
    const customer = await createUser("CUSTOMER");
    const { serviceId } = await createService({ price: "5000.00" });
    const booking = await execute(
      getPool(),
      `INSERT INTO BOOKINGS (CustomerID, ServiceID, BookingType, EventType, EventDate, PreferredStartTime,
         PreferredEndTime, EventLocation, ServiceNameSnapshot, ServicePriceSnapshot)
       VALUES (?, ?, 'CATALOG', 'Birthday', '2027-05-01', '10:00', '12:00', 'Taguig', 'Service snapshot', '5000.00')`,
      [customer.customerId, serviceId],
    );

    const off = await manager.agent.patch(`/api/services/${serviceId}/status`).send({ isActive: false });
    await manager.agent
      .put(`/api/services/${serviceId}`)
      .send({
        categoryId: (await createService()).categoryId,
        serviceName: "Changed",
        basePrice: "9999",
        pricingType: "FIXED",
      });
    const kept = await queryOne<{
      ServiceID: number;
      ServiceNameSnapshot: string;
      ServicePriceSnapshot: string;
    }>(
      getPool(),
      "SELECT ServiceID, ServiceNameSnapshot, ServicePriceSnapshot FROM BOOKINGS WHERE BookingID = ?",
      [booking.insertId],
    );
    const publicList = await api().get("/api/catalog/services");

    expect(off.status).toBe(200);
    expect(kept).toEqual({
      ServiceID: serviceId,
      ServiceNameSnapshot: "Service snapshot",
      ServicePriceSnapshot: "5000.00",
    });
    expect(publicList.body.some((row: { ServiceID: number }) => row.ServiceID === serviceId)).toBe(false);
    expect((await auditRows("SERVICES", "DEACTIVATE", serviceId)).length).toBe(1);
  });

  it("does not let customers or employees change the catalog", async () => {
    const { serviceId, categoryId } = await createService();
    for (const role of ["CUSTOMER", "EMPLOYEE"]) {
      const { agent } = await createAndLogin(role);
      const responses = await Promise.all([
        agent.post("/api/services/categories").send({ categoryName: "Nope" }),
        agent
          .put(`/api/services/${serviceId}`)
          .send({ categoryId, serviceName: "x", basePrice: "1", pricingType: "FIXED" }),
        agent.patch(`/api/services/${serviceId}/status`).send({ isActive: false }),
        agent.get("/api/services"),
      ]);
      expect(responses.map((response) => response.status)).toEqual([403, 403, 403, 403]);
    }
    expect((await api().post("/api/services/categories").send({ categoryName: "Anon" })).status).toBe(401);
  });

  it("shows managers inactive services too", async () => {
    const manager = await createAndLogin("MANAGER");
    const inactive = await createService({ active: false });

    const response = await manager.agent.get("/api/services");

    expect(response.body.some((row: { ServiceID: number }) => row.ServiceID === inactive.serviceId)).toBe(
      true,
    );
  });
});
