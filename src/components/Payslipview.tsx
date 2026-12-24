import React, { useCallback, useEffect, useRef, useState } from "react";
import { View, TouchableOpacity, ScrollView, ActivityIndicator } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { ChevronLeft, ChevronRight, CalendarDays, Clock, Wallet, TrendingUp, TrendingDown, FileText, ListChecks } from "lucide-react-native";
import { Text } from "./ui/AppText";
import { alpha, themeColor, useBrand } from "../theme/brandTheme";
import { finish, RADIUS } from "../theme/finish";
import { BASE_HOST } from "../constants/config";

const API = `${BASE_HOST}/api/payroll/view`;

// ---------- shared helpers (also used by SalaryViewScreen) ----------
export const pad = (n: number) => String(n).padStart(2, "0");
export const toIso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const monthKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
export const monthsBetween = (from: Date, to: Date) => {
  const out: string[] = [];
  const cur = new Date(from.getFullYear(), from.getMonth(), 1);
  const end = new Date(to.getFullYear(), to.getMonth(), 1);
  while (cur <= end) {
    out.push(monthKey(cur));
    cur.setMonth(cur.getMonth() + 1);
  }
  return out;
};
const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const monthLabel = (ym: string) => {
  const [y, m] = ym.split("-");
  return `${MONTH_NAMES[Number(m) - 1] || ym} ${y}`;
};
export const shiftMonth = (ym: string, delta: number) => {
  const [y, m] = ym.split("-").map(Number);
  return monthKey(new Date(y, m - 1 + delta, 1));
};
// Indian grouping (12,34,567) without relying on Intl
export const inr = (v: any) => {
  const n = Number(v) || 0;
  const [int, dec] = Math.abs(n).toFixed(2).split(".");
  const last3 = int.slice(-3);
  const rest = int.slice(0, -3);
  const grouped = rest ? rest.replace(/\B(?=(\d{2})+(?!\d))/g, ",") + "," + last3 : last3;
  return `${n < 0 ? "-" : ""}₹${grouped}${dec === "00" ? "" : "." + dec}`;
};
export const num = (v: any) => {
  const n = Number(v) || 0;
  return Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0+$/, "").replace(/\.$/, "");
};
export const shortDate = (s: string) => {
  const p = String(s || "").slice(0, 10).split("-");
  return p.length === 3 ? `${p[2]}-${p[1]}` : s;
};
const timeOnly = (s?: string | null) => (s ? String(s).replace("T", " ").slice(11, 16) : "—");

export const STATUS_STYLE: Record<string, { bg: string; fg: string }> = {
  NOT_CALCULATED: { bg: "#EEF0F6", fg: "#5B5F85" },
  DRAFT: { bg: "#FEF2D9", fg: "#9A6200" },
  FINALIZED: { bg: "#E4F6EC", fg: "#1B7A4A" },
  PAID: { bg: "#EEECFA", fg: "#3B48A8" },
};
const STATUS_LABEL: Record<string, string> = { NOT_CALCULATED: "Not calculated", DRAFT: "Draft", FINALIZED: "Finalized", PAID: "Paid" };
export const StatusPill = ({ status, onDark }: { status: string; onDark?: boolean }) => {
  const s = STATUS_STYLE[status] || STATUS_STYLE.DRAFT;
  return (
    <View style={{ alignSelf: "flex-start", paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, backgroundColor: onDark ? "rgba(255,255,255,0.16)" : s.bg }}>
      <Text style={{ fontSize: 11.5, fontWeight: "700", color: onDark ? "#FFFFFF" : s.fg }}>{STATUS_LABEL[status] || String(status || "").replace("_", " ")}</Text>
    </View>
  );
};

// ---------- month stepper ----------
export function MonthStepper({ month, onChange }: { month: string; onChange: (m: string) => void }) {
  const current = monthKey(new Date());
  return (
    <View style={[{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", backgroundColor: themeColor.card, borderRadius: 18, padding: 8, marginBottom: 16 }, finish(themeColor).card]}>
      <TouchableOpacity onPress={() => onChange(shiftMonth(month, -1))} accessibilityLabel="Previous month" style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: themeColor.canvas, alignItems: "center", justifyContent: "center" }}>
        <ChevronLeft size={18} color={themeColor.primary} />
      </TouchableOpacity>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <CalendarDays size={16} color={themeColor.primary} />
        <Text style={{ fontSize: 15, fontWeight: "800", color: themeColor.dark }}>{monthLabel(month)}</Text>
      </View>
      <TouchableOpacity
        onPress={() => month < current && onChange(shiftMonth(month, 1))}
        disabled={month >= current}
        accessibilityLabel="Next month"
        style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: themeColor.canvas, alignItems: "center", justifyContent: "center", opacity: month >= current ? 0.35 : 1 }}
      >
        <ChevronRight size={18} color={themeColor.primary} />
      </TouchableOpacity>
    </View>
  );
}

