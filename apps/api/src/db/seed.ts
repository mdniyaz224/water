import crypto from "node:crypto";
import type { RepositoryBundle } from "../repositories/interfaces.js";
import { hashPin } from "../utils/auth.js";

export async function seedIfEmpty(repos: RepositoryBundle): Promise<void> {
  const [existingTenants, existingUsers] = await Promise.all([
    repos.tenants.findAll(),
    repos.users.findAll(),
  ]);
  if (existingTenants.length > 0 || existingUsers.length > 0) return;

  const now = new Date().toISOString();
  const nextMonth = new Date(Date.now() + 30 * 86400_000).toISOString();

  // 1. Platform Super Admin (You)
  await repos.users.create({
    id: crypto.randomUUID(),
    tenantId: null,
    name: "Platform Admin",
    phone: "9999999999",
    pinHash: await hashPin("0000"),
    role: "superadmin",
    area: null,
    dailyTarget: null,
    isActive: true,
    createdAt: now,
  });

  // 2. Tenant 1: Ganga Pure Water (₹200/mo Standard SaaS)
  const t1Id = "tenant-ganga-01";
  await repos.tenants.create({
    id: t1Id,
    code: "GANGA01",
    name: "Ganga Pure Water",
    city: "Surat",
    upiId: "gangawater@upi",
    pricePerGallon: 40,
    jarDepositAmount: 100,
    vanStockDefault: 40,
    brandColor: "#0284c7",
    plan: "growth",
    subStatus: "active",
    subExpiresAt: nextMonth,
    createdAt: now,
  });

  await repos.users.create({
    id: "user-ganga-owner",
    tenantId: t1Id,
    name: "Ramesh Owner",
    phone: "9820000001",
    pinHash: await hashPin("1111"),
    role: "owner",
    area: null,
    dailyTarget: null,
    isActive: true,
    createdAt: now,
  });

  await repos.users.create({
    id: "user-ganga-driver",
    tenantId: t1Id,
    name: "Sanjay Driver",
    phone: "9820000002",
    pinHash: await hashPin("2222"),
    role: "driver",
    area: "Main Route",
    dailyTarget: 40,
    isActive: true,
    createdAt: now,
  });

  const gangaCustomers = [
    {
      id: "cust-g1",
      name: "Raju Bhai",
      phone: "9820144120",
      address: "House 14, Gandhi Nagar, Lane 2",
      landmark: "Green Gate · Ground Floor",
      billingType: "daily" as const,
      defaultQty: 1,
      monthlyGallonsDue: 0,
      photoUrl: "avatar:sky",
    },
    {
      id: "cust-g2",
      name: "Fatima Didi",
      phone: "9820188311",
      address: "Plot 22, Rose Colony, Main Road",
      landmark: "Pink House · 2nd Door Left",
      billingType: "monthly" as const,
      defaultQty: 2,
      monthlyGallonsDue: 28,
      photoUrl: "avatar:rose",
    },
    {
      id: "cust-g3",
      name: "Balaji Tea Shop",
      phone: "9820419200",
      address: "Shop 3, Station Chowk Market",
      landmark: "Main Corner · Yellow Canopy",
      billingType: "daily" as const,
      defaultQty: 3,
      monthlyGallonsDue: 0,
      photoUrl: "shop:amber",
    },
    {
      id: "cust-g4",
      name: "Meena Aunty",
      phone: "9820955014",
      address: "Flat 402, Skyview Tower, Block B",
      landmark: "Blue Lift · 4th Floor",
      billingType: "monthly" as const,
      defaultQty: 1,
      monthlyGallonsDue: 24,
      photoUrl: "avatar:emerald",
    },
  ];

  for (let i = 0; i < gangaCustomers.length; i++) {
    const c = gangaCustomers[i];
    await repos.customers.create({
      id: c.id,
      tenantId: t1Id,
      assignedDriverId: null,
      name: c.name,
      phone: c.phone,
      address: c.address,
      landmark: c.landmark,
      photoUrl: c.photoUrl,
      billingType: c.billingType,
      defaultQty: c.defaultQty,
      monthlyGallonsDue: c.monthlyGallonsDue,
      emptyJarBalance: c.defaultQty,
      sortOrder: i + 1,
      isActive: true,
      createdAt: now,
    });
  }

  await repos.subscriptions.create({
    id: crypto.randomUUID(),
    tenantId: t1Id,
    plan: "growth",
    amount: 200,
    status: "paid",
    periodStart: now,
    periodEnd: nextMonth,
    referenceNote: "UPI-200-GANGA01",
    createdAt: now,
  });

  // 3. Tenant 2: Himalaya Aqua Depot
  const t2Id = "tenant-himalaya-02";
  await repos.tenants.create({
    id: t2Id,
    code: "HIMALAYA02",
    name: "Himalaya Aqua Depot",
    city: "Pune",
    upiId: "himalayaaqua@upi",
    pricePerGallon: 50,
    jarDepositAmount: 100,
    vanStockDefault: 60,
    brandColor: "#4f46e5",
    plan: "starter",
    subStatus: "trial",
    subExpiresAt: nextMonth,
    createdAt: now,
  });

  await repos.users.create({
    id: "user-himalaya-owner",
    tenantId: t2Id,
    name: "Vikram Owner",
    phone: "9820000003",
    pinHash: await hashPin("3333"),
    role: "owner",
    area: null,
    dailyTarget: null,
    isActive: true,
    createdAt: now,
  });

  await repos.users.create({
    id: "user-himalaya-driver",
    tenantId: t2Id,
    name: "Karan Driver",
    phone: "9820000004",
    pinHash: await hashPin("4444"),
    role: "driver",
    area: "Main Route",
    dailyTarget: 40,
    isActive: true,
    createdAt: now,
  });

  await repos.customers.create({
    id: "cust-h1",
    tenantId: t2Id,
    assignedDriverId: null,
    name: "Vikram Gym",
    phone: "9811223344",
    address: "FC Road, 2nd Floor, Gate 1",
    landmark: "Above HDFC ATM",
    photoUrl: "shop:indigo",
    billingType: "monthly",
    defaultQty: 4,
    monthlyGallonsDue: 60,
    emptyJarBalance: 4,
    sortOrder: 1,
    isActive: true,
    createdAt: now,
  });
}
