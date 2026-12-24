import assert from "node:assert/strict";
import crypto from "node:crypto";
import { describe, it } from "node:test";
import { createApp } from "../src/app.js";
import { seedIfEmpty } from "../src/db/seed.js";
import { createRepositories } from "../src/repositories/factory.js";
import { hashPin } from "../src/utils/auth.js";

const TEST_SECRET = crypto.randomBytes(32).toString("hex");

function generateTestPhone(used?: Set<string>): string {
  let phone = `9${crypto.randomInt(100_000_000, 999_999_999)}`;
  while (used?.has(phone)) {
    phone = `9${crypto.randomInt(100_000_000, 999_999_999)}`;
  }
  used?.add(phone);
  return phone;
}

function generateTestPin(exclude?: string): string {
  let pin = String(crypto.randomInt(1000, 9999));
  while (pin === exclude) {
    pin = String(crypto.randomInt(1000, 9999));
  }
  return pin;
}

async function setupAuthApp() {
  const repos = await createRepositories({ dialect: "memory" });
  await repos.init();

  const usedPhones = new Set<string>();
  const now = new Date().toISOString();
  const tenantId = crypto.randomUUID();
  const tenant = await repos.tenants.create({
    id: tenantId,
    code: `AG${crypto.randomInt(1000, 9999)}`,
    name: "Test Water Agency",
    city: "Test City",
    upiId: `agency${crypto.randomInt(100, 999)}@upi`,
    qrImageUrl: null,
    pricePerGallon: 40,
    jarDepositAmount: 100,
    vanStockDefault: 40,
    brandColor: "#0284c7",
    plan: "growth",
    subStatus: "active",
    subExpiresAt: new Date(Date.now() + 30 * 86_400_000).toISOString(),
    createdAt: now,
  });

  const superAdminCreds = {
    id: crypto.randomUUID(),
    name: "Platform Admin",
    phone: generateTestPhone(usedPhones),
    pin: generateTestPin(),
  };
  await repos.users.create({
    id: superAdminCreds.id,
    tenantId: null,
    name: superAdminCreds.name,
    phone: superAdminCreds.phone,
    pinHash: await hashPin(superAdminCreds.pin),
    role: "superadmin",
    area: null,
    dailyTarget: null,
    isActive: true,
    createdAt: now,
  });

  const ownerCreds = {
    id: crypto.randomUUID(),
    name: "Agency Owner",
    phone: generateTestPhone(usedPhones),
    pin: generateTestPin(),
  };
  await repos.users.create({
    id: ownerCreds.id,
    tenantId: tenant.id,
    name: ownerCreds.name,
    phone: ownerCreds.phone,
    pinHash: await hashPin(ownerCreds.pin),
    role: "owner",
    area: null,
    dailyTarget: null,
    isActive: true,
    createdAt: now,
  });

  const driverCreds = {
    id: crypto.randomUUID(),
    name: "Route Driver",
    phone: generateTestPhone(usedPhones),
    pin: generateTestPin(),
    area: "North Zone",
    dailyTarget: 40,
  };
  await repos.users.create({
    id: driverCreds.id,
    tenantId: tenant.id,
    name: driverCreds.name,
    phone: driverCreds.phone,
    pinHash: await hashPin(driverCreds.pin),
    role: "driver",
    area: driverCreds.area,
    dailyTarget: driverCreds.dailyTarget,
    isActive: true,
    createdAt: now,
  });

  const app = createApp(repos, TEST_SECRET);
  return {
    app,
    repos,
    tenant,
    usedPhones,
    accounts: {
      superadmin: superAdminCreds,
      owner: ownerCreds,
      driver: driverCreds,
    },
  };
}

