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

export interface AuthUser {
  id: string;
  name: string;
  phone: string;
  role: UserRole;
  tenantId: string | null;
  area?: string | null;
  dailyTarget?: number | null;
}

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
}

export interface Customer {
  id: string;
  tenantId: string;
  assignedDriverId?: string | null;
  name: string;
  phone: string;
  address: string;
  landmark: string;
  photoUrl: string;
  billingType: BillingType;
  defaultQty: number;
  monthlyGallonsDue: number;
  emptyJarBalance: number;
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
}

export interface DeliveryCard {
  delivery: Delivery;
  customer: Customer | null;
  driverName?: string;
  paidToday: boolean;
}

export interface DriverRouteResponse {
  tenant: Tenant;
  date: string;
  driverArea?: string | null;
  dailyTarget: number;
  gallonsDelivered: number;
  routePlannedGallons: number;
  vanStockRemaining: number;
  totalPaidToday: number;
  cards: DeliveryCard[];
}

export interface DriverSaleItem {
  deliveryId: string;
  customerName: string;
  isWalkin: boolean;
  qty: number;
  emptyReturned: number;
  amount: number;
  paymentMode: PaymentMode | null;
}

export interface DriverStats {
  driverId: string;
  driverName: string;
  phone: string;
  area?: string | null;
  role: UserRole;
  isActive: boolean;
  dailyTarget: number;
  targetPct: number;
  assignedCustomersCount: number;
  routeStopsTotal: number;
  routeStopsDone: number;
  pendingStops: number;
  deliveredStops: number;
  skippedStops: number;
  routePlannedGallons: number;
  routeGallons: number;
  walkInGallons: number;
  totalGallons: number;
  emptyJarsBack: number;
  cashCollected: number;
  qrCollected: number;
  totalCollected: number;
  salesItems: DriverSaleItem[];
}

export interface OwnerDashboardResponse {
  tenant: Tenant;
  date: string;
  kpis: {
    gallonsDelivered: number;
    emptyJarsBack: number;
    pendingStops: number;
    plannedGallons: number;
    skippedStops: number;
    totalCollected: number;
    qrCollected: number;
  };
  driverStats: DriverStats[];
  unassignedCustomersCount: number;
  cards: DeliveryCard[];
}

export interface OwnerReportResponse {
  period: "daily" | "weekly" | "monthly";
  startDate: string;
  endDate: string;
  summary: {
    routeGallons: number;
    walkInGallons: number;
    totalGallons: number;
    emptyReturned: number;
    totalCollected: number;
    qrCollected: number;
    monthlyBillsDue: number;
  };
  driverBreakdown?: Array<{
    driverId: string;
    driverName: string;
    dailyTarget: number;
    routeGallons: number;
    walkInGallons: number;
    totalGallons: number;
    emptyReturned: number;
    totalCollected: number;
  }>;
  buckets: Array<{
    date: string;
    routeGallons: number;
    walkInGallons: number;
    collected: number;
  }>;
}

export interface SaasOverviewResponse {
  kpis: {
    mrr: number;
    activeTenants: number;
    trialTenants: number;
    totalTenants: number;
    totalGallonsToday: number;
    totalDriverSeats: number;
  };
  tenants: Array<
    Tenant & {
      driversCount: number;
      customersCount: number;
      gallonsToday: number;
    }
  >;
}
