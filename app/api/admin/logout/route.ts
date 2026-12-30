import { NextResponse } from "next/server";
import { SESSION_COOKIE, sessionCookieOptions } from "@/lib/auth";
import { isSameOriginPost } from "@/lib/same-origin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (!isSameOriginPost(req)) {
    return NextResponse.json({ error: "Request origin is not permitted." }, { status: 403 });
  }
  // A relative Location cannot be redirected by a forged forwarding header.
  const res = new NextResponse(null, { status: 303, headers: { Location: "/admin/login" } });
  res.cookies.set(SESSION_COOKIE, "", {
    ...sessionCookieOptions(req),
    maxAge: 0,
  });
  return res;
}