describe("Backend Auth & Login Unit Tests (/api/v1/auth/login)", () => {
  it("logs in superadmin, owner, and driver with valid phone and PIN without exposing pinHash", async () => {
    const { app, tenant, accounts } = await setupAuthApp();

    // SuperAdmin login (no tenant)
    const adminRes = await app.request("/api/v1/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        phone: accounts.superadmin.phone,
        pin: accounts.superadmin.pin,
      }),
    });
    assert.equal(adminRes.status, 200);
    const adminBody = (await adminRes.json()) as {
      token: string;
      user: Record<string, unknown>;
      tenant: unknown;
    };
    assert.ok(adminBody.token.length > 20);
    assert.equal(adminBody.user.role, "superadmin");
    assert.equal(adminBody.user.phone, accounts.superadmin.phone);
    assert.equal(adminBody.tenant, null);
    assert.equal("pinHash" in adminBody.user, false);

    // Water Dealer (owner) login with leading/trailing whitespace trimmed
    const ownerRes = await app.request("/api/v1/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        phone: `  ${accounts.owner.phone}  `,
        pin: accounts.owner.pin,
      }),
    });
    assert.equal(ownerRes.status, 200);
    const ownerBody = (await ownerRes.json()) as {
      token: string;
      user: { id: string; role: string; tenantId: string | null };
      tenant: { id: string; code: string } | null;
    };
    assert.ok(ownerBody.token.length > 20);
    assert.equal(ownerBody.user.role, "owner");
    assert.equal(ownerBody.tenant?.code, tenant.code);

    // Delivery Partner (driver) login
    const driverRes = await app.request("/api/v1/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        phone: accounts.driver.phone,
        pin: accounts.driver.pin,
      }),
    });
    assert.equal(driverRes.status, 200);
    const driverBody = (await driverRes.json()) as {
      token: string;
      user: { id: string; role: string; area: string | null; dailyTarget: number | null };
      tenant: { code: string } | null;
    };
    assert.ok(driverBody.token.length > 20);
    assert.equal(driverBody.user.role, "driver");
    assert.equal(driverBody.user.area, accounts.driver.area);
    assert.equal(driverBody.user.dailyTarget, accounts.driver.dailyTarget);
    assert.equal(driverBody.tenant?.code, tenant.code);
  });

  it("rejects malformed or missing login fields with 400 VALIDATION_ERROR", async () => {
    const { app, accounts } = await setupAuthApp();

    for (const payload of [
      {},
      { phone: accounts.owner.phone.slice(0, 3), pin: accounts.owner.pin },
      { phone: accounts.owner.phone, pin: accounts.owner.pin.slice(0, 2) },
      { phone: accounts.owner.phone, pin: `${accounts.owner.pin}${accounts.owner.pin}9` },
    ]) {
      const res = await app.request("/api/v1/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      assert.equal(res.status, 400);
      const body = (await res.json()) as { error: string };
      assert.equal(body.error, "VALIDATION_ERROR");
    }
  });

  it("rejects unknown phone or wrong PIN with 401 INVALID_CREDENTIALS", async () => {
    const { app, accounts, usedPhones } = await setupAuthApp();

    const unknownRes = await app.request("/api/v1/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        phone: generateTestPhone(usedPhones),
        pin: accounts.owner.pin,
      }),
    });
    assert.equal(unknownRes.status, 401);
    const unknownBody = (await unknownRes.json()) as { error: string };
    assert.equal(unknownBody.error, "INVALID_CREDENTIALS");

    const wrongPinRes = await app.request("/api/v1/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        phone: accounts.owner.phone,
        pin: generateTestPin(accounts.owner.pin),
      }),
    });
    assert.equal(wrongPinRes.status, 401);
    const wrongPinBody = (await wrongPinRes.json()) as { error: string };
    assert.equal(wrongPinBody.error, "INVALID_CREDENTIALS");
  });

  it("blocks login when user account is deactivated and restores login when re-activated", async () => {
    const { app, accounts } = await setupAuthApp();

    // Owner logs in and deactivates driver
    const ownerLogin = await app.request("/api/v1/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        phone: accounts.owner.phone,
        pin: accounts.owner.pin,
      }),
    });
    const { token: ownerToken } = (await ownerLogin.json()) as { token: string };

    const offRes = await app.request(`/api/v1/owner/drivers/${accounts.driver.id}`, {
      method: "PATCH",
      headers: {
        authorization: `Bearer ${ownerToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ isActive: false }),
    });
    assert.equal(offRes.status, 200);

    // Deactivated driver cannot log in
    const blockedRes = await app.request("/api/v1/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        phone: accounts.driver.phone,
        pin: accounts.driver.pin,
      }),
    });
    assert.equal(blockedRes.status, 401);

    // Re-activate driver -> login succeeds again
    const onRes = await app.request(`/api/v1/owner/drivers/${accounts.driver.id}`, {
      method: "PATCH",
      headers: {
        authorization: `Bearer ${ownerToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ isActive: true }),
    });
    assert.equal(onRes.status, 200);

    const allowedRes = await app.request("/api/v1/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        phone: accounts.driver.phone,
        pin: accounts.driver.pin,
      }),
    });
    assert.equal(allowedRes.status, 200);
  });

  it("rejects missing, malformed, or tampered JWT tokens on protected routes and accepts real login tokens", async () => {
    const { app, accounts } = await setupAuthApp();

    for (const headers of [
      undefined,
      { authorization: "Basic invalid" },
      { authorization: "Bearer invalid.jwt.token" },
    ]) {
      const res = await app.request("/api/v1/driver/route", { headers });
      assert.equal(res.status, 401);
    }

    // Real login token unlocks role-appropriate route
    const loginRes = await app.request("/api/v1/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        phone: accounts.driver.phone,
        pin: accounts.driver.pin,
      }),
    });
    const { token } = (await loginRes.json()) as { token: string };

    const routeRes = await app.request("/api/v1/driver/route", {
      headers: { authorization: `Bearer ${token}` },
    });
    assert.equal(routeRes.status, 200);
  });

  it("validates phone numbers, numeric PINs, UPI IDs, and skips re-seeding when superadmin user already exists", async () => {
    const isolatedRepos = await createRepositories({ dialect: "memory" });
    await isolatedRepos.init();
    await isolatedRepos.users.create({
      id: crypto.randomUUID(),
      tenantId: null,
      name: "Platform Admin",
      phone: generateTestPhone(),
      pinHash: await hashPin(generateTestPin()),
      role: "superadmin",
      area: null,
      dailyTarget: null,
      isActive: true,
      createdAt: new Date().toISOString(),
    });
    await seedIfEmpty(isolatedRepos);

    // Must not re-seed demo agencies when Super Admin already exists
    assert.equal((await isolatedRepos.tenants.findAll()).length, 0);
    assert.equal((await isolatedRepos.users.findAll()).length, 1);

    const { app, accounts, usedPhones } = await setupAuthApp();
    const adminLogin = await app.request("/api/v1/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        phone: accounts.superadmin.phone,
        pin: accounts.superadmin.pin,
      }),
    });
    const { token: adminToken } = (await adminLogin.json()) as { token: string };

    // Reject non-numeric PIN on login with readable message
    const badPinRes = await app.request("/api/v1/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ phone: accounts.owner.phone, pin: "abcd" }),
    });
    assert.equal(badPinRes.status, 400);
    const badPinBody = (await badPinRes.json()) as { error: string; message: string };
    assert.equal(badPinBody.error, "VALIDATION_ERROR");
    assert.match(badPinBody.message, /PIN must be 4 to 8 numeric digits/);

    // Reject invalid UPI ID when onboarding agency
    const badUpiRes = await app.request("/api/v1/saas/tenants", {
      method: "POST",
      headers: {
        authorization: `Bearer ${adminToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        name: "Pure Water Co",
        city: "Test City",
        upiId: "invalid-upi",
        pricePerGallon: 40,
        plan: "growth",
        ownerName: "Owner Name",
        ownerPhone: generateTestPhone(usedPhones),
        ownerPin: generateTestPin(),
      }),
    });
    assert.equal(badUpiRes.status, 400);
    const badUpiBody = (await badUpiRes.json()) as { error: string; message: string };
    assert.equal(badUpiBody.error, "VALIDATION_ERROR");
    assert.match(badUpiBody.message, /UPI ID/);
  });
});
