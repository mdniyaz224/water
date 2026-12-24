import AsyncStorage from "@react-native-async-storage/async-storage";
import { Platform } from "react-native";
import type {
  AuthUser,
  BillingType,
  DriverRouteResponse,
  OwnerDashboardResponse,
  OwnerReportResponse,
  PaymentMode,
  PlanTier,
  SaasOverviewResponse,
  SubStatus,
  Tenant,
} from "../types/app";

// Android emulator uses 10.0.2.2 to reach host localhost; iOS/web uses localhost
const DEFAULT_HOST = Platform.OS === "android" ? "http://10.0.2.2:4000" : "http://localhost:4000";
export const API_BASE_URL = process.env.EXPO_PUBLIC_API_URL || DEFAULT_HOST;

const OFFLINE_QUEUE_KEY = "aquaflow_offline_queue_v1";

export async function readScreenCache<T>(key: string): Promise<T | null> {
  try {
    const raw = await AsyncStorage.getItem(`aquaflow_cache_${key}`);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export async function writeScreenCache(key: string, value: unknown): Promise<void> {
  try {
    await AsyncStorage.setItem(`aquaflow_cache_${key}`, JSON.stringify(value));
  } catch {
    // Ignore storage quota / cache errors
  }
}

interface QueuedMutation {
  path: string;
  method: "POST" | "PATCH";
  body: Record<string, unknown>;
}

type BusyListener = (isBusy: boolean) => void;
const busyListeners = new Set<BusyListener>();
let activeMutations = 0;

export function subscribeApiBusy(listener: BusyListener): () => void {
  busyListeners.add(listener);
  listener(activeMutations > 0);
  return () => {
    busyListeners.delete(listener);
  };
}

function notifyBusy() {
  const busy = activeMutations > 0;
  for (const listener of busyListeners) {
    listener(busy);
  }
}

async function request<T>(
  path: string,
  options: { method?: string; token?: string; body?: unknown; silent?: boolean } = {}
): Promise<T> {
  const method = options.method || "GET";
  const trackBusy = method !== "GET" && !options.silent;
  if (trackBusy) {
    activeMutations += 1;
    notifyBusy();
  }
  try {
    const res = await fetch(`${API_BASE_URL}${path}`, {
      method,
      headers: {
        "content-type": "application/json",
        ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
      },
      body: options.body ? JSON.stringify(options.body) : undefined,
    });

    const data = (await res.json().catch(() => ({}))) as T & {
      error?: string;
      message?: string;
    };

    if (!res.ok) {
      throw new Error(data.message || data.error || `Request failed (${res.status})`);
    }
    return data;
  } finally {
    if (trackBusy) {
      activeMutations = Math.max(0, activeMutations - 1);
      notifyBusy();
    }
  }
}

export async function getOfflineQueueCount(): Promise<number> {
  const raw = await AsyncStorage.getItem(OFFLINE_QUEUE_KEY);
  const queue: QueuedMutation[] = raw ? JSON.parse(raw) : [];
  return queue.length;
}

export async function enqueueOfflineMutation(item: QueuedMutation): Promise<void> {
  const raw = await AsyncStorage.getItem(OFFLINE_QUEUE_KEY);
  const queue: QueuedMutation[] = raw ? JSON.parse(raw) : [];
  queue.push(item);
  await AsyncStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(queue));
}

export async function flushOfflineQueue(token: string): Promise<number> {
  const raw = await AsyncStorage.getItem(OFFLINE_QUEUE_KEY);
  if (!raw || raw === "[]") return 0;
  const queue: QueuedMutation[] = JSON.parse(raw);
  if (!queue.length) return 0;

  const remaining: QueuedMutation[] = [];
  let synced = 0;
  for (const item of queue) {
    try {
      await request(item.path, { method: item.method, token, body: item.body });
      synced++;
    } catch {
      remaining.push(item);
    }
  }
  await AsyncStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(remaining));
  return synced;
}

