import { env } from "cloudflare:workers";
import { cookies } from "next/headers";

export const ADMIN_SESSION_COOKIE = "christmas_admin_session";
const SESSION_PAYLOAD = "christmas-wish-tree-admin:v1";
const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 7; // 7 days

export type OwnerAccessState =
  | { status: "unconfigured" }
  | { status: "unauthenticated" }
  | { status: "owner" };

function getConfiguredPassword(): string | null {
  const raw = (env as { ADMIN_PASSWORD?: string }).ADMIN_PASSWORD;
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

async function sha256Bytes(value: string): Promise<Uint8Array> {
  const data = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return new Uint8Array(digest);
}

async function deriveSessionToken(secret: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(SESSION_PAYLOAD),
  );
  return bytesToHex(new Uint8Array(signature));
}

export async function getOwnerAccessState(): Promise<OwnerAccessState> {
  const configured = getConfiguredPassword();
  if (!configured) {
    return { status: "unconfigured" };
  }

  const cookieStore = await cookies();
  const cookieToken = cookieStore.get(ADMIN_SESSION_COOKIE)?.value;
  if (!cookieToken) {
    return { status: "unauthenticated" };
  }

  const expectedToken = await deriveSessionToken(configured);
  const encoder = new TextEncoder();
  const matched = constantTimeEqual(
    encoder.encode(cookieToken),
    encoder.encode(expectedToken),
  );

  return matched ? { status: "owner" } : { status: "unauthenticated" };
}

export async function verifyAdminPassword(
  candidate: string,
): Promise<{ ok: true; token: string } | { ok: false; status: "unconfigured" | "invalid" }> {
  const configured = getConfiguredPassword();
  if (!configured) {
    return { ok: false, status: "unconfigured" };
  }

  const [candidateHash, configuredHash] = await Promise.all([
    sha256Bytes(candidate),
    sha256Bytes(configured),
  ]);

  if (!constantTimeEqual(candidateHash, configuredHash)) {
    return { ok: false, status: "invalid" };
  }

  const token = await deriveSessionToken(configured);
  return { ok: true, token };
}

export function buildAdminSessionCookie(token: string, secure: boolean): string {
  const parts = [
    `${ADMIN_SESSION_COOKIE}=${token}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${SESSION_MAX_AGE_SECONDS}`,
  ];
  if (secure) parts.push("Secure");
  return parts.join("; ");
}

export function buildAdminLogoutCookie(secure: boolean): string {
  const parts = [
    `${ADMIN_SESSION_COOKIE}=`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    "Max-Age=0",
  ];
  if (secure) parts.push("Secure");
  return parts.join("; ");
}
