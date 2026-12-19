import type { RepositoryBundle } from "./interfaces.js";
import { createMemoryRepositories } from "./memory.repository.js";
import { createPostgresRepositories } from "./postgres.repository.js";
import { createSqliteRepositories } from "./sqlite.repository.js";

export type DbDialect = "memory" | "sqlite" | "postgres";

export interface DbConfig {
  dialect: DbDialect;
  sqliteUrl?: string;
  tursoAuthToken?: string;
  postgresUrl?: string;
}

/**
 * Creates a swappable repository bundle from environment/config.
 * Switching from SQLite/Turso to PostgreSQL requires zero changes in services or mobile app.
 */
export function createRepositories(config: DbConfig): RepositoryBundle {
  if (config.dialect === "memory") {
    return createMemoryRepositories();
  }
  if (config.dialect === "postgres") {
    if (!config.postgresUrl) {
      throw new Error("DATABASE_URL is required when DB_DIALECT=postgres");
    }
    return createPostgresRepositories(config.postgresUrl);
  }
  return createSqliteRepositories(
    config.sqliteUrl ?? "file:./data/aquaflow.db",
    config.tursoAuthToken
  );
}
