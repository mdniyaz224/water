import { serve } from "@hono/node-server";
import fs from "node:fs";
import path from "node:path";
import { createApp } from "./app.js";
import { seedIfEmpty } from "./db/seed.js";
import { createRepositories, type DbDialect } from "./repositories/factory.js";

const envPath = path.resolve(process.cwd(), ".env");
if (fs.existsSync(envPath) && typeof process.loadEnvFile === "function") {
  process.loadEnvFile(envPath);
}

const PORT = Number(process.env.PORT || 4000);
const JWT_SECRET =
  process.env.JWT_SECRET || "aquaflow-dev-secret-change-in-production-32chars";
const DB_DIALECT = (process.env.DB_DIALECT as DbDialect) || "sqlite";

async function main() {
  const repos = await createRepositories({
    dialect: DB_DIALECT,
    sqliteUrl: process.env.SQLITE_URL || "file:./data/aquaflow.db",
    tursoAuthToken: process.env.TURSO_AUTH_TOKEN,
    postgresUrl: process.env.DATABASE_URL,
  });

  await repos.init();
  await seedIfEmpty(repos);

  const app = createApp(repos, JWT_SECRET);

  console.log(`AquaFlow API running on http://0.0.0.0:${PORT} (db: ${repos.dialect})`);
  serve({ fetch: app.fetch, port: PORT, hostname: "0.0.0.0" });
}

main().catch((err) => {
  console.error("Failed to start API server:", err);
  process.exit(1);
});
