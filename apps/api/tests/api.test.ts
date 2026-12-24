import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createApp } from "../src/app.js";
import { seedIfEmpty } from "../src/db/seed.js";
import { createRepositories } from "../src/repositories/factory.js";

const TEST_SECRET = "test-secret-minimum-32-characters-long";

async function setupTestApp() {
  const repos = await createRepositories({ dialect: "memory" });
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
    const repos = await createRepositories({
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

  it("allows water dealer to edit driver details and super admin to edit agency, dealer, and driver", async () => {
    const app = await setupTestApp();
    const owner = await login(app, "9820000001", "1111");
    const driver = await login(app, "9820000002", "2222");
    const superAdmin = await login(app, "9999999999", "0000");

    // 1. Water dealer edits driver details (name, phone, area, pin)
    const dealerDriverRes = await app.request(`/api/v1/owner/drivers/${driver.user.id}`, {
      method: "PATCH",
      headers: {
        authorization: `Bearer ${owner.token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        name: "Sanjay Edited",
        phone: "9820000088",
        area: "Sector 5",
        pin: "8888",
      }),
    });
    assert.equal(dealerDriverRes.status, 200);
    const dealerDriverBody = (await dealerDriverRes.json()) as {
      driver: { id: string; name: string; phone: string; area: string | null };
    };
    assert.equal(dealerDriverBody.driver.name, "Sanjay Edited");
    assert.equal(dealerDriverBody.driver.phone, "9820000088");
    assert.equal(dealerDriverBody.driver.area, "Sector 5");

    // Driver can log in with updated phone & PIN
    const updatedDriver = await login(app, "9820000088", "8888");
    assert.equal(updatedDriver.user.id, driver.user.id);

    // Duplicate phone rejected with 409
    const dupDriverPhone = await app.request(`/api/v1/owner/drivers/${driver.user.id}`, {
      method: "PATCH",
      headers: {
        authorization: `Bearer ${owner.token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ phone: "9820000001" }),
    });
    assert.equal(dupDriverPhone.status, 409);

    // Driver cannot call superadmin edit endpoint
    const forbiddenSaas = await app.request(`/api/v1/saas/users/${driver.user.id}`, {
      method: "PATCH",
      headers: {
        authorization: `Bearer ${updatedDriver.token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ name: "Hacker" }),
    });
    assert.equal(forbiddenSaas.status, 403);

    // 2. Super admin lists agency users (owner + drivers)
    const usersRes = await app.request("/api/v1/saas/tenants/tenant-ganga-01/users", {
      headers: { authorization: `Bearer ${superAdmin.token}` },
    });
    assert.equal(usersRes.status, 200);
    const usersBody = (await usersRes.json()) as {
      users: Array<{ id: string; role: string; phone: string }>;
    };
    assert.ok(usersBody.users.some((u) => u.id === owner.user.id && u.role === "owner"));
    assert.ok(usersBody.users.some((u) => u.id === driver.user.id && u.role === "driver"));

    // 3. Super admin edits Water Dealer agency details
    const tenantPatchRes = await app.request("/api/v1/saas/tenants/tenant-ganga-01", {
      method: "PATCH",
      headers: {
        authorization: `Bearer ${superAdmin.token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        name: "Ganga Pure Water Pro",
        city: "Patna",
        upiId: "gangapro@upi",
        pricePerGallon: 45,
        vanStockDefault: 50,
        plan: "pro",
        subStatus: "active",
      }),
    });
    assert.equal(tenantPatchRes.status, 200);
    const tenantPatchBody = (await tenantPatchRes.json()) as {
      tenant: { name: string; city: string; pricePerGallon: number; plan: string };
    };
    assert.equal(tenantPatchBody.tenant.name, "Ganga Pure Water Pro");
    assert.equal(tenantPatchBody.tenant.city, "Patna");
    assert.equal(tenantPatchBody.tenant.pricePerGallon, 45);
    assert.equal(tenantPatchBody.tenant.plan, "pro");

    // 4. Super admin edits Water Dealer (owner) user & driver user
    const saasOwnerRes = await app.request(`/api/v1/saas/users/${owner.user.id}`, {
      method: "PATCH",
      headers: {
        authorization: `Bearer ${superAdmin.token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        name: "Ramesh Dealer",
        phone: "9820000099",
        pin: "9999",
      }),
    });
    assert.equal(saasOwnerRes.status, 200);
    const saasOwnerBody = (await saasOwnerRes.json()) as {
      user: { name: string; phone: string };
    };
    assert.equal(saasOwnerBody.user.name, "Ramesh Dealer");
    assert.equal(saasOwnerBody.user.phone, "9820000099");
    await login(app, "9820000099", "9999");

    const saasDriverRes = await app.request(`/api/v1/saas/users/${driver.user.id}`, {
      method: "PATCH",
      headers: {
        authorization: `Bearer ${superAdmin.token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        name: "Sanjay By Admin",
        area: "Main Chowk",
        isActive: false,
      }),
    });
    assert.equal(saasDriverRes.status, 200);
    const saasDriverBody = (await saasDriverRes.json()) as {
      user: { name: string; area: string | null; isActive: boolean };
    };
    assert.equal(saasDriverBody.user.name, "Sanjay By Admin");
    assert.equal(saasDriverBody.user.area, "Main Chowk");
    assert.equal(saasDriverBody.user.isActive, false);
  });

  it("creates 5 water dealers, each with 2 delivery partners and 5 customers, with full isolation", async () => {
    const app = await setupTestApp();
    const superAdmin = await login(app, "9999999999", "0000");

    const createdDealers: Array<{
      tenantId: string;
      name: string;
      ownerPhone: string;
      ownerPin: string;
      driverIds: string[];
      driverPhones: string[];
    }> = [];

    for (let d = 1; d <= 5; d++) {
      const ownerPhone = `98500${d}0001`;
      const ownerPin = `100${d}`;
      const onboardRes = await app.request("/api/v1/saas/tenants", {
        method: "POST",
        headers: {
          authorization: `Bearer ${superAdmin.token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          name: `Pure Drop Agency ${d}`,
          city: `Metro City ${d}`,
          upiId: `puredrop${d}@upi`,
          pricePerGallon: 35 + d * 5,
          plan: "growth",
          ownerName: `Dealer Owner ${d}`,
          ownerPhone,
          ownerPin,
        }),
      });
      assert.equal(onboardRes.status, 201);
      const onboardBody = (await onboardRes.json()) as {
        tenant: { id: string; name: string };
      };

      const owner = await login(app, ownerPhone, ownerPin);
      const driverIds: string[] = [];
      const driverPhones: string[] = [];

      // Create 2 delivery partners for this water dealer
      for (let p = 1; p <= 2; p++) {
        const drvPhone = `9851${d}0000${p}`;
        const drvRes = await app.request("/api/v1/owner/drivers", {
          method: "POST",
          headers: {
            authorization: `Bearer ${owner.token}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            name: `Partner ${d}-${p}`,
            phone: drvPhone,
            pin: "2222",
            area: `Zone ${d}-${p}`,
            dailyTarget: 35 + p * 5,
          }),
        });
        assert.equal(drvRes.status, 201);
        const drvBody = (await drvRes.json()) as { driver: { id: string } };
        driverIds.push(drvBody.driver.id);
        driverPhones.push(drvPhone);
      }

      // Create 5 customers for this water dealer (3 for partner 1, 2 for partner 2)
      for (let c = 1; c <= 5; c++) {
        const assignedDriverId = c <= 3 ? driverIds[0] : driverIds[1];
        const custRes = await app.request("/api/v1/owner/customers", {
          method: "POST",
          headers: {
            authorization: `Bearer ${owner.token}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            name: `Dealer ${d} Customer ${c}`,
            phone: `9852${d}0000${c}`,
            address: `Plot ${c}, Sector ${d}`,
            landmark: `Near Gate ${c}`,
            photoUrl: c % 2 === 0 ? "shop:amber" : "avatar:sky",
            billingType: c % 2 === 0 ? "monthly" : "daily",
            defaultQty: (c % 3) + 1,
            assignedDriverId,
          }),
        });
        assert.equal(custRes.status, 201);
      }

      createdDealers.push({
        tenantId: onboardBody.tenant.id,
        name: onboardBody.tenant.name,
        ownerPhone,
        ownerPin,
        driverIds,
        driverPhones,
      });
    }

    // Verify Super Admin sees all 5 new dealers (7 total with 2 seed dealers) with 2 drivers & 5 customers each
    const overviewRes = await app.request("/api/v1/saas/overview", {
      headers: { authorization: `Bearer ${superAdmin.token}` },
    });
    assert.equal(overviewRes.status, 200);
    const overviewBody = (await overviewRes.json()) as {
      kpis: { totalTenants: number };
      tenants: Array<{ id: string; driversCount: number; customersCount: number }>;
    };
    assert.equal(overviewBody.kpis.totalTenants, 7);

    for (const dealer of createdDealers) {
      const tenantSummary = overviewBody.tenants.find((t) => t.id === dealer.tenantId);
      assert.ok(tenantSummary);
      assert.equal(tenantSummary.driversCount, 2);
      assert.equal(tenantSummary.customersCount, 5);

      const owner = await login(app, dealer.ownerPhone, dealer.ownerPin);
      const dashRes = await app.request("/api/v1/owner/dashboard", {
        headers: { authorization: `Bearer ${owner.token}` },
      });
      assert.equal(dashRes.status, 200);
      const dashBody = (await dashRes.json()) as {
        cards: unknown[];
        driverStats: Array<{ driverId: string; assignedCustomersCount: number }>;
      };
      assert.equal(dashBody.cards.length, 5);

      // Driver 1 has 3 customers, Driver 2 has 2 customers
      const d1 = await login(app, dealer.driverPhones[0], "2222");
      const r1 = await app.request("/api/v1/driver/route", {
        headers: { authorization: `Bearer ${d1.token}` },
      });
      assert.equal(r1.status, 200);
      const r1Body = (await r1.json()) as { cards: unknown[] };
      assert.equal(r1Body.cards.length, 3);

      const d2 = await login(app, dealer.driverPhones[1], "2222");
      const r2 = await app.request("/api/v1/driver/route", {
        headers: { authorization: `Bearer ${d2.token}` },
      });
      assert.equal(r2.status, 200);
      const r2Body = (await r2.json()) as { cards: unknown[] };
      assert.equal(r2Body.cards.length, 2);
    }
  });

  it("supports cash payments (daily_cash & monthly_cash) and dealer QR image upload/removal", async () => {
    const app = await setupTestApp();
    const owner = await login(app, "9820000001", "1111");
    const driver = await login(app, "9820000002", "2222");

    // 1. Water dealer uploads custom payment QR image
    const qrDataUri = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
    const uploadRes = await app.request("/api/v1/owner/settings", {
      method: "PATCH",
      headers: {
        authorization: `Bearer ${owner.token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ qrImageUrl: qrDataUri }),
    });
    assert.equal(uploadRes.status, 200);
    const uploadBody = (await uploadRes.json()) as { tenant: { qrImageUrl: string | null } };
    assert.equal(uploadBody.tenant.qrImageUrl, qrDataUri);

    // Driver route receives uploaded QR image
    const routeRes = await app.request("/api/v1/driver/route", {
      headers: { authorization: `Bearer ${driver.token}` },
    });
    assert.equal(routeRes.status, 200);
    const routeBody = (await routeRes.json()) as {
      tenant: { qrImageUrl: string | null };
      cards: Array<{ customer: { id: string; billingType: string } | null; delivery: { id: string } }>;
    };
    assert.equal(routeBody.tenant.qrImageUrl, qrDataUri);

    // 2. Driver accepts daily_cash and monthly_cash payments
    const dailyStop = routeBody.cards.find((c) => c.customer?.billingType === "daily")!;
    const monthlyStop = routeBody.cards.find((c) => c.customer?.billingType === "monthly")!;

    const dailyCashRes = await app.request("/api/v1/driver/payment", {
      method: "POST",
      headers: {
        authorization: `Bearer ${driver.token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        customerId: dailyStop.customer!.id,
        deliveryId: dailyStop.delivery.id,
        mode: "daily_cash",
        amount: 40,
        clientTxId: "cash-1",
      }),
    });
    assert.equal(dailyCashRes.status, 201);

    const monthlyCashRes = await app.request("/api/v1/driver/payment", {
      method: "POST",
      headers: {
        authorization: `Bearer ${driver.token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        customerId: monthlyStop.customer!.id,
        deliveryId: monthlyStop.delivery.id,
        mode: "monthly_cash",
        amount: 1120,
        clientTxId: "cash-2",
      }),
    });
    assert.equal(monthlyCashRes.status, 201);

    // Owner dashboard reflects cash totals (qrCollected stays 0, cashCollected = 1160) and cleared monthly due
    const dashRes = await app.request("/api/v1/owner/dashboard", {
      headers: { authorization: `Bearer ${owner.token}` },
    });
    assert.equal(dashRes.status, 200);
    const dashBody = (await dashRes.json()) as {
      kpis: { totalCollected: number; qrCollected: number };
      driverStats: Array<{ driverId: string; cashCollected: number; qrCollected: number }>;
      cards: Array<{ customer: { id: string; monthlyGallonsDue: number } | null }>;
    };
    assert.equal(dashBody.kpis.totalCollected, 1160);
    assert.equal(dashBody.kpis.qrCollected, 0);
    const drvStat = dashBody.driverStats.find((d) => d.driverId === driver.user.id)!;
    assert.equal(drvStat.cashCollected, 1160);
    assert.equal(drvStat.qrCollected, 0);
    const updatedMonthlyCust = dashBody.cards.find((c) => c.customer?.id === monthlyStop.customer!.id);
    assert.equal(updatedMonthlyCust?.customer?.monthlyGallonsDue, 0);

    // 3. Water dealer can remove QR image to fall back to auto UPI QR
    const clearRes = await app.request("/api/v1/owner/settings", {
      method: "PATCH",
      headers: {
        authorization: `Bearer ${owner.token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ qrImageUrl: null }),
    });
    assert.equal(clearRes.status, 200);
    const clearBody = (await clearRes.json()) as { tenant: { qrImageUrl: string | null } };
    assert.equal(clearBody.tenant.qrImageUrl, null);

    // 4. Control Panel (superadmin) can onboard & edit an agency with a custom QR image
    const superAdmin = await login(app, "9999999999", "0000");
    const cpCreateRes = await app.request("/api/v1/saas/tenants", {
      method: "POST",
      headers: {
        authorization: `Bearer ${superAdmin.token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        name: "Control Panel Water",
        city: "Jaipur",
        upiId: "cpwater@upi",
        qrImageUrl: qrDataUri,
        pricePerGallon: 45,
        plan: "growth",
        ownerName: "CP Owner",
        ownerPhone: "9833000001",
        ownerPin: "1111",
      }),
    });
    assert.equal(cpCreateRes.status, 201);
    const cpCreateBody = (await cpCreateRes.json()) as {
      tenant: { id: string; qrImageUrl: string | null };
    };
    assert.equal(cpCreateBody.tenant.qrImageUrl, qrDataUri);

    const cpPatchRes = await app.request(`/api/v1/saas/tenants/${cpCreateBody.tenant.id}`, {
      method: "PATCH",
      headers: {
        authorization: `Bearer ${superAdmin.token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ qrImageUrl: "data:image/jpeg;base64,BBB" }),
    });
    assert.equal(cpPatchRes.status, 200);
    const cpPatchBody = (await cpPatchRes.json()) as {
      tenant: { qrImageUrl: string | null };
    };
    assert.equal(cpPatchBody.tenant.qrImageUrl, "data:image/jpeg;base64,BBB");
  });

  it("allows super admin to delete an agency user and cascade-delete an agency while blocking superadmin deletion", async () => {
    const app = await setupTestApp();
    const superAdmin = await login(app, "9999999999", "0000");
    const owner = await login(app, "9820000001", "1111");

    // Non-superadmin cannot call SaaS delete endpoints
    const forbiddenDel = await app.request("/api/v1/saas/tenants/tenant-himalaya-02", {
      method: "DELETE",
      headers: { authorization: `Bearer ${owner.token}` },
    });
    assert.equal(forbiddenDel.status, 403);

    // SuperAdmin cannot delete a superadmin account
    const selfDel = await app.request(`/api/v1/saas/users/${superAdmin.user.id}`, {
      method: "DELETE",
      headers: { authorization: `Bearer ${superAdmin.token}` },
    });
    assert.equal(selfDel.status, 403);

    // Delete Ganga driver -> succeeds & blocked from future logins
    const delDriverRes = await app.request("/api/v1/saas/users/user-ganga-driver", {
      method: "DELETE",
      headers: { authorization: `Bearer ${superAdmin.token}` },
    });
    assert.equal(delDriverRes.status, 200);

    const driverLoginAfter = await app.request("/api/v1/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ phone: "9820000002", pin: "2222" }),
    });
    assert.equal(driverLoginAfter.status, 401);

    // Cascade delete Himalaya agency -> disappears from overview & owner login fails
    const delTenantRes = await app.request("/api/v1/saas/tenants/tenant-himalaya-02", {
      method: "DELETE",
      headers: { authorization: `Bearer ${superAdmin.token}` },
    });
    assert.equal(delTenantRes.status, 200);

    const overviewAfter = (await (
      await app.request("/api/v1/saas/overview", {
        headers: { authorization: `Bearer ${superAdmin.token}` },
      })
    ).json()) as { tenants: Array<{ id: string }> };
    assert.equal(
      overviewAfter.tenants.some((t) => t.id === "tenant-himalaya-02"),
      false
    );

    const himalayaOwnerAfter = await app.request("/api/v1/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ phone: "9820000003", pin: "1111" }),
    });
    assert.equal(himalayaOwnerAfter.status, 401);
  });
});
