import type { RepositoryBundle } from "./interfaces.js";

export type DbDialect = "memory" | "sqlite" | "postgres";

export interface DbConfig {
  dialect: DbDialect;
  sqliteUrl?: string;
  tursoAuthToken?: string;
  postgresUrl?: string;
}

/**
 * Lazily imports and instantiates only the configured repository driver
 * so unused DB engines (e.g. SQLite/libsql in Postgres prod) are not loaded.
 */
export async function createRepositories(config: DbConfig): Promise<RepositoryBundle> {
  if (config.dialect === "memory") {
    const { createMemoryRepositories } = await import("./memory.repository.js");
    return createMemoryRepositories();
  }
  if (config.dialect === "postgres") {
    if (!config.postgresUrl) {
      throw new Error("DATABASE_URL is required when DB_DIALECT=postgres");
    }
    const { createPostgresRepositories } = await import("./postgres.repository.js");
    return createPostgresRepositories(config.postgresUrl);
  }
  const { createSqliteRepositories } = await import("./sqlite.repository.js");
  return createSqliteRepositories(
    config.sqliteUrl ?? "file:./data/aquaflow.db",
    config.tursoAuthToken
  );
}
