# AquaFlow SaaS — Complete Development Specification

> **Product:** Multi-Tenant Water Supply Mobile SaaS (Tinder-Style Driver App + Owner Mobile Dashboard + Super Admin SaaS Panel)  
> **Target Pricing:** ₹200 / month per water agency (tenant)  
> **Mobile Stack:** React Native (Expo + TypeScript) — single mobile codebase for Android & iOS  
> **Backend & DB Strategy:** API-first + Repository Pattern (Database-agnostic, easily swappable in the future)

---

## 1. Business Model & Low-Cost Architecture (Built for ₹200/Month)

Selling a SaaS at **₹200/month per tenant** requires keeping infrastructure cost **under ₹10–₹20 per tenant/month** so your profit margin stays > 85–90%.

### Cost-Saving Engineering Decisions
| Feature | Expensive Approach (Avoid) | ₹200/mo Low-Cost Approach (Use This) | Est. Cost |
| :--- | :--- | :--- | :--- |
| **Database** | Managed Firebase/AWS RDS per tenant | Shared multi-tenant DB (`tenant_id`) on **PostgreSQL (Neon / Supabase / VPS)** or **Turso (SQLite)** | ₹0 – ₹600/mo total for 100+ tenants |
| **Backend API** | Heavy microservices / AWS ECS | Single lightweight **Node.js + Hono/Fastify** API container | Included in ₹500–₹800/mo VPS or free tier |
| **Customer Photos** | Uncompressed uploads on S3 (high egress) | Compress on phone to **WebP (< 50 KB)** via `expo-image-manipulator`, store on **Cloudflare R2** (10 GB free, **₹0 egress**) | ₹0/mo up to ~180,000 photos |
| **Driver Login** | Paid SMS OTP on every login (₹0.20/SMS) | **Phone Number + 4-digit PIN** (hashed with bcrypt/argon2) | ₹0/mo |
| **Voice Readout (`🔊`)** | Cloud TTS API (Google/ElevenLabs) | **`expo-speech`** (built-in offline device text-to-speech) | ₹0/mo |
| **Maps / Directions** | Google Maps Directions SDK (paid API) | Deep-link to native Google Maps (`https://www.google.com/maps/search/?api=1&query=...`) | ₹0/mo |
| **QR Payments** | Payment Gateway (2% MDR fee) | Client-side UPI QR (`upi://pay?pa=<tenant_upi>&am=...`) via `react-native-qrcode-svg` | ₹0/mo (0% fee) |

### Unit Economics Estimate
- **At 50 Tenants (₹10,000/mo revenue):** ~₹600/mo infra (1 small VPS + Cloudflare R2 free tier) → **~94% gross margin**
- **At 500 Tenants (₹1,00,000/mo revenue):** ~₹2,500/mo infra (upgraded VPS + managed Postgres backup + R2) → **~97% gross margin**

---

## 2. Database-Agnostic Architecture ("Change DB Anytime")

To guarantee you can **switch databases in the future** (e.g., SQLite/Turso → PostgreSQL → Managed AWS RDS) **without rewriting the React Native app or business logic**, enforce a strict 4-layer boundary:

```mermaid
flowchart LR
    A["React Native App (Expo)"] -->|HTTPS REST / JSON + JWT| B["API Routes (Hono / Fastify)"]
    B --> C["Service Layer (Business Rules)"]
    C --> D["Repository Interfaces (ITenantRepo, IDeliveryRepo)"]
    D --> E["Drizzle ORM Adapter"]
    E --> F["Current DB: PostgreSQL or Turso SQLite"]
    E -.->|Future Swap via Config| G["Future DB: RDS / CockroachDB / MySQL"]
```

