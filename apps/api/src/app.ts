import { Hono } from "hono";
import { cors } from "hono/cors";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import {
  createAuthMiddleware,
  requireActiveTenant,
  requireRole,
  type AppVariables,
} from "./middleware/auth.middleware.js";
import { createRateLimiter, type RateLimitOptions } from "./middleware/rate-limit.middleware.js";
import type { RepositoryBundle } from "./repositories/interfaces.js";
import { todayDateStr, WaterService } from "./services/water.service.js";
import { hashPin, signAuthToken, verifyPin } from "./utils/auth.js";

const phoneSchema = z
  .string()
  .trim()
  .transform((val) => val.replace(/[\s\-()+]/g, ""))
  .pipe(
    z.string().regex(/^\d{10,15}$/, "Enter a valid 10 to 15 digit mobile number")
  );

const pinSchema = z
  .string()
  .trim()
  .regex(/^\d{4,8}$/, "PIN must be 4 to 8 numeric digits");

const upiSchema = z
  .string()
  .trim()
  .max(80, "UPI ID must be at most 80 characters")
  .regex(/^[\w.-]{2,}@[a-zA-Z0-9.-]{2,}$/, "Enter a valid UPI ID (e.g. name@upi)");

function validationErrorPayload(error: z.ZodError) {
  const firstIssue = error.issues[0];
  const message = firstIssue?.message || "Invalid input fields";
  return {
    error: "VALIDATION_ERROR" as const,
    message,
    details: error.flatten(),
  };
}

const loginSchema = z.object({
  phone: phoneSchema,
  pin: pinSchema,
});

const updateProfileSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(80).optional(),
  phone: phoneSchema.optional(),
  area: z.string().trim().max(80).nullable().optional(),
  pin: pinSchema.optional(),
});

const swipeSchema = z.object({
  deliveryId: z.string().min(1),
  status: z.enum(["delivered", "skipped"]),
  deliveredQty: z.number().int().min(1).max(50),
  emptyReturned: z.number().int().min(0).max(50),
  clientTxId: z.string().optional(),
});

const rollbackSchema = z.object({
  deliveryId: z.string().min(1),
});

const walkinSchema = z.object({
  qty: z.number().int().min(1).max(50),
  hasJarDeposit: z.boolean(),
  paymentMode: z.enum(["walkin_cash", "walkin_qr"]),
  spot: z.string().max(120).optional(),
  clientTxId: z.string().optional(),
  date: z.string().optional(),
});

const paymentSchema = z.object({
  customerId: z.string().min(1),
  deliveryId: z.string().optional(),
  mode: z.enum(["daily_qr", "monthly_qr", "daily_cash", "monthly_cash", "walkin_cash", "walkin_qr"]),
  amount: z.number().int().min(1),
  clientTxId: z.string().optional(),
});

const createCustomerSchema = z.object({
  name: z.string().trim().min(1, "Customer name is required").max(80),
  phone: phoneSchema,
  address: z.string().trim().min(2, "Address must be at least 2 characters").max(200),
  landmark: z.string().trim().max(120).optional().default(""),
  photoUrl: z.string().optional().default("avatar:sky"),
  billingType: z.enum(["daily", "monthly"]).default("daily"),
  defaultQty: z.number().int().min(1).max(20).default(1),
  assignedDriverId: z.string().min(1).nullable().optional(),
});

const createDriverSchema = z.object({
  name: z.string().trim().min(1, "Driver name is required").max(80),
  phone: phoneSchema,
  pin: pinSchema,
  area: z.string().trim().max(80).nullable().optional(),
  dailyTarget: z.number().int().min(1).max(1000).nullable().optional(),
});

const createTenantSchema = z.object({
  name: z.string().trim().min(2, "Agency name must be at least 2 characters").max(80),
  city: z.string().trim().min(2, "City must be at least 2 characters").max(60),
  upiId: upiSchema,
  qrImageUrl: z.string().max(400_000).nullable().optional(),
  pricePerGallon: z.number().int().min(5).max(500).default(40),
  plan: z.enum(["starter", "growth", "pro"]).default("growth"),
  ownerName: z.string().trim().min(2, "Owner name must be at least 2 characters").max(80),
  ownerPhone: phoneSchema,
  ownerPin: pinSchema,
});

