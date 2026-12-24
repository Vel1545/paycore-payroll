// Reports Hub (Reports & Rules page): one place to download every Excel report of the company.
//
//   Completed periods  year -> 12 month tiles -> the month's reports.
//                      A report is offered only when its data is COMPLETED (server: /api/admin/reports/periods).
//                      Otherwise each piece of pending work is listed with a "Go to" button that opens the page
//                      where it is cleared (and where the unfinished records can already be viewed / downloaded).
//   Common reports     reports without a period (employee directory).
//
// Company: every call is scoped by the backend to the logged-in user's company (never sent from here).
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, View } from "react-native";
import { Text } from "../ui/AppText";
import { alpha, useBrand } from "../../theme/brandTheme";
import { finish, RADIUS } from "../../theme/finish";
import { useFocusEffect } from "@react-navigation/native";
import {
  AlertTriangle,
  ArrowRight,
  CalendarCheck,
  CalendarClock,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  FileSpreadsheet,
  Hourglass,
  Lock,
  MapPin,
  RefreshCw,
  Users,
  Wallet,
} from "lucide-react-native";
import { BASE_HOST } from "../../constants/config";
import { UserSession } from "../../services/UserSession";
import { getSavedSession } from "../../utils/authStorage";
import { notify, useThemedC } from "../dailyAttendance/shared";
import { Button, Dialog, Pill, Segmented } from "../dailyAttendance/ui";
import { downloadReport } from "./download";

// ------------------------------------------------------------------ server answer
type Pending = {
  type: string;
  title: string;
  hint: string;
  count: number;
  date: string | null;
  target: string | null; // app route that clears it
  tab: string | null;    // tab / view inside that route
  month: string;
};
type MonthInfo = {
  month: string; // "2026-11"
  label: string; // "November 2026"
  from: string;
  to: string;
  state: "FUTURE" | "IN_PROGRESS" | "CLOSED";
  hasData: boolean;     // any attendance record / payroll in the month (else the tile is disabled)
  dataDates: string[];  // days with at least one attendance record
  attendance: { completed: boolean; pending: Pending[] };
  salary: { completed: boolean; status: string; employees: number; paid: number; pending: Pending[] };
  pendingDates: string[];
  pendingByDate?: Record<string, { type: string; title: string; count: number }[]>; // what is open on each date

};
type DayInfo = { iso: string; n: number; kind: "done" | "pending" | "live" };
type Mode = "" | "LIVE" | "PENDING";
type Confirm = { title: string; subtitle: string; tone: "live" | "pending"; lines: string[]; note: string; action: () => void };
const SALARY_LABEL: Record<string, string> = {
  NOT_RUN: "Not run", DRAFT: "Draft", FINALIZED: "Finalized", PARTLY_PAID: "Partly paid", PAID: "Paid",
};
type Periods = { year: number; today: string; salaryAccess: boolean; departments: string[]; months: MonthInfo[] };

// ------------------------------------------------------------------ look
const TONE = {
  done: { fg: "#059669", bg: "#ECFDF5" },
  pending: { fg: "#B45309", bg: "#FFFBEB" },
  live: { fg: "#0369A1", bg: "#E0F2FE" },
  future: { fg: "#64748B", bg: "#F1F5F9" },
  salary: { fg: "#D97706", bg: "#FEF3C7" },
  attendance: { fg: "#4F46E5", bg: "#EEF2FF" },
  allowance: { fg: "#0D9488", bg: "#CCFBF1" },
  people: { fg: "#7C3AED", bg: "#F5F3FF" },
};


const SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** Every date of "2026-11" as ISO strings. */
const allDays = (month: string) => {
  const [y, m] = String(month).split("-").map(Number);
  const n = new Date(y, m, 0).getDate();
  return Array.from({ length: n }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`);
};
const pendingTotal = (list: Pending[]) => list.reduce((s, p) => s + (p.count || 0), 0);

/** What a month tile says. */
function monthBadge(m: MonthInfo, salaryAccess: boolean) {
  if (m.state === "FUTURE") return { label: "Upcoming", tone: TONE.future, icon: "lock" as const };
  if (!m.hasData) return { label: "No data", tone: TONE.future, icon: "lock" as const };
  if (m.state === "IN_PROGRESS") return { label: "In progress", tone: TONE.live, icon: "live" as const };
  if (!m.attendance.completed) {
    const n = pendingTotal(m.attendance.pending);
    return { label: n > 0 ? `${n} pending` : "Pending", tone: TONE.pending, icon: "pending" as const };
  }
  if (salaryAccess && !m.salary.completed) return { label: "Salary pending", tone: TONE.pending, icon: "pending" as const };
  return { label: "Completed", tone: TONE.done, icon: "done" as const };
}

const fmtDay = (iso: string) => {
  const [y, mo, d] = iso.split("-").map(Number);
  return new Date(y, mo - 1, d).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
};

async function me(): Promise<string> {
  return UserSession.empId || (await getSavedSession()).verifiedEmpId || "";
}

// ------------------------------------------------------------------ small pieces
const SectionTitle = ({ icon, title, right, tint }: { icon: React.ReactNode; title: string; right?: React.ReactNode; tint?: string }) => {
  const C = useThemedC();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 12, gap: 8 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10, flexShrink: 1 }}>
        <View style={{ width: 36, height: 36, borderRadius: 12, backgroundColor: tint ?? C.primarySoft, alignItems: "center", justifyContent: "center" }}>{icon}</View>
        <Text style={{ fontSize: 15.5, fontWeight: "800", color: C.ink, flexShrink: 1 }}>{title}</Text>
      </View>
      {right}
    </View>
  );
};

function ReportRow({
  icon,
  tone,
  title,
  desc,
  children,
  isDesktop,
}: {
  icon: React.ReactNode;
  tone: { fg: string; bg: string };
  title: string;
  desc: string;
  children: React.ReactNode;
  isDesktop: boolean;
}) {
  const C = useThemedC();
  return (
    <View
      style={{
        flexDirection: isDesktop ? "row" : "column",
        alignItems: isDesktop ? "center" : "stretch",
        gap: 12,
        paddingVertical: 14,
        borderTopWidth: 1,
        borderTopColor: C.border,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12, flex: 1 }}>
        <View style={{ width: 42, height: 42, borderRadius: 13, backgroundColor: tone.bg, alignItems: "center", justifyContent: "center" }}>
          {icon}
        </View>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 14, fontWeight: "800", color: C.ink }}>{title}</Text>
          <Text style={{ fontSize: 12, fontWeight: "500", color: C.muted, marginTop: 2 }}>{desc}</Text>
        </View>
      </View>
      <View style={{ flexDirection: "row", gap: 8, justifyContent: isDesktop ? "flex-end" : "flex-start", flexWrap: "wrap" }}>{children}</View>
    </View>
  );
}

function PendingCard({ p, onGo }: { p: Pending; onGo: (p: Pending) => void }) {
  const C = useThemedC();
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        padding: 14,
        borderRadius: 16,
        backgroundColor: TONE.pending.bg,
        borderWidth: 1,
        borderColor: `${TONE.pending.fg}33`,
        marginBottom: 8,
      }}
    >
      <View style={{ width: 34, height: 34, borderRadius: 11, backgroundColor: C.surface, alignItems: "center", justifyContent: "center" }}>
        {p.type === "MONTH_IN_PROGRESS" ? <Hourglass size={16} color={TONE.live.fg} /> : <AlertTriangle size={16} color={TONE.pending.fg} />}
      </View>
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: 13, fontWeight: "800", color: C.ink }}>
          {p.title}
          {p.count > 0 && p.type !== "PAYROLL_UNPAID" ? `  ·  ${p.count}` : ""}
        </Text>
        <Text style={{ fontSize: 12, fontWeight: "500", color: C.text, marginTop: 2 }}>{p.hint}</Text>
      </View>
      {p.target ? (
        <Pressable
          onPress={() => onGo(p)}
          accessibilityRole="button"
          style={(s: any) => ({
            flexDirection: "row",
            alignItems: "center",
            gap: 4,
            height: 34,
            paddingHorizontal: 14,
            borderRadius: 11,
            backgroundColor: s.pressed || s.hovered ? C.primaryDark : C.primary,
          })}
        >
          <Text style={{ fontSize: 12, fontWeight: "700", color: "#FFFFFF" }}>Go to</Text>
          <ArrowRight size={14} color="#FFFFFF" />
        </Pressable>
      ) : null}
    </View>
  );
}

function Chips({ options, value, onChange }: { options: { label: string; value: string }[]; value: string; onChange: (v: string) => void }) {
  const C = useThemedC();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingRight: 8 }}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            onPress={() => onChange(o.value)}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            style={(s: any) => ({
              height: 36,
              paddingHorizontal: 16,
              borderRadius: 999,
              borderWidth: 1,
              borderColor: on ? C.primary : C.borderStrong,
              backgroundColor: on ? C.primary : s.hovered ? C.row : C.surface,
              alignItems: "center",
              justifyContent: "center",
            })}
          >
            <Text style={{ fontSize: 13, fontWeight: on ? "700" : "600", color: on ? "#FFFFFF" : C.text }} numberOfLines={1}>{o.label}</Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

// ------------------------------------------------------------------ main
export default function ReportsHub({ navigation, isDesktop, floatTop }: { navigation: any; isDesktop: boolean; floatTop?: number }) {
  const C = useThemedC();
  const bt = useBrand();
  const fin = finish(bt);
  const card: any = [{ backgroundColor: bt.card, borderWidth: 1, borderColor: alpha(bt.hero, 0.06), borderRadius: RADIUS.card }, fin.card];
  const [year, setYear] = useState(() => new Date().getFullYear());
  const [data, setData] = useState<Periods | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<"periods" | "common">("periods");
  const [selected, setSelected] = useState<string | null>(null);
  const [dept, setDept] = useState("ALL");
  const [day, setDay] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<Confirm | null>(null);

  // latest request id: clicking through the years quickly never lets an older year's answer win
  const reqId = useRef(0);

  const load = useCallback(async () => {
    const my = ++reqId.current;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`${BASE_HOST}/api/admin/reports/periods?year=${year}`);
      const json: any = await res.json().catch(() => ({}));
      if (my !== reqId.current) return;
      if (!res.ok) {
        setData(null);
        setError(json?.message || `Server error (${res.status}).`);
        return;
      }
      // A server from before "hasData / dataDates" sends neither: treat every started month as having data
      // and every past day as having records, instead of showing all months as "No data".
      const p = json as Periods;
      p.months = (p.months ?? []).map((m: any) => ({
        ...m,
        hasData: typeof m.hasData === "boolean" ? m.hasData : m.state !== "FUTURE",
        dataDates: Array.isArray(m.dataDates) ? m.dataDates : allDays(m.month),
      }));
      setData(p);
    } catch {
      if (my !== reqId.current) return;
      // the month states on screen may be out of date (or another year's): show the error + retry instead
      setData(null);
      setError("Could not reach the server. Please try again.");
    } finally {
      if (my === reqId.current) setLoading(false);
    }
  }, [year]);

  // on open, on year change, and back here after clearing pending work on another page
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  // default month: the latest month with completed attendance, else the latest started month
  useEffect(() => {
    if (!data) return;
    if (selected && data.months.some((m) => m.month === selected && m.hasData)) return;
    const withData = data.months.filter((m) => m.state !== "FUTURE" && m.hasData);
    const done = withData.filter((m) => m.attendance.completed);
    setSelected((done[done.length - 1] ?? withData[withData.length - 1])?.month ?? null);
  }, [data, selected]);

  const month = useMemo(() => data?.months.find((m) => m.month === selected) ?? null, [data, selected]);
  const salaryAccess = !!data?.salaryAccess;
  const deptOptions = useMemo(
    () => [{ label: "All departments", value: "ALL" }, ...(data?.departments ?? []).map((d) => ({ label: d, value: d }))],
    [data],
  );

  // Daily report: every day up to today that has at least one attendance record can be downloaded AS IS.
  //   done     over, nothing pending           -> normal file
  //   pending  over, work still open           -> provisional file (header says so), pending work listed
  //   live     today                           -> records so far (header says LIVE)
  // Days without records (Sundays, holidays...) are not shown.
  const days = useMemo(() => {
    if (!month || !data) return [] as DayInfo[];
    const pending = new Set(month.pendingDates);
    return (month.dataDates ?? [])
      .filter((iso) => iso <= data.today)
      .map((iso): DayInfo => ({
        iso,
        n: Number(iso.slice(8, 10)),
        kind: iso === data.today ? "live" : pending.has(iso) ? "pending" : "done",
      }));
  }, [month, data]);

  // keep a sensible day picked: the last completed day, else the latest day with records
  useEffect(() => {
    if (day && days.some((d) => d.iso === day)) return;
    const done = days.filter((d) => d.kind === "done");
    setDay((done[done.length - 1] ?? days[days.length - 1])?.iso ?? null);
  }, [days, day]);
  const picked = days.find((d) => d.iso === day) ?? null;

  const go = (p: Pending) => {
    if (!p.target) return;
    // pages read these params to open on the right month / date / tab
    navigation.navigate(p.target, {
      ...(p.month ? { month: p.month } : {}),
      ...(p.date ? { date: p.date } : {}),
      ...(p.tab ? { tab: p.tab, view: p.tab } : {}),
    });
  };

  const run = async (key: string, url: string, fileName: string) => {
    if (busy) return;
    setBusy(key);
    try {
      await downloadReport(url, fileName);
    } catch (e: any) {
      notify("Download failed", e?.message || "Please try again.");
    } finally {
      setBusy(null);
    }
  };

  const deptQ = encodeURIComponent(dept);
  const deptTag = dept === "ALL" ? "" : `_${dept.replace(/[^A-Za-z0-9]+/g, "_")}`;

  // ---------------------------------------------------------------- not-final downloads: confirm first
  // Mode sent to the server (printed in the Excel header) and added to the file name:
  //   ""  completed      LIVE  period still running      PENDING  period over, work still open
  const monthMode = (m: MonthInfo): Mode => (m.attendance.completed ? "" : m.state === "IN_PROGRESS" ? "LIVE" : "PENDING");
  const markQ = (mode: Mode) => (mode ? `&provisional=${mode}` : "");
  const markFile = (mode: Mode) => (mode === "LIVE" ? "_live" : mode === "PENDING" ? "_provisional" : "");

  /** "Records found for 1 of 30 days (5 Nov)." + in progress / pending lines; sparse = records on under half the days. */
  const coverage = (m: MonthInfo) => {
    const today = data?.today ?? "";
    const [y, mo] = m.month.split("-").map(Number);
    const monthDays = new Date(y, mo, 0).getDate();
    const elapsed = m.state === "IN_PROGRESS" && today.startsWith(m.month) ? Number(today.slice(8, 10)) : monthDays;
    const rec = (m.dataDates ?? []).filter((d) => !today || d <= today);
    const shortDay = (iso: string) => new Date(y, mo - 1, Number(iso.slice(8, 10))).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
    const lines: string[] = [
      `Attendance records found for ${rec.length} of ${elapsed} day${elapsed === 1 ? "" : "s"}${rec.length > 0 && rec.length <= 5 ? ` (${rec.map(shortDay).join(", ")})` : ""}.`,
    ];
    if (m.state === "IN_PROGRESS") lines.push(`The month is still running (day ${elapsed} of ${monthDays}).`);
    const open = m.attendance.pending.filter((p) => p.type !== "MONTH_IN_PROGRESS" && p.count > 0);
    if (open.length) lines.push(`Pending work: ${open.map((p) => `${p.title.toLowerCase()} (${p.count})`).join(", ")}.`);
    return { lines, sparse: rec.length < elapsed / 2 };
  };

  const noteFor = (mode: Mode) =>
    mode
      ? `The file shows the data as it is in the system right now and is marked ${mode === "LIVE" ? "LIVE" : "PROVISIONAL"} in its header. Figures may change once the pending work is cleared.`
      : "This month is completed. The file contains only the records listed above.";

  /** Download straight away when final and well covered; otherwise show a short summary and ask. */
  const askMonth = (m: MonthInfo, report: string, mode: Mode, download: () => void, extraLines: string[] = []) => {
    const cov = coverage(m);
    if (!mode && !cov.sparse && extraLines.length === 0) return download();
    setConfirm({
      title: mode === "LIVE" ? "Download live report?" : mode === "PENDING" ? "Download provisional report?" : "Limited data for this month",
      subtitle: `${report} · ${m.label}`,
      tone: mode === "LIVE" ? "live" : "pending",
      lines: [...extraLines, ...cov.lines],
      note: noteFor(mode),
      action: download,
    });
  };

  // ---------------------------------------------------------------- downloads
  const dlMonthly = async (m: MonthInfo, mode: Mode) =>
    run("monthly", `${BASE_HOST}/api/attendance/monthly-register/export-excel?month=${m.month}&department=${deptQ}&adminEmpId=${encodeURIComponent(await me())}${markQ(mode)}`,
      `monthly_attendance_${m.month}${deptTag}${markFile(mode)}.xlsx`);
  const dlAudit = (m: MonthInfo, mode: Mode) =>
    run("audit", `${BASE_HOST}/api/admin/reports/attendance/export-excel?fromDate=${m.from}&toDate=${m.to}&empId=ALL&department=${deptQ}&status=ALL${markQ(mode)}`,
      `attendance_audit_${m.month}${deptTag}${markFile(mode)}.xlsx`);
  const dlDaily = (d: DayInfo) => {
    // a day that is not completed is marked in the Excel header and the file name
    const mark = d.kind === "live" ? "LIVE" : d.kind === "pending" ? "PENDING" : "";
    const suffix = d.kind === "live" ? "_live" : d.kind === "pending" ? "_provisional" : "";
    return run("daily",
      `${BASE_HOST}/api/admin/reports/attendance/export-excel?fromDate=${d.iso}&toDate=${d.iso}&empId=ALL&department=${deptQ}&status=ALL${mark ? `&provisional=${mark}` : ""}`,
      `daily_attendance_${d.iso}${deptTag}${suffix}.xlsx`);
  };
  const dlAllowance = (m: MonthInfo, mode: Mode) =>
    run("allowance", `${BASE_HOST}/api/admin/allowances/export?from=${m.from}&to=${m.to}${markQ(mode)}`,
      `Allowance_${m.from}_${m.to}${markFile(mode)}.xlsx`);
  const dlSalary = (m: MonthInfo, mode: Mode) =>
    run("salary", `${BASE_HOST}/api/payroll/view/export?fromDate=${m.from}&toDate=${m.to}&department=${deptQ}&q=${markQ(mode)}`,
      `salary_${m.month}${deptTag}${markFile(mode)}.xlsx`);

  // the confirm-first wrappers used by the buttons
  const getMonthly = (m: MonthInfo) => askMonth(m, "Monthly attendance register", monthMode(m), () => dlMonthly(m, monthMode(m)));
  const getAudit = (m: MonthInfo) => askMonth(m, "Attendance audit", monthMode(m), () => dlAudit(m, monthMode(m)));
  const getAllowance = (m: MonthInfo) => askMonth(m, "Daily allowance report", monthMode(m), () => dlAllowance(m, monthMode(m)));
  const getSalary = (m: MonthInfo) => {
    const mode: Mode = m.salary.completed ? "" : "PENDING";
    const status = SALARY_LABEL[m.salary.status] ?? m.salary.status;
    askMonth(m, "Salary details register", mode, () => dlSalary(m, mode),
      mode ? [`Payroll status: ${status} · ${m.salary.paid} of ${m.salary.employees} employees paid. Amounts can change until every employee is paid.`] : []);
  };
  const getDaily = (d: DayInfo) => {
    if (d.kind === "done") return dlDaily(d);
    const open = month?.pendingByDate?.[d.iso] ?? [];
    setConfirm({
      title: d.kind === "live" ? "Download today's live report?" : "Download provisional report?",
      subtitle: `Daily attendance · ${fmtDay(d.iso)}`,
      tone: d.kind === "live" ? "live" : "pending",
      lines: d.kind === "live"
        ? ["Today is not over yet. Employees who have not checked in or out will show without those times."]
        : open.length
          ? open.map((x) => `${x.title}: ${x.count}`)
          : ["This day still has open work."],
      note: noteFor(d.kind === "live" ? "LIVE" : "PENDING"),
      action: () => dlDaily(d),
    });
  };
  const dlEmployees = async () =>
    run("employees", `${BASE_HOST}/api/admin/reports/employees/excel?adminEmpId=${encodeURIComponent(await me())}&dept=${dept === "ALL" ? "All" : deptQ}`,
      `Employee_Directory${deptTag}.xlsx`);

  const excelBtn = (key: string, onPress: () => void, label = "Excel") => (
    <Button key={key} label={label} variant="success" busy={busy === key} disabled={!!busy && busy !== key} onPress={onPress}
      icon={<Download size={14} color="#FFFFFF" />} />
  );

  // ---------------------------------------------------------------- render
  const refreshBtn = (
    <Pressable
      onPress={load}
      accessibilityRole="button"
      accessibilityLabel="Refresh"
      style={(s: any) => ({ width: 42, height: 42, borderRadius: 13, borderWidth: 1, borderColor: C.borderStrong, alignItems: "center", justifyContent: "center", backgroundColor: s.hovered ? C.row : C.surface })}
    >
      {loading ? <ActivityIndicator size="small" color={C.primary} /> : <RefreshCw size={16} color={C.ink} />}
    </Pressable>
  );
  const header = (
    <View style={[card, { padding: isDesktop ? 20 : 16, marginBottom: 16 }, floatTop != null ? [{ marginTop: floatTop, marginHorizontal: isDesktop ? 18 : 0, zIndex: 10 }, fin.float] : null]}>
      <View style={{ flexDirection: isDesktop ? "row" : "column", alignItems: isDesktop ? "center" : "stretch", justifyContent: "space-between", gap: 12 }}>
        <View style={{ flexShrink: 1, flexDirection: "row", alignItems: "flex-start", gap: 12 }}>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 17, fontWeight: "800", color: C.ink }}>Reports library</Text>
            <Text style={{ fontSize: 12.5, fontWeight: "500", color: C.muted, marginTop: 2, lineHeight: 18 }}>
              Completed periods download directly. Open periods can be downloaded as they are now, clearly marked provisional.
            </Text>
          </View>
          {!isDesktop ? refreshBtn : null}
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Segmented
            value={tab}
            onChange={(k) => setTab(k as any)}
            accent={C.primary}
            options={[
              { key: "periods", label: "Completed periods" },
              { key: "common", label: "Common reports" },
            ]}
          />
          {isDesktop ? refreshBtn : null}
        </View>
      </View>

      {/* department filter (applies to every report that supports it) */}
      <View style={{ marginTop: 16, paddingTop: 14, borderTopWidth: 1, borderTopColor: C.border }}>
        <Text style={{ fontSize: 11, fontWeight: "800", color: C.faint, textTransform: "uppercase", letterSpacing: 0.7, marginBottom: 8 }}>Department</Text>
        <Chips options={deptOptions} value={dept} onChange={setDept} />
      </View>
    </View>
  );

  if (error && !data) {
    return (
      <View style={{ gap: 12 }}>
        {header}
        <View style={[card, { padding: 20, alignItems: "center", gap: 10 }]}>
          <AlertTriangle size={22} color={C.danger} />
          <Text style={{ fontSize: 13, fontWeight: "600", color: C.text, textAlign: "center" }}>{error}</Text>
          <Button label="Try again" variant="secondary" onPress={load} icon={<RefreshCw size={14} color={C.ink} />} />
        </View>
      </View>
    );
  }

  return (
    <View>
      {header}

      {tab === "common" ? (
        <View style={[card, { padding: isDesktop ? 20 : 16 }]}>
          <SectionTitle icon={<FileSpreadsheet size={18} color={C.primary} />} title="Common reports" />
          <Text style={{ fontSize: 12, color: C.muted, marginBottom: 4 }}>Current data, not tied to a month. Always available.</Text>
          <ReportRow
            isDesktop={isDesktop}
            icon={<Users size={18} color={TONE.people.fg} />}
            tone={TONE.people}
            title="Employee directory"
            desc={`Every active employee with their details · ${dept === "ALL" ? "all departments" : dept}`}
          >
            {excelBtn("employees", dlEmployees)}
          </ReportRow>
        </View>
      ) : (
        <>
          {/* year + month tiles */}
          <View style={[card, { padding: isDesktop ? 20 : 16, marginBottom: 16 }]}>
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                <View style={{ width: 36, height: 36, borderRadius: 12, backgroundColor: C.primarySoft, alignItems: "center", justifyContent: "center" }}>
                  <CalendarDays size={18} color={C.primary} />
                </View>
                <Text style={{ fontSize: 15.5, fontWeight: "800", color: C.ink }}>Choose a month</Text>
              </View>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <Pressable onPress={() => setYear((y) => y - 1)} accessibilityLabel="Previous year"
                  style={{ width: 36, height: 36, borderRadius: 11, borderWidth: 1, borderColor: C.borderStrong, alignItems: "center", justifyContent: "center" }}>
                  <ChevronLeft size={16} color={C.ink} />
                </Pressable>
                <Text style={{ fontSize: 14, fontWeight: "800", color: C.ink, minWidth: 44, textAlign: "center" }}>{year}</Text>
                <Pressable onPress={() => setYear((y) => y + 1)} disabled={year >= new Date().getFullYear()} accessibilityLabel="Next year"
                  style={{ width: 36, height: 36, borderRadius: 11, borderWidth: 1, borderColor: C.borderStrong, alignItems: "center", justifyContent: "center", opacity: year >= new Date().getFullYear() ? 0.4 : 1 }}>
                  <ChevronRight size={16} color={C.ink} />
                </Pressable>
              </View>
            </View>

            {!data ? (
              <View style={{ paddingVertical: 24, alignItems: "center" }}>
                <ActivityIndicator color={C.primary} />
              </View>
            ) : (
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
                {data.months.map((m, i) => {
                  const b = monthBadge(m, salaryAccess);
                  const on = m.month === selected;
                  const future = m.state === "FUTURE" || !m.hasData; // nothing to download: not selectable
                  return (
                    <Pressable
                      key={m.month}
                      disabled={future}
                      onPress={() => setSelected(m.month)}
                      accessibilityRole="button"
                      accessibilityState={{ selected: on, disabled: future }}
                      style={(s: any) => ({
                        flexBasis: isDesktop ? "15%" : "30%",
                        flexGrow: 1,
                        minWidth: 92,
                        borderRadius: 15,
                        borderWidth: on ? 2 : 1,
                        borderColor: on ? C.primary : s.hovered && !future ? C.borderStrong : C.border,
                        backgroundColor: on ? C.primarySoft : future ? C.canvas : C.surface,
                        paddingVertical: 12,
                        paddingHorizontal: isDesktop ? 12 : 9,
                        opacity: future ? 0.6 : 1,
                      })}
                    >
                      <Text style={{ fontSize: 14, fontWeight: "800", color: future ? C.faint : C.ink }}>{SHORT[i]}</Text>
                      <View style={{ flexDirection: "row", alignItems: "center", gap: isDesktop ? 4 : 3, marginTop: 6 }}>
                        {b.icon === "done" ? <CheckCircle2 size={12} color={b.tone.fg} />
                          : b.icon === "pending" ? <AlertTriangle size={12} color={b.tone.fg} />
                          : b.icon === "live" ? <Hourglass size={12} color={b.tone.fg} />
                          : <Lock size={12} color={b.tone.fg} />}
                        <Text style={{ fontSize: isDesktop ? 11 : 10.5, fontWeight: "700", color: b.tone.fg, flexShrink: 1 }} numberOfLines={1}>{b.label}</Text>
                      </View>
                    </Pressable>
                  );
                })}
              </View>
            )}
          </View>

          {month ? (
            <View style={{ flexDirection: isDesktop ? "row" : "column", gap: 16, alignItems: "flex-start" }}>
              {/* ATTENDANCE */}
              <View style={[card, { padding: isDesktop ? 20 : 16, flex: 1, width: isDesktop ? undefined : "100%" }]}>
                <SectionTitle
                  icon={<CalendarCheck size={18} color={TONE.attendance.fg} />}
                  tint={TONE.attendance.bg}
                  title={`Attendance · ${month.label}`}
                  right={
                    month.attendance.completed
                      ? <Pill label="Completed" fg={TONE.done.fg} bg={TONE.done.bg} />
                      : month.state === "IN_PROGRESS"
                        ? <Pill label="In progress" fg={TONE.live.fg} bg={TONE.live.bg} />
                        : <Pill label="Pending work" fg={TONE.pending.fg} bg={TONE.pending.bg} />
                  }
                />

                {!month.attendance.completed ? (
                  <View style={{ marginBottom: 6 }}>
                    <Text style={{ fontSize: 12, fontWeight: "600", color: C.text, marginBottom: 10 }}>
                      This month is not final yet. You can still download the current data below; the files are marked provisional. Clear the pending work to make them final.
                    </Text>
                    {month.attendance.pending.map((p) => <PendingCard key={p.type} p={p} onGo={go} />)}
                  </View>
                ) : null}

                {/* month reports: always available for a month with data; not final -> confirm, then provisional file */}
                <ReportRow isDesktop={isDesktop} icon={<CalendarDays size={18} color={TONE.attendance.fg} />} tone={TONE.attendance}
                  title="Monthly attendance register" desc="Day codes (P, A, L, OD, WO…) and totals for every employee">
                  {excelBtn("monthly", () => getMonthly(month), month.attendance.completed ? "Excel" : "Download as is")}
                </ReportRow>
                <ReportRow isDesktop={isDesktop} icon={<FileSpreadsheet size={18} color={TONE.attendance.fg} />} tone={TONE.attendance}
                  title="Attendance audit (whole month)" desc="Every day's check-in, check-out, hours and status">
                  {excelBtn("audit", () => getAudit(month), month.attendance.completed ? "Excel" : "Download as is")}
                </ReportRow>
                <ReportRow isDesktop={isDesktop} icon={<MapPin size={18} color={TONE.allowance.fg} />} tone={TONE.allowance}
                  title="Daily allowance report" desc="Allowance of the sales staff for the month">
                  {excelBtn("allowance", () => getAllowance(month), month.attendance.completed ? "Excel" : "Download as is")}
                </ReportRow>

                {/* daily attendance: every day with records can be downloaded as it is now (provisional when work is open) */}
                <View style={{ borderTopWidth: 1, borderTopColor: C.border, paddingTop: 14, marginTop: month.attendance.completed ? 0 : 6 }}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 10 }}>
                    <CalendarClock size={16} color={TONE.attendance.fg} />
                    <Text style={{ fontSize: 13, fontWeight: "800", color: C.ink }}>Daily attendance (one date)</Text>
                  </View>
                  {days.length > 0 ? (
                    <>
                      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                        {days.map((d) => {
                          const on = d.iso === day;
                          const t = d.kind === "done" ? TONE.done : d.kind === "pending" ? TONE.pending : TONE.live;
                          return (
                            <Pressable
                              key={d.iso}
                              onPress={() => setDay(d.iso)}
                              accessibilityRole="button"
                              accessibilityState={{ selected: on }}
                              accessibilityLabel={`${fmtDay(d.iso)}: ${d.kind === "done" ? "completed" : d.kind === "pending" ? "pending work" : "today, live"}`}
                              style={(s: any) => ({
                                width: 38,
                                height: 38,
                                borderRadius: 11,
                                alignItems: "center",
                                justifyContent: "center",
                                backgroundColor: on ? t.fg : t.bg,
                                borderWidth: 1,
                                borderColor: on ? t.fg : s.hovered ? `${t.fg}88` : `${t.fg}33`,
                              })}
                            >
                              <Text style={{ fontSize: 12, fontWeight: "800", color: on ? "#FFFFFF" : t.fg }}>{d.n}</Text>
                            </Pressable>
                          );
                        })}
                      </View>
                      <View style={{ flexDirection: "row", gap: 12, marginTop: 8, flexWrap: "wrap" }}>
                        {[
                          { t: TONE.done, l: "Completed" },
                          { t: TONE.pending, l: "Pending work (provisional)" },
                          { t: TONE.live, l: "Today (live)" },
                        ].map((x) => (
                          <View key={x.l} style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                            <View style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: x.t.fg }} />
                            <Text style={{ fontSize: 11, fontWeight: "600", color: C.muted }}>{x.l}</Text>
                          </View>
                        ))}
                      </View>

                      {picked ? (
                        <View style={{ marginTop: 12, gap: 10 }}>
                          {picked.kind !== "done" ? (
                            <View
                              style={{
                                padding: 14,
                                borderRadius: 16,
                                backgroundColor: picked.kind === "live" ? TONE.live.bg : TONE.pending.bg,
                                borderWidth: 1,
                                borderColor: `${picked.kind === "live" ? TONE.live.fg : TONE.pending.fg}33`,
                                gap: 6,
                              }}
                            >
                              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                                {picked.kind === "live" ? <Hourglass size={14} color={TONE.live.fg} /> : <AlertTriangle size={14} color={TONE.pending.fg} />}
                                <Text style={{ fontSize: 12, fontWeight: "800", color: picked.kind === "live" ? TONE.live.fg : TONE.pending.fg }}>
                                  {picked.kind === "live" ? "Today is not over: the file has the records so far" : "Provisional: this day still has open work"}
                                </Text>
                              </View>
                              {picked.kind === "pending"
                                ? (month.pendingByDate?.[picked.iso] ?? []).map((x) => (
                                    <Text key={x.type} style={{ fontSize: 12, fontWeight: "500", color: C.text }}>
                                      •  {x.title}: {x.count}
                                    </Text>
                                  ))
                                : null}
                              <Text style={{ fontSize: 11, fontWeight: "500", color: C.muted }}>
                                The Excel shows the data as it is now and is marked {picked.kind === "live" ? "LIVE" : "PROVISIONAL"} in its header.
                              </Text>
                              {picked.kind === "pending" ? (
                                <Pressable onPress={() => go({ type: "DAY", title: "", hint: "", count: 0, date: picked.iso, target: "AttendanceAuditTabs", tab: null, month: month.month })}
                                  accessibilityRole="link" style={{ flexDirection: "row", alignItems: "center", gap: 4, alignSelf: "flex-start" }}>
                                  <Text style={{ fontSize: 12, fontWeight: "700", color: C.primary }}>Clear it on Daily Attendance</Text>
                                  <ArrowRight size={13} color={C.primary} />
                                </Pressable>
                              ) : null}
                            </View>
                          ) : null}
                          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
                            <Text style={{ fontSize: 13, fontWeight: "700", color: C.ink }}>{fmtDay(picked.iso)}</Text>
                            {excelBtn("daily", () => getDaily(picked), picked.kind === "done" ? "Excel" : "Download as is")}
                          </View>
                        </View>
                      ) : null}
                    </>
                  ) : (
                    <Text style={{ fontSize: 12, color: C.muted }}>No attendance records in this month yet.</Text>
                  )}
                </View>
              </View>

              {/* SALARY */}
              {salaryAccess ? (
                <View style={[card, { padding: isDesktop ? 20 : 16, flex: 1, width: isDesktop ? undefined : "100%" }]}>
                  <SectionTitle
                    icon={<Wallet size={18} color={TONE.salary.fg} />}
                    tint={TONE.salary.bg}
                    title={`Salary · ${month.label}`}
                    right={
                      month.salary.completed
                        ? <Pill label="Paid" fg={TONE.done.fg} bg={TONE.done.bg} />
                        : month.salary.employees > 0
                          ? <Pill label={`${month.salary.paid}/${month.salary.employees} paid`} fg={TONE.pending.fg} bg={TONE.pending.bg} />
                          : <Pill label="Not run" fg={TONE.future.fg} bg={TONE.future.bg} />
                    }
                  />
                  {!month.salary.completed ? (
                    <View>
                      <Text style={{ fontSize: 12, fontWeight: "600", color: C.text, marginBottom: 10 }}>
                        {month.salary.employees > 0
                          ? "Salary is not final until the attendance is completed and every employee is paid. You can download the current figures as a provisional file."
                          : "Payroll has not been run for this month, so there is no salary data to download yet."}
                      </Text>
                      {month.salary.pending.map((p) => <PendingCard key={p.type} p={p} onGo={go} />)}
                    </View>
                  ) : null}
                  {month.salary.employees > 0 ? (
                    <ReportRow isDesktop={isDesktop} icon={<FileSpreadsheet size={18} color={TONE.salary.fg} />} tone={TONE.salary}
                      title="Salary details register" desc={`Gross to net, LOP, OT, PF / ESI for ${month.salary.employees} employees`}>
                      {excelBtn("salary", () => getSalary(month), month.salary.completed ? "Excel" : "Download as is")}
                    </ReportRow>
                  ) : null}
                </View>
              ) : null}
            </View>
          ) : data ? (
            <View style={[card, { padding: 24, alignItems: "center", gap: 8 }]}>
              <CalendarDays size={22} color={C.faint} />
              <Text style={{ fontSize: 13, fontWeight: "700", color: C.ink }}>No records in {year}</Text>
              <Text style={{ fontSize: 12, color: C.muted, textAlign: "center" }}>
                Months appear here once there is attendance or payroll data. Try another year.
              </Text>
            </View>
          ) : null}
        </>
      )}

      {/* confirm before a report that is not final (or has little data) */}
      <Dialog
        visible={!!confirm}
        title={confirm?.title ?? ""}
        subtitle={confirm?.subtitle}
        onClose={() => setConfirm(null)}
        width={480}
        footer={
          <>
            <Button label="Cancel" variant="secondary" onPress={() => setConfirm(null)} />
            <Button
              label="Download"
              variant="success"
              icon={<Download size={14} color="#FFFFFF" />}
              onPress={() => {
                const action = confirm?.action;
                setConfirm(null);
                action?.();
              }}
            />
          </>
        }
      >
        {confirm ? (
          <View style={{ gap: 12 }}>
            <View
              style={{
                padding: 14,
                borderRadius: 16,
                gap: 6,
                backgroundColor: confirm.tone === "live" ? TONE.live.bg : TONE.pending.bg,
                borderWidth: 1,
                borderColor: `${confirm.tone === "live" ? TONE.live.fg : TONE.pending.fg}33`,
              }}
            >
              <Text style={{ fontSize: 11, fontWeight: "800", letterSpacing: 0.5, textTransform: "uppercase", color: confirm.tone === "live" ? TONE.live.fg : TONE.pending.fg }}>
                What is in the system now
              </Text>
              {confirm.lines.map((l, i) => (
                <Text key={i} style={{ fontSize: 13, fontWeight: "600", color: C.ink, lineHeight: 19 }}>•  {l}</Text>
              ))}
            </View>
            <Text style={{ fontSize: 12, fontWeight: "500", color: C.muted, lineHeight: 18 }}>{confirm.note}</Text>
          </View>
        ) : null}
      </Dialog>
    </View>
  );
}
