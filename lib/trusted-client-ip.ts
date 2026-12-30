import { isIP } from "node:net";

/**
 * Use client-IP headers only when Vercel supplies them or an explicitly trusted
 * proxy strips and replaces them. The origin must not be reachable around that
 * proxy. Never treat arbitrary visitor-supplied forwarding headers as identity.
 */
export function trustedClientIp(request: Request, trustProxy: boolean): string | null {
  const onVercel = process.env.VERCEL === "1";
  if (!onVercel && !trustProxy) return null;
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