// ---------- small blocks ----------
export const Line = ({ label, value, bold, tone, hint }: { label: string; value: string; bold?: boolean; tone?: string; hint?: string }) => {
  // indented sub-lines ("  Basic") keep their indent as padding
  const sub = /^\s+/.test(label);
  return (
    <View style={{
      flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", paddingVertical: 9, paddingLeft: sub ? 14 : 0,
      borderTopWidth: bold ? 1 : 0, borderTopColor: alpha(themeColor.hero, 0.08), marginTop: bold ? 4 : 0,
    }}>
      <View style={{ flex: 1, paddingRight: 10 }}>
        <Text style={{ fontSize: sub ? 13 : 13.5, fontWeight: bold ? "800" : "500", color: bold ? themeColor.dark : sub ? themeColor.muted : themeColor.dark }}>{label.trim()}</Text>
        {hint ? <Text style={{ fontSize: 11.5, fontWeight: "500", color: themeColor.low, marginTop: 2 }}>{hint}</Text> : null}
      </View>
      <Text style={{ fontSize: bold ? 14.5 : 13.5, fontWeight: bold ? "800" : "700", color: tone || themeColor.dark }}>{value}</Text>
    </View>
  );
};
export const Section = ({ title, children, Icon }: { title: string; children: React.ReactNode; Icon?: any }) => {
  const t = useBrand();
  return (
    <View style={[{ backgroundColor: t.card, borderRadius: RADIUS.card, padding: 18, marginBottom: 14 }, finish(t).card]}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 6 }}>
        {Icon ? (
          <View style={{ width: 32, height: 32, borderRadius: 10, alignItems: "center", justifyContent: "center", backgroundColor: t.cardTint }}>
            <Icon size={16} color={t.primary} />
          </View>
        ) : null}
        <Text style={{ fontSize: 12, fontWeight: "800", letterSpacing: 0.8, color: t.primary }}>{title.toUpperCase()}</Text>
      </View>
      {children}
    </View>
  );
};

interface Props {
  empId: string;
  month: string; // YYYY-MM
  /** "my" = what an employee may see (published payslips only). "admin" = any state. */
  mode: "my" | "admin";
  reloadKey?: number;
  showEmployerShare?: boolean;
  /** Admin only: tap a day in the day-wise table to correct it. */
  onEditDay?: (day: any) => void;
}

