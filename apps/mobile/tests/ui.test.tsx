import React from "react";
import { Alert } from "react-native";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { PaymentQrModal } from "../src/components/PaymentQrModal";
import { SplashOverlay } from "../src/components/SplashOverlay";
import { WalkInModal } from "../src/components/WalkInModal";
import { DriverScreen } from "../src/screens/DriverScreen";
import { LoginScreen } from "../src/screens/LoginScreen";
import { OwnerDashboardScreen } from "../src/screens/OwnerDashboardScreen";
import { ProfileScreen } from "../src/screens/ProfileScreen";
import { SaasAdminScreen } from "../src/screens/SaasAdminScreen";
import { api } from "../src/services/api";
import type {
  AuthUser,
  DeliveryCard,
  DriverRouteResponse,
  OwnerDashboardResponse,
  OwnerReportResponse,
  SaasOverviewResponse,
  Tenant,
} from "../src/types/app";

const baseTenant: Tenant = {
  id: "tenant-1",
  code: "AQUA01",
  name: "Aqua Pure Suppliers",
  city: "Pune",
  upiId: "aquapure@upi",
  pricePerGallon: 40,
  jarDepositAmount: 100,
  vanStockDefault: 45,
  brandColor: "#0284c7",
  plan: "growth",
  subStatus: "active",
  subExpiresAt: "2027-01-20T00:00:00.000Z",
};

const ownerUser: AuthUser = {
  id: "owner-1",
  name: "Ramesh Dealer",
  phone: "9850010001",
  role: "owner",
  tenantId: baseTenant.id,
};

const driverUser: AuthUser = {
  id: "driver-1",
  name: "Sanjay Partner",
  phone: "9850010002",
  role: "driver",
  tenantId: baseTenant.id,
  area: "Sector 1",
  dailyTarget: 40,
};

