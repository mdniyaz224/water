import fs from "node:fs";
import path from "node:path";
import pg from "pg";
import { createClient } from "@libsql/client";

const envPath = path.resolve(process.cwd(), ".env");
if (fs.existsSync(envPath) && typeof process.loadEnvFile === "function") {
  process.loadEnvFile(envPath);
}

const DIALECT = process.env.DB_DIALECT || "sqlite";

async function cleanPostgres(connectionString: string): Promise<void> {
  const isLocal =
    connectionString.includes("localhost") || connectionString.includes("127.0.0.1");
  const pool = new pg.Pool({
    connectionString,
    ssl: isLocal ? false : { rejectUnauthorized: false },
  });

  const client = await pool.connect();
  try {
    const superAdmins = await client.query<{
      id: string;
      name: string;
      phone: string;
      role: string;
    }>("SELECT id, name, phone, role FROM users WHERE role = 'superadmin'");

    if (superAdmins.rows.length === 0) {
      throw new Error(
        "Aborting cleanup: no superadmin user found in database."
      );
    }

    await client.query("BEGIN");
    await client.query("DELETE FROM deliveries");
    await client.query("DELETE FROM payments");
    await client.query("DELETE FROM saas_subscriptions");
    await client.query("DELETE FROM customers");
    await client.query("DELETE FROM users WHERE role <> 'superadmin'");
    await client.query("DELETE FROM tenants");
    await client.query("COMMIT");

    const counts = await client.query<{
      tenants: string;
      users: string;
      customers: string;
      deliveries: string;
      payments: string;
      saas_subscriptions: string;
    }>(`
      SELECT
        (SELECT COUNT(*) FROM tenants) AS tenants,
        (SELECT COUNT(*) FROM users) AS users,
        (SELECT COUNT(*) FROM customers) AS customers,
        (SELECT COUNT(*) FROM deliveries) AS deliveries,
        (SELECT COUNT(*) FROM payments) AS payments,
        (SELECT COUNT(*) FROM saas_subscriptions) AS saas_subscriptions
    `);

    const remainingUsers = await client.query<{
      id: string;
      name: string;
      phone: string;
      role: string;
    }>("SELECT id, name, phone, role FROM users ORDER BY created_at ASC");

    console.log("Postgres DB cleaned successfully.");
    console.log("Row counts:", counts.rows[0]);
    console.log("Remaining users:", remainingUsers.rows);
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

async function cleanSqlite(url: string, authToken?: string): Promise<void> {
  const client = createClient({ url, authToken });
  try {
    const superAdmins = await client.execute(
      "SELECT id, name, phone, role FROM users WHERE role = 'superadmin'"
    );
    if (superAdmins.rows.length === 0) {
      throw new Error(
        "Aborting cleanup: no superadmin user found in database."
      );
    }

    await client.batch(
      [
        "DELETE FROM deliveries",
        "DELETE FROM payments",
        "DELETE FROM saas_subscriptions",
        "DELETE FROM customers",
        "DELETE FROM users WHERE role <> 'superadmin'",
        "DELETE FROM tenants",
      ],
      "write"
    );

    const remainingUsers = await client.execute(
      "SELECT id, name, phone, role FROM users ORDER BY created_at ASC"
    );
    console.log("SQLite DB cleaned successfully.");
    console.log("Remaining users:", remainingUsers.rows);
  } finally {
    client.close();
  }
}

async function main() {
  if (DIALECT === "postgres") {
    const postgresUrl = process.env.DATABASE_URL;
    if (!postgresUrl) {
      throw new Error("DATABASE_URL is required when DB_DIALECT=postgres");
    }
    await cleanPostgres(postgresUrl);
    return;
  }

  await cleanSqlite(
    process.env.SQLITE_URL || "file:./data/aquaflow.db",
    process.env.TURSO_AUTH_TOKEN
  );
}

main().catch((err) => {
  console.error("Failed to clean database:", err);
  process.exit(1);
});
