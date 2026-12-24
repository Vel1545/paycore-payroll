// Shared helpers of the Daily Attendance page (AttendanceAuditTabsScreen) and its admin dialogs.
import { Alert, Platform } from "react-native";
import { BASE_HOST } from "../../constants/config";
import { UserSession } from "../../services/UserSession";
import { getSavedSession } from "../../utils/authStorage";
import { alpha, useBrand } from "../../theme/brandTheme";

export const C = {
  primary: "#5B4FD1",
  primaryDark: "#4C41BD",
  primarySoft: "#F1EFFC",
  ink: "#1F1B3D",
  text: "#3D3960",
  muted: "#6E6A94",
  faint: "#9C98BC",
  border: "#E4E2F0",
  borderStrong: "#CFCCE3",
  canvas: "#F7F7FB",
  row: "#FBFAFE",
  surface: "#FFFFFF",
  success: "#15803D",
  successSoft: "#E8F7EE",
  danger: "#C2352C",
  dangerSoft: "#FDECEB",
  warn: "#B45309",
  warnSoft: "#FEF3C7",
  info: "#0369A1",
  infoSoft: "#E0F2FE",
  violet: "#6D28D9",
  violetSoft: "#EDE9FE",
  slate: "#475569",
  slateSoft: "#F1F5F9",
};

/**
 * The same keys as C, in the signed-in company's theme (brand colours, canvas, borders).
 * Status colours (success / danger / warn / info / violet / slate) stay fixed so they read the same everywhere.
 * Use inside components: const C = useThemedC();
 */
export function useThemedC(): typeof C {
  const bt = useBrand();
  return {
    ...C,
    primary: bt.primary,
    primaryDark: bt.primaryDark,
    primarySoft: bt.cardTint,
    ink: bt.dark,
    text: bt.dark,
    muted: bt.muted,
    faint: bt.low,
    border: alpha(bt.hero, 0.09),
    borderStrong: bt.border,
    canvas: bt.canvas,
    row: alpha(bt.primary, 0.025),
    surface: bt.card,
  };
}

/** A row of /api/attendance/audit-summary attendanceList. */
export type AttendanceRow = {
  empId: string;
  empName: string;
  department?: string;
  date: string;
  status: string;
  checkIn?: string;
  checkOut?: string;
  totalWorkedHours?: string;
  overtimeMinutes?: number;
  penaltyHours?: number;
  penaltyInr?: number;
  totalBreakCount?: number;
  totalBreakMinutes?: number;
  checkInSource?: string | null;
  checkOutSource?: string | null;
  punchEvents?: any[];
  breakHistory?: any[];
  penaltyHistory?: any[];
  shiftStart?: string | null;
  shiftEnd?: string | null;
  manualEdited?: boolean;
  checkoutRequestStatus?: string | null;
  odMinutes?: number;
};

export const STATUS_META: Record<string, { label: string; fg: string; bg: string }> = {
  PRESENT: { label: "Present", fg: C.success, bg: C.successSoft },
  HALF_DAY: { label: "Half day", fg: C.warn, bg: C.warnSoft },
  ON_DUTY: { label: "On duty", fg: C.violet, bg: C.violetSoft },
  ABSENT: { label: "Absent", fg: C.danger, bg: C.dangerSoft },
  LEAVE: { label: "Leave", fg: "#BE185D", bg: "#FCE7F3" },
  WEEK_OFF: { label: "Week off", fg: C.slate, bg: C.slateSoft },
  HOLIDAY: { label: "Holiday", fg: "#4338CA", bg: "#E0E7FF" },
};

export const statusMeta = (s?: string) =>
  STATUS_META[String(s || "").toUpperCase()] ?? { label: String(s || "—").replace(/_/g, " "), fg: C.slate, bg: C.slateSoft };

export const hasTime = (v?: string | null) => !!v && !/^[-–—:\s]*$/.test(v);

/** "18:30" -> 1110 minutes, null when unknown */
export const toMin = (hhmm?: string | null) => {
  if (!hhmm || !/^\d{1,2}:\d{2}/.test(hhmm)) return null;
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};

