import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createApp } from "../src/app.js";
import { seedIfEmpty } from "../src/db/seed.js";
import { createRepositories } from "../src/repositories/factory.js";

const TEST_SECRET = "test-secret-minimum-32-characters-long";

async function setupTestApp() {
  const repos = createRepositories({ dialect: "memory" });
  await repos.init();
  await seedIfEmpty(repos);
  return createApp(repos, TEST_SECRET);
}

async function login(app: ReturnType<typeof createApp>, phone: string, pin: string) {
  const res = await app.request("/api/v1/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ phone, pin }),
  });
  assert.equal(res.status, 200);
  return (await res.json()) as {
    token: string;
    user: { id: string; role: string; tenantId: string | null };
  };
}

describe("AquaFlow Multi-Tenant SaaS API", () => {
  it("enforces strict RBAC across driver, owner, and superadmin", async () => {
    const app = await setupTestApp();
    const driver = await login(app, "9820000002", "2222");
    const owner = await login(app, "9820000001", "1111");
    const superAdmin = await login(app, "9999999999", "0000");

    // Driver cannot access Owner Dashboard or SaaS Admin
    const driverToOwner = await app.request("/api/v1/owner/dashboard", {
      headers: { authorization: `Bearer ${driver.token}` },
    });
    assert.equal(driverToOwner.status, 403);

    const driverToSaas = await app.request("/api/v1/saas/overview", {
      headers: { authorization: `Bearer ${driver.token}` },
    });
    assert.equal(driverToSaas.status, 403);

    // Owner can access Owner Dashboard, but NOT SaaS Admin
    const ownerToDash = await app.request("/api/v1/owner/dashboard", {
      headers: { authorization: `Bearer ${owner.token}` },
    });
    assert.equal(ownerToDash.status, 200);

    const ownerToSaas = await app.request("/api/v1/saas/overview", {
      headers: { authorization: `Bearer ${owner.token}` },
    });
    assert.equal(ownerToSaas.status, 403);

    // SuperAdmin accesses SaaS Overview
    const adminOverview = await app.request("/api/v1/saas/overview", {
      headers: { authorization: `Bearer ${superAdmin.token}` },
    });
    assert.equal(adminOverview.status, 200);
    const overviewData = (await adminOverview.json()) as { kpis: { mrr: number } };
    assert.equal(overviewData.kpis.mrr, 200); // 1 active tenant @ ₹200/mo
  });

  it("handles swipe left (delivered), quantity 2, rollback, walk-in, and QR payment", async () => {
    const app = await setupTestApp();
    const driver = await login(app, "9820000002", "2222");
    const owner = await login(app, "9820000001", "1111");

    // 1. Load Driver Route
    const routeRes = await app.request("/api/v1/driver/route", {
      headers: { authorization: `Bearer ${driver.token}` },
    });
    assert.equal(routeRes.status, 200);
    const route = (await routeRes.json()) as {
      vanStockRemaining: number;
      cards: Array<{ delivery: { id: string }; customer: { id: string; name: string } }>;
    };
    assert.equal(route.cards.length, 4);

    // 2. Swipe Left (Delivered 2 gallons instead of 1)
    const firstCard = route.cards[0];
    const swipeRes = await app.request("/api/v1/driver/swipe", {
      method: "POST",
      headers: {
        authorization: `Bearer ${driver.token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        deliveryId: firstCard.delivery.id,
        status: "delivered",
        deliveredQty: 2,
        emptyReturned: 2,
        clientTxId: "tx-swipe-1",
      }),
    });
    assert.equal(swipeRes.status, 200);

    // 3. Rollback accidental swipe
    const rollbackRes = await app.request("/api/v1/driver/rollback", {
      method: "POST",
      headers: {
        authorization: `Bearer ${driver.token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ deliveryId: firstCard.delivery.id }),
    });
    assert.equal(rollbackRes.status, 200);

    // Verify back to pending
    const routeAfterUndo = (await (
      await app.request("/api/v1/driver/route", {
        headers: { authorization: `Bearer ${driver.token}` },
      })
    ).json()) as { cards: Array<{ delivery: { status: string } }> };
    assert.equal(routeAfterUndo.cards[0].delivery.status, "pending");

    // 4. Create Walk-In Random Sale (2 gallons + ₹100 jar deposit = ₹180)
    const walkinRes = await app.request("/api/v1/driver/walkin", {
      method: "POST",
      headers: {
        authorization: `Bearer ${driver.token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        qty: 2,
        hasJarDeposit: true,
        paymentMode: "walkin_qr",
        spot: "Bus Stand Gate",
        clientTxId: "tx-walkin-1",
      }),
    });
    assert.equal(walkinRes.status, 201);
    const walkinData = (await walkinRes.json()) as { payment: { amount: number } };
    assert.equal(walkinData.payment.amount, 180);

    // 5. Record Daily QR payment & verify Owner Dashboard updates live
    const payRes = await app.request("/api/v1/driver/payment", {
      method: "POST",
      headers: {
        authorization: `Bearer ${driver.token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        customerId: firstCard.customer.id,
        deliveryId: firstCard.delivery.id,
        mode: "daily_qr",
        amount: 80,
        clientTxId: "tx-pay-1",
      }),
    });
    assert.equal(payRes.status, 201);

    const dashRes = await app.request("/api/v1/owner/dashboard", {
      headers: { authorization: `Bearer ${owner.token}` },
    });
    assert.equal(dashRes.status, 200);
    const dash = (await dashRes.json()) as {
      kpis: { gallonsDelivered: number; totalCollected: number; qrCollected: number };
    };
    assert.equal(dash.kpis.gallonsDelivered, 2);
    assert.equal(dash.kpis.totalCollected, 260);
    assert.equal(dash.kpis.qrCollected, 260);
  });

  it("locks tenant access when superadmin suspends subscription", async () => {
    const app = await setupTestApp();
    const superAdmin = await login(app, "9999999999", "0000");
    const driver = await login(app, "9820000002", "2222");

    // Suspend Ganga Pure Water
    const suspendRes = await app.request(
      "/api/v1/saas/tenants/tenant-ganga-01/subscription",
      {
        method: "PATCH",
        headers: {
          authorization: `Bearer ${superAdmin.token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ subStatus: "suspended" }),
      }
    );
    assert.equal(suspendRes.status, 200);

    // Driver is immediately blocked
    const blockedRoute = await app.request("/api/v1/driver/route", {
      headers: { authorization: `Bearer ${driver.token}` },
    });
    assert.equal(blockedRoute.status, 403);
    const body = (await blockedRoute.json()) as { error: string };
    assert.equal(body.error, "SUBSCRIPTION_SUSPENDED");
  });

  it("works identically on SQLite repository (swappable DB verification)", async () => {
    const repos = createRepositories({
      dialect: "sqlite",
      sqliteUrl: ":memory:",
    });
    try {
      await repos.init();
      await seedIfEmpty(repos);
      const app = createApp(repos, TEST_SECRET);

      const owner = await login(app, "9820000001", "1111");
      const dashRes = await app.request("/api/v1/owner/dashboard", {
        headers: { authorization: `Bearer ${owner.token}` },
      });
      assert.equal(dashRes.status, 200);
      const dash = (await dashRes.json()) as { kpis: { pendingStops: number } };
      assert.equal(dash.kpis.pendingStops, 4);
    } finally {
      await repos.close();
    }
  });

  it("supports owner driver management, tenant settings, and SaaS +30d renewal", async () => {
    const app = await setupTestApp();
    const owner = await login(app, "9820000001", "1111");
    const superAdmin = await login(app, "9999999999", "0000");

    // 1. Owner adds a new driver and lists drivers
    const addDriver = await app.request("/api/v1/owner/drivers", {
      method: "POST",
      headers: {
        authorization: `Bearer ${owner.token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ name: "Manoj Driver", phone: "9820000099", pin: "5555" }),
    });
    assert.equal(addDriver.status, 201);

    const listDrivers = await app.request("/api/v1/owner/drivers", {
      headers: { authorization: `Bearer ${owner.token}` },
    });
    assert.equal(listDrivers.status, 200);
    const driversBody = (await listDrivers.json()) as { drivers: Array<{ id: string; phone: string }> };
    assert.equal(driversBody.drivers.length, 2);

    // 2. Owner updates gallon price and UPI ID
    const patchSettings = await app.request("/api/v1/owner/settings", {
      method: "PATCH",
      headers: {
        authorization: `Bearer ${owner.token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ pricePerGallon: 45, upiId: "newganga@upi" }),
    });
    assert.equal(patchSettings.status, 200);
    const settingsBody = (await patchSettings.json()) as {
      tenant: { pricePerGallon: number; upiId: string };
    };
    assert.equal(settingsBody.tenant.pricePerGallon, 45);
    assert.equal(settingsBody.tenant.upiId, "newganga@upi");

    // 3. SuperAdmin renews Himalaya Aqua (+30 days @ ₹200) -> status becomes active & MRR rises to ₹400
    const renewRes = await app.request("/api/v1/saas/tenants/tenant-himalaya-02/renew", {
      method: "POST",
      headers: {
        authorization: `Bearer ${superAdmin.token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ days: 30, amount: 200, referenceNote: "UPI-200-HIM" }),
    });
    assert.equal(renewRes.status, 200);

    const overview = (await (
      await app.request("/api/v1/saas/overview", {
        headers: { authorization: `Bearer ${superAdmin.token}` },
      })
    ).json()) as { kpis: { mrr: number; activeTenants: number } };
    assert.equal(overview.kpis.activeTenants, 2);
    assert.equal(overview.kpis.mrr, 400);
  });

  it("supports multiple drivers per supplier with separate targets, assigned deliveries, and owner who-sold-what breakdown", async () => {
    const app = await setupTestApp();
    const owner = await login(app, "9820000001", "1111");
    const driver1 = await login(app, "9820000002", "2222");

    // 1. Owner creates a second driver assigned to Zone B
    const createDr2 = await app.request("/api/v1/owner/drivers", {
      method: "POST",
      headers: {
        authorization: `Bearer ${owner.token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        name: "Raju Driver 2",
        phone: "9820000088",
        pin: "6666",
        area: "Zone B Market",
      }),
    });
    assert.equal(createDr2.status, 201);
    const dr2Body = (await createDr2.json()) as { driver: { id: string; area: string | null } };
    assert.equal(dr2Body.driver.area, "Zone B Market");

    const driver2 = await login(app, "9820000088", "6666");

    // 2. Owner creates a customer assigned to driver1 and another assigned to driver2
    const c1Res = await app.request("/api/v1/owner/customers", {
      method: "POST",
      headers: {
        authorization: `Bearer ${owner.token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        name: "Zone A Shop",
        phone: "9811111111",
        address: "Zone A Road",
        landmark: "Gate 1",
        billingType: "daily",
        defaultQty: 3,
        assignedDriverId: driver1.user.id,
      }),
    });
    assert.equal(c1Res.status, 201);

    const c2Res = await app.request("/api/v1/owner/customers", {
      method: "POST",
      headers: {
        authorization: `Bearer ${owner.token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        name: "Zone B Cafe",
        phone: "9822222222",
        address: "Zone B Market",
        landmark: "Main Gate",
        billingType: "daily",
        defaultQty: 5,
        assignedDriverId: driver2.user.id,
      }),
    });
    assert.equal(c2Res.status, 201);

    // 3. Driver 1 sees Zone A Shop (and unassigned stops), NOT Zone B Cafe
    const route1 = (await (
      await app.request("/api/v1/driver/route", {
        headers: { authorization: `Bearer ${driver1.token}` },
      })
    ).json()) as {
      driverArea: string | null;
      routePlannedGallons: number;
      cards: Array<{ delivery: { id: string }; customer: { name: string } | null }>;
    };
    assert.equal(route1.driverArea, "Main Route");
    assert.ok(route1.cards.some((c) => c.customer?.name === "Zone A Shop"));
    assert.ok(!route1.cards.some((c) => c.customer?.name === "Zone B Cafe"));

    // 4. Driver 2 sees Zone B Cafe (NOT Zone A Shop)
    const route2 = (await (
      await app.request("/api/v1/driver/route", {
        headers: { authorization: `Bearer ${driver2.token}` },
      })
    ).json()) as {
      driverArea: string | null;
      routePlannedGallons: number;
      cards: Array<{ delivery: { id: string }; customer: { name: string } | null }>;
    };
    assert.equal(route2.driverArea, "Zone B Market");
    assert.equal(route2.routePlannedGallons, 12); // 5 (Zone B Cafe) + 7 (4 unassigned seeded stops)
    assert.ok(route2.cards.some((c) => c.customer?.name === "Zone B Cafe"));
    assert.ok(!route2.cards.some((c) => c.customer?.name === "Zone A Shop"));

    // 5. Driver 1 delivers Zone A Shop (3 gal, ₹120 cash) + Driver 2 delivers Zone B Cafe (5 gal, ₹200 QR) & walk-in (2 gal, ₹80 cash)
    const zoneAStop = route1.cards.find((c) => c.customer?.name === "Zone A Shop")!;
    await app.request("/api/v1/driver/swipe", {
      method: "POST",
      headers: { authorization: `Bearer ${driver1.token}`, "content-type": "application/json" },
      body: JSON.stringify({
        deliveryId: zoneAStop.delivery.id,
        status: "delivered",
        deliveredQty: 3,
        emptyReturned: 3,
      }),
    });
    await app.request("/api/v1/driver/payment", {
      method: "POST",
      headers: { authorization: `Bearer ${driver1.token}`, "content-type": "application/json" },
      body: JSON.stringify({
        customerId: (await c1Res.json() as { customer: { id: string } }).customer.id,
        deliveryId: zoneAStop.delivery.id,
        mode: "daily_cash",
        amount: 120,
      }),
    });

    const zoneBStop = route2.cards.find((c) => c.customer?.name === "Zone B Cafe")!;
    await app.request("/api/v1/driver/swipe", {
      method: "POST",
      headers: { authorization: `Bearer ${driver2.token}`, "content-type": "application/json" },
      body: JSON.stringify({
        deliveryId: zoneBStop.delivery.id,
        status: "delivered",
        deliveredQty: 5,
        emptyReturned: 4,
      }),
    });
    await app.request("/api/v1/driver/payment", {
      method: "POST",
      headers: { authorization: `Bearer ${driver2.token}`, "content-type": "application/json" },
      body: JSON.stringify({
        customerId: (await c2Res.json() as { customer: { id: string } }).customer.id,
        deliveryId: zoneBStop.delivery.id,
        mode: "daily_qr",
        amount: 200,
      }),
    });
    await app.request("/api/v1/driver/walkin", {
      method: "POST",
      headers: { authorization: `Bearer ${driver2.token}`, "content-type": "application/json" },
      body: JSON.stringify({
        qty: 2,
        hasJarDeposit: false,
        paymentMode: "walkin_cash",
        spot: "Market Corner",
      }),
    });

    // 6. Owner Dashboard shows exact per-driver breakdown (who sold what)
    const dash = (await (
      await app.request("/api/v1/owner/dashboard", {
        headers: { authorization: `Bearer ${owner.token}` },
      })
    ).json()) as {
      driverStats: Array<{
        driverId: string;
        driverName: string;
        area: string | null;
        routeStopsTotal: number;
        routeStopsDone: number;
        routePlannedGallons: number;
        routeGallons: number;
        walkInGallons: number;
        totalGallons: number;
        cashCollected: number;
        qrCollected: number;
        totalCollected: number;
        salesItems: Array<{ customerName: string; qty: number; amount: number }>;
      }>;
    };

    const s1 = dash.driverStats.find((d) => d.driverId === driver1.user.id)!;
    assert.equal(s1.area, "Main Route");
    assert.equal(s1.routeGallons, 3);
    assert.equal(s1.walkInGallons, 0);
    assert.equal(s1.cashCollected, 120);
    assert.equal(s1.qrCollected, 0);
    assert.equal(s1.salesItems.length, 1);
    assert.equal(s1.salesItems[0].customerName, "Zone A Shop");

    const s2 = dash.driverStats.find((d) => d.driverId === driver2.user.id)!;
    assert.equal(s2.area, "Zone B Market");
    assert.equal(s2.routeStopsTotal, 1);
    assert.equal(s2.routeStopsDone, 1);
    assert.equal(s2.routePlannedGallons, 5);
    assert.equal(s2.routeGallons, 5);
    assert.equal(s2.walkInGallons, 2);
    assert.equal(s2.totalGallons, 7);
    assert.equal(s2.cashCollected, 80);
    assert.equal(s2.qrCollected, 200);
    assert.equal(s2.totalCollected, 280);
    assert.equal(s2.salesItems.length, 2);
  });

  it("allows every user role to edit their basic profile and rejects duplicate phone numbers", async () => {
    const app = await setupTestApp();
    const driver = await login(app, "9820000002", "2222");
    const owner = await login(app, "9820000001", "1111");
    const superAdmin = await login(app, "9999999999", "0000");

    // 1. Driver updates name, phone, area, and PIN
    const driverUpdate = await app.request("/api/v1/auth/profile", {
      method: "PATCH",
      headers: {
        authorization: `Bearer ${driver.token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        name: "Sanjay Kumar",
        phone: "9820000077",
        area: "Station Road",
        pin: "7777",
      }),
    });
    assert.equal(driverUpdate.status, 200);
    const driverBody = (await driverUpdate.json()) as {
      token: string;
      user: { name: string; phone: string; area: string | null };
    };
    assert.equal(driverBody.user.name, "Sanjay Kumar");
    assert.equal(driverBody.user.phone, "9820000077");
    assert.equal(driverBody.user.area, "Station Road");

    // Driver can log in with updated phone & PIN
    await login(app, "9820000077", "7777");

    // 2. Owner updates name; duplicate phone is rejected with 409
    const dupPhone = await app.request("/api/v1/auth/profile", {
      method: "PATCH",
      headers: {
        authorization: `Bearer ${owner.token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ phone: "9820000077" }),
    });
    assert.equal(dupPhone.status, 409);

    const ownerUpdate = await app.request("/api/v1/auth/profile", {
      method: "PATCH",
      headers: {
        authorization: `Bearer ${owner.token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ name: "Ramesh Patel" }),
    });
    assert.equal(ownerUpdate.status, 200);
    const ownerBody = (await ownerUpdate.json()) as { user: { name: string } };
    assert.equal(ownerBody.user.name, "Ramesh Patel");

    // 3. SuperAdmin updates name
    const adminUpdate = await app.request("/api/v1/auth/profile", {
      method: "PATCH",
      headers: {
        authorization: `Bearer ${superAdmin.token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ name: "Chief Admin" }),
    });
    assert.equal(adminUpdate.status, 200);
    const adminBody = (await adminUpdate.json()) as { user: { name: string } };
    assert.equal(adminBody.user.name, "Chief Admin");
  });
});
