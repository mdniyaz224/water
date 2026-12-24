import crypto from "node:crypto";
import type { RepositoryBundle } from "../repositories/interfaces.js";
import type {
  Customer,
  Delivery,
  Payment,
  PaymentMode,
  PlanTier,
  SubStatus,
  Tenant,
} from "../types/domain.js";
import { hashPin } from "../utils/auth.js";

export function todayDateStr(): string {
  return new Date().toISOString().slice(0, 10);
}

function addDaysStr(dateStr: string, deltaDays: number): string {
  const dt = new Date(`${dateStr}T00:00:00.000Z`);
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return dt.toISOString().slice(0, 10);
}

export class WaterService {
  constructor(private readonly repos: RepositoryBundle) {}

  /**
   * Ensures every active customer for this tenant has a delivery stop card for the given date.
   * When scoped to a driver, returns only stops assigned to that driver (plus unassigned stops)
   * and computes van stock / collections against that driver's own daily target.
   */
  async ensureDailyRoute(
    tenantId: string,
    callerId: string,
    date: string,
    options: { scopeToDriver?: boolean; preloadedTenant?: Tenant } = {}
  ) {
    const { route } = await this.buildDailyRoute(tenantId, callerId, date, options);
    return route;
  }

  private async buildDailyRoute(
    tenantId: string,
    callerId: string,
    date: string,
    options: { scopeToDriver?: boolean; preloadedTenant?: Tenant } = {}
  ) {
    const [customers, existingDeliveries, payments, tenant, users] = await Promise.all([
      this.repos.customers.findByTenant(tenantId),
      this.repos.deliveries.findByTenantAndDate(tenantId, date),
      this.repos.payments.findByTenantAndDate(tenantId, date),
      options.preloadedTenant ? Promise.resolve(options.preloadedTenant) : this.repos.tenants.findById(tenantId),
      this.repos.users.findByTenant(tenantId),
    ]);

    if (!tenant) throw new Error("Tenant not found");

    const userMap = new Map(users.map((u) => [u.id, u]));
    const caller = userMap.get(callerId) ?? null;
    const scopeToDriver = options.scopeToDriver ?? caller?.role === "driver";
    const fallbackDriverId =
      users.find((u) => u.role === "driver" && u.isActive)?.id ?? callerId;

    const byCustomer = new Map<string, Delivery>();
    for (const d of existingDeliveries) {
      if (d.customerId && !d.isWalkin) byCustomer.set(d.customerId, d);
    }

    const now = new Date().toISOString();
    const toCreate: Delivery[] = [];
    const reassignPromises: Promise<void>[] = [];

    for (const c of customers) {
      const existing = byCustomer.get(c.id);
      if (!existing) {
        toCreate.push({
          id: crypto.randomUUID(),
          tenantId,
          customerId: c.id,
          driverId: c.assignedDriverId ?? fallbackDriverId,
          deliveryDate: date,
          isWalkin: false,
          walkinSpot: null,
          requestedQty: c.defaultQty,
          deliveredQty: c.defaultQty,
          emptyReturned: c.defaultQty,
          jarDeposit: 0,
          status: "pending",
          clientTxId: null,
          swipedAt: null,
          createdAt: now,
        });
      } else if (
        existing.status === "pending" &&
        c.assignedDriverId &&
        existing.driverId !== c.assignedDriverId
      ) {
        reassignPromises.push(
          this.repos.deliveries
            .update(tenantId, existing.id, { driverId: c.assignedDriverId })
            .then((reassigned) => {
              if (reassigned) existing.driverId = reassigned.driverId;
            })
        );
      }
    }

    if (toCreate.length > 0 || reassignPromises.length > 0) {
      await Promise.all([
        toCreate.length > 0
          ? this.repos.deliveries.createMany(toCreate).then((created) => {
              existingDeliveries.push(...created);
            })
          : Promise.resolve(),
        ...reassignPromises,
      ]);
    }

    const customerMap = new Map<string, Customer>(customers.map((c) => [c.id, c]));
    const paidCustomerIdsToday = new Set(
      payments.filter((p) => p.customerId).map((p) => p.customerId as string)
    );

    const visibleDeliveries = scopeToDriver
      ? existingDeliveries.filter((d) => {
          if (d.isWalkin) return d.driverId === callerId;
          const cust = d.customerId ? customerMap.get(d.customerId) : null;
          if (cust?.assignedDriverId) return cust.assignedDriverId === callerId;
          return d.status === "pending" || d.driverId === callerId;
        })
      : existingDeliveries;

    const cards = visibleDeliveries.map((d) => {
      const cust = d.customerId ? customerMap.get(d.customerId) ?? null : null;
      return {
        delivery: d,
        customer: cust,
        driverName: userMap.get(d.driverId)?.name ?? "Driver",
        paidToday: d.customerId ? paidCustomerIdsToday.has(d.customerId) : d.isWalkin,
      };
    });

    const dailyTarget =
      scopeToDriver && caller?.dailyTarget != null
        ? caller.dailyTarget
        : tenant.vanStockDefault;

    const gallonsDelivered = visibleDeliveries
      .filter((d) => d.status === "delivered" && (!scopeToDriver || d.driverId === callerId))
      .reduce((sum, d) => sum + d.deliveredQty, 0);

    const routePlannedGallons = visibleDeliveries
      .filter((d) => !d.isWalkin)
      .reduce((sum, d) => sum + d.deliveredQty, 0);

    const totalPaidToday = (
      scopeToDriver ? payments.filter((p) => p.driverId === callerId) : payments
    ).reduce((sum, p) => sum + p.amount, 0);

    return {
      route: {
        tenant,
        date,
        driverArea: caller?.area ?? null,
        dailyTarget,
        gallonsDelivered,
        routePlannedGallons,
        vanStockRemaining: Math.max(0, dailyTarget - gallonsDelivered),
        totalPaidToday,
        cards,
      },
      payments,
      users,
      customers,
    };
  }

