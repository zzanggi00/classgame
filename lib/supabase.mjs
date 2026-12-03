export class DbError extends Error {
  constructor(code) {
    super("Supabase request failed");
    this.code = code;
  }
}

export async function database(path, { method = "GET", data, returning = false } = {}) {
  const projectUrl = process.env.SUPABASE_URL?.trim();
  const secret = process.env.SUPABASE_SECRET_KEY?.trim();
  if (!projectUrl || !secret?.startsWith("sb_secret_")) {
    throw Object.assign(new Error("오락실 서버의 데이터베이스 설정이 필요해."), { status: 503 });
  }
  const headers = { apikey: secret };
  if (data !== undefined) headers["Content-Type"] = "application/json";
  if (returning) headers.Prefer = "return=representation";

  const response = await fetch(new URL("/rest/v1/" + path, projectUrl), {
    method,
    headers,
    body: data === undefined ? undefined : JSON.stringify(data),
    signal: AbortSignal.timeout(8000),
    redirect: "error"
  });
  const raw = await response.text();
  const payload = raw ? JSON.parse(raw) : null;
  if (!response.ok) throw new DbError(payload?.code ?? response.status);
  return payload;
}

export function rpc(name, data) {
  return database("rpc/" + name, { method: "POST", data });
}

export function table(name, filters) {
  return name + "?" + new URLSearchParams(filters);
}
