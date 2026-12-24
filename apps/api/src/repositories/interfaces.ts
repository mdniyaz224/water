import type {
  Customer,
  Delivery,
  Payment,
  SaasSubscription,
  Tenant,
  User,
} from "../types/domain.js";

export interface ITenantRepository {
  findAll(): Promise<Tenant[]>;
  findById(id: string): Promise<Tenant | null>;
  findByCode(code: string): Promise<Tenant | null>;
  create(tenant: Tenant): Promise<Tenant>;
  update(id: string, patch: Partial<Tenant>): Promise<Tenant | null>;
  deleteCascade(id: string): Promise<boolean>;
}

export interface IUserRepository {
  findByPhone(phone: string): Promise<User | null>;
  findById(id: string): Promise<User | null>;
  findByTenant(tenantId: string): Promise<User[]>;
  findAll(): Promise<User[]>;
  create(user: User): Promise<User>;
  update(id: string, patch: Partial<User>): Promise<User | null>;
  deleteById(id: string): Promise<boolean>;
}

export interface ICustomerRepository {
  findByTenant(tenantId: string): Promise<Customer[]>;
  findAllActive(): Promise<Customer[]>;
  findById(tenantId: string, id: string): Promise<Customer | null>;
  create(customer: Customer): Promise<Customer>;
  update(tenantId: string, id: string, patch: Partial<Customer>): Promise<Customer | null>;
}

export interface IDeliveryRepository {
  findByTenantAndDate(tenantId: string, date: string): Promise<Delivery[]>;
  findByDate(date: string): Promise<Delivery[]>;
  findByTenantBetweenDates(tenantId: string, startDate: string, endDate: string): Promise<Delivery[]>;
  findById(tenantId: string, id: string): Promise<Delivery | null>;
  findByClientTxId(tenantId: string, clientTxId: string): Promise<Delivery | null>;
  create(delivery: Delivery): Promise<Delivery>;
  createMany(deliveries: Delivery[]): Promise<Delivery[]>;
  update(tenantId: string, id: string, patch: Partial<Delivery>): Promise<Delivery | null>;
  deleteById(tenantId: string, id: string): Promise<void>;
}

export interface IPaymentRepository {
  findByTenantAndDate(tenantId: string, date: string): Promise<Payment[]>;
  findByTenantBetweenDates(tenantId: string, startIso: string, endIso: string): Promise<Payment[]>;
  findByClientTxId(tenantId: string, clientTxId: string): Promise<Payment | null>;
  create(payment: Payment): Promise<Payment>;
}

export interface ISubscriptionRepository {
  findByTenant(tenantId: string): Promise<SaasSubscription[]>;
  create(sub: SaasSubscription): Promise<SaasSubscription>;
}

export interface RepositoryBundle {
  dialect: "memory" | "sqlite" | "postgres";
  tenants: ITenantRepository;
  users: IUserRepository;
  customers: ICustomerRepository;
  deliveries: IDeliveryRepository;
  payments: IPaymentRepository;
  subscriptions: ISubscriptionRepository;
  init(): Promise<void>;
  close(): Promise<void>;
}
