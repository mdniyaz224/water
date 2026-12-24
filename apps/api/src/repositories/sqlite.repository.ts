import { createClient } from "@libsql/client";
import { and, asc, eq, gte, lte } from "drizzle-orm";
import { drizzle } from "drizzle-orm/libsql";
import fs from "node:fs";
import path from "node:path";
import {
  customersTable,
  deliveriesTable,
  paymentsTable,
  saasSubscriptionsTable,
  tenantsTable,
  usersTable,
} from "../db/schema.sqlite.js";
import type {
  BillingType,
  DeliveryStatus,
  PaymentMode,
  PlanTier,
  SubStatus,
  UserRole,
} from "../types/domain.js";
import type { RepositoryBundle } from "./interfaces.js";

const SQLITE_INIT_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS tenants (
    id TEXT PRIMARY KEY,
    code TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    city TEXT NOT NULL,
    upi_id TEXT NOT NULL,
    qr_image_url TEXT,
    price_per_gallon INTEGER NOT NULL,
    jar_deposit_amount INTEGER NOT NULL,
    van_stock_default INTEGER NOT NULL,
    brand_color TEXT NOT NULL,
    plan TEXT NOT NULL,
    sub_status TEXT NOT NULL,
    sub_expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    tenant_id TEXT,
    name TEXT NOT NULL,
    phone TEXT NOT NULL UNIQUE,
    pin_hash TEXT NOT NULL,
    role TEXT NOT NULL,
    area TEXT,
    daily_target INTEGER,
    is_active INTEGER NOT NULL,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS customers (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    assigned_driver_id TEXT,
    name TEXT NOT NULL,
    phone TEXT NOT NULL,
    address TEXT NOT NULL,
    landmark TEXT NOT NULL,
    photo_url TEXT NOT NULL,
    billing_type TEXT NOT NULL,
    default_qty INTEGER NOT NULL,
    monthly_gallons_due INTEGER NOT NULL,
    empty_jar_balance INTEGER NOT NULL,
    sort_order INTEGER NOT NULL,
    is_active INTEGER NOT NULL,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_customers_tenant ON customers (tenant_id)`,
  `CREATE TABLE IF NOT EXISTS deliveries (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    customer_id TEXT,
    driver_id TEXT NOT NULL,
    delivery_date TEXT NOT NULL,
    is_walkin INTEGER NOT NULL,
    walkin_spot TEXT,
    requested_qty INTEGER NOT NULL,
    delivered_qty INTEGER NOT NULL,
    empty_returned INTEGER NOT NULL,
    jar_deposit INTEGER NOT NULL,
    status TEXT NOT NULL,
    client_tx_id TEXT,
    swiped_at TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_deliveries_tenant_date ON deliveries (tenant_id, delivery_date)`,
  `CREATE TABLE IF NOT EXISTS payments (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    customer_id TEXT,
    delivery_id TEXT,
    driver_id TEXT NOT NULL,
    mode TEXT NOT NULL,
    amount INTEGER NOT NULL,
    client_tx_id TEXT,
    paid_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_payments_tenant_date ON payments (tenant_id, paid_at)`,
  `CREATE TABLE IF NOT EXISTS saas_subscriptions (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    plan TEXT NOT NULL,
    amount INTEGER NOT NULL,
    status TEXT NOT NULL,
    period_start TEXT NOT NULL,
    period_end TEXT NOT NULL,
    reference_note TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,
];

export function createSqliteRepositories(
  url: string,
  authToken?: string
): RepositoryBundle {
  if (url.startsWith("file:")) {
    const filePath = url.replace("file:", "");
    const dir = path.dirname(filePath);
    if (dir && dir !== ".") {
      fs.mkdirSync(dir, { recursive: true });
    }
  }

  const client = createClient({ url, authToken });
  const db = drizzle(client);

  return {
    dialect: "sqlite",
    async init() {
      for (const stmt of SQLITE_INIT_STATEMENTS) {
        await client.execute(stmt);
      }
      // Idempotent column migrations for existing SQLite databases
      const migrations = [
        `ALTER TABLE users ADD COLUMN area TEXT`,
        `ALTER TABLE users ADD COLUMN daily_target INTEGER`,
        `ALTER TABLE customers ADD COLUMN assigned_driver_id TEXT`,
        `ALTER TABLE tenants ADD COLUMN qr_image_url TEXT`,
        `CREATE INDEX IF NOT EXISTS idx_users_tenant ON users (tenant_id)`,
        `CREATE INDEX IF NOT EXISTS idx_deliveries_client_tx ON deliveries (tenant_id, client_tx_id)`,
        `CREATE INDEX IF NOT EXISTS idx_payments_client_tx ON payments (tenant_id, client_tx_id)`,
        `CREATE INDEX IF NOT EXISTS idx_saas_sub_tenant ON saas_subscriptions (tenant_id)`,
      ];
      for (const stmt of migrations) {
        try {
          await client.execute(stmt);
        } catch {
          // Column already exists
        }
      }
    },
    async close() {
      client.close();
    },

    tenants: {
      async findAll() {
        const rows = await db.select().from(tenantsTable);
        return rows.map((r) => ({
          ...r,
          plan: r.plan as PlanTier,
          subStatus: r.subStatus as SubStatus,
        }));
      },
      async findById(id) {
        const rows = await db.select().from(tenantsTable).where(eq(tenantsTable.id, id));
        const r = rows[0];
        return r ? { ...r, plan: r.plan as PlanTier, subStatus: r.subStatus as SubStatus } : null;
      },
      async findByCode(code) {
        const rows = await db.select().from(tenantsTable).where(eq(tenantsTable.code, code));
        const r = rows[0];
        return r ? { ...r, plan: r.plan as PlanTier, subStatus: r.subStatus as SubStatus } : null;
      },
      async create(tenant) {
        await db.insert(tenantsTable).values(tenant);
        return tenant;
      },
      async update(id, patch) {
        await db.update(tenantsTable).set(patch).where(eq(tenantsTable.id, id));
        return this.findById(id);
      },
      async deleteCascade(id) {
        const existing = await this.findById(id);
        if (!existing) return false;
        await client.batch(
          [
            { sql: "DELETE FROM deliveries WHERE tenant_id = ?", args: [id] },
            { sql: "DELETE FROM payments WHERE tenant_id = ?", args: [id] },
            { sql: "DELETE FROM saas_subscriptions WHERE tenant_id = ?", args: [id] },
            { sql: "DELETE FROM customers WHERE tenant_id = ?", args: [id] },
            { sql: "DELETE FROM users WHERE tenant_id = ?", args: [id] },
            { sql: "DELETE FROM tenants WHERE id = ?", args: [id] },
          ],
          "write"
        );
        return true;
      },
    },

    users: {
      async findByPhone(phone) {
        const rows = await db.select().from(usersTable).where(eq(usersTable.phone, phone));
        const r = rows[0];
        return r ? { ...r, role: r.role as UserRole } : null;
      },
      async findById(id) {
        const rows = await db.select().from(usersTable).where(eq(usersTable.id, id));
        const r = rows[0];
        return r ? { ...r, role: r.role as UserRole } : null;
      },
      async findByTenant(tenantId) {
        const rows = await db.select().from(usersTable).where(eq(usersTable.tenantId, tenantId));
        return rows.map((r) => ({ ...r, role: r.role as UserRole }));
      },
      async findAll() {
        const rows = await db.select().from(usersTable);
        return rows.map((r) => ({ ...r, role: r.role as UserRole }));
      },
      async create(user) {
        await db.insert(usersTable).values(user);
        return user;
      },
      async update(id, patch) {
        await db.update(usersTable).set(patch).where(eq(usersTable.id, id));
        return this.findById(id);
      },
      async deleteById(id) {
        const existing = await this.findById(id);
        if (!existing) return false;
        await client.batch(
          [
            {
              sql: "UPDATE customers SET assigned_driver_id = NULL WHERE assigned_driver_id = ?",
              args: [id],
            },
            { sql: "DELETE FROM users WHERE id = ?", args: [id] },
          ],
          "write"
        );
        return true;
      },
    },

    customers: {
      async findByTenant(tenantId) {
        const rows = await db
          .select()
          .from(customersTable)
          .where(and(eq(customersTable.tenantId, tenantId), eq(customersTable.isActive, true)))
          .orderBy(asc(customersTable.sortOrder));
        return rows.map((r) => ({ ...r, billingType: r.billingType as BillingType }));
      },
      async findAllActive() {
        const rows = await db
          .select()
          .from(customersTable)
          .where(eq(customersTable.isActive, true));
        return rows.map((r) => ({ ...r, billingType: r.billingType as BillingType }));
      },
      async findById(tenantId, id) {
        const rows = await db
          .select()
          .from(customersTable)
          .where(and(eq(customersTable.tenantId, tenantId), eq(customersTable.id, id)));
        const r = rows[0];
        return r ? { ...r, billingType: r.billingType as BillingType } : null;
      },
      async create(customer) {
        await db.insert(customersTable).values(customer);
        return customer;
      },
      async update(tenantId, id, patch) {
        await db
          .update(customersTable)
          .set(patch)
          .where(and(eq(customersTable.tenantId, tenantId), eq(customersTable.id, id)));
        return this.findById(tenantId, id);
      },
    },

    deliveries: {
      async findByTenantAndDate(tenantId, date) {
        const rows = await db
          .select()
          .from(deliveriesTable)
          .where(and(eq(deliveriesTable.tenantId, tenantId), eq(deliveriesTable.deliveryDate, date)));
        return rows.map((r) => ({ ...r, status: r.status as DeliveryStatus }));
      },
      async findByDate(date) {
        const rows = await db
          .select()
          .from(deliveriesTable)
          .where(eq(deliveriesTable.deliveryDate, date));
        return rows.map((r) => ({ ...r, status: r.status as DeliveryStatus }));
      },
      async findByTenantBetweenDates(tenantId, startDate, endDate) {
        const rows = await db
          .select()
          .from(deliveriesTable)
          .where(
            and(
              eq(deliveriesTable.tenantId, tenantId),
              gte(deliveriesTable.deliveryDate, startDate),
              lte(deliveriesTable.deliveryDate, endDate)
            )
          );
        return rows.map((r) => ({ ...r, status: r.status as DeliveryStatus }));
      },
      async findById(tenantId, id) {
        const rows = await db
          .select()
          .from(deliveriesTable)
          .where(and(eq(deliveriesTable.tenantId, tenantId), eq(deliveriesTable.id, id)));
        const r = rows[0];
        return r ? { ...r, status: r.status as DeliveryStatus } : null;
      },
      async findByClientTxId(tenantId, clientTxId) {
        const rows = await db
          .select()
          .from(deliveriesTable)
          .where(
            and(eq(deliveriesTable.tenantId, tenantId), eq(deliveriesTable.clientTxId, clientTxId))
          );
        const r = rows[0];
        return r ? { ...r, status: r.status as DeliveryStatus } : null;
      },
      async create(delivery) {
        await db.insert(deliveriesTable).values(delivery);
        return delivery;
      },
      async createMany(deliveries) {
        if (deliveries.length === 0) return [];
        await db.insert(deliveriesTable).values(deliveries);
        return deliveries;
      },
      async update(tenantId, id, patch) {
        await db
          .update(deliveriesTable)
          .set(patch)
          .where(and(eq(deliveriesTable.tenantId, tenantId), eq(deliveriesTable.id, id)));
        return this.findById(tenantId, id);
      },
      async deleteById(tenantId, id) {
        await db
          .delete(deliveriesTable)
          .where(and(eq(deliveriesTable.tenantId, tenantId), eq(deliveriesTable.id, id)));
      },
    },

    payments: {
      async findByTenantAndDate(tenantId, date) {
        const rows = await db
          .select()
          .from(paymentsTable)
          .where(
            and(
              eq(paymentsTable.tenantId, tenantId),
              gte(paymentsTable.paidAt, `${date}T00:00:00.000Z`),
              lte(paymentsTable.paidAt, `${date}T23:59:59.999Z`)
            )
          );
        return rows.map((r) => ({ ...r, mode: r.mode as PaymentMode }));
      },
      async findByTenantBetweenDates(tenantId, startIso, endIso) {
        const rows = await db
          .select()
          .from(paymentsTable)
          .where(
            and(
              eq(paymentsTable.tenantId, tenantId),
              gte(paymentsTable.paidAt, startIso),
              lte(paymentsTable.paidAt, endIso)
            )
          );
        return rows.map((r) => ({ ...r, mode: r.mode as PaymentMode }));
      },
      async findByClientTxId(tenantId, clientTxId) {
        const rows = await db
          .select()
          .from(paymentsTable)
          .where(and(eq(paymentsTable.tenantId, tenantId), eq(paymentsTable.clientTxId, clientTxId)));
        const r = rows[0];
        return r ? { ...r, mode: r.mode as PaymentMode } : null;
      },
      async create(payment) {
        await db.insert(paymentsTable).values(payment);
        return payment;
      },
    },

    subscriptions: {
      async findByTenant(tenantId) {
        const rows = await db
          .select()
          .from(saasSubscriptionsTable)
          .where(eq(saasSubscriptionsTable.tenantId, tenantId));
        return rows.map((r) => ({
          ...r,
          plan: r.plan as PlanTier,
          status: r.status as "paid" | "pending" | "failed",
        }));
      },
      async create(sub) {
        await db.insert(saasSubscriptionsTable).values(sub);
        return sub;
      },
    },
  };
}
