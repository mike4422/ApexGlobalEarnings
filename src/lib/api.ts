// src/lib/api.ts

export async function apiFetch(
  path: string,
  options: RequestInit = {},
  token?: string
) {
  // ✅ NUCLEAR FIX: Force relative path. 
  // This guarantees it always hits the current domain (localhost:3000)
  const url = path;

  const res = await fetch(url, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    cache: "no-store",
  });

  let data: any = null;
  let rawText: string | null = null;

  try {
    rawText = await res.text();
    data = rawText ? JSON.parse(rawText) : null;
  } catch {
    data = null;
  }

  if (!res.ok) {
    const message =
      (data && (typeof data === "string" ? data : data.error || data.message || data.code)) ||
      (typeof rawText === "string" && rawText.trim() ? rawText : null) ||
      `Request failed (${res.status} ${res.statusText})`;

    if (process.env.NODE_ENV !== "production") {
      console.error("[apiFetch] Error:", { url, status: res.status, payload: data ?? rawText });
    }
    throw new Error(String(message));
  }

  return data;
}