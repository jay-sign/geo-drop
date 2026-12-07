const rawBase = import.meta.env["VITE_API_BASE"];
const API_BASE = typeof rawBase === "string" ? rawBase.replace(/\/+$/, "") : "";

/** Resolves an API path against `VITE_API_BASE` when deployed as a static SPA. */
export function apiUrl(path: string): string {
  return `${API_BASE}${path}`;
}
