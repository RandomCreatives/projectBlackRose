import { NextResponse } from "next/server";
import { consumeAdminLoginQuota } from "@/lib/admin-login-throttle";
import { ADMIN_DEFAULT_DESTINATION, safeAdminDestination } from "@/lib/admin-path";
import { checkPassword, issueToken, SESSION_COOKIE, sessionCookieOptions } from "@/lib/auth";
import { readLimitedBody } from "@/lib/read-limited-body";
import { isSameOriginPost } from "@/lib/same-origin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_AGE_S = 60 * 60 * 12;
const MAX_BODY_BYTES = 4096;

/** JSON for enhanced sign-in, or a bounded form POST when JavaScript is off. */
export async function POST(req: Request) {
  if (!isSameOriginPost(req)) {
    return NextResponse.json({ error: "Request origin is not permitted." }, { status: 403 });
  }

  const contentType = req.headers.get("content-type") ?? "";
  const isForm = /^application\/x-www-form-urlencoded(?:\s*;|$)/i.test(contentType)
    || /^multipart\/form-data(?:\s*;|$)/i.test(contentType);
  const isJson = /^application\/json(?:\s*;|$)/i.test(contentType);
  let next = ADMIN_DEFAULT_DESTINATION;

  const fail = (status: number, message: string) => {
    const res = isForm
      ? new NextResponse(null, {
          status: 303,
          headers: { Location: `/admin/login?e=${encodeURIComponent(message)}&next=${encodeURIComponent(next)}` },
        })
      : NextResponse.json({ error: message }, { status });
    if (status === 429) res.headers.set("Retry-After", "900");
    return res;
  };

  if (!isForm && !isJson) return fail(415, "Unsupported request format.");
  const body = await readLimitedBody(req, MAX_BODY_BYTES);
  if (!body.ok) return fail(body.status, body.message);

  let password = "";
  try {
    if (isForm) {
      // Parse only after the entire body has been capped, including multipart.
      const bounded = new Request("https://admin.invalid/", {
        method: "POST", headers: { "content-type": contentType }, body: body.bytes,
      });
      const form = await bounded.formData();
      const submitted = form.get("password");
      password = typeof submitted === "string" ? submitted : "";
      next = safeAdminDestination(form.get("next"));
    } else {
      const parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(body.bytes)) as unknown;
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Invalid body");
      const submitted = (parsed as Record<string, unknown>).password;
      password = typeof submitted === "string" ? submitted : "";
    }
  } catch {
    return fail(400, "Malformed request.");
  }

  try {
    if (!(await consumeAdminLoginQuota(req))) {
      return fail(429, "Too many attempts. Wait a quarter of an hour.");
    }
  } catch {
    // Do not permit password checks when the shared production quota is absent.
    console.error("admin.login_quota_unavailable");
    return fail(503, "Sign-in is temporarily unavailable. Please try again later.");
  }

  try {
    if (!checkPassword(password)) return fail(401, "That password does not match. Try again.");
    const token = issueToken();
    // Relative redirects preserve the browser's real host without trusting forwarded headers.
    const res = isForm
      ? new NextResponse(null, { status: 303, headers: { Location: next } })
      : NextResponse.json({ ok: true });
    res.cookies.set(SESSION_COOKIE, token, { ...sessionCookieOptions(req), maxAge: MAX_AGE_S });
    return res;
  } catch {
    console.error("admin.login_configuration_unavailable");
    return fail(503, "Sign-in is temporarily unavailable. Please try again later.");
  }
}
