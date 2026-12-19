import bcrypt from "bcryptjs";
import { jwtVerify, SignJWT } from "jose";
import type { AuthTokenPayload } from "../types/domain.js";

export async function hashPin(pin: string): Promise<string> {
  return bcrypt.hash(pin, 8);
}

export async function verifyPin(pin: string, hash: string): Promise<boolean> {
  return bcrypt.compare(pin, hash);
}

export async function signAuthToken(
  payload: AuthTokenPayload,
  secret: string
): Promise<string> {
  const key = new TextEncoder().encode(secret);
  return new SignJWT({
    role: payload.role,
    tenantId: payload.tenantId,
    name: payload.name,
  })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(payload.sub)
    .setIssuedAt()
    .setExpirationTime("30d")
    .sign(key);
}

export async function verifyAuthToken(
  token: string,
  secret: string
): Promise<AuthTokenPayload> {
  const key = new TextEncoder().encode(secret);
  const { payload } = await jwtVerify(token, key);
  if (!payload.sub || typeof payload.role !== "string") {
    throw new Error("Invalid token payload");
  }
  return {
    sub: payload.sub,
    role: payload.role as AuthTokenPayload["role"],
    tenantId: typeof payload.tenantId === "string" ? payload.tenantId : null,
    name: typeof payload.name === "string" ? payload.name : "User",
  };
}
