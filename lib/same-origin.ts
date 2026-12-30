/**
 * CSRF guard for browser POST route handlers (Server Actions have their own
 * Origin/Host check). Reverse proxies must replace forwarded-host headers.
 */
export function isSameOriginPost(request: Request): boolean {
  const fetchSite = request.headers.get("sec-fetch-site")?.toLowerCase();
  if (fetchSite && fetchSite !== "same-origin" && fetchSite !== "none") return false;

  const source = request.headers.get("origin") ?? request.headers.get("referer");
  if (!source) return fetchSite === "same-origin";
  try {
    const origin = new URL(source);
    if ((origin.protocol !== "http:" && origin.protocol !== "https:") || origin.username || origin.password) return false;
    const host = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim()
      || request.headers.get("host")?.trim()
      || new URL(request.url).host;
    const target = new URL(`http://${host}`);
    if (target.username || target.password || target.pathname !== "/" || target.search || target.hash) return false;
    return origin.host.toLowerCase() === target.host.toLowerCase();
  } catch {
    return false;
  }
}
