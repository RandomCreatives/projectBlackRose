export const ADMIN_DEFAULT_DESTINATION = "/admin/bookings";

/** Keep the no-JS and enhanced sign-in redirects inside the admin area. */
export function safeAdminDestination(value: unknown): string {
  if (typeof value !== "string" || value.length > 1024 || /[\\\u0000-\u001f\u007f]/.test(value)) {
    return ADMIN_DEFAULT_DESTINATION;
  }
  try {
    const base = "https://admin.invalid";
    const parsed = new URL(value, base);
    if (!value.startsWith("/") || parsed.origin !== base ||
        !(parsed.pathname === "/admin" || parsed.pathname.startsWith("/admin/"))) {
      return ADMIN_DEFAULT_DESTINATION;
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return ADMIN_DEFAULT_DESTINATION;
  }
}
