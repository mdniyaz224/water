import { boolean, integer, pgTable, text } from "drizzle-orm/pg-core";

export const tenantsPgTable = pgTable("tenants", {
  id: text("id").primaryKey(),
  code: text("code").notNull().unique(),
  name: text("name").notNull(),
  city: text("city").notNull(),
  upiId: text("upi_id").notNull(),
  qrImageUrl: text("qr_image_url"),
  pricePerGallon: integer("price_per_gallon").notNull(),
  jarDepositAmount: integer("jar_deposit_amount").notNull(),
  vanStockDefault: integer("van_stock_default").notNull(),
  brandColor: text("brand_color").notNull(),
  plan: text("plan").notNull(),
  subStatus: text("sub_status").notNull(),
  subExpiresAt: text("sub_expires_at").notNull(),
  createdAt: text("created_at").notNull(),
});

export const usersPgTable = pgTable("users", {
  id: text("id").primaryKey(),
  tenantId: text("tenant_id"),
  name: text("name").notNull(),
  phone: text("phone").notNull().unique(),
  pinHash: text("pin_hash").notNull(),
  role: text("role").notNull(),
  area: text("area"),
  dailyTarget: integer("daily_target"),
  isActive: boolean("is_active").notNull(),
  createdAt: text("created_at").notNull(),
});

export const customersPgTable = pgTable("customers", {
  id: text("id").primaryKey(),
  tenantId: text("tenant_id").notNull(),
  assignedDriverId: text("assigned_driver_id"),
  name: text("name").notNull(),
  phone: text("phone").notNull(),
  address: text("address").notNull(),
  landmark: text("landmark").notNull(),
  photoUrl: text("photo_url").notNull(),
  billingType: text("billing_type").notNull(),
  defaultQty: integer("default_qty").notNull(),
  monthlyGallonsDue: integer("monthly_gallons_due").notNull(),
  emptyJarBalance: integer("empty_jar_balance").notNull(),
  sortOrder: integer("sort_order").notNull(),
  isActive: boolean("is_active").notNull(),
  createdAt: text("created_at").notNull(),
});

export const deliveriesPgTable = pgTable("deliveries", {
  id: text("id").primaryKey(),
  tenantId: text("tenant_id").notNull(),
  customerId: text("customer_id"),
  driverId: text("driver_id").notNull(),
  deliveryDate: text("delivery_date").notNull(),
  isWalkin: boolean("is_walkin").notNull(),
  walkinSpot: text("walkin_spot"),
  requestedQty: integer("requested_qty").notNull(),
  deliveredQty: integer("delivered_qty").notNull(),
  emptyReturned: integer("empty_returned").notNull(),
  jarDeposit: integer("jar_deposit").notNull(),
  status: text("status").notNull(),
  clientTxId: text("client_tx_id"),
  swipedAt: text("swiped_at"),
  createdAt: text("created_at").notNull(),
});

export const paymentsPgTable = pgTable("payments", {
  id: text("id").primaryKey(),
  tenantId: text("tenant_id").notNull(),
  customerId: text("customer_id"),
  deliveryId: text("delivery_id"),
  driverId: text("driver_id").notNull(),
  mode: text("mode").notNull(),
  amount: integer("amount").notNull(),
  clientTxId: text("client_tx_id"),
  paidAt: text("paid_at").notNull(),
});

export const saasSubscriptionsPgTable = pgTable("saas_subscriptions", {
  id: text("id").primaryKey(),
  tenantId: text("tenant_id").notNull(),
  plan: text("plan").notNull(),
  amount: integer("amount").notNull(),
  status: text("status").notNull(),
  periodStart: text("period_start").notNull(),
  periodEnd: text("period_end").notNull(),
  referenceNote: text("reference_note").notNull(),
  createdAt: text("created_at").notNull(),
});