  async swipeDelivery(params: {
    tenantId: string;
    driverId: string;
    deliveryId: string;
    status: "delivered" | "skipped";
    deliveredQty: number;
    emptyReturned: number;
    clientTxId?: string;
  }) {
    if (params.clientTxId) {
      const dup = await this.repos.deliveries.findByClientTxId(
        params.tenantId,
        params.clientTxId
      );
      if (dup) return dup;
    }

    const existing = await this.repos.deliveries.findById(params.tenantId, params.deliveryId);
    if (!existing) throw new Error("Delivery stop not found");

    const wasPending = existing.status === "pending";
    const nextQty = params.status === "delivered" ? Math.max(1, params.deliveredQty) : existing.deliveredQty;
    const nextEmpty = params.status === "delivered" ? Math.max(0, params.emptyReturned) : 0;

    const updated = await this.repos.deliveries.update(params.tenantId, existing.id, {
      driverId: params.driverId,
      status: params.status,
      deliveredQty: nextQty,
      emptyReturned: nextEmpty,
      clientTxId: params.clientTxId ?? existing.clientTxId,
      swipedAt: new Date().toISOString(),
    });

    // Update customer's running monthly gallons & jar balance when transitioning from pending -> delivered
    if (wasPending && params.status === "delivered" && existing.customerId) {
      const cust = await this.repos.customers.findById(params.tenantId, existing.customerId);
      if (cust) {
        const monthlyDelta = cust.billingType === "monthly" ? nextQty : 0;
        const jarDelta = nextQty - nextEmpty;
        await this.repos.customers.update(params.tenantId, cust.id, {
          monthlyGallonsDue: cust.monthlyGallonsDue + monthlyDelta,
          emptyJarBalance: Math.max(0, cust.emptyJarBalance + jarDelta),
        });
      }
    }

    return updated;
  }

