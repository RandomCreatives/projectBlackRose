import { readLimitedBody } from "./read-limited-body";

type JsonRead =
  | { ok: true; value: unknown }
  | { ok: false; status: 400 | 413 | 415; message: string };

/** Read at most maxBytes even when Content-Length is absent or forged. */
export async function readLimitedJson(request: Request, maxBytes = 4096): Promise<JsonRead> {
  const contentType = request.headers.get("content-type") ?? "";
  if (!/^application\/json(?:\s*;|$)/i.test(contentType)) {
    return { ok: false, status: 415, message: "Please submit the reservation form again." };
  }
  const body = await readLimitedBody(request, maxBytes);
  if (!body.ok) return body;
  try {
    return { ok: true, value: JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(body.bytes)) };
  } catch {
    return { ok: false, status: 400, message: "Malformed request." };
  }
}