/** One person, one month: summary, earnings, deductions, leave requests and day-wise attendance. */
export default function PayslipView({ empId, month, mode, reloadKey = 0, showEmployerShare = false, onEditDay }: Props) {
  const bt = useBrand();
  const f = finish(bt);
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // which person / month the data on screen belongs to; the latest request id (older answers are dropped)
  const [dataKey, setDataKey] = useState("");
  const reqId = useRef(0);
  const curKey = `${mode}|${empId}|${month}`;

  const load = useCallback(async () => {
    const my = ++reqId.current;
    const key = `${mode}|${empId}|${month}`;
    setLoading(true);
    setError(null);
    try {
      const path = mode === "my" ? "my" : "detail";
      const res = await fetch(`${API}/${path}?empId=${encodeURIComponent(empId)}&month=${month}`);
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || `HTTP ${res.status}`);
      if (my !== reqId.current) return; // the month / employee changed while this was loading
      setData(json);
      setDataKey(key);
    } catch (e: any) {
      if (my !== reqId.current) return;
      setData(null);
      setError(e?.message || "Could not load salary details");
    } finally {
      if (my === reqId.current) setLoading(false);
    }
  }, [empId, month, mode]);

  useEffect(() => {
    load();
  }, [load, reloadKey]);

  // spinner on first load and when another month / employee is loading (a refresh of the same one stays quiet)
  if (loading && (!data || dataKey !== curKey)) return <ActivityIndicator color={bt.primary} style={{ marginTop: 40 }} />;
  if (error)
    return (
      <View style={{ alignItems: "center", marginTop: 40 }}>
        <Text style={{ fontSize: 14, fontWeight: "600", color: "#C2352C", marginBottom: 12, textAlign: "center" }}>{error}</Text>
        <TouchableOpacity onPress={load} style={{ paddingHorizontal: 18, height: 42, justifyContent: "center", borderRadius: 999, backgroundColor: bt.hero }}>
          <Text style={{ fontSize: 13, fontWeight: "800", color: "#FFFFFF" }}>Try again</Text>
        </TouchableOpacity>
      </View>
    );
  if (!data) return null;

  if (data.published === false) {
    return (
      <View style={[{ backgroundColor: bt.card, borderRadius: RADIUS.card, padding: 24, alignItems: "center" }, f.card]}>
        <View style={{ width: 52, height: 52, borderRadius: 16, alignItems: "center", justifyContent: "center", backgroundColor: bt.cardTint, marginBottom: 12 }}>
          <FileText size={24} color={bt.primary} />
        </View>
        <Text style={{ fontSize: 16, fontWeight: "800", color: bt.dark, textAlign: "center" }}>Payslip not ready</Text>
        <Text style={{ fontSize: 13, fontWeight: "500", color: bt.muted, textAlign: "center", marginTop: 4, lineHeight: 19 }}>
          Your salary for {monthLabel(month)} has not been paid yet. Your payslip appears here (and can be downloaded) once the admin completes the payment.
        </Text>
      </View>
    );
  }

  const s = data.summary;
  if (!s) return null;
  return (
    <>
      <LinearGradient colors={f.heroGradient} locations={[0, 0.55, 1]} start={{ x: 0.15, y: 0 }} end={{ x: 0.85, y: 1 }}
        style={[{ borderRadius: RADIUS.card, padding: 20, marginBottom: 14, overflow: "hidden" }, f.heroGlow]}>
        <LinearGradient pointerEvents="none" colors={[alpha(bt.accent, 0.22), alpha(bt.accent, 0)]} start={{ x: 1, y: 0 }} end={{ x: 0.5, y: 0.8 }}
          style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }} />
        <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 12 }}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={{ fontSize: 12, fontWeight: "600", color: "rgba(255,255,255,0.72)" }}>
              {monthLabel(s.salaryMonth)} · {shortDate(s.periodStart)} to {shortDate(s.periodEnd)}
            </Text>
            <Text style={{ fontSize: 19, fontWeight: "800", color: "#FFFFFF", marginTop: 4 }} numberOfLines={1}>{s.userName}</Text>
            <Text style={{ fontSize: 12.5, fontWeight: "500", color: "rgba(255,255,255,0.72)" }} numberOfLines={1}>{s.empId}{s.department ? ` · ${s.department}` : ""}</Text>
          </View>
          <StatusPill status={s.status} onDark />
        </View>
        <Text style={{ fontSize: 11.5, fontWeight: "700", letterSpacing: 0.6, color: "rgba(255,255,255,0.72)", marginTop: 16 }}>TAKE-HOME NET PAY</Text>
        <Text style={{ fontSize: 32, fontWeight: "800", letterSpacing: -0.5, color: "#FFFFFF" }}>{inr(s.netSalary)}</Text>
        <View style={{ flexDirection: "row", gap: 10, marginTop: 14 }}>
          <View style={{ flex: 1, borderRadius: 14, padding: 12, backgroundColor: "rgba(255,255,255,0.10)", borderWidth: 1, borderColor: "rgba(255,255,255,0.16)" }}>
            <Text style={{ fontSize: 11.5, fontWeight: "600", color: "rgba(255,255,255,0.72)" }}>Gross earnings</Text>
            <Text style={{ fontSize: 16, fontWeight: "800", color: "#FFFFFF", marginTop: 2 }}>{inr(s.grossEarnings)}</Text>
          </View>
          <View style={{ flex: 1, borderRadius: 14, padding: 12, backgroundColor: "rgba(255,255,255,0.10)", borderWidth: 1, borderColor: "rgba(255,255,255,0.16)" }}>
            <Text style={{ fontSize: 11.5, fontWeight: "600", color: "rgba(255,255,255,0.72)" }}>Deductions</Text>
            <Text style={{ fontSize: 16, fontWeight: "800", color: "#FFC9C4", marginTop: 2 }}>{inr(s.totalDeductions)}</Text>
          </View>
        </View>
        {!s.calculated && (
          <Text style={{ fontSize: 12, fontWeight: "600", color: "#FFD58A", marginTop: 10 }}>Not calculated yet. Amounts appear after payroll is run for this month.</Text>
        )}
      </LinearGradient>

      <Section title="Attendance" Icon={CalendarDays}>
        <Line label="Days in month" value={num(s.monthDays)} />
        <Line label="Present days (incl. week off & holidays)" value={num(s.presentDaysTotal)} />
        <Line label="LOP days (total)" value={num(s.lopDaysTotal)} bold tone={Number(s.lopDaysTotal) > 0 ? "#C2352C" : undefined} />
        <Line label="  Absent (no punch, no leave)" value={num(s.lopAbsentDays)} />
        <Line label="  Leave beyond balance" value={num(s.lopLeaveDays)} />
        <Line label="  Permission over free hours" value={`${num(s.lopPermissionDays)}  (${num(s.permissionPenaltyHours)}h)`} />
        <Line label="On-Duty" value={`${num(s.odDays)} days, ${num(s.odHours)}h`} hint="For reference. OD time is already inside present hours." />
      </Section>

      <Section title="Monthly payable salary (MPS)" Icon={Wallet}>
        <Line label="Fixed monthly salary" value={inr(s.monthlySalary)} hint={s.calculated ? `Day rate ${inr(s.dayRate)}` : undefined} />
        <Line label={`LOP cut (${num(s.lopDaysTotal)} days)`} value={`-${inr(s.lopCut)}`} />
        <Line label="Monthly payable salary" value={inr(s.monthlyPayableSalary)} bold hint="Fixed salary - LOP cut. Basic, HRA, D.A., PF and ESI are worked out from this." />
        {/* no fixed % in the labels: the split is set per company (Salary structure) */}
        <Line label="  Basic" value={inr(s.basicEarned)} />
        <Line label="  HRA" value={inr(s.hraEarned)} />
        <Line label="  D.A." value={inr(s.daEarned)} />
      </Section>

      <Section title="Earnings" Icon={TrendingUp}>
        <Line label="Monthly salary" value={inr(s.monthlySalary)} />
        <Line label={`Overtime (${num(s.overtimeHours)}h)`} value={inr(s.overtimePay)} />
        {/* from Nov 2026 the daily allowance is paid separately (Allowance section), so it is 0 here and hidden */}
        {Number(s.dailyAllowance) > 0 ? <Line label="Daily allowance" value={inr(s.dailyAllowance)} /> : null}
        <Line label="Bonus" value={inr(s.bonus)} />
        <Line label="Gift" value={inr(s.gift)} />
        <Line label="Approved claims" value={inr(s.claims)} />
        <Line label="Gross earnings" value={inr(s.grossEarnings)} bold />
      </Section>

      <Section title="Deductions" Icon={TrendingDown}>
        <Line label={`LOP cut (${num(s.lopDaysTotal)} days)`} value={inr(s.lopCut)} />
        <Line label="Attendance penalty (late / early / shortfall)" value={inr(s.attendancePenaltyInr)} />
        <Line
          label="Provident Fund (PF)"
          value={inr(s.pfDeduction)}
          hint={[Number(s.pfDeduction) > 0 ? "% of Basic + D.A. (Reports & Rules > Deductions)" : "", showEmployerShare ? `Employer PF ${inr(s.employerPf)}` : ""].filter(Boolean).join(" • ") || undefined}
        />
        <Line
          label="ESI"
          value={inr(s.esiDeduction)}
          hint={[Number(s.esiDeduction) > 0 ? "% of the salary earned (MPS)" : "", showEmployerShare ? `Employer ESI ${inr(s.employerEsi)}` : ""].filter(Boolean).join(" • ") || undefined}
        />
        {Number(s.ptDeduction) > 0 && <Line label="Professional tax" value={inr(s.ptDeduction)} hint="State slab on the month's gross" />}
        <Line label="Salary advance" value={inr(s.advance)} />
        <Line label="Other deductions" value={inr(s.otherDeductions)} />
        <Line label="Total deductions" value={inr(s.totalDeductions)} bold tone="#C2352C" />
        <Line label="Net pay" value={inr(s.netSalary)} bold tone={bt.hero} />
      </Section>

      <Section title={`Leave and permission requests (${data.leaves?.length || 0})`} Icon={ListChecks}>
        <LeaveList leaves={data.leaves || []} />
      </Section>

      <Section title={`Day-wise attendance (${data.days?.length || 0})`} Icon={Clock}>
        {onEditDay && <Text style={{ fontSize: 12.5, fontWeight: "500", color: bt.muted, marginBottom: 10 }}>Tap a day to correct its worked minutes. Edited days are highlighted (✎).</Text>}
        <DayWiseTable days={data.days || []} onEdit={onEditDay} />
      </Section>
    </>
  );
}