  async rollbackDelivery(tenantId: string, deliveryId: string) {
    const existing = await this.repos.deliveries.findById(tenantId, deliveryId);
    if (!existing) throw new Error("Delivery stop not found");

    // If it was a walk-in sale, delete it on rollback
    if (existing.isWalkin) {
      await this.repos.deliveries.deleteById(tenantId, existing.id);
      return { rolledBack: true, deletedWalkin: true, deliveryId };
    }

    if (existing.status === "delivered" && existing.customerId) {
      const cust = await this.repos.customers.findById(tenantId, existing.customerId);
      if (cust) {
        const monthlyDelta = cust.billingType === "monthly" ? existing.deliveredQty : 0;
        const jarDelta = existing.deliveredQty - existing.emptyReturned;
        await this.repos.customers.update(tenantId, cust.id, {
          monthlyGallonsDue: Math.max(0, cust.monthlyGallonsDue - monthlyDelta),
          emptyJarBalance: Math.max(0, cust.emptyJarBalance - jarDelta),
        });
      }
    }

    const updated = await this.repos.deliveries.update(tenantId, existing.id, {
      status: "pending",
      swipedAt: null,
      clientTxId: null,
    });

    return { rolledBack: true, deletedWalkin: false, delivery: updated };
  }

  async createWalkInSale(params: {
    tenantId: string;
    driverId: string;
    date: string;
    qty: number;
    hasJarDeposit: boolean;
    paymentMode: "walkin_cash" | "walkin_qr";
    spot?: string;
    clientTxId?: string;
  }) {
    if (params.clientTxId) {
      const dup = await this.repos.deliveries.findByClientTxId(params.tenantId, params.clientTxId);
      if (dup) return { delivery: dup, payment: null };
    }

    const tenant = await this.repos.tenants.findById(params.tenantId);
    if (!tenant) throw new Error("Tenant not found");

    const deposit = params.hasJarDeposit ? tenant.jarDepositAmount : 0;
    const totalAmount = params.qty * tenant.pricePerGallon + deposit;
    const now = new Date().toISOString();

    const delivery = await this.repos.deliveries.create({
      id: crypto.randomUUID(),
      tenantId: params.tenantId,
      customerId: null,
      driverId: params.driverId,
      deliveryDate: params.date,
      isWalkin: true,
      walkinSpot: params.spot?.trim() || "Street Walk-In (No Sub)",
      requestedQty: params.qty,
      deliveredQty: params.qty,
      emptyReturned: params.hasJarDeposit ? 0 : params.qty,
      jarDeposit: deposit,
      status: "delivered",
      clientTxId: params.clientTxId ?? null,
      swipedAt: now,
      createdAt: now,
    });

    const payment = await this.repos.payments.create({
      id: crypto.randomUUID(),
      tenantId: params.tenantId,
      customerId: null,
      deliveryId: delivery.id,
      driverId: params.driverId,
      mode: params.paymentMode,
      amount: totalAmount,
      clientTxId: params.clientTxId ? `${params.clientTxId}-pay` : null,
      paidAt: now,
    });

    return { delivery, payment };
  }

  async recordPayment(params: {
    tenantId: string;
    driverId: string;
    customerId: string;
    deliveryId?: string;
    mode: PaymentMode;
    amount: number;
    clientTxId?: string;
  }) {
    if (params.clientTxId) {
      const dup = await this.repos.payments.findByClientTxId(params.tenantId, params.clientTxId);
      if (dup) return dup;
    }

    const payment = await this.repos.payments.create({
      id: crypto.randomUUID(),
      tenantId: params.tenantId,
      customerId: params.customerId,
      deliveryId: params.deliveryId ?? null,
      driverId: params.driverId,
      mode: params.mode,
      amount: params.amount,
      clientTxId: params.clientTxId ?? null,
      paidAt: new Date().toISOString(),
    });

    if (params.mode === "monthly_qr" || params.mode === "monthly_cash") {
      await this.repos.customers.update(params.tenantId, params.customerId, {
        monthlyGallonsDue: 0,
      });
    }

    return payment;
  }

