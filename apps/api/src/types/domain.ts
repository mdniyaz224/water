export type UserRole = "superadmin" | "owner" | "driver";
export type PlanTier = "starter" | "growth" | "pro";
export type SubStatus = "trial" | "active" | "suspended";
export type BillingType = "daily" | "monthly";
export type DeliveryStatus = "pending" | "delivered" | "skipped";
export type PaymentMode =
  | "daily_qr"
  | "monthly_qr"
  | "daily_cash"
  | "monthly_cash"
  | "walkin_cash"
  | "walkin_qr";

export interface Tenant {
  id: string;
  code: string;
  name: string;
  city: string;
  upiId: string;
  qrImageUrl?: string | null;
  pricePerGallon: number;
  jarDepositAmount: number;
  vanStockDefault: number;
  brandColor: string;
  plan: PlanTier;
  subStatus: SubStatus;
  subExpiresAt: string;
  createdAt: string;
}

export interface User {
  id: string;
  tenantId: string | null;
  name: string;
  phone: string;
  pinHash: string;
  role: UserRole;
  area: string | null;
  dailyTarget: number | null;
  isActive: boolean;
  createdAt: string;
}

export interface Customer {
  id: string;
  tenantId: string;
  assignedDriverId: string | null;
  name: string;
  phone: string;
  address: string;
  landmark: string;
  photoUrl: string;
  billingType: BillingType;
  defaultQty: number;
  monthlyGallonsDue: number;
  emptyJarBalance: number;
  sortOrder: number;
  isActive: boolean;
  createdAt: string;
}

export interface Delivery {
  id: string;
  tenantId: string;
  customerId: string | null;
  driverId: string;
  deliveryDate: string;
  isWalkin: boolean;
  walkinSpot: string | null;
  requestedQty: number;
  deliveredQty: number;
  emptyReturned: number;
  jarDeposit: number;
  status: DeliveryStatus;
  clientTxId: string | null;
  swipedAt: string | null;
  createdAt: string;
}

export interface Payment {
  id: string;
  tenantId: string;
  customerId: string | null;
  deliveryId: string | null;
  driverId: string;
  mode: PaymentMode;
  amount: number;
  clientTxId: string | null;
  paidAt: string;
}

export interface SaasSubscription {
  id: string;
  tenantId: string;
  plan: PlanTier;
  amount: number;
  status: "paid" | "pending" | "failed";
  periodStart: string;
  periodEnd: string;
  referenceNote: string;
  createdAt: string;
}

export interface AuthTokenPayload {
  sub: string;
  role: UserRole;
  tenantId: string | null;
  name: string;
}