### Rules to Keep the DB Swappable
1. **No Direct DB SDK in React Native:** The mobile app **never** talks to Supabase/Firebase directly; it only calls your REST API (`/api/v1/...`).
2. **Repository Pattern:** All queries live inside `src/repositories/` behind TypeScript interfaces (`CustomerRepo`, `DeliveryRepo`, `PaymentRepo`, `TenantRepo`). Services never write raw SQL.
3. **Portable Schema Types:** Use standard `UUID`/`TEXT` IDs, `INTEGER` for money (whole ₹ or paise) and quantities, and ISO-8601 UTC timestamps. Avoid vendor-specific DB features (no stored procedures or proprietary triggers).
4. **Drizzle ORM Migrations:** Keeps schema definitions in TypeScript so switching from SQLite to PostgreSQL only requires updating the Drizzle dialect + adapter file.

---

## 3. Role-Based Access Control (RBAC) & Tenant Isolation

Every user signs in on the same **React Native Mobile App** with **Phone + 4-digit PIN**, and the JWT token determines what screens load:

| Role | Scope | Allowed Screens | Restricted From |
| :--- | :--- | :--- | :--- |
| **`driver`** (Delivery Boy) | Locked to `tenant_id` | Swipe Delivery Deck, Customer Photo/Address/Map, Gallon & Empty Jar Stepper, `💳 Payment QR`, `🚶 Walk-In Sale`, `↺ Undo` | Owner Dashboard, Financial Reports, Customer Creation, Other Tenants, SaaS Admin |
| **`owner`** (Supplier Owner) | Locked to `tenant_id` | Owner Mobile Dashboard, 2×2 KPIs, Daily/Weekly/Monthly Reports + CSV, Customer + Photo Manager, QR Billing, Driver View | Other Tenants, SaaS Control Panel, Subscription Pricing/Billing Controls |
| **`superadmin`** (You — Platform Owner) | Global (`tenant_id = null`) | SaaS Control Panel, MRR & Platform Stats, Onboard New Agency, Change Plan/Expiry, Suspend/Activate Tenant, Inspect Tenant | — |

### Subscription Enforcement Middleware
Every `/api/v1/tenant/*` API request checks `tenant.sub_status` and `tenant.sub_expires_at`:
- If `suspended` or expired beyond grace period → API returns `403 SUBSCRIPTION_EXPIRED`, and the mobile app locks swipe/write actions with a **Renew Plan** screen.

---

## 4. Complete Multi-Tenant Database Schema

All tenant tables include `tenant_id` indexed for fast isolated queries.

### 4.1 `tenants`
- `id` (UUID, PK)
- `code` (TEXT, UNIQUE — e.g., `GANGA01`)
- `name` (TEXT — Agency name)
- `city` (TEXT)
- `upi_id` (TEXT — e.g., `gangawater@upi`)
- `price_per_gallon` (INTEGER — default `40`)
- `jar_deposit_amount` (INTEGER — default `100`)
- `van_stock_default` (INTEGER — default `40`)
- `brand_color` (TEXT — hex code)
- `plan` (TEXT — `starter | growth | pro`)
- `sub_status` (TEXT — `trial | active | suspended`)
- `sub_expires_at` (TIMESTAMP)
- `created_at` (TIMESTAMP)

### 4.2 `users`
- `id` (UUID, PK)
- `tenant_id` (UUID, NULLABLE — `NULL` only for `superadmin`)
- `name` (TEXT)
- `phone` (TEXT, UNIQUE)
- `pin_hash` (TEXT — 4-digit PIN hashed)
- `role` (TEXT — `superadmin | owner | driver`)
- `is_active` (BOOLEAN)
- `created_at` (TIMESTAMP)

### 4.3 `customers`
- `id` (UUID, PK)
- `tenant_id` (UUID, FK → `tenants.id`, INDEX)
- `name` (TEXT)
- `phone` (TEXT)
- `address` (TEXT)
- `landmark` (TEXT)
- `photo_url` (TEXT — Cloudflare R2 URL)
- `billing_type` (TEXT — `daily | monthly`)
- `default_qty` (INTEGER — e.g., `1`, `2`)
- `monthly_gallons_due` (INTEGER — running monthly count)
- `empty_jar_balance` (INTEGER — jars currently with customer)
- `sort_order` (INTEGER — route stop order)
- `is_active` (BOOLEAN)