const updateTenantSubSchema = z.object({
  subStatus: z.enum(["trial", "active", "suspended"]).optional(),
  plan: z.enum(["starter", "growth", "pro"]).optional(),
});

const renewTenantSchema = z.object({
  days: z.number().int().min(1).max(365).default(30),
  amount: z.number().int().min(1).default(200),
  plan: z.enum(["starter", "growth", "pro"]).optional(),
  referenceNote: z.string().max(120).optional(),
});

const updateCustomerSchema = z.object({
  name: z.string().trim().min(1, "Customer name is required").max(80).optional(),
  phone: phoneSchema.optional(),
  address: z.string().trim().min(2, "Address must be at least 2 characters").max(200).optional(),
  landmark: z.string().trim().max(120).optional(),
  photoUrl: z.string().optional(),
  billingType: z.enum(["daily", "monthly"]).optional(),
  defaultQty: z.number().int().min(1).max(20).optional(),
  assignedDriverId: z.string().min(1).nullable().optional(),
  isActive: z.boolean().optional(),
});

const updateSettingsSchema = z.object({
  upiId: upiSchema.optional(),
  qrImageUrl: z.string().max(400_000).nullable().optional(),
  pricePerGallon: z.number().int().min(5).max(500).optional(),
  jarDepositAmount: z.number().int().min(0).max(2000).optional(),
  vanStockDefault: z.number().int().min(5).max(500).optional(),
});

const updateDriverSchema = z.object({
  name: z.string().trim().min(1, "Driver name is required").max(80).optional(),
  phone: phoneSchema.optional(),
  pin: pinSchema.optional(),
  isActive: z.boolean().optional(),
  area: z.string().trim().max(80).nullable().optional(),
  dailyTarget: z.number().int().min(1).max(1000).nullable().optional(),
});

const updateSaasTenantSchema = z.object({
  name: z.string().trim().min(2, "Agency name must be at least 2 characters").max(80).optional(),
  city: z.string().trim().min(2, "City must be at least 2 characters").max(60).optional(),
  upiId: upiSchema.optional(),
  qrImageUrl: z.string().max(400_000).nullable().optional(),
  pricePerGallon: z.number().int().min(5).max(500).optional(),
  jarDepositAmount: z.number().int().min(0).max(2000).optional(),
  vanStockDefault: z.number().int().min(5).max(500).optional(),
  plan: z.enum(["starter", "growth", "pro"]).optional(),
  subStatus: z.enum(["trial", "active", "suspended"]).optional(),
});

const updateSaasUserSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(80).optional(),
  phone: phoneSchema.optional(),
  pin: pinSchema.optional(),
  area: z.string().trim().max(80).nullable().optional(),
  isActive: z.boolean().optional(),
});

export interface CreateAppOptions {
  rateLimits?: {
    login?: Partial<RateLimitOptions>;
    api?: Partial<RateLimitOptions>;
  };
}

