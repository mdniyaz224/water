import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createRepositories, type DbDialect } from "../repositories/factory.js";
import { hashPin } from "../utils/auth.js";

const envPath = path.resolve(process.cwd(), ".env");
if (fs.existsSync(envPath) && typeof process.loadEnvFile === "function") {
  process.loadEnvFile(envPath);
}

interface DealerSeedSpec {
  code: string;
  name: string;
  city: string;
  upiId: string;
  pricePerGallon: number;
  owner: { name: string; phone: string; pin: string };
  drivers: Array<{ name: string; phone: string; pin: string; area: string; dailyTarget: number }>;
  customers: Array<{
    name: string;
    phone: string;
    address: string;
    landmark: string;
    billingType: "daily" | "monthly";
    defaultQty: number;
    photoUrl: string;
    driverIndex: 0 | 1;
  }>;
}

const FIVE_DEALERS: DealerSeedSpec[] = [
  {
    code: "NEER01",
    name: "Neer Jal Suppliers",
    city: "Pune",
    upiId: "neerjal@upi",
    pricePerGallon: 40,
    owner: { name: "Suresh Sharma", phone: "9850010001", pin: "1111" },
    drivers: [
      { name: "Amit Patil", phone: "9850010002", pin: "2222", area: "Kothrud", dailyTarget: 40 },
      { name: "Deepak Kale", phone: "9850010003", pin: "2222", area: "Karve Nagar", dailyTarget: 35 },
    ],
    customers: [
      { name: "Asha Niwas", phone: "9851010001", address: "Lane 1, Kothrud", landmark: "Near Metro", billingType: "daily", defaultQty: 2, photoUrl: "avatar:sky", driverIndex: 0 },
      { name: "Om Sai Mess", phone: "9851010002", address: "Shop 5, Paud Road", landmark: "Corner Shop", billingType: "monthly", defaultQty: 4, photoUrl: "shop:amber", driverIndex: 0 },
      { name: "Deshmukh Villa", phone: "9851010003", address: "Bungalow 9, Dahanukar", landmark: "White Gate", billingType: "daily", defaultQty: 1, photoUrl: "avatar:emerald", driverIndex: 0 },
      { name: "Sagar Gym", phone: "9851010004", address: "2nd Floor, Karve Nagar", landmark: "Above Medical", billingType: "monthly", defaultQty: 3, photoUrl: "shop:indigo", driverIndex: 1 },
      { name: "Kulkarni Home", phone: "9851010005", address: "Flat 301, Hingne", landmark: "Blue Building", billingType: "daily", defaultQty: 2, photoUrl: "avatar:rose", driverIndex: 1 },
    ],
  },
  {
    code: "SHUDH02",
    name: "Shudh Aqua Hub",
    city: "Mumbai",
    upiId: "shudhaqua@upi",
    pricePerGallon: 45,
    owner: { name: "Mahesh Verma", phone: "9850020001", pin: "1111" },
    drivers: [
      { name: "Rohit Yadav", phone: "9850020002", pin: "2222", area: "Andheri East", dailyTarget: 45 },
      { name: "Vikas More", phone: "9850020003", pin: "2222", area: "Marol", dailyTarget: 40 },
    ],
    customers: [
      { name: "Metro Cafe", phone: "9851020001", address: "Chakala Road, Andheri E", landmark: "Opp Bank", billingType: "daily", defaultQty: 3, photoUrl: "shop:amber", driverIndex: 0 },
      { name: "Joshi Family", phone: "9851020002", address: "B-404, JB Nagar", landmark: "Park Gate", billingType: "monthly", defaultQty: 2, photoUrl: "avatar:sky", driverIndex: 0 },
      { name: "Sunrise Clinic", phone: "9851020003", address: "Ground Floor, MIDC", landmark: "Main Signal", billingType: "monthly", defaultQty: 2, photoUrl: "shop:indigo", driverIndex: 0 },
      { name: "Patel Traders", phone: "9851020004", address: "Marol Naka Gala 12", landmark: "Yellow Board", billingType: "daily", defaultQty: 2, photoUrl: "shop:amber", driverIndex: 1 },
      { name: "Neha Apartments", phone: "9851020005", address: "Wing C-102, Marol", landmark: "Security Gate", billingType: "daily", defaultQty: 1, photoUrl: "avatar:rose", driverIndex: 1 },
    ],
  },
  {
    code: "AMRIT03",
    name: "Amrit Drop Agency",
    city: "Surat",
    upiId: "amritdrop@upi",
    pricePerGallon: 35,
    owner: { name: "Kiran Patel", phone: "9850030001", pin: "1111" },
    drivers: [
      { name: "Harish Gohil", phone: "9850030002", pin: "2222", area: "Adajan", dailyTarget: 50 },
      { name: "Nitin Solanki", phone: "9850030003", pin: "2222", area: "Vesu", dailyTarget: 45 },
    ],
    customers: [
      { name: "Jalaram Snacks", phone: "9851030001", address: "LP Savani Road, Adajan", landmark: "Circle Corner", billingType: "daily", defaultQty: 4, photoUrl: "shop:amber", driverIndex: 0 },
      { name: "Shah Residence", phone: "9851030002", address: "Row House 7, Adajan", landmark: "Neem Tree", billingType: "monthly", defaultQty: 2, photoUrl: "avatar:emerald", driverIndex: 0 },
      { name: "Prime Textile", phone: "9851030003", address: "Shop 18, Pal Road", landmark: "1st Gate", billingType: "monthly", defaultQty: 3, photoUrl: "shop:indigo", driverIndex: 0 },
      { name: "Mehta Heights", phone: "9851030004", address: "Flat 601, Vesu", landmark: "Main Lobby", billingType: "daily", defaultQty: 2, photoUrl: "avatar:sky", driverIndex: 1 },
      { name: "Green Tea Stall", phone: "9851030005", address: "VIP Road, Vesu", landmark: "Bus Stop", billingType: "daily", defaultQty: 3, photoUrl: "shop:amber", driverIndex: 1 },
    ],
  },
  {
    code: "JALDH04",
    name: "Jaldhara Pure Water",
    city: "Patna",
    upiId: "jaldhara@upi",
    pricePerGallon: 40,
    owner: { name: "Rajeev Singh", phone: "9850040001", pin: "1111" },
    drivers: [
      { name: "Manoj Kumar", phone: "9850040002", pin: "2222", area: "Kankarbagh", dailyTarget: 40 },
      { name: "Pankaj Jha", phone: "9850040003", pin: "2222", area: "Boring Road", dailyTarget: 40 },
    ],
    customers: [
      { name: "Bihar Coaching", phone: "9851040001", address: "Main Road, Kankarbagh", landmark: "2nd Floor", billingType: "monthly", defaultQty: 5, photoUrl: "shop:indigo", driverIndex: 0 },
      { name: "Sinha House", phone: "9851040002", address: "Road 4, Rajendra Nagar", landmark: "Red Gate", billingType: "daily", defaultQty: 2, photoUrl: "avatar:sky", driverIndex: 0 },
      { name: "Annapurna Dhaba", phone: "9851040003", address: "Zero Mile Bypass", landmark: "Petrol Pump", billingType: "daily", defaultQty: 4, photoUrl: "shop:amber", driverIndex: 0 },
      { name: "Boring Road Mart", phone: "9851040004", address: "Crossing Chauraha", landmark: "Ground Floor", billingType: "daily", defaultQty: 2, photoUrl: "shop:amber", driverIndex: 1 },
      { name: "Verma Flat", phone: "9851040005", address: "302, Sri Krishna Puri", landmark: "Park Side", billingType: "monthly", defaultQty: 2, photoUrl: "avatar:rose", driverIndex: 1 },
    ],
  },
  {
    code: "PRANA05",
    name: "Prana Mineral Depot",
    city: "Nagpur",
    upiId: "pranawater@upi",
    pricePerGallon: 42,
    owner: { name: "Nikhil Joshi", phone: "9850050001", pin: "1111" },
    drivers: [
      { name: "Sachin Raut", phone: "9850050002", pin: "2222", area: "Dharampeth", dailyTarget: 40 },
      { name: "Gaurav Meshram", phone: "9850050003", pin: "2222", area: "Sitabuldi", dailyTarget: 40 },
    ],
    customers: [
      { name: "Orange City Cafe", phone: "9851050001", address: "West High Court Rd", landmark: "Corner Plot", billingType: "daily", defaultQty: 3, photoUrl: "shop:amber", driverIndex: 0 },
      { name: "Gadkari Home", phone: "9851050002", address: "Plot 12, Shivaji Nagar", landmark: "Temple Lane", billingType: "monthly", defaultQty: 2, photoUrl: "avatar:emerald", driverIndex: 0 },
      { name: "Apex Dental", phone: "9851050003", address: "Laxmi Nagar Square", landmark: "1st Floor", billingType: "monthly", defaultQty: 1, photoUrl: "shop:indigo", driverIndex: 0 },
      { name: "Sitabuldi Books", phone: "9851050004", address: "Main Market, Shop 21", landmark: "Near Gate 2", billingType: "daily", defaultQty: 2, photoUrl: "shop:amber", driverIndex: 1 },
      { name: "Tiwari Residence", phone: "9851050005", address: "Block B, Dhantoli", landmark: "Green Balcony", billingType: "daily", defaultQty: 2, photoUrl: "avatar:rose", driverIndex: 1 },
    ],
  },
];

