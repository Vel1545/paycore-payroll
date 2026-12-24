// PayCore console API (backend org.example.platform.PlatformController, /api/platform/**).
// The console has its OWN login: the platform token is kept only for this browser tab (sessionStorage),
// never with the company login token (services/apiAuth.ts skips /api/platform on purpose).
import { BASE_HOST } from "../constants/config";

export const PLATFORM_API = `${BASE_HOST}/api/platform`;
const KEY = "paycore_platform_token";
const EMAIL_KEY = "paycore_platform_email";

let token: string | null = null;
let email: string | null = null;
const listeners = new Set<() => void>();

function storage(): Storage | null {
  try {
    return typeof window !== "undefined" && window.sessionStorage ? window.sessionStorage : null;
  } catch {
    return null;
  }
}

export function loadPlatformSession(): { token: string | null; email: string | null } {
  const s = storage();
  token = s?.getItem(KEY) ?? null;
  email = s?.getItem(EMAIL_KEY) ?? null;
  return { token, email };
}

export function setPlatformSession(t: string | null, e: string | null) {
  token = t;
  email = e;
  const s = storage();
  if (t) s?.setItem(KEY, t); else s?.removeItem(KEY);
  if (e) s?.setItem(EMAIL_KEY, e); else s?.removeItem(EMAIL_KEY);
  listeners.forEach((l) => l());
}

export const platformEmail = () => email;

/** Called when the session ends (logout or the server refused the token). */
export function onPlatformSessionChange(l: () => void): () => void {
  listeners.add(l);
  return () => { listeners.delete(l); };
}

export class PlatformError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function read(res: Response) {
  const text = await res.text();
  let data: any = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = null; }
  if (res.status === 401 && token) {
    setPlatformSession(null, null);   // expired / disabled: back to the console login
  }
  if (!res.ok) throw new PlatformError(data?.message || `Request failed (${res.status})`, res.status);
  return data;
}

/** JSON call with the platform token. */
export async function pcall<T = any>(path: string, method: "GET" | "POST" | "PUT" = "GET", body?: any): Promise<T> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${PLATFORM_API}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    cache: "no-store",
  });
  return read(res);
}

/** Excel upload (multipart). */
export async function pupload<T = any>(path: string, file: File): Promise<T> {
  const fd = new FormData();
  fd.append("file", file);
  const res = await fetch(`${PLATFORM_API}${path}`, {
    method: "POST",
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    body: fd,
  });
  return read(res);
}

/** Download a file that needs the token (the template). */
export async function pdownload(path: string, filename: string) {
  const res = await fetch(`${PLATFORM_API}${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : undefined });
  if (!res.ok) await read(res);
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

// ------------------------------------------------------------------ shared types + helpers

export type ModuleDef = { key: string; label: string; employee: boolean; locked: boolean };
export type FeatureDef = { key: string; module: string; label: string; employee: boolean };

export type CompanyRow = {
  company_id: string; company_code: string; company_name: string; account_type: string;
  demo_expires_at: string | null; max_employees: number; is_active: boolean | number; created_at: string;
  active_employees: number; admins: number; has_config: number;
};

export type CompanyFull = {
  details: Record<string, any>;
  configs: Record<string, any> | null;
  modules: ModuleDef[];
  features: FeatureDef[];
};

export const yes = (v: any) => v === true || v === 1 || v === "1" || v === "true";

// v: ISO text or epoch ms (the backend sends both)
export const fmtDate = (v?: string | number | null) => {
  if (!v) return "";
  const d = new Date(v);
  return isNaN(d.getTime()) ? String(v) : d.toLocaleDateString(undefined, { day: "2-digit", month: "short", year: "numeric" });
};

export const fmtDateTime = (v?: string | number | null) => {
  if (!v) return "";
  const d = new Date(v);
  return isNaN(d.getTime()) ? String(v) : d.toLocaleString(undefined, { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
};

export const notify = (title: string, msg: string) => window.alert(`${title}\n\n${msg}`);
export const confirmAsk = (title: string, msg: string) => window.confirm(`${title}\n\n${msg}`);
