import { NextResponse } from "next/server";
import { readLimitedJson } from "@/lib/read-limited-json";
import { consumeReservationQuota } from "@/lib/reservation-throttle";
import { validateReservation } from "@/lib/reservation-validation";
import { saveReservation } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const parsed = await readLimitedJson(req);
  if (!parsed.ok) return NextResponse.json({ errors: [parsed.message] }, { status: parsed.status });

  // Silently accept honeypot hits so bots do not learn which field caught them.
  if (parsed.value && typeof parsed.value === "object" && !Array.isArray(parsed.value)
      && (parsed.value as Record<string, unknown>).website) {
    return NextResponse.json({ ok: true, reference: "BR-00000" });
  }

  const validated = validateReservation(parsed.value);
  if (!validated.ok) {
    return NextResponse.json({ errors: validated.errors, fieldErrors: validated.fieldErrors }, { status: 422 });
  }

  try {
    if (!(await consumeReservationQuota(req, validated.value.phone))) {
      return NextResponse.json(
        { errors: ["Too many requests. Please wait a few minutes or call us instead."] },
        { status: 429 },
      );
    }
  } catch {
    // Fail closed if shared rate limiting or the database is unavailable.
    console.error("reservation.quota_unavailable");
    return NextResponse.json(
      { errors: ["We could not accept the request right now. Please call us instead."] },
      { status: 503 },
    );
  }

  try {
    const record = await saveReservation(validated.value);
    // Never log a guest's name, phone number, consent or notes.
    console.log(JSON.stringify({ at: "reservation.requested", reference: record.reference }));
    return NextResponse.json({ ok: true, reference: record.reference }, { status: 201 });
  } catch {
    console.error("reservation.save_failed");
    return NextResponse.json(
      { errors: ["We could not verify whether your request was saved. Please call us before trying again."] },
      { status: 503 },
    );
  }
}