export async function seedFiveDealers() {
  const repos = await createRepositories({
    dialect: (process.env.DB_DIALECT as DbDialect) || "sqlite",
    sqliteUrl: process.env.SQLITE_URL || "file:./data/aquaflow.db",
    tursoAuthToken: process.env.TURSO_AUTH_TOKEN,
    postgresUrl: process.env.DATABASE_URL,
  });

  await repos.init();

  const now = new Date().toISOString();
  const nextMonth = new Date(Date.now() + 30 * 86400_000).toISOString();

  for (const spec of FIVE_DEALERS) {
    let tenant = await repos.tenants.findByCode(spec.code);
    if (!tenant) {
      tenant = await repos.tenants.create({
        id: crypto.randomUUID(),
        code: spec.code,
        name: spec.name,
        city: spec.city,
        upiId: spec.upiId,
        pricePerGallon: spec.pricePerGallon,
        jarDepositAmount: 100,
        vanStockDefault: 45,
        brandColor: "#0284c7",
        plan: "growth",
        subStatus: "active",
        subExpiresAt: nextMonth,
        createdAt: now,
      });

      await repos.subscriptions.create({
        id: crypto.randomUUID(),
        tenantId: tenant.id,
        plan: "growth",
        amount: 200,
        status: "paid",
        periodStart: now,
        periodEnd: nextMonth,
        referenceNote: `SEED-${spec.code}`,
        createdAt: now,
      });
    }

    const existingOwner = await repos.users.findByPhone(spec.owner.phone);
    if (!existingOwner) {
      await repos.users.create({
        id: crypto.randomUUID(),
        tenantId: tenant.id,
        name: spec.owner.name,
        phone: spec.owner.phone,
        pinHash: await hashPin(spec.owner.pin),
        role: "owner",
        area: null,
        dailyTarget: null,
        isActive: true,
        createdAt: now,
      });
    }

    const driverIds: string[] = [];
    for (const drvSpec of spec.drivers) {
      let drv = await repos.users.findByPhone(drvSpec.phone);
      if (!drv) {
        drv = await repos.users.create({
          id: crypto.randomUUID(),
          tenantId: tenant.id,
          name: drvSpec.name,
          phone: drvSpec.phone,
          pinHash: await hashPin(drvSpec.pin),
          role: "driver",
          area: drvSpec.area,
          dailyTarget: drvSpec.dailyTarget,
          isActive: true,
          createdAt: now,
        });
      }
      driverIds.push(drv.id);
    }

    const existingCustomers = await repos.customers.findByTenant(tenant.id);
    const existingNames = new Set(existingCustomers.map((c) => c.name));
    let sortOrder = existingCustomers.length + 1;

    for (const custSpec of spec.customers) {
      if (existingNames.has(custSpec.name)) continue;
      await repos.customers.create({
        id: crypto.randomUUID(),
        tenantId: tenant.id,
        assignedDriverId: driverIds[custSpec.driverIndex] ?? null,
        name: custSpec.name,
        phone: custSpec.phone,
        address: custSpec.address,
        landmark: custSpec.landmark,
        photoUrl: custSpec.photoUrl,
        billingType: custSpec.billingType,
        defaultQty: custSpec.defaultQty,
        monthlyGallonsDue: custSpec.billingType === "monthly" ? 20 : 0,
        emptyJarBalance: custSpec.defaultQty,
        sortOrder: sortOrder++,
        isActive: true,
        createdAt: now,
      });
    }

    const finalUsers = await repos.users.findByTenant(tenant.id);
    const finalCustomers = await repos.customers.findByTenant(tenant.id);
    console.log(
      `Seeded ${tenant.code} (${tenant.name}): drivers=${finalUsers.filter((u) => u.role === "driver").length}, customers=${finalCustomers.length}`
    );
  }
}

seedFiveDealers()
  .then(() => {
    console.log("Done seeding 5 water dealers, 10 delivery partners, and 25 customers.");
    process.exit(0);
  })
  .catch((err) => {
    console.error("Failed seeding 5 dealers:", err);
    process.exit(1);
  });