describe("AquaFlow Mobile UI Unit Tests", () => {
  jest.setTimeout(15000);

  beforeEach(() => {
    jest.useFakeTimers();
    jest.spyOn(Alert, "alert").mockImplementation(() => {});
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it("LoginScreen renders, handles login errors, and signs in on valid credentials", async () => {
    const onSuccess = jest.fn();
    const loginSpy = jest
      .spyOn(api, "login")
      .mockRejectedValueOnce(new Error("Invalid phone or PIN"))
      .mockResolvedValueOnce({
        token: "jwt-token-1",
        user: ownerUser,
        tenant: baseTenant,
      });

    await render(<LoginScreen onSuccess={onSuccess} />);
    expect(screen.getByText("AquaFlow SaaS")).toBeTruthy();

    await fireEvent.changeText(screen.getByPlaceholderText("Enter 10-digit phone"), "9850010001");
    await fireEvent.changeText(screen.getByPlaceholderText("••••"), "9999");
    await fireEvent.press(screen.getByText("Sign In →"));

    await waitFor(() => {
      expect(screen.getByText("Invalid phone or PIN")).toBeTruthy();
    });
    expect(onSuccess).not.toHaveBeenCalled();

    await fireEvent.changeText(screen.getByPlaceholderText("••••"), "1111");
    await fireEvent.press(screen.getByText("Sign In →"));

    await waitFor(() => {
      expect(loginSpy).toHaveBeenCalledWith("9850010001", "1111");
      expect(onSuccess).toHaveBeenCalledWith({
        token: "jwt-token-1",
        user: ownerUser,
        tenant: baseTenant,
      });
    });
  });

  it("WalkInModal updates quantity, adds jar deposit, toggles QR, and submits walk-in cash", async () => {
    const onClose = jest.fn();
    const onComplete = jest.fn(async () => {});

    await render(
      <WalkInModal visible tenant={baseTenant} onClose={onClose} onComplete={onComplete} />
    );

    expect(screen.getAllByText("₹40").length).toBeGreaterThanOrEqual(1);
    await fireEvent.press(screen.getByText("+"));
    expect(screen.getAllByText("₹80").length).toBeGreaterThanOrEqual(1);

    await fireEvent.press(screen.getByText("🧴 New Jar"));
    expect(screen.getAllByText("₹180").length).toBeGreaterThanOrEqual(1);

    await fireEvent.changeText(
      screen.getByPlaceholderText("Optional: Spot / Name (leave empty if in hurry)"),
      "Market Gate"
    );

    await fireEvent.press(screen.getByText("📲 PAY BY QR"));
    await waitFor(() => {
      expect(screen.getByTestId("mock-qrcode")).toBeTruthy();
    });

    await fireEvent.press(screen.getByText("← Back"));
    await fireEvent.press(screen.getByText("💵 CASH PAID"));

    await waitFor(() => {
      expect(onComplete).toHaveBeenCalledWith({
        qty: 2,
        hasJarDeposit: true,
        paymentMode: "walkin_cash",
        spot: "Market Gate",
      });
      expect(onClose).toHaveBeenCalled();
    });
  });

  it("ProfileScreen displays account info and edits basic profile", async () => {
    const onProfileUpdated = jest.fn();
    const onToggleKeepScreenOn = jest.fn();
    const onLogout = jest.fn();

    const updateSpy = jest.spyOn(api, "updateProfile").mockResolvedValue({
      token: "new-token",
      user: { ...driverUser, name: "Sanjay Pro", area: "MG Road" },
    });

    await render(
      <ProfileScreen
        token="driver-token"
        user={driverUser}
        tenant={baseTenant}
        keepScreenOn
        onToggleKeepScreenOn={onToggleKeepScreenOn}
        onProfileUpdated={onProfileUpdated}
        onLogout={onLogout}
      />
    );

    expect(screen.getByText("Sanjay Partner")).toBeTruthy();
    expect(screen.getByText("Delivery Driver")).toBeTruthy();

    await fireEvent.press(screen.getByText("✏️ Edit"));
    await fireEvent.changeText(screen.getByPlaceholderText("Your name"), "Sanjay Pro");
    await fireEvent.changeText(screen.getByPlaceholderText("e.g. Gandhi Nagar"), "MG Road");
    await fireEvent.press(screen.getByText("✓ Save Profile"));

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith("driver-token", {
        name: "Sanjay Pro",
        phone: "9850010002",
        area: "MG Road",
      });
      expect(onProfileUpdated).toHaveBeenCalledWith(
        expect.objectContaining({ name: "Sanjay Pro", area: "MG Road" }),
        "new-token"
      );
    });
  });

  it("DriverScreen loads delivery queue, increments quantity, and marks delivered", async () => {
    const stopCard: DeliveryCard = {
      delivery: {
        id: "del-1",
        tenantId: baseTenant.id,
        customerId: "cust-1",
        driverId: driverUser.id,
        deliveryDate: "2026-12-21",
        isWalkin: false,
        walkinSpot: null,
        requestedQty: 1,
        deliveredQty: 1,
        emptyReturned: 1,
        jarDeposit: 0,
        status: "pending",
      },
      customer: {
        id: "cust-1",
        tenantId: baseTenant.id,
        assignedDriverId: driverUser.id,
        name: "Raju Bhai",
        phone: "9820144120",
        address: "House 14, Gandhi Nagar",
        landmark: "Green Gate",
        photoUrl: "avatar:sky",
        billingType: "daily",
        defaultQty: 1,
        monthlyGallonsDue: 0,
        emptyJarBalance: 1,
      },
      paidToday: false,
    };

    const routeData: DriverRouteResponse = {
      tenant: baseTenant,
      date: "2026-12-21",
      driverArea: "Sector 1",
      dailyTarget: 40,
      gallonsDelivered: 0,
      routePlannedGallons: 1,
      vanStockRemaining: 45,
      totalPaidToday: 0,
      cards: [stopCard],
    };

    jest.spyOn(api, "getDriverRoute").mockResolvedValue(routeData);
    const swipeSpy = jest.spyOn(api, "swipeDelivery").mockResolvedValue({
      delivery: { ...stopCard.delivery, status: "delivered", deliveredQty: 2 },
    });

    await render(<DriverScreen token="driver-token" />);

    await waitFor(() => {
      expect(screen.getByText("Raju Bhai")).toBeTruthy();
    });

    await fireEvent.press(screen.getAllByText("+")[0]);
    await fireEvent.press(screen.getByText("✓ Delivered"));

    await waitFor(() => {
      expect(swipeSpy).toHaveBeenCalledWith(
        "driver-token",
        expect.objectContaining({
          deliveryId: "del-1",
          status: "delivered",
          deliveredQty: 2,
        })
      );
    });
  });

  it("SaasAdminScreen creates 5 water dealers, edits dealer agency, and edits dealer/driver users", async () => {
    const dealers: SaasOverviewResponse["tenants"] = [];
    const usersByTenant: Record<
      string,
      Array<{
        id: string;
        tenantId: string | null;
        name: string;
        phone: string;
        role: "owner" | "driver";
        area?: string | null;
        isActive: boolean;
        createdAt: string;
      }>
    > = {};

    const buildOverview = (): SaasOverviewResponse => ({
      kpis: {
        mrr: dealers.filter((d) => d.subStatus === "active").length * 200,
        activeTenants: dealers.filter((d) => d.subStatus === "active").length,
        trialTenants: dealers.filter((d) => d.subStatus === "trial").length,
        totalTenants: dealers.length,
        totalGallonsToday: 0,
        totalDriverSeats: dealers.reduce((s, d) => s + d.driversCount, 0),
      },
      tenants: dealers.map((d) => ({ ...d })),
    });

    jest.spyOn(api, "getSaasOverview").mockImplementation(async () => buildOverview());

    const onboardSpy = jest.spyOn(api, "onboardTenant").mockImplementation(async (_tok, payload) => {
      const idx = dealers.length + 1;
      const tId = `dealer-${idx}`;
      const newTenant: Tenant = {
        id: tId,
        code: `WATER0${idx}`,
        name: payload.name,
        city: payload.city,
        upiId: payload.upiId,
        pricePerGallon: payload.pricePerGallon,
        jarDepositAmount: 100,
        vanStockDefault: 40,
        brandColor: "#0284c7",
        plan: "growth",
        subStatus: "active",
        subExpiresAt: "2027-01-21T00:00:00.000Z",
      };
      dealers.push({
        ...newTenant,
        driversCount: 2,
        customersCount: 5,
        gallonsToday: 0,
      });
      usersByTenant[tId] = [
        {
          id: `owner-${idx}`,
          tenantId: tId,
          name: payload.ownerName,
          phone: payload.ownerPhone,
          role: "owner",
          area: null,
          isActive: true,
          createdAt: "2026-12-21T00:00:00.000Z",
        },
        {
          id: `drv-${idx}-1`,
          tenantId: tId,
          name: `Partner ${idx}A`,
          phone: `98501${idx}0001`,
          role: "driver",
          area: "North Zone",
          isActive: true,
          createdAt: "2026-12-21T00:00:00.000Z",
        },
      ];
      return {
        tenant: newTenant,
        owner: usersByTenant[tId][0],
      };
    });

    jest.spyOn(api, "updateSaasTenant").mockImplementation(async (_tok, id, patch) => {
      const target = dealers.find((d) => d.id === id)!;
      Object.assign(target, patch);
      return { tenant: target };
    });

    jest.spyOn(api, "getSaasTenantUsers").mockImplementation(async (_tok, id) => ({
      users: usersByTenant[id] ?? [],
    }));

    const updateUserSpy = jest
      .spyOn(api, "updateSaasUser")
      .mockImplementation(async (_tok, userId, patch) => {
        for (const list of Object.values(usersByTenant)) {
          const found = list.find((u) => u.id === userId);
          if (found) {
            Object.assign(found, patch);
            return { user: found };
          }
        }
        throw new Error("User not found");
      });

    const { unmount } = await render(<SaasAdminScreen token="superadmin-token" />);

    await waitFor(() => {
      expect(screen.getByText("SaaS Admin (₹200/mo)")).toBeTruthy();
    });

    // Create 5 water dealers via the SaaS Admin UI form
    for (let i = 1; i <= 5; i++) {
      await fireEvent.press(screen.getByText("+ New Agency"));
      expect(screen.getByText("📷 Upload QR")).toBeTruthy();
      await fireEvent.changeText(screen.getByPlaceholderText("Agency Name"), `Water Dealer ${i}`);
      await fireEvent.changeText(screen.getByPlaceholderText("City"), `City ${i}`);
      await fireEvent.changeText(screen.getByPlaceholderText("Agency UPI ID"), `dealer${i}@upi`);
      await fireEvent.changeText(screen.getByPlaceholderText("Price per Gallon (₹)"), String(40 + i));
      await fireEvent.changeText(screen.getByPlaceholderText("Owner Name"), `Dealer Owner ${i}`);
      await fireEvent.changeText(screen.getByPlaceholderText("Owner Phone (Login)"), `98500${i}0001`);
      await fireEvent.changeText(screen.getByPlaceholderText("Owner PIN (4-8 digits)"), "1111");
      await fireEvent.press(screen.getByText("✓ Launch Tenant (₹200/mo)"));

      await waitFor(() => {
        expect(screen.getByText(`Water Dealer ${i}`)).toBeTruthy();
      });
    }

    expect(onboardSpy).toHaveBeenCalledTimes(5);
    expect(screen.getAllByText(/2 driver\(s\) · 5 customers/).length).toBe(5);

    // Super admin edits first Water Dealer agency details (and sees Upload QR control)
    await fireEvent.press(screen.getAllByText("✏️ Edit Agency")[0]);
    expect(screen.getByText("📷 Upload QR")).toBeTruthy();
    await fireEvent.press(screen.getByText("✓ Save Agency"));

    // Super admin opens Owner & Drivers for first Water Dealer and edits a user
    await fireEvent.press(screen.getAllByText("👥 Owner & Drivers")[0]);
    await waitFor(() => {
      expect(screen.getByText(/Dealer Owner 1/)).toBeTruthy();
      expect(screen.getByText(/Partner 1A/)).toBeTruthy();
    });

    await fireEvent.press(screen.getAllByText("✏️ Edit")[1]);
    await fireEvent.press(screen.getByText("✓ Save User"));

    await waitFor(() => {
      expect(updateUserSpy).toHaveBeenCalledWith(
        "superadmin-token",
        "drv-1-1",
        expect.objectContaining({ name: "Partner 1A", phone: "9850110001" })
      );
    });

    unmount();
  });

  it("OwnerDashboardScreen creates 2 delivery partners, edits a partner, and adds 5 customers", async () => {
    const drivers: Array<{
      id: string;
      name: string;
      phone: string;
      area?: string | null;
      dailyTarget: number;
      isActive: boolean;
    }> = [];
    const cards: DeliveryCard[] = [];

    const buildDash = (): OwnerDashboardResponse => ({
      tenant: baseTenant,
      date: "2026-12-21",
      kpis: {
        gallonsDelivered: 0,
        emptyJarsBack: 0,
        pendingStops: cards.length,
        plannedGallons: cards.reduce((s, c) => s + c.delivery.requestedQty, 0),
        skippedStops: 0,
        totalCollected: 0,
        qrCollected: 0,
      },
      driverStats: drivers.map((d) => {
        const assigned = cards.filter((c) => c.customer?.assignedDriverId === d.id);
        return {
          driverId: d.id,
          driverName: d.name,
          phone: d.phone,
          area: d.area ?? null,
          role: "driver",
          isActive: d.isActive,
          dailyTarget: d.dailyTarget,
          targetPct: 0,
          assignedCustomersCount: assigned.length,
          routeStopsTotal: assigned.length,
          routeStopsDone: 0,
          pendingStops: assigned.length,
          deliveredStops: 0,
          skippedStops: 0,
          routePlannedGallons: assigned.reduce((s, c) => s + c.delivery.requestedQty, 0),
          routeGallons: 0,
          walkInGallons: 0,
          totalGallons: 0,
          emptyJarsBack: 0,
          cashCollected: 0,
          qrCollected: 0,
          totalCollected: 0,
          salesItems: [],
        };
      }),
      unassignedCustomersCount: 0,
      cards: cards.map((c) => ({ ...c })),
    });

    const emptyReport: OwnerReportResponse = {
      period: "daily",
      startDate: "2026-12-21",
      endDate: "2026-12-21",
      summary: {
        routeGallons: 0,
        walkInGallons: 0,
        totalGallons: 0,
        emptyReturned: 0,
        totalCollected: 0,
        qrCollected: 0,
        monthlyBillsDue: 0,
      },
      driverBreakdown: [],
      buckets: [],
    };

    jest.spyOn(api, "getOwnerDashboard").mockImplementation(async () => buildDash());
    jest.spyOn(api, "getOwnerReport").mockResolvedValue(emptyReport);
    jest.spyOn(api, "getOwnerDrivers").mockImplementation(async () => ({
      drivers: drivers.map((d) => ({ ...d })),
    }));

    const createDriverSpy = jest
      .spyOn(api, "createDriver")
      .mockImplementation(async (_tok, payload) => {
        const drv = {
          id: `drv-${drivers.length + 1}`,
          name: payload.name,
          phone: payload.phone,
          area: payload.area ?? null,
          dailyTarget: 40,
          isActive: true,
        };
        drivers.push(drv);
        return { driver: drv };
      });

    const updateDriverSpy = jest
      .spyOn(api, "updateDriver")
      .mockImplementation(async (_tok, driverId, patch) => {
        const target = drivers.find((d) => d.id === driverId)!;
        Object.assign(target, patch);
        return { driver: target };
      });

    const createCustomerSpy = jest
      .spyOn(api, "createCustomer")
      .mockImplementation(async (_tok, payload) => {
        const idx = cards.length + 1;
        const assignedDriverId = payload.assignedDriverId ?? drivers[0]?.id ?? null;
        const customer = {
          id: `cust-${idx}`,
          tenantId: baseTenant.id,
          assignedDriverId,
          name: payload.name,
          phone: payload.phone,
          address: payload.address,
          landmark: payload.landmark,
          photoUrl: payload.photoUrl,
          billingType: payload.billingType,
          defaultQty: payload.defaultQty,
          monthlyGallonsDue: 0,
          emptyJarBalance: payload.defaultQty,
        };
        const driverObj = drivers.find((d) => d.id === assignedDriverId);
        cards.push({
          delivery: {
            id: `del-${idx}`,
            tenantId: baseTenant.id,
            customerId: customer.id,
            driverId: assignedDriverId || ownerUser.id,
            deliveryDate: "2026-12-21",
            isWalkin: false,
            walkinSpot: null,
            requestedQty: payload.defaultQty,
            deliveredQty: payload.defaultQty,
            emptyReturned: payload.defaultQty,
            jarDeposit: 0,
            status: "pending",
          },
          customer,
          driverName: driverObj?.name ?? "Shared",
          paidToday: false,
        });
        return { customer };
      });

    const { unmount } = await render(<OwnerDashboardScreen token="owner-token" />);

    await waitFor(() => {
      expect(screen.getByText("Drivers (0)")).toBeTruthy();
    });

    // 1. Add 2 Delivery Partners via Drivers tab
    await fireEvent.press(screen.getByText("Drivers (0)"));
    for (let d = 1; d <= 2; d++) {
      await fireEvent.press(screen.getByText("+ Add Delivery Boy"));
      await fireEvent.changeText(screen.getByPlaceholderText("e.g. Raju Kumar"), `Delivery Partner ${d}`);
      await fireEvent.changeText(screen.getByPlaceholderText("e.g. Gandhi Nagar"), `Zone ${d}`);
      await fireEvent.changeText(screen.getByPlaceholderText("e.g. 9876543210"), `986001000${d}`);
      await fireEvent.changeText(screen.getByPlaceholderText("4-8 digit PIN"), `222${d}`);
      await fireEvent.press(screen.getByText("+ Create Delivery Boy"));

      await waitFor(() => {
        expect(screen.getByText(`Delivery Partner ${d}`)).toBeTruthy();
      });
    }
    expect(createDriverSpy).toHaveBeenCalledTimes(2);
    expect(screen.getByText("Drivers (2)")).toBeTruthy();

    // Edit first Delivery Partner inline
    await fireEvent.press(screen.getAllByText("✏️ Edit")[0]);
    await fireEvent.press(screen.getByText("✓ Save Driver"));
    await waitFor(() => {
      expect(updateDriverSpy).toHaveBeenCalledWith(
        "owner-token",
        "drv-1",
        expect.objectContaining({ name: "Delivery Partner 1", phone: "9860010001" })
      );
    });

    // 2. Add 5 Customers via Stops tab and assign across the 2 delivery partners
    await fireEvent.press(screen.getByText("Stops (0)"));
    for (let c = 1; c <= 5; c++) {
      const assignedPartner = c <= 3 ? "Delivery Partner 1" : "Delivery Partner 2";
      await fireEvent.press(screen.getByText("+ Add Customer"));
      await fireEvent.changeText(screen.getByPlaceholderText("Customer name"), `Customer ${c}`);
      await fireEvent.changeText(screen.getByPlaceholderText("Phone"), `987001000${c}`);
      await fireEvent.changeText(screen.getByPlaceholderText("Full street / house address"), `Lane ${c}`);
      await fireEvent.changeText(screen.getByPlaceholderText("Landmark / Floor"), `Gate ${c}`);
      await fireEvent.press(screen.getAllByText(`👷 ${assignedPartner}`)[0]);
      await fireEvent.press(screen.getByText("✓ Save Customer"));

      await waitFor(() => {
        expect(screen.getByText(`Customer ${c}`)).toBeTruthy();
      });
    }

    expect(createCustomerSpy).toHaveBeenCalledTimes(5);
    expect(screen.getByText("Stops (5)")).toBeTruthy();

    // 3. Reports tab displays Upload QR button for water dealer
    await fireEvent.press(screen.getByText("Reports"));
    expect(screen.getByText("📷 Upload QR")).toBeTruthy();

    unmount();
  });

  it("PaymentQrModal supports Cash Accepted (daily_cash & monthly_cash) and custom dealer QR", async () => {
    const onConfirmPaid = jest.fn(async () => {});
    const cust = {
      id: "cust-m1",
      tenantId: baseTenant.id,
      name: "Meena Aunty",
      phone: "9820955014",
      address: "Flat 402, Skyview Tower",
      landmark: "4th Floor",
      photoUrl: "avatar:emerald",
      billingType: "monthly" as const,
      defaultQty: 1,
      monthlyGallonsDue: 20,
      emptyJarBalance: 1,
    };
    const tenantWithQr: Tenant = {
      ...baseTenant,
      qrImageUrl: "data:image/jpeg;base64,AAA",
    };

    await render(
      <PaymentQrModal
        visible
        tenant={tenantWithQr}
        customer={cust}
        delivery={{
          id: "del-m1",
          tenantId: baseTenant.id,
          customerId: cust.id,
          driverId: driverUser.id,
          deliveryDate: "2026-12-22",
          isWalkin: false,
          walkinSpot: null,
          requestedQty: 1,
          deliveredQty: 1,
          emptyReturned: 1,
          jarDeposit: 0,
          status: "pending",
        }}
        paidToday={false}
        onClose={jest.fn()}
        onConfirmPaid={onConfirmPaid}
      />
    );

    // Defaults to monthly bill (20 gal * 40 = 800); switch to Cash Accepted
    await fireEvent.press(screen.getByText("💵 Cash Accepted"));
    await fireEvent.press(screen.getByText("💵 Cash Received · ₹800"));

    await waitFor(() => {
      expect(onConfirmPaid).toHaveBeenCalledWith({
        customerId: "cust-m1",
        deliveryId: "del-m1",
        mode: "monthly_cash",
        amount: 800,
      });
    });

    // Switch to Daily Pay while still in Cash Accepted
    await fireEvent.press(screen.getByText("💧 Daily Pay"));
    await fireEvent.press(screen.getByText("💵 Cash Received · ₹40"));

    await waitFor(() => {
      expect(onConfirmPaid).toHaveBeenCalledWith({
        customerId: "cust-m1",
        deliveryId: "del-m1",
        mode: "daily_cash",
        amount: 40,
      });
    });
  });

  it("DriverScreen accepts 1-tap Cash payment for the active stop", async () => {
    const stopCard: DeliveryCard = {
      delivery: {
        id: "del-cash-1",
        tenantId: baseTenant.id,
        customerId: "cust-1",
        driverId: driverUser.id,
        deliveryDate: "2026-12-22",
        isWalkin: false,
        walkinSpot: null,
        requestedQty: 2,
        deliveredQty: 2,
        emptyReturned: 2,
        jarDeposit: 0,
        status: "pending",
      },
      customer: {
        id: "cust-1",
        tenantId: baseTenant.id,
        assignedDriverId: driverUser.id,
        name: "Raju Bhai",
        phone: "9820144120",
        address: "House 14, Gandhi Nagar",
        landmark: "Green Gate",
        photoUrl: "avatar:sky",
        billingType: "daily",
        defaultQty: 2,
        monthlyGallonsDue: 0,
        emptyJarBalance: 2,
      },
      paidToday: false,
    };

    jest.spyOn(api, "getDriverRoute").mockResolvedValue({
      tenant: baseTenant,
      date: "2026-12-22",
      driverArea: "Sector 1",
      dailyTarget: 40,
      gallonsDelivered: 0,
      routePlannedGallons: 2,
      vanStockRemaining: 45,
      totalPaidToday: 0,
      cards: [stopCard],
    });
    const paySpy = jest.spyOn(api, "recordPayment").mockResolvedValue({ payment: { id: "pay-1" } });

    await render(<DriverScreen token="driver-token" />);

    await waitFor(() => {
      expect(screen.getByText("Raju Bhai")).toBeTruthy();
    });

    await fireEvent.press(screen.getByText("💵 Cash"));

    await waitFor(() => {
      expect(paySpy).toHaveBeenCalledWith(
        "driver-token",
        expect.objectContaining({
          customerId: "cust-1",
          deliveryId: "del-cash-1",
          mode: "daily_cash",
          amount: 80,
        })
      );
    });
  });

  it("SplashOverlay renders branding and invokes onFinish once ready", async () => {
    const onFinish = jest.fn();
    const { unmount } = await render(<SplashOverlay ready onFinish={onFinish} />);

    expect(screen.getByText("AquaFlow")).toBeTruthy();
    expect(screen.getByText("PURE WATER DELIVERY SAAS")).toBeTruthy();
    expect(screen.getByText("Preparing your water route...")).toBeTruthy();

    await act(async () => {
      jest.advanceTimersByTime(1800);
    });
    await waitFor(() => {
      expect(onFinish).toHaveBeenCalled();
    });

    unmount();
  });

  it("LoginScreen shows inline validation errors for invalid phone or PIN before calling API", async () => {
    const loginSpy = jest.spyOn(api, "login");
    const onSuccess = jest.fn();
    await render(<LoginScreen onSuccess={onSuccess} />);

    await fireEvent.changeText(screen.getByPlaceholderText("Enter 10-digit phone"), "12345");
    await fireEvent.changeText(screen.getByPlaceholderText("••••"), "1111");
    await fireEvent.press(screen.getByText("Sign In →"));
    expect(screen.getByText("Enter a valid 10 to 15 digit mobile number.")).toBeTruthy();

    await fireEvent.changeText(screen.getByPlaceholderText("Enter 10-digit phone"), "9850010001");
    await fireEvent.changeText(screen.getByPlaceholderText("••••"), "12ab");
    await fireEvent.press(screen.getByText("Sign In →"));
    expect(screen.getByText("PIN must be 4 to 8 numeric digits.")).toBeTruthy();

    expect(loginSpy).not.toHaveBeenCalled();
    expect(onSuccess).not.toHaveBeenCalled();
  });

  it("SaasAdminScreen allows super admin to confirm and delete a user and an agency", async () => {
    const tenantsList: SaasOverviewResponse["tenants"] = [
      {
        id: "ten-del-1",
        code: "DEL01",
        name: "Delete Test Agency",
        city: "Pune",
        upiId: "del@upi",
        qrImageUrl: null,
        pricePerGallon: 40,
        jarDepositAmount: 100,
        vanStockDefault: 40,
        brandColor: "#0284c7",
        plan: "growth",
        subStatus: "active",
        subExpiresAt: "2027-01-20T00:00:00.000Z",
        driversCount: 1,
        customersCount: 0,
        gallonsToday: 0,
      },
    ];
    let usersList: Array<{
      id: string;
      tenantId: string | null;
      name: string;
      phone: string;
      role: "owner" | "driver";
      area?: string | null;
      isActive: boolean;
      createdAt: string;
    }> = [
      {
        id: "usr-del-1",
        tenantId: "ten-del-1",
        name: "Removable Driver",
        phone: "9899001122",
        role: "driver",
        area: "East",
        isActive: true,
        createdAt: "2026-12-20T00:00:00.000Z",
      },
    ];

    jest.spyOn(Alert, "alert").mockImplementation((_title, _msg, buttons) => {
      const confirmBtn = buttons?.find((b) => b.style === "destructive");
      confirmBtn?.onPress?.();
    });

    jest.spyOn(api, "getSaasOverview").mockImplementation(async () => ({
      kpis: {
        mrr: tenantsList.length * 200,
        totalTenants: tenantsList.length,
        activeTenants: tenantsList.length,
        trialTenants: 0,
        totalGallonsToday: 0,
        totalDriverSeats: usersList.length,
      },
      tenants: [...tenantsList],
    }));

    jest.spyOn(api, "getSaasTenantUsers").mockImplementation(async () => ({
      users: [...usersList],
    }));

    const delUserSpy = jest.spyOn(api, "deleteSaasUser").mockImplementation(async (_t, userId) => {
      usersList = usersList.filter((u) => u.id !== userId);
      return { ok: true, deletedUserId: userId };
    });

    const delTenantSpy = jest.spyOn(api, "deleteSaasTenant").mockImplementation(async (_t, tenantId) => {
      const idx = tenantsList.findIndex((t) => t.id === tenantId);
      if (idx >= 0) tenantsList.splice(idx, 1);
      return { ok: true, deletedTenantId: tenantId };
    });

    const { unmount } = await render(<SaasAdminScreen token="superadmin-del-token" />);

    await waitFor(() => {
      expect(screen.getByText("Delete Test Agency")).toBeTruthy();
    });

    await fireEvent.press(screen.getByText("👥 Owner & Drivers"));
    await waitFor(() => {
      expect(screen.getByText(/Removable Driver/)).toBeTruthy();
    });

    await fireEvent.press(screen.getByText("🗑️"));
    await waitFor(() => {
      expect(delUserSpy).toHaveBeenCalledWith("superadmin-del-token", "usr-del-1");
      expect(screen.queryByText(/Removable Driver/)).toBeNull();
    });

    await fireEvent.press(screen.getByText("🗑️ Delete"));
    await waitFor(() => {
      expect(delTenantSpy).toHaveBeenCalledWith("superadmin-del-token", "ten-del-1");
      expect(screen.queryByText("Delete Test Agency")).toBeNull();
    });

    unmount();
  });
});