### 4.4 `deliveries` (Daily Route & Walk-Ins)
- `id` (UUID, PK)
- `tenant_id` (UUID, INDEX)
- `customer_id` (UUID, NULLABLE — `NULL` for Walk-In sales)
- `driver_id` (UUID, FK → `users.id`)
- `delivery_date` (TEXT — `YYYY-MM-DD`, INDEX)
- `is_walkin` (BOOLEAN — `true` for unregistered random buyers)
- `walkin_spot` (TEXT, NULLABLE)
- `requested_qty` (INTEGER)
- `delivered_qty` (INTEGER)
- `empty_returned` (INTEGER)
- `jar_deposit` (INTEGER — `0` or `100`)
- `status` (TEXT — `pending | delivered | skipped`)
- `client_tx_id` (TEXT, UNIQUE — prevents duplicate syncs offline)
- `swiped_at` (TIMESTAMP)

### 4.5 `payments`
- `id` (UUID, PK)
- `tenant_id` (UUID, INDEX)
- `customer_id` (UUID, NULLABLE)
- `delivery_id` (UUID, NULLABLE)
- `driver_id` (UUID, FK → `users.id`)
- `mode` (TEXT — `daily_qr | monthly_qr | walkin_cash | walkin_qr | daily_cash`)
- `amount` (INTEGER)
- `paid_at` (TIMESTAMP, INDEX)

### 4.6 `saas_subscriptions`
- `id` (UUID, PK)
- `tenant_id` (UUID, FK → `tenants.id`)
- `plan` (TEXT)
- `amount` (INTEGER — e.g., `200`)
- `status` (TEXT — `paid | pending | failed`)
- `period_start` (TIMESTAMP)
- `period_end` (TIMESTAMP)
- `reference_note` (TEXT — UPI/manual ref)

---

## 5. React Native Mobile App Architecture

### Recommended Expo / React Native Packages
- **Core:** `expo` (SDK 52+), `typescript`, `expo-router` (file-based navigation with role guards)
- **Tinder Swipe Cards:** `react-native-gesture-handler` + `react-native-reanimated` (60fps native thread spring physics for Left/Right swipe & Undo rollback animation)
- **Low-Literacy Audio & Photos:**
  - `expo-speech` (speaks customer name, gallon count, and address on `🔊` tap)
  - `expo-image-picker` + `expo-image-manipulator` (crops & compresses customer/shopfront photo to WebP < 50 KB before upload)
- **QR Payments:** `react-native-qrcode-svg` + `react-native-svg` (instant UPI QR generation)
- **Offline Storage & Sync:** `react-native-mmkv` (or `@react-native-async-storage/async-storage`) + `expo-secure-store` (for JWT token)
- **CSV Reports Share:** `expo-file-system` + `expo-sharing` (lets Supplier Owner share Daily/Weekly/Monthly reports directly via WhatsApp!)

### Offline-First Delivery Queue (Critical for Field Drivers)
1. At morning login, the Driver App downloads today's route deck (`GET /api/v1/driver/route?date=today`) and caches customer thumbnails locally.
2. Every **Swipe Left (Delivered)**, **Swipe Right (Not Delivered)**, **Rollback (`↺`)**, **QR Payment Confirmation**, and **Walk-In Sale** updates local state **instantly** and pushes an action into a persistent offline mutation queue (`client_tx_id`).
3. Whenever internet is available, the background sync worker flushes queued mutations to the API (`POST /api/v1/driver/sync`), keeping Dashboard KPIs and Van Stock live.

---

## 6. REST API Endpoints Needed

### Auth
- `POST /api/v1/auth/login` — `{ phone, pin }` → returns `{ token, user, tenant }`

