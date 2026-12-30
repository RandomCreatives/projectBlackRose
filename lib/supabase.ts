import "server-only";
import { readLimitedBody } from "./read-limited-body";

/**
 * Server-side Supabase access.
 *
 * The site never talks to Supabase from the browser: every read and write goes through
 * a route handler or a server component using the service-role key. Publishable/anon
 * keys are not secrets: database grants and RLS must protect data independently of
 * whether such a key is shipped to the browser.
 */

const URL_ = process.env.SUPABASE_URL ?? "";
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";

export const supabaseConfigured = Boolean(URL_ && KEY);

export const localStoreAllowed =
  process.env.NODE_ENV !== "production" || process.env.ALLOW_FILE_STORE === "1";

export type StorageMode = "supabase" | "local" | "none";

export const storageMode: StorageMode = supabaseConfigured
  ? "supabase"
  : localStoreAllowed
    ? "local"
    : "none";

type Query = Record<string, string>;

function endpoint(table: string, query: Query = {}) {
  const qs = new URLSearchParams(query).toString();
  return `${URL_}/rest/v1/${table}${qs ? `?${qs}` : ""}`;
}

function headers(extra: Record<string, string> = {}) {
  return {
    apikey: KEY,
    Authorization: `Bearer ${KEY}`,
    "Content-Type": "application/json",
    ...extra,
  };
}

async function fetchSupabase(url: string, init: RequestInit, storage = false): Promise<Response> {
  try {
    return await fetch(url, init);
  } catch {
    // Upstream errors can contain URLs, headers, or submitted values. Never
    // propagate them into framework logs or a Server Action response.
    throw new Error(storage ? "supabase storage request failed" : "supabase request failed");
  }
}

async function handle<T>(res: Response): Promise<T> {
  if (!res.ok) {
    // Preserve only the well-known unique-constraint code used by the menu
    // editor; backend messages/details can contain guest or other private data.
    let code = "";
    const body = await readLimitedBody(res, 4096);
    if (body.ok) {
      try {
        const value: unknown = JSON.parse(new TextDecoder().decode(body.bytes));
        if (value && typeof value === "object" && "code" in value && value.code === "23505") code = " 23505";
      } catch { /* malformed upstream error; retain only status */ }
    }
    throw new Error(`supabase ${res.status}${code}`);
  }
  if (res.status === 204) return undefined as T;
  try {
    const text = await res.text();
    return (text ? JSON.parse(text) : undefined) as T;
  } catch {
    throw new Error(`supabase ${res.status}: invalid response`);
  }
}

export async function select<T>(
  table: string,
  query: Query = {},
): Promise<T[]> {
  const res = await fetchSupabase(endpoint(table, query), {
    headers: headers(),
    cache: "no-store",
  });
  return (await handle<T[]>(res)) ?? [];
}

export async function insert<T>(
  table: string,
  row: Record<string, unknown>,
): Promise<T> {
  const res = await fetchSupabase(endpoint(table, { select: "*" }), {
    method: "POST",
    headers: headers({ Prefer: "return=representation" }),
    body: JSON.stringify(row),
    cache: "no-store",
  });
  const rows = await handle<T[]>(res);
  return rows[0];
}

export async function update<T>(
  table: string,
  match: Query,
  patch: Record<string, unknown>,
): Promise<T[]> {
  const res = await fetchSupabase(endpoint(table, { ...match, select: "*" }), {
    method: "PATCH",
    headers: headers({ Prefer: "return=representation" }),
    body: JSON.stringify(patch),
    cache: "no-store",
  });
  return (await handle<T[]>(res)) ?? [];
}

export async function remove(table: string, match: Query): Promise<void> {
  const res = await fetchSupabase(endpoint(table, match), {
    method: "DELETE",
    headers: headers({ Prefer: "return=minimal" }),
    cache: "no-store",
  });
  await handle<unknown>(res);
}

/** Delete and return the affected rows when the caller needs to report a missing record. */
export async function removeReturning<T>(table: string, match: Query): Promise<T[]> {
  const res = await fetchSupabase(endpoint(table, { ...match, select: "*" }), {
    method: "DELETE",
    headers: headers({ Prefer: "return=representation" }),
    cache: "no-store",
  });
  return (await handle<T[]>(res)) ?? [];
}

/** RPC for the stored procedures (purge, etc.). */
export async function rpc<T>(
  fn: string,
  args: Record<string, unknown> = {},
): Promise<T> {
  const res = await fetchSupabase(`${URL_}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: headers(),
    body: JSON.stringify(args),
    cache: "no-store",
  });
  return handle<T>(res);
}

/** Upload an object to a public Supabase Storage bucket and return its public URL. */
export async function uploadStorageObject(
  bucket: string,
  objectPath: string,
  data: Buffer,
  contentType: string,
): Promise<string> {
  const safePath = objectPath.replace(/^\/+/, "");
  const res = await fetchSupabase(`${URL_}/storage/v1/object/${bucket}/${safePath}`, {
    method: "POST",
    headers: {
      apikey: KEY,
      Authorization: `Bearer ${KEY}`,
      "Content-Type": contentType,
      "x-upsert": "false",
    },
    body: new Uint8Array(data),
    cache: "no-store",
  }, true);
  if (!res.ok) {
    // No storage error body should be exposed to callers or logs.
    await res.body?.cancel().catch(() => undefined);
    throw new Error(`supabase storage ${res.status}`);
  }
  return `${URL_}/storage/v1/object/public/${bucket}/${safePath}`;
}