export const api = {
  login(phone: string, pin: string) {
    return request<{ token: string; user: AuthUser; tenant: Tenant | null }>(
      "/api/v1/auth/login",
      { method: "POST", body: { phone, pin } }
    );
  },

  updateProfile(
    token: string,
    body: { name?: string; phone?: string; area?: string | null; pin?: string }
  ) {
    return request<{ token: string; user: AuthUser }>("/api/v1/auth/profile", {
      method: "PATCH",
      token,
      body,
    });
  },

  getDriverRoute(token: string) {
    return request<DriverRouteResponse>("/api/v1/driver/route", { token });
  },

  swipeDelivery(
    token: string,
    body: {
      deliveryId: string;
      status: "delivered" | "skipped";
      deliveredQty: number;
      emptyReturned: number;
      clientTxId: string;
    }
  ) {
    return request("/api/v1/driver/swipe", { method: "POST", token, body });
  },

  rollbackDelivery(token: string, deliveryId: string) {
    return request("/api/v1/driver/rollback", {
      method: "POST",
      token,
      body: { deliveryId },
    });
  },

  createWalkIn(
    token: string,
    body: {
      qty: number;
      hasJarDeposit: boolean;
      paymentMode: "walkin_cash" | "walkin_qr";
      spot?: string;
      clientTxId: string;
    }
  ) {
    return request("/api/v1/driver/walkin", { method: "POST", token, body });
  },

  recordPayment(
    token: string,
    body: {
      customerId: string;
      deliveryId?: string;
      mode: PaymentMode;
      amount: number;
      clientTxId: string;
    }
  ) {
    return request("/api/v1/driver/payment", { method: "POST", token, body });
  },

  getOwnerDashboard(token: string, opts?: { silent?: boolean }) {
    return request<OwnerDashboardResponse>("/api/v1/owner/dashboard", { token, silent: opts?.silent });
  },

  getOwnerReport(token: string, period: "daily" | "weekly" | "monthly", opts?: { silent?: boolean }) {
    return request<OwnerReportResponse>(`/api/v1/owner/reports?period=${period}`, {
      token,
      silent: opts?.silent,
    });
  },

  createCustomer(
    token: string,
    body: {
      name: string;
      phone: string;
      address: string;
      landmark: string;
      photoUrl: string;
      billingType: BillingType;
      defaultQty: number;
      assignedDriverId?: string | null;
    }
  ) {
    return request("/api/v1/owner/customers", { method: "POST", token, body });
  },

  updateCustomer(
    token: string,
    customerId: string,
    patch: Partial<{
      name: string;
      phone: string;
      address: string;
      landmark: string;
      billingType: BillingType;
      defaultQty: number;
      assignedDriverId: string | null;
      isActive: boolean;
    }>
  ) {
    return request(`/api/v1/owner/customers/${customerId}`, {
      method: "PATCH",
      token,
      body: patch,
    });
  },

  updateOwnerSettings(
    token: string,
    patch: Partial<{
      upiId: string;
      qrImageUrl: string | null;
      pricePerGallon: number;
      jarDepositAmount: number;
      vanStockDefault: number;
    }>
  ) {
    return request<{ tenant: Tenant }>("/api/v1/owner/settings", {
      method: "PATCH",
      token,
      body: patch,
    });
  },

  getOwnerDrivers(token: string, opts?: { silent?: boolean }) {
    return request<{
      drivers: Array<{ id: string; name: string; phone: string; area?: string | null; dailyTarget: number; isActive: boolean }>;
    }>("/api/v1/owner/drivers", { token, silent: opts?.silent });
  },

  createDriver(
    token: string,
    body: { name: string; phone: string; pin: string; area?: string | null; dailyTarget?: number | null }
  ) {
    return request("/api/v1/owner/drivers", { method: "POST", token, body });
  },

  updateDriver(
    token: string,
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
    return request(`/api/v1/owner/drivers/${driverId}`, {
      method: "PATCH",
      token,
      body: patch,
    });
  },

  toggleDriverActive(token: string, driverId: string, isActive: boolean) {
    return request(`/api/v1/owner/drivers/${driverId}`, {
      method: "PATCH",
      token,
      body: { isActive },
    });
  },

  getSaasOverview(token: string) {
    return request<SaasOverviewResponse>("/api/v1/saas/overview", { token });
  },

  getSaasTenantUsers(token: string, tenantId: string) {
    return request<{
      users: Array<{
        id: string;
        tenantId: string | null;
        name: string;
        phone: string;
        role: "owner" | "driver";
        area?: string | null;
        isActive: boolean;
        createdAt: string;
      }>;
    }>(`/api/v1/saas/tenants/${tenantId}/users`, { token });
  },

  updateSaasTenant(
    token: string,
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
    return request<{ tenant: Tenant }>(`/api/v1/saas/tenants/${tenantId}`, {
      method: "PATCH",
      token,
      body: patch,
    });
  },

  updateSaasUser(
    token: string,
    userId: string,
    patch: {
      name?: string;
      phone?: string;
      pin?: string;
      area?: string | null;
      isActive?: boolean;
    }
  ) {
    return request(`/api/v1/saas/users/${userId}`, {
      method: "PATCH",
      token,
      body: patch,
    });
  },

  onboardTenant(
    token: string,
    body: {
      name: string;
      city: string;
      upiId: string;
      qrImageUrl?: string | null;
      pricePerGallon: number;
      plan: PlanTier;
      ownerName: string;
      ownerPhone: string;
      ownerPin: string;
    }
  ) {
    return request("/api/v1/saas/tenants", { method: "POST", token, body });
  },

  updateTenantSub(
    token: string,
    tenantId: string,
    patch: { subStatus?: SubStatus; plan?: PlanTier }
  ) {
    return request(`/api/v1/saas/tenants/${tenantId}/subscription`, {
      method: "PATCH",
      token,
      body: patch,
    });
  },

  renewTenant(
    token: string,
    tenantId: string,
    body: { days?: number; amount?: number; plan?: PlanTier; referenceNote?: string }
  ) {
    return request(`/api/v1/saas/tenants/${tenantId}/renew`, {
      method: "POST",
      token,
      body,
    });
  },

  deleteSaasTenant(token: string, tenantId: string) {
    return request<{ ok: boolean; deletedTenantId: string }>(`/api/v1/saas/tenants/${tenantId}`, {
      method: "DELETE",
      token,
    });
  },

  deleteSaasUser(token: string, userId: string) {
    return request<{ ok: boolean; deletedUserId: string }>(`/api/v1/saas/users/${userId}`, {
      method: "DELETE",
      token,
    });
  },
};
