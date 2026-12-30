type BodyRead =
  | { ok: true; bytes: Uint8Array }
  | { ok: false; status: 400 | 413; message: string };

/** Bound the actual stream even when Content-Length is absent or forged. */
export async function readLimitedBody(request: Request | Response, maxBytes: number): Promise<BodyRead> {
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) {
    return { ok: false, status: 413, message: "The request is too large." };
  }
  if (!request.body) return { ok: false, status: 400, message: "Malformed request." };

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > maxBytes) {
        await reader.cancel().catch(() => undefined);
        return { ok: false, status: 413, message: "The request is too large." };
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return { ok: true, bytes };
  } catch {
    return { ok: false, status: 400, message: "Malformed request." };
  } finally {
    reader.releaseLock();
  }
}
