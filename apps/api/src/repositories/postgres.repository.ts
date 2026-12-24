import { and, asc, eq, gte, lte } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import {
  customersPgTable,
  deliveriesPgTable,
  paymentsPgTable,
  saasSubscriptionsPgTable,
  tenantsPgTable,
  usersPgTable,
} from "../db/schema.pg.js";
import type {
  BillingType,
  DeliveryStatus,
  PaymentMode,
  PlanTier,
  SubStatus,
  UserRole,
} from "../types/domain.js";
import type { RepositoryBundle } from "./interfaces.js";

const PG_INIT_SQL = `
CREATE TABLE IF NOT EXISTS tenants (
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
);
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  tenant_id TEXT,
  name TEXT NOT NULL,
  phone TEXT NOT NULL UNIQUE,
  pin_hash TEXT NOT NULL,
  role TEXT NOT NULL,
  area TEXT,
  daily_target INTEGER,
  is_active BOOLEAN NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS customers (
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
  is_active BOOLEAN NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_customers_tenant ON customers (tenant_id);
CREATE TABLE IF NOT EXISTS deliveries (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  customer_id TEXT,
  driver_id TEXT NOT NULL,
  delivery_date TEXT NOT NULL,
  is_walkin BOOLEAN NOT NULL,
  walkin_spot TEXT,
  requested_qty INTEGER NOT NULL,
  delivered_qty INTEGER NOT NULL,
  empty_returned INTEGER NOT NULL,
  jar_deposit INTEGER NOT NULL,
  status TEXT NOT NULL,
  client_tx_id TEXT,
  swiped_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_deliveries_tenant_date ON deliveries (tenant_id, delivery_date);
CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  customer_id TEXT,
  delivery_id TEXT,
  driver_id TEXT NOT NULL,
  mode TEXT NOT NULL,
  amount INTEGER NOT NULL,
  client_tx_id TEXT,
  paid_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_payments_tenant_date ON payments (tenant_id, paid_at);
CREATE TABLE IF NOT EXISTS saas_subscriptions (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  plan TEXT NOT NULL,
  amount INTEGER NOT NULL,
  status TEXT NOT NULL,
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,
  reference_note TEXT NOT NULL,
  created_at TEXT NOT NULL
);
`;

