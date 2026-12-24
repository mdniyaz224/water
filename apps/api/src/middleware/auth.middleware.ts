import type { MiddlewareHandler } from "hono";
import type { RepositoryBundle } from "../repositories/interfaces.js";
import type { AuthTokenPayload, Tenant, UserRole } from "../types/domain.js";
import { verifyAuthToken } from "../utils/auth.js";

export interface AppVariables {
  auth: AuthTokenPayload;
  tenant?: Tenant;
}

export function createAuthMiddleware(secret: string): MiddlewareHandler<{ Variables: AppVariables }> {
  return async (c, next) => {
    const header = c.req.header("authorization");
    if (!header?.startsWith("Bearer ")) {
      return c.json({ error: "UNAUTHORIZED", message: "Missing bearer token" }, 401);
    }
    const token = header.slice(7).trim();
    try {
      const payload = await verifyAuthToken(token, secret);
      c.set("auth", payload);
      return next();
    } catch {
      return c.json({ error: "UNAUTHORIZED", message: "Invalid or expired token" }, 401);
    }
  };
}

export function requireRole(
  ...allowed: UserRole[]
): MiddlewareHandler<{ Variables: AppVariables }> {
  return async (c, next) => {
    const auth = c.get("auth");
    if (!auth || !allowed.includes(auth.role)) {
      return c.json(
        { error: "FORBIDDEN", message: "Your role does not have access to this endpoint" },
        403
      );
    }
    return next();
  };
}

export function requireActiveTenant(
  repos: RepositoryBundle
): MiddlewareHandler<{ Variables: AppVariables }> {
  return async (c, next) => {
    const auth = c.get("auth");
    if (!auth.tenantId) {
      return c.json({ error: "FORBIDDEN", message: "No tenant associated with user" }, 403);
    }
    const tenant = await repos.tenants.findById(auth.tenantId);
    if (!tenant) {
      return c.json({ error: "NOT_FOUND", message: "Tenant not found" }, 404);
    }
    if (tenant.subStatus === "suspended") {
      return c.json(
        { error: "SUBSCRIPTION_SUSPENDED", message: "Subscription suspended. Please renew ₹200/mo plan." },
        403
      );
    }
    c.set("tenant", tenant);
    return next();
  };
}