### Driver App (`role: driver | owner`)
- `GET /api/v1/driver/route?date=YYYY-MM-DD` — today's pending/completed stops + van stock
- `POST /api/v1/driver/swipe` — `{ deliveryId, customerId, status, deliveredQty, emptyReturned, clientTxId }`
- `POST /api/v1/driver/rollback` — `{ deliveryId, clientTxId }` (reverts status back to `pending`)
- `POST /api/v1/driver/walkin` — `{ qty, emptyReturned, jarDeposit, paymentMode, spot, clientTxId }`
- `POST /api/v1/driver/payment` — `{ customerId, deliveryId, mode, amount, clientTxId }`

### Supplier Owner Dashboard (`role: owner`)
- `GET /api/v1/owner/dashboard?date=YYYY-MM-DD` — KPIs, progress, live payment feed, customer list
- `GET /api/v1/owner/reports?period=daily|weekly|monthly` — aggregated chart & summary data + CSV export
- `POST /api/v1/owner/customers` — create customer + R2 signed photo upload URL
- `PATCH /api/v1/owner/customers/:id` — edit address, billing type, photo, or route order
- `POST /api/v1/owner/drivers` — add/deactivate driver accounts for this tenant

### SaaS Super Admin (`role: superadmin`)
- `GET /api/v1/saas/overview` — MRR, active/trial/suspended counts, platform gallons
- `GET /api/v1/saas/tenants` — list all water agencies
- `POST /api/v1/saas/tenants` — onboard new tenant + create owner account
- `PATCH /api/v1/saas/tenants/:id/subscription` — update plan, expiry date, or `active | suspended`

---

## 7. Accounts, Tools & Credentials Needed Before Coding

1. **Developer Environment:** Node.js (v20 LTS), Git, Android Studio (for Android Emulator & APK testing), VS Code.
2. **Expo / EAS Account:** Free account at `expo.dev` (builds production Android `.apk` / `.aab` files in the cloud).
3. **Google Play Console Account:** $25 one-time fee (needed only when publishing publicly to Play Store; for initial client rollout you can distribute signed `.apk` directly via WhatsApp/link).
4. **Hosting & Database (Low-Cost Starter Setup):**
   - **Database:** Free tier **Neon PostgreSQL** or **Turso (SQLite)** during MVP → migrate to **₹500–₹800/mo VPS (Hetzner / DigitalOcean)** running Docker + PostgreSQL + Automated Daily Backups when scaling past 50+ tenants.
   - **Image Storage:** **Cloudflare R2** free tier (10 GB storage, unlimited free bandwidth).
   - **Domain + SSL:** 1 domain (~₹800/year) + free Cloudflare DNS/HTTPS proxy.

---

## 8. Recommended Development Roadmap

- **Phase 1 — Foundation & Swappable Backend (Week 1):**
  Set up Monorepo (`apps/mobile`, `apps/api`), Drizzle ORM schema + Repository pattern, JWT Phone+PIN auth, multi-tenant middleware, and Cloudflare R2 photo upload.
- **Phase 2 — Driver Tinder-Swipe App (Week 2):**
  Build swipeable card stack (`Reanimated` + `Gesture Handler`), Hero Customer Photo, Address + Maps link, `expo-speech` voice readout, `1/2/3 Gal` stepper, `↺` multi-step undo, and offline sync queue.
- **Phase 3 — Payments & Walk-In Sales (Week 3):**
  Build `💳 Payment QR` (Daily & Monthly UPI QR modal) with live status update, plus `🚶 Walk-In` unregistered buyer flow with optional jar deposit.
- **Phase 4 — Supplier Owner Mobile Dashboard & Reports (Week 4):**
  Build mobile 2×2 KPIs, Customer + Photo manager, Daily/Weekly/Monthly charts, and WhatsApp CSV export (`expo-sharing`).
- **Phase 5 — Super Admin SaaS Panel & Launch (Week 5):**
  Build your mobile Super Admin console (MRR, tenant onboarding, ₹200/mo subscription expiry/suspend lock), test end-to-end on real Android phones, and generate release `.apk` via EAS Build.