  async getOwnerDashboard(tenantId: string, ownerId: string, date: string, preloadedTenant?: Tenant) {
    const { route, payments, users, customers } = await this.buildDailyRoute(tenantId, ownerId, date, {
      scopeToDriver: false,
      preloadedTenant,
    });

    const delivered = route.cards.filter((c) => c.delivery.status === "delivered");
    const pending = route.cards.filter((c) => c.delivery.status === "pending");
    const skipped = route.cards.filter((c) => c.delivery.status === "skipped");

    const gallonsDelivered = delivered.reduce((s, c) => s + c.delivery.deliveredQty, 0);
    const emptyJarsBack = delivered.reduce((s, c) => s + c.delivery.emptyReturned, 0);
    const plannedGallons = pending.reduce((s, c) => s + c.delivery.deliveredQty, 0);

    const qrCollected = payments
      .filter((p) => p.mode.endsWith("_qr"))
      .reduce((s, p) => s + p.amount, 0);
    const totalCollected = payments.reduce((s, p) => s + p.amount, 0);

    // Build complete per-driver breakdown ("who sold what")
    const activeParticipantIds = new Set<string>(
      users.filter((u) => u.role === "driver").map((u) => u.id)
    );
    for (const c of route.cards) {
      if (c.delivery.status !== "pending") activeParticipantIds.add(c.delivery.driverId);
    }
    for (const p of payments) {
      activeParticipantIds.add(p.driverId);
    }

    const paymentByDelivery = new Map<string, Payment>();
    for (const p of payments) {
      if (p.deliveryId) paymentByDelivery.set(p.deliveryId, p);
    }

    const userMap = new Map(users.map((u) => [u.id, u]));
    const driverStats = Array.from(activeParticipantIds)
      .map((driverId) => {
        const u = userMap.get(driverId);
        if (!u) return null;
        const driverCards = route.cards.filter((c) => c.delivery.driverId === driverId);
        const driverDelivered = driverCards.filter((c) => c.delivery.status === "delivered");
        const driverPending = driverCards.filter((c) => c.delivery.status === "pending");
        const driverSkipped = driverCards.filter((c) => c.delivery.status === "skipped");
        const driverPayments = payments.filter((p) => p.driverId === driverId);

        const routePlannedGallons = driverCards
          .filter((c) => !c.delivery.isWalkin)
          .reduce((s, c) => s + c.delivery.deliveredQty, 0);
        const routeGallons = driverDelivered
          .filter((c) => !c.delivery.isWalkin)
          .reduce((s, c) => s + c.delivery.deliveredQty, 0);
        const walkInGallons = driverDelivered
          .filter((c) => c.delivery.isWalkin)
          .reduce((s, c) => s + c.delivery.deliveredQty, 0);
        const totalGallons = routeGallons + walkInGallons;
        const driverEmpty = driverDelivered.reduce((s, c) => s + c.delivery.emptyReturned, 0);
        const routeStopsTotal = driverCards.filter((c) => !c.delivery.isWalkin).length;
        const routeStopsDone = driverDelivered.filter((c) => !c.delivery.isWalkin).length;

        const driverQr = driverPayments
          .filter((p) => p.mode.endsWith("_qr"))
          .reduce((s, p) => s + p.amount, 0);
        const driverCash = driverPayments
          .filter((p) => !p.mode.endsWith("_qr"))
          .reduce((s, p) => s + p.amount, 0);
        const driverTotalPay = driverQr + driverCash;
        const dailyTarget = u.dailyTarget ?? route.tenant.vanStockDefault;
        const targetPct = dailyTarget > 0 ? Math.round((totalGallons / dailyTarget) * 100) : 0;

        const salesItems = driverDelivered.map((c) => {
          const pay = paymentByDelivery.get(c.delivery.id);
          return {
            deliveryId: c.delivery.id,
            customerName: c.delivery.isWalkin
              ? `Walk-In · ${c.delivery.walkinSpot || "Street"}`
              : c.customer?.name ?? "Customer",
            isWalkin: c.delivery.isWalkin,
            qty: c.delivery.deliveredQty,
            emptyReturned: c.delivery.emptyReturned,
            amount: pay?.amount ?? 0,
            paymentMode: pay?.mode ?? null,
          };
        });

        return {
          driverId: u.id,
          driverName: u.name,
          phone: u.phone,
          area: u.area,
          role: u.role,
          isActive: u.isActive,
          dailyTarget,
          targetPct,
          assignedCustomersCount: customers.filter((c) => c.assignedDriverId === u.id).length,
          routeStopsTotal,
          routeStopsDone,
          pendingStops: driverPending.length,
          deliveredStops: driverDelivered.length,
          skippedStops: driverSkipped.length,
          routePlannedGallons,
          routeGallons,
          walkInGallons,
          totalGallons,
          emptyJarsBack: driverEmpty,
          cashCollected: driverCash,
          qrCollected: driverQr,
          totalCollected: driverTotalPay,
          salesItems,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null)
      .sort((a, b) => (a.role === "driver" ? 0 : 1) - (b.role === "driver" ? 0 : 1));

    const unassignedCustomersCount = customers.filter((c) => !c.assignedDriverId).length;

    return {
      tenant: route.tenant,
      date,
      kpis: {
        gallonsDelivered,
        emptyJarsBack,
        pendingStops: pending.length,
        plannedGallons,
        skippedStops: skipped.length,
        totalCollected,
        qrCollected,
      },
      driverStats,
      unassignedCustomersCount,
      cards: route.cards,
      recentPayments: payments,
    };
  }

  async getOwnerReport(
    tenantId: string,
    period: "daily" | "weekly" | "monthly",
    date: string,
    preloadedTenant?: Tenant
  ) {
    const daysBack = period === "daily" ? 0 : period === "weekly" ? 6 : 29;
    const startDate = addDaysStr(date, -daysBack);
    const [deliveries, payments, customers, tenant, users] = await Promise.all([
      this.repos.deliveries.findByTenantBetweenDates(tenantId, startDate, date),
      this.repos.payments.findByTenantBetweenDates(
        tenantId,
        `${startDate}T00:00:00.000Z`,
        `${date}T23:59:59.999Z`
      ),
      this.repos.customers.findByTenant(tenantId),
      preloadedTenant ? Promise.resolve(preloadedTenant) : this.repos.tenants.findById(tenantId),
      this.repos.users.findByTenant(tenantId),
    ]);

    const delivered = deliveries.filter((d) => d.status === "delivered");
    const routeGallons = delivered.filter((d) => !d.isWalkin).reduce((s, d) => s + d.deliveredQty, 0);
    const walkInGallons = delivered.filter((d) => d.isWalkin).reduce((s, d) => s + d.deliveredQty, 0);
    const emptyReturned = delivered.reduce((s, d) => s + d.emptyReturned, 0);
    const totalCollected = payments.reduce((s, p) => s + p.amount, 0);
    const qrCollected = payments.filter((p) => p.mode.endsWith("_qr")).reduce((s, p) => s + p.amount, 0);
    const monthlyBillsDue = customers
      .filter((c) => c.billingType === "monthly")
      .reduce((s, c) => s + c.monthlyGallonsDue * (tenant?.pricePerGallon ?? 40), 0);

    // Daily bucket series for chart rendering
    const buckets: Array<{ date: string; routeGallons: number; walkInGallons: number; collected: number }> = [];
    for (let offset = daysBack; offset >= 0; offset--) {
      const dStr = addDaysStr(date, -offset);
      const dayDel = delivered.filter((d) => d.deliveryDate === dStr);
      const dayPay = payments.filter((p) => p.paidAt.slice(0, 10) === dStr);
      buckets.push({
        date: dStr,
        routeGallons: dayDel.filter((d) => !d.isWalkin).reduce((s, d) => s + d.deliveredQty, 0),
        walkInGallons: dayDel.filter((d) => d.isWalkin).reduce((s, d) => s + d.deliveredQty, 0),
        collected: dayPay.reduce((s, p) => s + p.amount, 0),
      });
    }

    const driverIds = new Set<string>(users.filter((u) => u.role === "driver").map((u) => u.id));
    for (const d of delivered) driverIds.add(d.driverId);
    for (const p of payments) driverIds.add(p.driverId);
    const userMap = new Map(users.map((u) => [u.id, u]));

    const driverBreakdown = Array.from(driverIds)
      .map((driverId) => {
        const u = userMap.get(driverId);
        if (!u) return null;
        const del = delivered.filter((d) => d.driverId === driverId);
        const pay = payments.filter((p) => p.driverId === driverId);
        const rGal = del.filter((d) => !d.isWalkin).reduce((s, d) => s + d.deliveredQty, 0);
        const wGal = del.filter((d) => d.isWalkin).reduce((s, d) => s + d.deliveredQty, 0);
        const emp = del.reduce((s, d) => s + d.emptyReturned, 0);
        const col = pay.reduce((s, p) => s + p.amount, 0);
        return {
          driverId: u.id,
          driverName: u.name,
          dailyTarget: u.dailyTarget ?? tenant?.vanStockDefault ?? 40,
          routeGallons: rGal,
          walkInGallons: wGal,
          totalGallons: rGal + wGal,
          emptyReturned: emp,
          totalCollected: col,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    return {
      period,
      startDate,
      endDate: date,
      summary: {
        routeGallons,
        walkInGallons,
        totalGallons: routeGallons + walkInGallons,
        emptyReturned,
        totalCollected,
        qrCollected,
        monthlyBillsDue,
      },
      driverBreakdown,
      buckets,
    };
  }

  async getSaasOverview() {
    const today = todayDateStr();
    const [tenants, allUsers, todayDeliveries, allCustomers] = await Promise.all([
      this.repos.tenants.findAll(),
      this.repos.users.findAll(),
      this.repos.deliveries.findByDate(today),
      this.repos.customers.findAllActive(),
    ]);

    const driverCountByTenant = new Map<string, number>();
    for (const u of allUsers) {
      if (u.tenantId && u.role === "driver" && u.isActive) {
        driverCountByTenant.set(u.tenantId, (driverCountByTenant.get(u.tenantId) ?? 0) + 1);
      }
    }

    const customerCountByTenant = new Map<string, number>();
    for (const c of allCustomers) {
      customerCountByTenant.set(c.tenantId, (customerCountByTenant.get(c.tenantId) ?? 0) + 1);
    }

    const gallonsByTenant = new Map<string, number>();
    for (const d of todayDeliveries) {
      if (d.status === "delivered") {
        gallonsByTenant.set(d.tenantId, (gallonsByTenant.get(d.tenantId) ?? 0) + d.deliveredQty);
      }
    }

    let totalGallonsToday = 0;
    let totalDriverSeats = 0;

    const tenantSummaries = tenants.map((t) => {
      const drivers = driverCountByTenant.get(t.id) ?? 0;
      const customers = customerCountByTenant.get(t.id) ?? 0;
      const gallonsToday = gallonsByTenant.get(t.id) ?? 0;

      if (t.subStatus !== "suspended") totalDriverSeats += drivers;
      totalGallonsToday += gallonsToday;

      return {
        ...t,
        driversCount: drivers,
        customersCount: customers,
        gallonsToday,
      };
    });

    const activeCount = tenants.filter((t) => t.subStatus === "active").length;
    const trialCount = tenants.filter((t) => t.subStatus === "trial").length;
    const mrr = activeCount * 200; // ₹200/month SaaS model

    return {
      kpis: {
        mrr,
        activeTenants: activeCount,
        trialTenants: trialCount,
        totalTenants: tenants.length,
        totalGallonsToday,
        totalDriverSeats,
      },
      tenants: tenantSummaries,
    };
  }

  async onboardTenant(params: {
    name: string;
    city: string;
    upiId: string;
    qrImageUrl?: string | null;
    pricePerGallon: number;
    plan: PlanTier;
    ownerName: string;
    ownerPhone: string;
    ownerPin: string;
  }) {
    const now = new Date().toISOString();
    const nextMonth = new Date(Date.now() + 30 * 86400_000).toISOString();
    const prefix = params.name.replace(/[^a-zA-Z]/g, "").toUpperCase().slice(0, 6) || "WATER";
    const code = `${prefix}${Math.floor(10 + Math.random() * 89)}`;
    const tenantId = crypto.randomUUID();

    const tenant = await this.repos.tenants.create({
      id: tenantId,
      code,
      name: params.name,
      city: params.city,
      upiId: params.upiId,
      qrImageUrl: params.qrImageUrl ?? null,
      pricePerGallon: params.pricePerGallon,
      jarDepositAmount: 100,
      vanStockDefault: 40,
      brandColor: "#0284c7",
      plan: params.plan,
      subStatus: "active",
      subExpiresAt: nextMonth,
      createdAt: now,
    });

    const owner = await this.repos.users.create({
      id: crypto.randomUUID(),
      tenantId,
      name: params.ownerName,
      phone: params.ownerPhone,
      pinHash: await hashPin(params.ownerPin),
      role: "owner",
      area: null,
      dailyTarget: null,
      isActive: true,
      createdAt: now,
    });

    await this.repos.subscriptions.create({
      id: crypto.randomUUID(),
      tenantId,
      plan: params.plan,
      amount: 200,
      status: "paid",
      periodStart: now,
      periodEnd: nextMonth,
      referenceNote: `ONBOARD-${code}`,
      createdAt: now,
    });

    return { tenant, ownerId: owner.id };
  }

  async updateTenantSubscription(tenantId: string, patch: { subStatus?: SubStatus; plan?: PlanTier }) {
    return this.repos.tenants.update(tenantId, patch);
  }

  async renewTenantSubscription(params: {
    tenantId: string;
    days: number;
    amount: number;
    plan?: PlanTier;
    referenceNote?: string;
  }) {
    const tenant = await this.repos.tenants.findById(params.tenantId);
    if (!tenant) return null;

    const baseMs = Math.max(Date.now(), new Date(tenant.subExpiresAt).getTime() || Date.now());
    const nextExpiry = new Date(baseMs + params.days * 86400_000).toISOString();
    const nextPlan = params.plan ?? tenant.plan;

    const updated = await this.repos.tenants.update(tenant.id, {
      subStatus: "active",
      plan: nextPlan,
      subExpiresAt: nextExpiry,
    });

    const record = await this.repos.subscriptions.create({
      id: crypto.randomUUID(),
      tenantId: tenant.id,
      plan: nextPlan,
      amount: params.amount,
      status: "paid",
      periodStart: new Date().toISOString(),
      periodEnd: nextExpiry,
      referenceNote: params.referenceNote || `RENEW-${tenant.code}`,
      createdAt: new Date().toISOString(),
    });

    return { tenant: updated, subscription: record };
  }

  async updateUserAccount(
    userId: string,
    patch: {
      name?: string;
      phone?: string;
      pin?: string;
      area?: string | null;
      isActive?: boolean;
      dailyTarget?: number | null;
    }
  ): Promise<
    | { ok: true; user: { id: string; name: string; phone: string; role: string; tenantId: string | null; area: string | null; dailyTarget: number | null; isActive: boolean; createdAt: string } }
    | { ok: false; code: "NOT_FOUND" | "PHONE_EXISTS" }
  > {
    const existing = await this.repos.users.findById(userId);
    if (!existing) return { ok: false, code: "NOT_FOUND" };

    const nextPhone = patch.phone?.trim();
    if (nextPhone && nextPhone !== existing.phone) {
      const conflict = await this.repos.users.findByPhone(nextPhone);
      if (conflict && conflict.id !== existing.id) {
        return { ok: false, code: "PHONE_EXISTS" };
      }
    }

    const dbPatch: Partial<typeof existing> = {};
    if (patch.name !== undefined) dbPatch.name = patch.name.trim();
    if (nextPhone !== undefined) dbPatch.phone = nextPhone;
    if (patch.pin !== undefined) dbPatch.pinHash = await hashPin(patch.pin);
    if (patch.area !== undefined && existing.role === "driver") {
      dbPatch.area = patch.area?.trim() || null;
    }
    if (patch.isActive !== undefined) dbPatch.isActive = patch.isActive;
    if (patch.dailyTarget !== undefined) dbPatch.dailyTarget = patch.dailyTarget;

    const updated =
      Object.keys(dbPatch).length > 0 ? await this.repos.users.update(userId, dbPatch) : existing;
    if (!updated) return { ok: false, code: "NOT_FOUND" };

    return {
      ok: true,
      user: {
        id: updated.id,
        name: updated.name,
        phone: updated.phone,
        role: updated.role,
        tenantId: updated.tenantId,
        area: updated.area,
        dailyTarget: updated.dailyTarget,
        isActive: updated.isActive,
        createdAt: updated.createdAt,
      },
    };
  }

  async getOwnerDrivers(tenantId: string) {
    const [users, tenant] = await Promise.all([
      this.repos.users.findByTenant(tenantId),
      this.repos.tenants.findById(tenantId),
    ]);
    const defaultTarget = tenant?.vanStockDefault ?? 40;
    return users
      .filter((u) => u.role === "driver")
      .map((u) => ({
        id: u.id,
        name: u.name,
        phone: u.phone,
        area: u.area,
        dailyTarget: u.dailyTarget ?? defaultTarget,
        isActive: u.isActive,
        createdAt: u.createdAt,
      }));
  }

  async updateOwnerDriver(
    tenantId: string,
    driverId: string,
    patch: {
      name?: string;
      phone?: string;
      pin?: string;
      isActive?: boolean;
      area?: string | null;
      dailyTarget?: number | null;
    }
  ) {
    const user = await this.repos.users.findById(driverId);
    if (!user || user.tenantId !== tenantId || user.role !== "driver") {
      return { ok: false as const, code: "NOT_FOUND" as const };
    }
    const res = await this.updateUserAccount(driverId, patch);
    if (!res.ok) return res;
    const tenant = await this.repos.tenants.findById(tenantId);
    return {
      ok: true as const,
      driver: {
        id: res.user.id,
        name: res.user.name,
        phone: res.user.phone,
        area: res.user.area,
        dailyTarget: res.user.dailyTarget ?? tenant?.vanStockDefault ?? 40,
        isActive: res.user.isActive,
      },
    };
  }

  async getSaasTenantUsers(tenantId: string) {
    const [tenant, users] = await Promise.all([
      this.repos.tenants.findById(tenantId),
      this.repos.users.findByTenant(tenantId),
    ]);
    if (!tenant) return null;
    return users
      .filter((u) => u.role === "owner" || u.role === "driver")
      .sort((a, b) => (a.role === "owner" ? 0 : 1) - (b.role === "owner" ? 0 : 1))
      .map((u) => ({
        id: u.id,
        tenantId: u.tenantId,
        name: u.name,
        phone: u.phone,
        role: u.role,
        area: u.area,
        isActive: u.isActive,
        createdAt: u.createdAt,
      }));
  }

  async updateSaasTenant(
    tenantId: string,
    patch: {
      name?: string;
      city?: string;
      upiId?: string;
      qrImageUrl?: string | null;
      pricePerGallon?: number;
      jarDepositAmount?: number;
      vanStockDefault?: number;
      plan?: PlanTier;
      subStatus?: SubStatus;
    }
  ) {
    return this.repos.tenants.update(tenantId, patch);
  }

  async updateSaasUser(
    userId: string,
    patch: {
      name?: string;
      phone?: string;
      pin?: string;
      area?: string | null;
      isActive?: boolean;
      dailyTarget?: number | null;
    }
  ) {
    const user = await this.repos.users.findById(userId);
    if (!user || user.role === "superadmin") {
      return { ok: false as const, code: "NOT_FOUND" as const };
    }
    return this.updateUserAccount(userId, patch);
  }

  async deleteSaasTenant(tenantId: string): Promise<boolean> {
    return this.repos.tenants.deleteCascade(tenantId);
  }

  async deleteSaasUser(userId: string) {
    const user = await this.repos.users.findById(userId);
    if (!user) {
      return { ok: false as const, code: "NOT_FOUND" as const };
    }
    if (user.role === "superadmin") {
      return { ok: false as const, code: "FORBIDDEN" as const };
    }
    const deleted = await this.repos.users.deleteById(userId);
    if (!deleted) {
      return { ok: false as const, code: "NOT_FOUND" as const };
    }
    return { ok: true as const };
  }
}