export function LeaveList({ leaves }: { leaves: any[] }) {
  if (!leaves.length) return <Text style={{ fontSize: 13, fontWeight: "500", color: themeColor.low }}>None in this period.</Text>;
  return (
    <>
      {leaves.map((l: any, i: number) => (
        <View key={i} style={{ paddingVertical: 10, borderTopWidth: i > 0 ? 1 : 0, borderTopColor: alpha(themeColor.hero, 0.07) }}>
          <Text style={{ fontSize: 13.5, fontWeight: "700", color: themeColor.dark }}>{l.category || l.nature}</Text>
          <Text style={{ fontSize: 12.5, fontWeight: "500", color: themeColor.muted, marginTop: 1 }}>
            {shortDate(l.startDate)}{l.endDate !== l.startDate ? ` → ${shortDate(l.endDate)}` : ""} •{" "}
            {Number(l.days) > 0 ? `${num(l.approvedDays ?? l.days)} day(s)` : `${num(l.hours)}h`} • {l.status}
          </Text>
        </View>
      ))}
    </>
  );
}

const DAY_COLS: { label: string; w: number; right?: boolean }[] = [
  { label: "Date", w: 70 }, { label: "Status", w: 118 }, { label: "In", w: 64 }, { label: "Out", w: 64 },
  { label: "Net min", w: 80, right: true }, { label: "Pay day", w: 72, right: true }, { label: "Late", w: 60, right: true },
  { label: "Early", w: 60, right: true }, { label: "Penalty", w: 74, right: true }, { label: "OT h", w: 60, right: true },
];
const DAY_STATUS: Record<string, { bg: string; fg: string }> = {
  PRESENT: { bg: "#E4F6EC", fg: "#1B7A4A" },
  HALF_DAY: { bg: "#FEF2D9", fg: "#9A6200" },
};
export function DayWiseTable({ days, onEdit }: { days: any[]; onEdit?: (day: any) => void }) {
  const t = useBrand();
  const line = alpha(t.hero, 0.07);
  const cell = (i: number, v: string, extra?: object) => (
    <Text key={i} numberOfLines={1} style={[{ width: DAY_COLS[i].w, paddingHorizontal: 8, fontSize: 13, fontWeight: "500", color: t.dark, textAlign: DAY_COLS[i].right ? "right" : "left" }, extra]}>{v}</Text>
  );
  return (
    <View style={{ borderRadius: 16, borderWidth: 1, borderColor: line, overflow: "hidden" }}>
      <ScrollView horizontal showsHorizontalScrollIndicator>
        <View>
          <View style={{ flexDirection: "row", paddingVertical: 10, backgroundColor: t.canvas, borderBottomWidth: 1, borderBottomColor: line }}>
            {DAY_COLS.map((c) => (
              <Text key={c.label} numberOfLines={1}
                style={{ width: c.w, paddingHorizontal: 8, fontSize: 11, fontWeight: "700", letterSpacing: 0.6, color: t.muted, textAlign: c.right ? "right" : "left" }}>
                {c.label.toUpperCase()}
              </Text>
            ))}
          </View>
          {days.map((d: any, idx: number) => {
            const st = DAY_STATUS[d.status] || { bg: "#FDE9E8", fg: "#C2352C" };
            return (
              <TouchableOpacity
                key={d.date}
                activeOpacity={onEdit ? 0.6 : 1}
                disabled={!onEdit}
                onPress={() => onEdit && onEdit(d)}
                style={{ flexDirection: "row", alignItems: "center", paddingVertical: 9, borderTopWidth: idx > 0 ? 1 : 0, borderTopColor: line, backgroundColor: d.edited ? "#FFF7E0" : t.card }}
              >
                {cell(0, shortDate(d.date), { fontWeight: "700" })}
                <View style={{ width: DAY_COLS[1].w, paddingHorizontal: 8 }}>
                  <View style={{ alignSelf: "flex-start", paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, backgroundColor: st.bg }}>
                    <Text numberOfLines={1} style={{ fontSize: 11, fontWeight: "700", color: st.fg }}>{String(d.status || "").replace("_", " ")}{d.isOd ? " (OD)" : ""}</Text>
                  </View>
                </View>
                {cell(2, timeOnly(d.firstIn))}
                {cell(3, timeOnly(d.lastOut))}
                {cell(4, `${num(d.netMinutes)}${d.edited ? " ✎" : ""}`)}
                {cell(5, num(d.payableDays), { fontWeight: "800" })}
                {cell(6, num(d.lateMinutes), Number(d.lateMinutes) > 0 ? { color: "#9A6200" } : undefined)}
                {cell(7, num(d.earlyExitMinutes), Number(d.earlyExitMinutes) > 0 ? { color: "#9A6200" } : undefined)}
                {cell(8, num(d.penaltyInr), Number(d.penaltyInr) > 0 ? { color: "#C2352C", fontWeight: "700" } : undefined)}
                {cell(9, num(d.approvedOtHours))}
              </TouchableOpacity>
            );
          })}
        </View>
      </ScrollView>
    </View>
  );
}