export function createPostgresRepositories(connectionString: string): RepositoryBundle {
  const isLocal =
    connectionString.includes("localhost") || connectionString.includes("127.0.0.1");
  const pool = new pg.Pool({
    connectionString,
    ...(isLocal ? {} : { ssl: { rejectUnauthorized: false } }),
  });
  const db = drizzle(pool);

  return {
    dialect: "postgres",
    async init() {
      await pool.query(PG_INIT_SQL);
      await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS area TEXT`);
      await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS daily_target INTEGER`);
      await pool.query(`ALTER TABLE customers ADD COLUMN IF NOT EXISTS assigned_driver_id TEXT`);
      await pool.query(`ALTER TABLE tenants ADD COLUMN IF NOT EXISTS qr_image_url TEXT`);
      await pool.query(`CREATE INDEX IF NOT EXISTS idx_users_tenant ON users (tenant_id)`);
      await pool.query(`CREATE INDEX IF NOT EXISTS idx_deliveries_client_tx ON deliveries (tenant_id, client_tx_id)`);
      await pool.query(`CREATE INDEX IF NOT EXISTS idx_payments_client_tx ON payments (tenant_id, client_tx_id)`);
      await pool.query(`CREATE INDEX IF NOT EXISTS idx_saas_sub_tenant ON saas_subscriptions (tenant_id)`);
    },
    async close() {
      await pool.end();
    },

    tenants: {
      async findAll() {
        const rows = await db.select().from(tenantsPgTable);
        return rows.map((r) => ({ ...r, plan: r.plan as PlanTier, subStatus: r.subStatus as SubStatus }));
      },
      async findById(id) {
        const rows = await db.select().from(tenantsPgTable).where(eq(tenantsPgTable.id, id));
        const r = rows[0];
        return r ? { ...r, plan: r.plan as PlanTier, subStatus: r.subStatus as SubStatus } : null;
      },
      async findByCode(code) {
        const rows = await db.select().from(tenantsPgTable).where(eq(tenantsPgTable.code, code));
        const r = rows[0];
        return r ? { ...r, plan: r.plan as PlanTier, subStatus: r.subStatus as SubStatus } : null;
      },
      async create(tenant) {
        await db.insert(tenantsPgTable).values(tenant);
        return tenant;
      },
      async update(id, patch) {
        const rows = await db
          .update(tenantsPgTable)
          .set(patch)
          .where(eq(tenantsPgTable.id, id))
          .returning();
        const r = rows[0];
        return r ? { ...r, plan: r.plan as PlanTier, subStatus: r.subStatus as SubStatus } : null;
      },
      async deleteCascade(id) {
        const client = await pool.connect();
        try {
          await client.query("BEGIN");
          const del = await client.query("DELETE FROM tenants WHERE id = $1", [id]);
          if ((del.rowCount ?? 0) === 0) {
            await client.query("ROLLBACK");
            return false;
          }
          await client.query("DELETE FROM deliveries WHERE tenant_id = $1", [id]);
          await client.query("DELETE FROM payments WHERE tenant_id = $1", [id]);
          await client.query("DELETE FROM saas_subscriptions WHERE tenant_id = $1", [id]);
          await client.query("DELETE FROM customers WHERE tenant_id = $1", [id]);
          await client.query("DELETE FROM users WHERE tenant_id = $1", [id]);
          await client.query("COMMIT");
          return true;
        } catch (err) {
          await client.query("ROLLBACK").catch(() => {});
          throw err;
        } finally {
          client.release();
        }
      },
    },

    users: {
      async findByPhone(phone) {
        const rows = await db.select().from(usersPgTable).where(eq(usersPgTable.phone, phone));
        const r = rows[0];
        return r ? { ...r, role: r.role as UserRole } : null;
      },
      async findById(id) {
        const rows = await db.select().from(usersPgTable).where(eq(usersPgTable.id, id));
        const r = rows[0];
        return r ? { ...r, role: r.role as UserRole } : null;
      },
      async findByTenant(tenantId) {
        const rows = await db.select().from(usersPgTable).where(eq(usersPgTable.tenantId, tenantId));
        return rows.map((r) => ({ ...r, role: r.role as UserRole }));
      },
      async findAll() {
        const rows = await db.select().from(usersPgTable);
        return rows.map((r) => ({ ...r, role: r.role as UserRole }));
      },
      async create(user) {
        await db.insert(usersPgTable).values(user);
        return user;
      },
      async update(id, patch) {
        const rows = await db
          .update(usersPgTable)
          .set(patch)
          .where(eq(usersPgTable.id, id))
          .returning();
        const r = rows[0];
        return r ? { ...r, role: r.role as UserRole } : null;
      },
      async deleteById(id) {
        const client = await pool.connect();
        try {
          await client.query("BEGIN");
          await client.query(
            "UPDATE customers SET assigned_driver_id = NULL WHERE assigned_driver_id = $1",
            [id]
          );
          const del = await client.query("DELETE FROM users WHERE id = $1", [id]);
          await client.query("COMMIT");
          return (del.rowCount ?? 0) > 0;
        } catch (err) {
          await client.query("ROLLBACK").catch(() => {});
          throw err;
        } finally {
          client.release();
        }
      },
    },

    customers: {
      async findByTenant(tenantId) {
        const rows = await db
          .select()
          .from(customersPgTable)
          .where(and(eq(customersPgTable.tenantId, tenantId), eq(customersPgTable.isActive, true)))
          .orderBy(asc(customersPgTable.sortOrder));
        return rows.map((r) => ({ ...r, billingType: r.billingType as BillingType }));
      },
      async findAllActive() {
        const rows = await db
          .select()
          .from(customersPgTable)
          .where(eq(customersPgTable.isActive, true));
        return rows.map((r) => ({ ...r, billingType: r.billingType as BillingType }));
      },
      async findById(tenantId, id) {
        const rows = await db
          .select()
          .from(customersPgTable)
          .where(and(eq(customersPgTable.tenantId, tenantId), eq(customersPgTable.id, id)));
        const r = rows[0];
        return r ? { ...r, billingType: r.billingType as BillingType } : null;
      },
      async create(customer) {
        await db.insert(customersPgTable).values(customer);
        return customer;
      },
      async update(tenantId, id, patch) {
        const rows = await db
          .update(customersPgTable)
          .set(patch)
          .where(and(eq(customersPgTable.tenantId, tenantId), eq(customersPgTable.id, id)))
          .returning();
        const r = rows[0];
        return r ? { ...r, billingType: r.billingType as BillingType } : null;
      },
    },

    deliveries: {
      async findByTenantAndDate(tenantId, date) {
        const rows = await db
          .select()
          .from(deliveriesPgTable)
          .where(and(eq(deliveriesPgTable.tenantId, tenantId), eq(deliveriesPgTable.deliveryDate, date)));
        return rows.map((r) => ({ ...r, status: r.status as DeliveryStatus }));
      },
      async findByDate(date) {
        const rows = await db
          .select()
          .from(deliveriesPgTable)
          .where(eq(deliveriesPgTable.deliveryDate, date));
        return rows.map((r) => ({ ...r, status: r.status as DeliveryStatus }));
      },
      async findByTenantBetweenDates(tenantId, startDate, endDate) {
        const rows = await db
          .select()
          .from(deliveriesPgTable)
          .where(
            and(
              eq(deliveriesPgTable.tenantId, tenantId),
              gte(deliveriesPgTable.deliveryDate, startDate),
              lte(deliveriesPgTable.deliveryDate, endDate)
            )
          );
        return rows.map((r) => ({ ...r, status: r.status as DeliveryStatus }));
      },
      async findById(tenantId, id) {
        const rows = await db
          .select()
          .from(deliveriesPgTable)
          .where(and(eq(deliveriesPgTable.tenantId, tenantId), eq(deliveriesPgTable.id, id)));
        const r = rows[0];
        return r ? { ...r, status: r.status as DeliveryStatus } : null;
      },
      async findByClientTxId(tenantId, clientTxId) {
        const rows = await db
          .select()
          .from(deliveriesPgTable)
          .where(and(eq(deliveriesPgTable.tenantId, tenantId), eq(deliveriesPgTable.clientTxId, clientTxId)));
        const r = rows[0];
        return r ? { ...r, status: r.status as DeliveryStatus } : null;
      },
      async create(delivery) {
        await db.insert(deliveriesPgTable).values(delivery);
        return delivery;
      },
      async createMany(deliveries) {
        if (deliveries.length === 0) return [];
        await db.insert(deliveriesPgTable).values(deliveries);
        return deliveries;
      },
      async update(tenantId, id, patch) {
        const rows = await db
          .update(deliveriesPgTable)
          .set(patch)
          .where(and(eq(deliveriesPgTable.tenantId, tenantId), eq(deliveriesPgTable.id, id)))
          .returning();
        const r = rows[0];
        return r ? { ...r, status: r.status as DeliveryStatus } : null;
      },
      async deleteById(tenantId, id) {
        await db
          .delete(deliveriesPgTable)
          .where(and(eq(deliveriesPgTable.tenantId, tenantId), eq(deliveriesPgTable.id, id)));
      },
    },

    payments: {
      async findByTenantAndDate(tenantId, date) {
        const rows = await db
          .select()
          .from(paymentsPgTable)
          .where(
            and(
              eq(paymentsPgTable.tenantId, tenantId),
              gte(paymentsPgTable.paidAt, `${date}T00:00:00.000Z`),
              lte(paymentsPgTable.paidAt, `${date}T23:59:59.999Z`)
            )
          );
        return rows.map((r) => ({ ...r, mode: r.mode as PaymentMode }));
      },
      async findByTenantBetweenDates(tenantId, startIso, endIso) {
        const rows = await db
          .select()
          .from(paymentsPgTable)
          .where(
            and(
              eq(paymentsPgTable.tenantId, tenantId),
              gte(paymentsPgTable.paidAt, startIso),
              lte(paymentsPgTable.paidAt, endIso)
            )
          );
        return rows.map((r) => ({ ...r, mode: r.mode as PaymentMode }));
      },
      async findByClientTxId(tenantId, clientTxId) {
        const rows = await db
          .select()
          .from(paymentsPgTable)
          .where(and(eq(paymentsPgTable.tenantId, tenantId), eq(paymentsPgTable.clientTxId, clientTxId)));
        const r = rows[0];
        return r ? { ...r, mode: r.mode as PaymentMode } : null;
      },
      async create(payment) {
        await db.insert(paymentsPgTable).values(payment);
        return payment;
      },
    },

    subscriptions: {
      async findByTenant(tenantId) {
        const rows = await db
          .select()
          .from(saasSubscriptionsPgTable)
          .where(eq(saasSubscriptionsPgTable.tenantId, tenantId));
        return rows.map((r) => ({
          ...r,
          plan: r.plan as PlanTier,
          status: r.status as "paid" | "pending" | "failed",
        }));
      },
      async create(sub) {
        await db.insert(saasSubscriptionsPgTable).values(sub);
        return sub;
      },
    },
  };
}