/** "18:30" -> "06:30 PM" */
export const to12h = (hhmm?: string | null) => {
  const m = toMin(hhmm);
  if (m === null) return "--:--";
  const h = Math.floor(m / 60), mm = m % 60;
  const ap = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${String(h12).padStart(2, "0")}:${String(mm).padStart(2, "0")} ${ap}`;
};

export const minutesLabel = (min?: number) => {
  const m = Math.max(0, Math.round(Number(min) || 0));
  if (m === 0) return "—";
  const h = Math.floor(m / 60);
  return h > 0 ? `${h}h ${String(m % 60).padStart(2, "0")}m` : `${m}m`;
};

export const inr = (n?: number) => `₹${Math.round(Number(n) || 0).toLocaleString("en-IN")}`;

const pad = (n: number) => String(n).padStart(2, "0");
export const isoOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/**
 * Live state of a row that the saved status does not show:
 *   MISSING_OUT  checked in, no check-out, and the shift is over (or a past day)
 *   ON_SHIFT     checked in today and the shift is still running
 */
export function liveState(row: AttendanceRow, now = new Date()): "MISSING_OUT" | "ON_SHIFT" | null {
  if (!hasTime(row.checkIn) || hasTime(row.checkOut)) return null;
  const today = isoOf(now);
  const day = String(row.date || "").slice(0, 10);
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const start = toMin(row.shiftStart), end = toMin(row.shiftEnd);
  const night = start !== null && end !== null && end <= start;
  const y = new Date(now);
  y.setDate(y.getDate() - 1);
  if (day === today) {
    if (night || end === null) return "ON_SHIFT";
    return nowMin >= end ? "MISSING_OUT" : "ON_SHIFT";
  }
  if (day === isoOf(y) && night && end !== null && nowMin < end) return "ON_SHIFT";
  return day < today ? "MISSING_OUT" : null;
}

export const isLate = (row: AttendanceRow) =>
  (row.penaltyHistory || []).some((h: any) => ["LATE_IN", "LATE_ADMIN", "LATE_HALF_DAY"].includes(String(h?.reason)));

/** One readable line per penalty entry of the day. */
export function penaltyLines(history?: any[]): { label: string; amount: number }[] {
  return (history || []).map((h: any) => {
    const r = String(h?.reason || "");
    const min = Math.round(Number(h?.minutes) || 0);
    const amt = Math.round(Number(h?.penalty_inr) || 0);
    const label =
      r === "LATE_IN" ? `Late check-in · ${min} min`
      : r === "LATE_ADMIN" ? `Late (decided by admin) · ${min} min`
      : r === "LATE_HALF_DAY" ? `Late · half day`
      : r === "EARLY_EXIT" ? `Early exit · ${min} min`
      : r === "BREAK_EXCESS" ? `Break over the free time · ${min} min`
      : r === "BREAK_AUTO_END" || r === "BREAK_NOT_ENDED" ? `${h?.title || "Break"} not ended`
      : r === "ADMIN_PENALTY" ? `Set by admin${h?.note ? ` · ${h.note}` : ""}`
      : r.replace(/_/g, " ").toLowerCase() || "Penalty";
    return { label, amount: amt };
  });
}

export async function adminEmpId(): Promise<string> {
  return UserSession.empId || (await getSavedSession()).verifiedEmpId || "";
}

/** POST to /api/admin/daily-attendance/<path>; throws Error(message) when the server refuses. */
export async function adminPost<T = any>(path: string, body: Record<string, any>): Promise<T> {
  const me = await adminEmpId();
  const res = await fetch(`${BASE_HOST}/api/admin/daily-attendance/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...body, adminId: me }),
  });
  const json: any = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json?.message || `Server error (${res.status}).`);
  return json as T;
}

export function notify(title: string, msg: string) {
  if (Platform.OS === "web") window.alert(`${title}\n\n${msg}`);
  else Alert.alert(title, msg);
}
