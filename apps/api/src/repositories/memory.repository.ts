import type {
  Customer,
  Delivery,
  Payment,
  SaasSubscription,
  Tenant,
  User,
} from "../types/domain.js";
import type { RepositoryBundle } from "./interfaces.js";

export function createMemoryRepositories(): RepositoryBundle {
  const tenants = new Map<string, Tenant>();
  const users = new Map<string, User>();
  const customers = new Map<string, Customer>();
  const deliveries = new Map<string, Delivery>();
  const payments = new Map<string, Payment>();
  const subscriptions = new Map<string, SaasSubscription>();

  return {
    dialect: "memory",
    async init() {},
    async close() {},

    tenants: {
      async findAll() {
        return Array.from(tenants.values());
      },
      async findById(id) {
        return tenants.get(id) ?? null;
      },
      async findByCode(code) {
        return Array.from(tenants.values()).find((t) => t.code === code) ?? null;
      },
      async create(tenant) {
        tenants.set(tenant.id, { ...tenant });
        return { ...tenant };
      },
      async update(id, patch) {
        const cur = tenants.get(id);
        if (!cur) return null;
        const next = { ...cur, ...patch };
        tenants.set(id, next);
        return { ...next };
      },
      async deleteCascade(id) {
        if (!tenants.has(id)) return false;
        tenants.delete(id);
        for (const [uid, u] of users) {
          if (u.tenantId === id) users.delete(uid);
        }
        for (const [cid, c] of customers) {
          if (c.tenantId === id) customers.delete(cid);
        }
        for (const [did, d] of deliveries) {
          if (d.tenantId === id) deliveries.delete(did);
        }
        for (const [pid, p] of payments) {
          if (p.tenantId === id) payments.delete(pid);
        }
        for (const [sid, s] of subscriptions) {
          if (s.tenantId === id) subscriptions.delete(sid);
        }
        return true;
      },
    },

    users: {
      async findByPhone(phone) {
        return Array.from(users.values()).find((u) => u.phone === phone) ?? null;
      },
      async findById(id) {
        return users.get(id) ?? null;
      },
      async findByTenant(tenantId) {
        return Array.from(users.values()).filter((u) => u.tenantId === tenantId);
      },
      async findAll() {
        return Array.from(users.values());
      },
      async create(user) {
        users.set(user.id, { ...user });
        return { ...user };
      },
      async update(id, patch) {
        const cur = users.get(id);
        if (!cur) return null;
        const next = { ...cur, ...patch };
        users.set(id, next);
        return { ...next };
      },
      async deleteById(id) {
        if (!users.has(id)) return false;
        users.delete(id);
        for (const [cid, c] of customers) {
          if (c.assignedDriverId === id) {
            customers.set(cid, { ...c, assignedDriverId: null });
          }
        }
        return true;
      },
    },

    customers: {
      async findByTenant(tenantId) {
        return Array.from(customers.values())
          .filter((c) => c.tenantId === tenantId && c.isActive)
          .sort((a, b) => a.sortOrder - b.sortOrder);
      },
      async findAllActive() {
        return Array.from(customers.values()).filter((c) => c.isActive);
      },
      async findById(tenantId, id) {
        const c = customers.get(id);
        return c && c.tenantId === tenantId ? { ...c } : null;
      },
      async create(customer) {
        customers.set(customer.id, { ...customer });
        return { ...customer };
      },
      async update(tenantId, id, patch) {
        const cur = customers.get(id);
        if (!cur || cur.tenantId !== tenantId) return null;
        const next = { ...cur, ...patch };
        customers.set(id, next);
        return { ...next };
      },
    },

    deliveries: {
      async findByTenantAndDate(tenantId, date) {
        return Array.from(deliveries.values()).filter(
          (d) => d.tenantId === tenantId && d.deliveryDate === date
        );
      },
      async findByDate(date) {
        return Array.from(deliveries.values()).filter((d) => d.deliveryDate === date);
      },
      async findByTenantBetweenDates(tenantId, startDate, endDate) {
        return Array.from(deliveries.values()).filter(
          (d) =>
            d.tenantId === tenantId &&
            d.deliveryDate >= startDate &&
            d.deliveryDate <= endDate
        );
      },
      async findById(tenantId, id) {
        const d = deliveries.get(id);
        return d && d.tenantId === tenantId ? { ...d } : null;
      },
      async findByClientTxId(tenantId, clientTxId) {
        return (
          Array.from(deliveries.values()).find(
            (d) => d.tenantId === tenantId && d.clientTxId === clientTxId
          ) ?? null
        );
      },
      async create(delivery) {
        deliveries.set(delivery.id, { ...delivery });
        return { ...delivery };
      },
      async createMany(items) {
        for (const delivery of items) {
          deliveries.set(delivery.id, { ...delivery });
        }
        return items.map((d) => ({ ...d }));
      },
      async update(tenantId, id, patch) {
        const cur = deliveries.get(id);
        if (!cur || cur.tenantId !== tenantId) return null;
        const next = { ...cur, ...patch };
        deliveries.set(id, next);
        return { ...next };
      },
      async deleteById(tenantId, id) {
        const cur = deliveries.get(id);
        if (cur && cur.tenantId === tenantId) {
          deliveries.delete(id);
        }
      },
    },

    payments: {
      async findByTenantAndDate(tenantId, date) {
        return Array.from(payments.values()).filter(
          (p) => p.tenantId === tenantId && p.paidAt.slice(0, 10) === date
        );
      },
      async findByTenantBetweenDates(tenantId, startIso, endIso) {
        return Array.from(payments.values()).filter(
          (p) => p.tenantId === tenantId && p.paidAt >= startIso && p.paidAt <= endIso
        );
      },
      async findByClientTxId(tenantId, clientTxId) {
        return (
          Array.from(payments.values()).find(
            (p) => p.tenantId === tenantId && p.clientTxId === clientTxId
          ) ?? null
        );
      },
      async create(payment) {
        payments.set(payment.id, { ...payment });
        return { ...payment };
      },
    },

    subscriptions: {
      async findByTenant(tenantId) {
        return Array.from(subscriptions.values()).filter((s) => s.tenantId === tenantId);
      },
      async create(sub) {
        subscriptions.set(sub.id, { ...sub });
        return { ...sub };
      },
    },
  };
}
