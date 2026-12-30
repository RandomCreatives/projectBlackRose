import "server-only";
import { createHmac, randomBytes } from "node:crypto";
import { rpc, storageMode } from "./supabase";
import { trustedClientIp } from "./trusted-client-ip";

const WINDOW_MS = 15 * 60_000;
const GLOBAL_LIMIT = 40;
const IP_LIMIT = 8;
const localSecret = randomBytes(32);
let localGlobal: number[] = [];
const localIps = new Map<string, number[]>();

function ipKey(secret: string | Buffer, ip: string): string {
  return createHmac("sha256", secret).update(`admin-login:ip:${ip}`).digest("hex");
}

/** Local development only: production Supabase deployments use the shared RPC. */
function consumeLocal(ipHash: string | null): boolean {
  const now = Date.now();
  const cutoff = now - WINDOW_MS;
  const global = localGlobal.filter((time) => time > cutoff);
  if (global.length >= GLOBAL_LIMIT) return false;
  const ip = ipHash ? (localIps.get(ipHash) ?? []).filter((time) => time > cutoff) : null;
  // A blocked IP must not use the shared allowance for other staff.
  if (ip && ip.length >= IP_LIMIT) return false;
  localGlobal = [...global, now];
  if (ipHash && ip) localIps.set(ipHash, [...ip, now]);
  for (const [key, times] of localIps) {
    if (!times.some((time) => time > cutoff)) localIps.delete(key);
  }
  return true;
}

/** 40 attempts globally and 8 per trusted IP in a rolling 15-minute window. */
export async function consumeAdminLoginQuota(request: Request): Promise<boolean> {
  const ip = trustedClientIp(request, process.env.ADMIN_TRUST_PROXY === "1");
  if (storageMode === "local") return consumeLocal(ip ? ipKey(localSecret, ip) : null);
  if (storageMode !== "supabase") throw new Error("Admin login quota backend unavailable");

  const secret = process.env.ADMIN_RATE_LIMIT_SECRET || process.env.ADMIN_SESSION_SECRET;
  if (!secret || secret.length < 16) throw new Error("Admin login quota secret unavailable");
  const allowed = await rpc<unknown>("consume_admin_login_quota", {
    p_ip_hash: ip ? ipKey(secret, ip) : null,
  });
  if (typeof allowed !== "boolean") throw new Error("Invalid admin login quota response");
  return allowed;
}
