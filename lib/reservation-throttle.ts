import "server-only";
import { createHmac, randomBytes } from "node:crypto";
import { isIP } from "node:net";
import { rpc, storageMode } from "./supabase";

const WINDOW_MS = 10 * 60_000;
const LIMIT = 6;
const localSecret = randomBytes(32);
const localBuckets = new Map<string, { bucket: number; count: number }>();

function limitKey(secret: string | Buffer, scope: "ip" | "phone", value: string): string {
  return createHmac("sha256", secret).update(`reservation:${scope}:${value}`).digest("hex");
}

function clientIp(request: Request): string | null {
  // Vercel replaces these headers at its edge. On other hosts, opt in only if
  // a trusted proxy strips client-supplied forwarding headers before setting them.
  const onVercel = process.env.VERCEL === "1";
  if (!onVercel && process.env.RESERVATION_TRUST_PROXY !== "1") return null;
  const raw = (onVercel ? request.headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim() : null)
    || request.headers.get("x-forwarded-for")?.split(",")[0]?.trim()
    || request.headers.get("x-real-ip")?.trim()
    || "";
  const kind = isIP(raw);
  if (kind === 4) return raw;
  if (kind === 6) {
    try { return new URL(`http://[${raw}]/`).hostname.slice(1, -1); } catch { return null; }
  }
  return null;
}

function consumeLocal(keys: string[]): boolean {
  const bucket = Math.floor(Date.now() / WINDOW_MS);
  // Do not clear active buckets when the map fills: that would reset the limit.
  if (localBuckets.size >= 10_000) {
    for (const [key, value] of localBuckets) {
      if (value.bucket !== bucket) localBuckets.delete(key);
    }
    if (localBuckets.size >= 10_000 && keys.some((key) => !localBuckets.has(key))) return false;
  }
  let allowed = true;
  for (const key of keys) {
    const previous = localBuckets.get(key);
    const count = previous?.bucket === bucket ? previous.count + 1 : 1;
    localBuckets.set(key, { bucket, count });
    if (count > LIMIT) allowed = false;
  }
  return allowed;
}

/** Shared in Supabase; local development uses an in-process fallback only. */
export async function consumeReservationQuota(request: Request, phone: string): Promise<boolean> {
  if (storageMode === "none") throw new Error("Reservation backend unavailable");
  const ip = clientIp(request);
  if (storageMode === "local") {
    const keys = [limitKey(localSecret, "phone", phone)];
    if (ip) keys.push(limitKey(localSecret, "ip", ip));
    return consumeLocal(keys);
  }

  // A separate secret is preferable. The existing admin session secret is a
  // backwards-compatible fallback; neither value is sent to the browser.
  const secret = process.env.RESERVATION_RATE_LIMIT_SECRET || process.env.ADMIN_SESSION_SECRET;
  if (!secret || secret.length < 16) throw new Error("Reservation rate-limit secret is not configured");
  return (await rpc<boolean>("consume_reservation_quota", {
    p_phone_hash: limitKey(secret, "phone", phone),
    p_ip_hash: ip ? limitKey(secret, "ip", ip) : null,
  })) === true;
}
