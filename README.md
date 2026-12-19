# AquaFlow SaaS — Water Supply Platform

Monorepo containing the **React Native (Expo)** mobile app and **database-agnostic REST API** (`Hono + Drizzle ORM + TypeScript`).

## Project Structure
- `apps/api`: Node.js + Hono + Drizzle ORM (supports `sqlite` / Turso, `postgres` / Neon / Supabase, and `memory`).
- `apps/mobile`: React Native (Expo SDK 52) mobile app with role-based UI for Delivery Drivers, Supplier Owners, and SaaS Super Admin.
- `DEVELOPMENT_SPEC.md`: Architecture, ₹200/month unit economics, DB schema, and roadmap.

## Quick Start

### 1. Run Backend API
```powershell
npm install --workspace=apps/api
npm run api:dev
```
Runs on `http://0.0.0.0:4000` using local SQLite (`apps/api/data/aquaflow.db`) by default.

### 2. Swap Database Anytime
Edit `apps/api/.env`:
- **Local SQLite / Turso:** `DB_DIALECT=sqlite` and `SQLITE_URL=file:./data/aquaflow.db` (or `libsql://...`)
- **PostgreSQL (Neon / Supabase / VPS):** `DB_DIALECT=postgres` and `DATABASE_URL=postgres://...`

### 3. Run Mobile App (React Native / Expo)
```powershell
npm install --workspace=apps/mobile
npm run mobile:start
```
- **Screen Always On:** Uses `expo-keep-awake` (enabled by default with a `☀️ On` / `🌙 Auto` toggle in the header) so delivery drivers' screens stay awake during routes.
- **LAN Testing on Real Phone:** Set `EXPO_PUBLIC_API_URL=http://<YOUR_PC_LAN_IP>:4000` before starting Expo.

## Seeded Demo Accounts (Phone + 4-Digit PIN)
- **🚚 Delivery Driver (Ganga Pure Water):** `9820000002` / PIN `2222`
- **📊 Supplier Owner (Ganga Pure Water):** `9820000001` / PIN `1111`
- **👑 Platform SaaS Admin (You):** `9999999999` / PIN `0000`
