// Shift Engine API (backend ShiftController, /api/admin/shifts) and the small date helpers the screens share.
import { Alert, Platform } from "react-native";
import { BASE_HOST } from "../../constants/config";
import { UserSession } from "../../services/UserSession";

export const SHIFT_API = `${BASE_HOST}/api/admin/shifts`;

export type Template = {
  id: number; code: string; name: string; start: string; end: string; grace: number | null;
  color: string; active: boolean; defaultEmployees?: number; upcomingDays?: number;
};
export type DefaultShift = { code: string; flexi: boolean; start: string | null; end: string | null; grace: number | null };
export type Employee = {
  empId: string; name: string; department: string; defaultShift: DefaultShift;
  offDays: string[]; flexOffs: string[];
};
export type Entry = { empId: string; date: string; templateId: number | null; code: string; start: string; end: string; grace: number | null };
export type Roster = { from: string; to: string; today: string; templates: Template[]; employees: Employee[]; entries: Entry[] };

export const adminId = () => UserSession.empId;

export const notify = (title: string, msg: string) =>
  Platform.OS === "web" ? window.alert(`${title}\n\n${msg}`) : Alert.alert(title, msg);

export const confirmAsk = (title: string, msg: string, ok: string, onOk: () => void) => {
  if (Platform.OS === "web") { if (window.confirm(`${title}\n\n${msg}`)) onOk(); return; }
  Alert.alert(title, msg, [{ text: "Cancel", style: "cancel" }, { text: ok, onPress: onOk }]);
};

/** fetch + JSON + the server's message on errors. The login token is added by installAuthFetch. */
export async function shiftCall<T = any>(path: string, method: "GET" | "POST" | "PUT" = "GET", body?: Record<string, any>): Promise<T> {
  const url = method === "GET"
    ? `${SHIFT_API}${path}${path.includes("?") ? "&" : "?"}adminEmpId=${encodeURIComponent(adminId())}`
    : `${SHIFT_API}${path}`;
  const res = await fetch(url, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify({ adminEmpId: adminId(), ...body }) : undefined,
  });
  const text = await res.text();
  let data: any = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = null; }
  if (!res.ok) throw new Error(data?.message || `Request failed (${res.status})`);
  return data as T;
}

// ------------------------------------------------------------------ dates ("YYYY-MM-DD", local time)
export const DOW = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];
export const DOW_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const pad = (n: number) => String(n).padStart(2, "0");
export const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const parseYmd = (s: string) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
export const addDays = (s: string, n: number) => { const d = parseYmd(s); d.setDate(d.getDate() + n); return ymd(d); };
export const dowOf = (s: string) => DOW[parseYmd(s).getDay()];
/** Monday of that week */
export const weekStart = (s: string) => { const d = parseYmd(s); const k = (d.getDay() + 6) % 7; d.setDate(d.getDate() - k); return ymd(d); };
export const monthStart = (s: string) => { const d = parseYmd(s); return ymd(new Date(d.getFullYear(), d.getMonth(), 1)); };
export const monthEnd = (s: string) => { const d = parseYmd(s); return ymd(new Date(d.getFullYear(), d.getMonth() + 1, 0)); };
export const daysBetween = (from: string, to: string) => {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
};
export const nice = (s: string) => { const d = parseYmd(s); return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`; };

/** "09:00" -> "9:00 AM" */
export const t12 = (hm: string | null | undefined) => {
  if (!hm) return "-";
  const [h, m] = hm.split(":").map(Number);
  return `${h % 12 === 0 ? 12 : h % 12}:${pad(m)} ${h < 12 ? "AM" : "PM"}`;
};

/** A night shift ends the next day: end before start on the clock ("21:00" - "05:00"). Same rule as the server. */
export const overnight = (start?: string | null, end?: string | null) => !!start && !!end && end < start;

/** "9:00 PM – 5:00 AM (next day)"; short = "9:00 PM – 5:00 AM +1" */
export const range12 = (start?: string | null, end?: string | null, short = false) =>
  `${t12(start)} – ${t12(end)}${overnight(start, end) ? (short ? " +1" : " (next day)") : ""}`;

export const PALETTE =["#5B4FD1", "#0E9F6E", "#D97706", "#2563EB", "#DB2777", "#0891B2", "#7C3AED", "#65A30D"];