export function createApp(
  repos: RepositoryBundle,
  jwtSecret: string,
  options?: CreateAppOptions
) {
  const app = new Hono<{ Variables: AppVariables }>();
  const service = new WaterService(repos);
  const authMiddleware = createAuthMiddleware(jwtSecret);
  const activeTenantMiddleware = requireActiveTenant(repos);

  const apiLimiter = createRateLimiter({
    windowMs: 60_000,
    max: 120,
    prefix: "api",
    ...options?.rateLimits?.api,
  });

  const loginLimiter = createRateLimiter({
    windowMs: 15 * 60_000,
    max: 30,
    prefix: "login",
    ...options?.rateLimits?.login,
  });

  app.use("*", cors());
  app.use("/api/v1/*", apiLimiter);
  app.use("/api/v1/auth/login", loginLimiter);

  app.get("/health", (c) => {
    return c.json({ ok: true, dbDialect: repos.dialect });
  });

  app.get("/test-guide.pdf", (c) => {
    const candidates = [
      path.resolve(process.cwd(), "assets/AquaFlow-Feature-Test-Guide.pdf"),
      path.resolve(process.cwd(), "../../AquaFlow-Feature-Test-Guide.pdf"),
      path.resolve(process.cwd(), "AquaFlow-Feature-Test-Guide.pdf"),
    ];
    const filePath = candidates.find((p) => fs.existsSync(p));
    if (!filePath) {
      return c.json({ error: "NOT_FOUND", message: "Test guide PDF not found" }, 404);
    }
    const buf = fs.readFileSync(filePath);
    return new Response(buf, {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": 'attachment; filename="AquaFlow-Feature-Test-Guide.pdf"',
        "Content-Length": String(buf.length),
      },
    });
  });

  // =========================================================
  // AUTH (Phone + 4-Digit PIN)
  // =========================================================
  app.post("/api/v1/auth/login", async (c) => {
    const body = loginSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!body.success) {
      return c.json(validationErrorPayload(body.error), 400);
    }

    const user = await repos.users.findByPhone(body.data.phone.trim());
    if (!user || !user.isActive) {
      return c.json({ error: "INVALID_CREDENTIALS", message: "Invalid phone or PIN" }, 401);
    }

    const validPin = await verifyPin(body.data.pin, user.pinHash);
    if (!validPin) {
      return c.json({ error: "INVALID_CREDENTIALS", message: "Invalid phone or PIN" }, 401);
    }

    const tenant = user.tenantId ? await repos.tenants.findById(user.tenantId) : null;
    const token = await signAuthToken(
      { sub: user.id, role: user.role, tenantId: user.tenantId, name: user.name },
      jwtSecret
    );

    return c.json({
      token,
      user: {
        id: user.id,
        name: user.name,
        phone: user.phone,
        role: user.role,
        tenantId: user.tenantId,
        area: user.area,
        dailyTarget: user.dailyTarget,
      },
      tenant,
    });
  });

  app.patch("/api/v1/auth/profile", authMiddleware, async (c) => {
    const auth = c.get("auth");
    const parsed = updateProfileSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) {
      return c.json(validationErrorPayload(parsed.error), 400);
    }

    const current = await repos.users.findById(auth.sub);
    if (!current || !current.isActive) {
      return c.json({ error: "NOT_FOUND", message: "User not found" }, 404);
    }

    const nextPhone = parsed.data.phone;
    if (nextPhone && nextPhone !== current.phone) {
      const conflict = await repos.users.findByPhone(nextPhone);
      if (conflict && conflict.id !== current.id) {
        return c.json({ error: "PHONE_EXISTS", message: "Phone number already registered" }, 409);
      }
    }

    const patch: Partial<typeof current> = {};
    if (parsed.data.name !== undefined) patch.name = parsed.data.name;
    if (nextPhone !== undefined) patch.phone = nextPhone;
    if (parsed.data.area !== undefined && current.role === "driver") {
      patch.area = parsed.data.area || null;
    }
    if (parsed.data.pin !== undefined) {
      patch.pinHash = await hashPin(parsed.data.pin);
    }

    const updated =
      Object.keys(patch).length > 0 ? await repos.users.update(current.id, patch) : current;
    if (!updated) {
      return c.json({ error: "NOT_FOUND", message: "User not found" }, 404);
    }

    const token = await signAuthToken(
      { sub: updated.id, role: updated.role, tenantId: updated.tenantId, name: updated.name },
      jwtSecret
    );

    return c.json({
      token,
      user: {
        id: updated.id,
        name: updated.name,
        phone: updated.phone,
        role: updated.role,
        tenantId: updated.tenantId,
        area: updated.area,
        dailyTarget: updated.dailyTarget,
      },
    });
  });

  // Protected API routes
  app.use("/api/v1/driver/*", authMiddleware, requireRole("driver", "owner"), activeTenantMiddleware);
  app.use("/api/v1/owner/*", authMiddleware, requireRole("owner"), activeTenantMiddleware);
  app.use("/api/v1/saas/*", authMiddleware, requireRole("superadmin"));

  // =========================================================
  // DRIVER ROUTES (Tenant-Scoped: Driver & Owner)
  // =========================================================
  app.get("/api/v1/driver/route", async (c) => {
    const auth = c.get("auth");
    const date = c.req.query("date") || todayDateStr();
    const result = await service.ensureDailyRoute(auth.tenantId!, auth.sub, date, {
      preloadedTenant: c.get("tenant"),
    });
    return c.json(result);
  });

  app.post("/api/v1/driver/swipe", async (c) => {
    const auth = c.get("auth");
    const parsed = swipeSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) {
      return c.json(validationErrorPayload(parsed.error), 400);
    }
    const delivery = await service.swipeDelivery({
      tenantId: auth.tenantId!,
      driverId: auth.sub,
      ...parsed.data,
    });
    return c.json({ delivery });
  });

  app.post("/api/v1/driver/rollback", async (c) => {
    const auth = c.get("auth");
    const parsed = rollbackSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) {
      return c.json(validationErrorPayload(parsed.error), 400);
    }
    const res = await service.rollbackDelivery(auth.tenantId!, parsed.data.deliveryId);
    return c.json(res);
  });

  app.post("/api/v1/driver/walkin", async (c) => {
    const auth = c.get("auth");
    const parsed = walkinSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) {
      return c.json(validationErrorPayload(parsed.error), 400);
    }
    const res = await service.createWalkInSale({
      tenantId: auth.tenantId!,
      driverId: auth.sub,
      date: parsed.data.date || todayDateStr(),
      qty: parsed.data.qty,
      hasJarDeposit: parsed.data.hasJarDeposit,
      paymentMode: parsed.data.paymentMode,
      spot: parsed.data.spot,
      clientTxId: parsed.data.clientTxId,
    });
    return c.json(res, 201);
  });

  app.post("/api/v1/driver/payment", async (c) => {
    const auth = c.get("auth");
    const parsed = paymentSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) {
      return c.json(validationErrorPayload(parsed.error), 400);
    }
    const payment = await service.recordPayment({
      tenantId: auth.tenantId!,
      driverId: auth.sub,
      ...parsed.data,
    });
    return c.json({ payment }, 201);
  });

  // =========================================================
  // SUPPLIER OWNER DASHBOARD ROUTES (Owner Only, Tenant-Scoped)
  // =========================================================
  app.get("/api/v1/owner/dashboard", async (c) => {
    const auth = c.get("auth");
    const date = c.req.query("date") || todayDateStr();
    const data = await service.getOwnerDashboard(auth.tenantId!, auth.sub, date, c.get("tenant"));
    return c.json(data);
  });

  app.get("/api/v1/owner/reports", async (c) => {
    const auth = c.get("auth");
    const periodParam = c.req.query("period");
    const period =
      periodParam === "weekly" || periodParam === "monthly" ? periodParam : "daily";
    const date = c.req.query("date") || todayDateStr();
    const report = await service.getOwnerReport(auth.tenantId!, period, date, c.get("tenant"));
    return c.json(report);
  });

  app.post("/api/v1/owner/customers", async (c) => {
    const auth = c.get("auth");
    const parsed = createCustomerSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) {
      return c.json(validationErrorPayload(parsed.error), 400);
    }
    if (parsed.data.assignedDriverId) {
      const assignedUser = await repos.users.findById(parsed.data.assignedDriverId);
      if (!assignedUser || assignedUser.tenantId !== auth.tenantId || assignedUser.role !== "driver") {
        return c.json({ error: "INVALID_DRIVER", message: "Assigned driver not found in agency" }, 400);
      }
    }
    const existing = await repos.customers.findByTenant(auth.tenantId!);
    const customer = await repos.customers.create({
      id: crypto.randomUUID(),
      tenantId: auth.tenantId!,
      assignedDriverId: parsed.data.assignedDriverId ?? null,
      name: parsed.data.name,
      phone: parsed.data.phone,
      address: parsed.data.address,
      landmark: parsed.data.landmark,
      photoUrl: parsed.data.photoUrl,
      billingType: parsed.data.billingType,
      defaultQty: parsed.data.defaultQty,
      monthlyGallonsDue: 0,
      emptyJarBalance: 0,
      sortOrder: existing.length + 1,
      isActive: true,
      createdAt: new Date().toISOString(),
    });
    return c.json({ customer }, 201);
  });

  app.patch("/api/v1/owner/customers/:id", async (c) => {
    const auth = c.get("auth");
    const customerId = c.req.param("id");
    const parsed = updateCustomerSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) {
      return c.json(validationErrorPayload(parsed.error), 400);
    }
    if (parsed.data.assignedDriverId) {
      const assignedUser = await repos.users.findById(parsed.data.assignedDriverId);
      if (!assignedUser || assignedUser.tenantId !== auth.tenantId || assignedUser.role !== "driver") {
        return c.json({ error: "INVALID_DRIVER", message: "Assigned driver not found in agency" }, 400);
      }
    }
    const updated = await repos.customers.update(auth.tenantId!, customerId, parsed.data);
    if (!updated) {
      return c.json({ error: "NOT_FOUND", message: "Customer not found" }, 404);
    }
    return c.json({ customer: updated });
  });

  app.patch("/api/v1/owner/settings", async (c) => {
    const auth = c.get("auth");
    const parsed = updateSettingsSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) {
      return c.json(validationErrorPayload(parsed.error), 400);
    }
    const updated = await repos.tenants.update(auth.tenantId!, parsed.data);
    if (!updated) {
      return c.json({ error: "NOT_FOUND", message: "Tenant not found" }, 404);
    }
    return c.json({ tenant: updated });
  });

  app.get("/api/v1/owner/drivers", async (c) => {
    const auth = c.get("auth");
    const drivers = await service.getOwnerDrivers(auth.tenantId!);
    return c.json({ drivers });
  });

  app.post("/api/v1/owner/drivers", async (c) => {
    const auth = c.get("auth");
    const parsed = createDriverSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) {
      return c.json(validationErrorPayload(parsed.error), 400);
    }
    const existing = await repos.users.findByPhone(parsed.data.phone.trim());
    if (existing) {
      return c.json({ error: "PHONE_EXISTS", message: "Phone number already registered" }, 409);
    }
    const driver = await repos.users.create({
      id: crypto.randomUUID(),
      tenantId: auth.tenantId!,
      name: parsed.data.name,
      phone: parsed.data.phone.trim(),
      pinHash: await hashPin(parsed.data.pin),
      role: "driver",
      area: parsed.data.area?.trim() || null,
      dailyTarget: parsed.data.dailyTarget ?? null,
      isActive: true,
      createdAt: new Date().toISOString(),
    });
    const tenant = await repos.tenants.findById(auth.tenantId!);
    return c.json(
      {
        driver: {
          id: driver.id,
          name: driver.name,
          phone: driver.phone,
          role: driver.role,
          area: driver.area,
          dailyTarget: driver.dailyTarget ?? tenant?.vanStockDefault ?? 40,
          isActive: driver.isActive,
        },
      },
      201
    );
  });

  app.patch("/api/v1/owner/drivers/:id", async (c) => {
    const auth = c.get("auth");
    const driverId = c.req.param("id");
    const parsed = updateDriverSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) {
      return c.json(validationErrorPayload(parsed.error), 400);
    }
    const res = await service.updateOwnerDriver(auth.tenantId!, driverId, parsed.data);
    if (!res.ok) {
      if (res.code === "PHONE_EXISTS") {
        return c.json({ error: "PHONE_EXISTS", message: "Phone number already registered" }, 409);
      }
      return c.json({ error: "NOT_FOUND", message: "Driver not found" }, 404);
    }
    return c.json({ driver: res.driver });
  });

  // =========================================================
  // SAAS SUPER ADMIN ROUTES (Platform Owner Only)
  // =========================================================
  app.get("/api/v1/saas/overview", async (c) => {
    const overview = await service.getSaasOverview();
    return c.json(overview);
  });

  app.post("/api/v1/saas/tenants", async (c) => {
    const parsed = createTenantSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) {
      return c.json(validationErrorPayload(parsed.error), 400);
    }
    const existingPhone = await repos.users.findByPhone(parsed.data.ownerPhone.trim());
    if (existingPhone) {
      return c.json({ error: "PHONE_EXISTS", message: "Owner phone already exists" }, 409);
    }
    const created = await service.onboardTenant(parsed.data);
    return c.json(created, 201);
  });

  app.get("/api/v1/saas/tenants/:id/users", async (c) => {
    const id = c.req.param("id");
    const users = await service.getSaasTenantUsers(id);
    if (!users) {
      return c.json({ error: "NOT_FOUND", message: "Tenant not found" }, 404);
    }
    return c.json({ users });
  });

  app.patch("/api/v1/saas/tenants/:id", async (c) => {
    const id = c.req.param("id");
    const parsed = updateSaasTenantSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) {
      return c.json(validationErrorPayload(parsed.error), 400);
    }
    const updated = await service.updateSaasTenant(id, parsed.data);
    if (!updated) {
      return c.json({ error: "NOT_FOUND", message: "Tenant not found" }, 404);
    }
    return c.json({ tenant: updated });
  });

  app.patch("/api/v1/saas/users/:id", async (c) => {
    const id = c.req.param("id");
    const parsed = updateSaasUserSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) {
      return c.json(validationErrorPayload(parsed.error), 400);
    }
    const res = await service.updateSaasUser(id, parsed.data);
    if (!res.ok) {
      if (res.code === "PHONE_EXISTS") {
        return c.json({ error: "PHONE_EXISTS", message: "Phone number already registered" }, 409);
      }
      return c.json({ error: "NOT_FOUND", message: "User not found" }, 404);
    }
    return c.json({ user: res.user });
  });

  app.patch("/api/v1/saas/tenants/:id/subscription", async (c) => {
    const id = c.req.param("id");
    const parsed = updateTenantSubSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) {
      return c.json(validationErrorPayload(parsed.error), 400);
    }
    const updated = await service.updateTenantSubscription(id, parsed.data);
    if (!updated) {
      return c.json({ error: "NOT_FOUND", message: "Tenant not found" }, 404);
    }
    return c.json({ tenant: updated });
  });

  app.post("/api/v1/saas/tenants/:id/renew", async (c) => {
    const id = c.req.param("id");
    const parsed = renewTenantSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) {
      return c.json(validationErrorPayload(parsed.error), 400);
    }
    const res = await service.renewTenantSubscription({ tenantId: id, ...parsed.data });
    if (!res) {
      return c.json({ error: "NOT_FOUND", message: "Tenant not found" }, 404);
    }
    return c.json(res);
  });

  app.delete("/api/v1/saas/tenants/:id", async (c) => {
    const id = c.req.param("id");
    const deleted = await service.deleteSaasTenant(id);
    if (!deleted) {
      return c.json({ error: "NOT_FOUND", message: "Tenant not found" }, 404);
    }
    return c.json({ ok: true, deletedTenantId: id });
  });

  app.delete("/api/v1/saas/users/:id", async (c) => {
    const id = c.req.param("id");
    const res = await service.deleteSaasUser(id);
    if (!res.ok) {
      if (res.code === "FORBIDDEN") {
        return c.json({ error: "FORBIDDEN", message: "Cannot delete a superadmin account" }, 403);
      }
      return c.json({ error: "NOT_FOUND", message: "User not found" }, 404);
    }
    return c.json({ ok: true, deletedUserId: id });
  });

  return app;
}
