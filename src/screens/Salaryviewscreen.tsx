import React, { useCallback, useEffect, useRef, useState } from "react";
import { View, TouchableOpacity, ScrollView, ActivityIndicator, Alert, TextInput, Modal, Platform, Pressable } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import { Text } from "../components/ui/AppText";
import { alpha, useBrand } from "../theme/brandTheme";
import { finish, RADIUS } from "../theme/finish";
import { fontFamilyFor } from "../theme/fonts";
import { TAB_BAR_HEIGHT, useTabBarSpace } from "../hooks/useTabBarSpace";
import { Search, RotateCw, X, Calculator, Download, Pencil, History, Wallet, Check, ChevronLeft, ChevronRight, CalendarDays, FileSearch, FileText } from "lucide-react-native";
import { useNavigation, useRoute } from "@react-navigation/native";
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import ScreenContainer from "../components/ScreenContainer";
import CrossPlatformDatePicker from "../components/CrossPlatformDatePicker";
import MonthFilter from "../components/MonthFilter";
import { BASE_HOST } from "../constants/config";
import { authHeaders } from "../services/apiAuth";
import { useAuth } from "../context/AuthContext";
import { can } from "../services/Access";
import { UserSession } from "../services/UserSession";
import { downloadPayslipPdf } from "../services/Payslipdownload";
import MonthDaysPanel from "../components/MonthDaysPanel";
import PayslipView, { inr, num, shortDate, toIso, monthKey, monthsBetween, monthLabel, shiftMonth } from "../components/Payslipview";
import { useResponsive } from "../hooks/useResponsive";

const API = `${BASE_HOST}/api/payroll`;

// Fields an admin can correct. The first five are +/- on top of what the system recorded.
const ADJ_INPUTS = [
  { key: "presentDays", label: "Present days (incl. week off & holidays) - edit to correct" },
  { key: "adjWorkingDays", label: "Working days of the month (leave empty = system value)" },
  { key: "adjLopDays", label: "LOP days  (+ add / - remove)" },
  { key: "adjPenaltyInr", label: "Penalty ₹  (+ add / - remove)" },
  { key: "adjOtHours", label: "Overtime hours  (+ / -)" },
  { key: "adjAllowance", label: "Allowance ₹  (+ / -)" },
  { key: "bonus", label: "Bonus ₹ (total for the month)" },
  { key: "gift", label: "Gift ₹ (total for the month)" },
  { key: "otherDeductions", label: "Other deductions ₹ (total for the month)" },
  { key: "advance", label: "Advance ₹ deducted this month (total, replaces the value)" },
];

// table columns: label, width, cell renderer
type Row = any;
const COLS: { key: string; label: string; w: number; align?: "right"; render: (r: Row) => string }[] = [
  { key: "month", label: "Month", w: 84, render: (r) => r.salaryMonth },
  { key: "period", label: "Period", w: 120, render: (r) => `${shortDate(r.periodStart)} → ${shortDate(r.periodEnd)}` },
  { key: "wd", label: "Month days", w: 100, align: "right", render: (r) => (r.calculated ? num(r.monthDays) : "—") },
  { key: "pd", label: "Present", w: 84, align: "right", render: (r) => (r.calculated ? num(r.presentDaysTotal) : "—") },
  { key: "lop", label: "LOP", w: 64, align: "right", render: (r) => (r.hasLedger ? num(r.lopDaysTotal) : "—") },
  { key: "sal", label: "Monthly salary", w: 124, align: "right", render: (r) => inr(r.monthlySalary) },
  { key: "ot", label: "OT (h / ₹)", w: 128, align: "right", render: (r) => (r.calculated ? `${num(r.overtimeHours)}h / ${inr(r.overtimePay)}` : "—") },
  { key: "allow", label: "Daily allow.", w: 108, align: "right", render: (r) => inr(r.dailyAllowance) },
  { key: "pen", label: "Penalty", w: 100, align: "right", render: (r) => inr(r.attendancePenaltyInr) },
  { key: "lopcut", label: "LOP cut", w: 108, align: "right", render: (r) => inr(r.lopCut) },
  { key: "mps", label: "Payable sal. (MPS)", w: 140, align: "right", render: (r) => (r.calculated ? inr(r.monthlyPayableSalary) : "—") },
  { key: "basic", label: "Basic", w: 116, align: "right", render: (r) => (r.calculated ? inr(r.basicEarned) : "—") },
  { key: "hra", label: "HRA", w: 112, align: "right", render: (r) => (r.calculated ? inr(r.hraEarned) : "—") },
  { key: "da", label: "D.A.", w: 112, align: "right", render: (r) => (r.calculated ? inr(r.daEarned) : "—") },
  { key: "pf", label: "PF", w: 100, align: "right", render: (r) => inr(r.pfDeduction) },
  { key: "esi", label: "ESI", w: 92, align: "right", render: (r) => inr(r.esiDeduction) },
  { key: "pt", label: "PT", w: 84, align: "right", render: (r) => inr(r.ptDeduction ?? 0) },
  { key: "oth", label: "Advance + other", w: 140, align: "right", render: (r) => inr(Number(r.advance) + Number(r.otherDeductions)) },
  { key: "gross", label: "Gross", w: 120, align: "right", render: (r) => inr(r.grossEarnings) },
  { key: "ded", label: "Deductions", w: 120, align: "right", render: (r) => inr(r.totalDeductions) },
  { key: "net", label: "Net pay", w: 124, align: "right", render: (r) => inr(r.netSalary) },
];
type Col = { key: string; label: string; w: number; align?: "right"; render?: (r: Row) => string };
const NAME_W = 170;
const NAME_W_WEB = 200; // website: room for the initials tile
const PAGE_SIZE = 50;
const DETAIL_MAX_W = 1040; // details pop-up content width on the website
// footer totals: table column -> field of the server's totals
const TOTAL_OF: Record<string, string> = { gross: "grossEarnings", ded: "totalDeductions", net: "netSalary", pf: "pfDeduction", esi: "esiDeduction", pen: "attendancePenaltyInr" };
// page numbers around the current one (max 5)
const pageList = (cur: number, total: number) => {
  const start = Math.max(0, Math.min(cur - 2, total - 5));
  return Array.from({ length: Math.min(5, total) }, (_, i) => start + i);
};
const STATUS_W = 136;
const SEL_W = 40; // tick box (Calculate selected)
const ACT_W = 46; // recalculate this row
const rowKey = (r: Row) => `${r.empId}|${r.salaryMonth}`;

export default function SalaryViewScreen() {
  const { isWebDesktop } = useResponsive();
  const navigation = useNavigation<any>();
  const today = new Date();
  const [fromDate, setFromDate] = useState(new Date(today.getFullYear(), today.getMonth(), 1));
  const [toDate, setToDate] = useState(today);
  // Opened from the Reports Hub ("Go to") with { month: "2026-11" }: show that whole month, then forget the param
  const route = useRoute<any>();
  const paramMonth: string | undefined = route?.params?.month;
  useEffect(() => {
    if (!paramMonth || !/^\d{4}-\d{2}$/.test(paramMonth)) return;
    const [y, m] = paramMonth.split("-").map(Number);
    setFromDate(new Date(y, m - 1, 1));
    setToDate(new Date(y, m, 0));
    navigation?.setParams?.({ month: undefined });
  }, [paramMonth, navigation]);
  const [dept, setDept] = useState("ALL");
  const [searchText, setSearchText] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [searchFocus, setSearchFocus] = useState(false);
  const [people, setPeople] = useState<Record<string, { empId: string; userName: string; department?: string }>>({});
  const [departments, setDepartments] = useState<string[]>([]);
  const [rows, setRows] = useState<Row[]>([]);
  const [totals, setTotals] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [calculating, setCalculating] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [dayEdit, setDayEdit] = useState<any>(null);
  const [dayMinutes, setDayMinutes] = useState("");
  const [dayPenalty, setDayPenalty] = useState("");
  const [dayOtHrs, setDayOtHrs] = useState(""); // text of the hours box (so "1." can be typed)
  const [dayOtMin, setDayOtMin] = useState(""); // overtime of the day, kept in minutes; the hours box shows the same value
  const [dayReason, setDayReason] = useState("");
  const [daySaving, setDaySaving] = useState(false);
  const [adjOpen, setAdjOpen] = useState(false);
  const [adjSaving, setAdjSaving] = useState(false);
  const [adjForm, setAdjForm] = useState<Record<string, string>>({});
  const [adjReason, setAdjReason] = useState("");
  const [adjPresent0, setAdjPresent0] = useState("");
  const [adjLog, setAdjLog] = useState<any[]>([]);
  const [dayLog, setDayLog] = useState<any[]>([]);
  const [histOpen, setHistOpen] = useState(false);
  const [histLoading, setHistLoading] = useState(false);

  // One row recalculating (row icon), rows ticked for "Calculate selected", and the progress of that batch
  const [rowBusy, setRowBusy] = useState<Record<string, boolean>>({});
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const [batch, setBatch] = useState<{ done: number; total: number } | null>(null);

  const [detailKey, setDetailKey] = useState<{ empId: string; month: string } | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [detailTab, setDetailTab] = useState<"SLIP" | "DAYS">("SLIP");
  const { user } = useAuth();
  // "isAdmin" here = may see / edit / download all employees: admin, super admin, account head (Access.ts SALARY_VIEW)
  const isAdmin = !!(user?.isAdmin || String(user?.role || "").toUpperCase() === "ADMIN" || can("SALARY_VIEW", !!user?.isAdmin));
  const myEmpId = String(user?.empId || user?.userId || UserSession.empId || "");
  const [view, setView] = useState<"ALL" | "ME">(isAdmin ? "ALL" : "ME");
  const [myMonth, setMyMonth] = useState(() => monthKey(new Date(new Date().getFullYear(), new Date().getMonth() - 1, 1)));
  const reqId = useRef(0);
  // table page, and the row open in the website side panel
  const [page, setPage] = useState(0);
  const [panelKey, setPanelKey] = useState<string | null>(null);
  const bt = useBrand();
  const f = finish(bt);
  const tabSpace = useTabBarSpace();
  const insets = useSafeAreaInsets();
  const headStyle = { fontSize: 11, fontWeight: "700" as const, letterSpacing: 0.7, textTransform: "uppercase" as const, color: bt.muted };
  const panelHead = { fontSize: 11.5, fontWeight: "800" as const, letterSpacing: 0.8, color: bt.muted, marginBottom: 2 };
  const pagerBtn = (label: string, off: boolean, onPress: () => void, on: boolean, a11y: string) => (
    <Pressable key={a11y} onPress={onPress} disabled={off} accessibilityRole="button" accessibilityLabel={a11y}
      style={{ minWidth: 38, height: 38, paddingHorizontal: 8, borderRadius: 11, alignItems: "center", justifyContent: "center", borderWidth: on ? 0 : 1,
        borderColor: bt.border, backgroundColor: on ? bt.primary : bt.card, opacity: off ? 0.4 : 1 }}>
      <Text style={{ fontSize: 14, fontWeight: "800", color: on ? "#FFFFFF" : bt.primary }}>{label}</Text>
    </Pressable>
  );

  const fromIso = toIso(fromDate);
  const toIsoStr = toIso(toDate);

  const load = useCallback(async () => {
    const my = ++reqId.current;
    setLoading(true);
    setError(null);
    try {
      const url =
        `${API}/view?fromDate=${fromIso}&toDate=${toIsoStr}` +
        `&department=${encodeURIComponent(dept)}&q=${encodeURIComponent(appliedSearch)}`;
      const res = await fetch(url);
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || `HTTP ${res.status}`);
      if (my !== reqId.current) return;
      setRows(json.rows || []);
      // remember every employee seen so far, for the search suggestions
      setPeople((prev) => {
        const next = { ...prev };
        (json.rows || []).forEach((r: any) => { next[r.empId] = { empId: r.empId, userName: String(r.userName || r.empId), department: r.department }; });
        return next;
      });
      setTotals(json.totals || null);
      setDepartments((prev) => Array.from(new Set([...prev, ...(json.departments || [])])));
    } catch (e: any) {
      if (my !== reqId.current) return;
      // the rows on screen belong to the previous filter: clear them so they can't be ticked and paid by mistake
      setRows([]);
      setTotals(null);
      setPicked({});
      setError(e?.message || "Could not load salary data");
    } finally {
      if (my === reqId.current) setLoading(false);
    }
  }, [fromIso, toIsoStr, dept, appliedSearch]);

  useEffect(() => {
    load();
  }, [load]);

  // A new filter shows other rows: forget the ticks
  useEffect(() => {
    setPicked({});
    setPage(0);
  }, [fromIso, toIsoStr, dept, appliedSearch]);

  const notify = (title: string, msg: string) => (Platform.OS === "web" ? window.alert(`${title}\n${msg}`) : Alert.alert(title, msg));

  // Own payslip PDF ("My payslip" tab)
  const downloadMine = async () => {
    setPdfBusy(true);
    try {
      await downloadPayslipPdf(myEmpId, myMonth);
    } catch (e: any) {
      notify("Payslip not available", e?.message || "Try again");
    } finally {
      setPdfBusy(false);
    }
  };

  // Payslip PDF of the open employee. highlight=true is the admin check: yellow = no data for that field.
  const downloadSlip = async (highlight: boolean, k: { empId: string; month: string } | null = detailKey) => {
    if (!k) return;
    setPdfBusy(true);
    try {
      await downloadPayslipPdf(k.empId, k.month, { highlight });
    } catch (e: any) {
      notify("Payslip not available", e?.message || "Try again");
    } finally {
      setPdfBusy(false);
    }
  };

  // Excel of the same filters that are on screen (dates, department, search)
  const exportExcel = async () => {
    setExporting(true);
    try {
      const fileName = `salary_${fromIso}_to_${toIsoStr}.xlsx`;
      const url =
        `${API}/view/export?fromDate=${fromIso}&toDate=${toIsoStr}` +
        `&department=${encodeURIComponent(dept)}&q=${encodeURIComponent(appliedSearch)}`;
      if (Platform.OS === "web") {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const blob = await res.blob();
        const href = window.URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = href;
        a.setAttribute("download", fileName);
        document.body.appendChild(a);
        a.click();
        a.remove();
      } else {
        const out = await FileSystem.downloadAsync(url, `${FileSystem.documentDirectory}${fileName}`, { headers: authHeaders() });
        if (out.status !== 200) throw new Error(`HTTP ${out.status}`);
        if (await Sharing.isAvailableAsync()) {
          await Sharing.shareAsync(out.uri, {
            mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            dialogTitle: "Save salary report",
          });
        }
      }
    } catch (e: any) {
      notify("Could not export", e?.message || "Try again");
    } finally {
      setExporting(false);
    }
  };

  // ---- Admin correction of a month ----
  // Short names for the edited fields (the edit form labels are long)
  const FIELD_NAMES: Record<string, string> = {
    presentDays: "Present days", adjWorkingDays: "Working days", adjLopDays: "LOP days", adjPenaltyInr: "Penalty ₹",
    adjOtHours: "Overtime hours", adjAllowance: "Allowance ₹", bonus: "Bonus ₹", gift: "Gift ₹",
    otherDeductions: "Other deductions ₹", advance: "Advance ₹",
  };
  const logDate = (v: any) => String(v ?? "").slice(0, 10);
  // "13:39 (01:39 PM)"
  const logTime = (v: any) => {
    const t = String(v ?? "").replace("T", " ").slice(11, 16);
    const [h, m] = t.split(":").map(Number);
    if (isNaN(h) || isNaN(m)) return t;
    return `${t} (${String(h % 12 || 12).padStart(2, "0")}:${String(m).padStart(2, "0")} ${h >= 12 ? "PM" : "AM"})`;
  };
  // who / when / why lines, the same under every edit
  const renderMeta = (g: any) => (
    <>
      <Text style={{ fontSize: 12, fontWeight: "500", color: bt.muted, marginTop: 4 }}>
        {logDate(g.edited_at)} · {logTime(g.edited_at)} · by {g.editor_name || g.edited_by}
      </Text>
      {!!g.reason && <Text style={{ fontSize: 12, fontWeight: "600", color: bt.dark, marginTop: 2 }}>Reason: {g.reason}</Text>}
    </>
  );
  const mins = (m: any) => (m === null || m === undefined ? "-" : `${Math.floor(Number(m) / 60)}h ${Number(m) % 60}m`);
  // "Worked 7h 30m → 8h 0m, Penalty ₹50 → ₹0": only what really changed
  const dayChange = (g: any) => {
    const parts: string[] = [];
    if (g.old_net_minutes !== g.new_net_minutes) parts.push(`Worked ${mins(g.old_net_minutes)} → ${mins(g.new_net_minutes)}`);
    if (g.old_penalty_inr !== g.new_penalty_inr) parts.push(`Penalty ₹${g.old_penalty_inr ?? 0} → ₹${g.new_penalty_inr ?? 0}`);
    if (g.old_ot_minutes !== g.new_ot_minutes) parts.push(`Overtime ${mins(g.old_ot_minutes)} → ${mins(g.new_ot_minutes)}`);
    if (Number(g.old_payable_days) !== Number(g.new_payable_days)) parts.push(`Pay day ${g.old_payable_days ?? 0} → ${g.new_payable_days ?? 0}`);
    return parts.join(", ") || "No change";
  };

  const openHistory = async (k: { empId: string; month: string } | null = detailKey) => {
    if (!k) return;
    setHistOpen(true);
    setHistLoading(true);
    try {
      const q = `empId=${encodeURIComponent(k.empId)}&month=${k.month}`;
      const [a, d] = await Promise.all([fetch(`${API}/adjust/log?${q}`), fetch(`${API}/day-edit/log?${q}`)]);
      setAdjLog(a.ok ? await a.json().catch(() => []) : []);
      setDayLog(d.ok ? await d.json().catch(() => []) : []);
    } catch {
      setAdjLog([]);
      setDayLog([]);
    } finally {
      setHistLoading(false);
    }
  };

  const openAdjust = async (k: { empId: string; month: string } | null = detailKey) => {
    if (!k) return;
    try {
      const res = await fetch(`${API}/view/detail?empId=${encodeURIComponent(k.empId)}&month=${k.month}`);
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || `HTTP ${res.status}`);
      const s = json.summary || {};
      const a = s.adjustments || {};
      const show = (v: any) => (v === undefined || v === null || Number(v) === 0 ? "" : String(Number(v)));
      setAdjForm({
        presentDays: String(Number(s.presentDaysTotal ?? 0)),
        adjWorkingDays: show(a.adjWorkingDays),
        adjLopDays: show(a.adjLopDays),
        adjPenaltyInr: show(a.adjPenaltyInr),
        adjOtHours: show(a.adjOtHours),
        adjAllowance: show(a.adjAllowance),
        bonus: show(s.bonus),
        gift: show(s.gift),
        otherDeductions: show(s.otherDeductions),
        advance: show(s.advance),
      });
      setAdjReason("");
      setAdjPresent0(String(Number(s.presentDaysTotal ?? 0)));
      const lg = await fetch(`${API}/adjust/log?empId=${encodeURIComponent(k.empId)}&month=${k.month}`);
      setAdjLog(lg.ok ? await lg.json().catch(() => []) : []);
      setAdjOpen(true);
    } catch (e: any) {
      notify("Could not open", e?.message || "Try again");
    }
  };

  const saveAdjust = async () => {
    if (!detailKey) return;
    if (!adjReason.trim()) {
      notify("Reason needed", "Please write why this month is being changed.");
      return;
    }
    setAdjSaving(true);
    try {
      const changes: Record<string, string> = {};
      ADJ_INPUTS.forEach((f) => { changes[f.key] = (adjForm[f.key] ?? "").trim(); });
      // present days is sent only when it was edited; then it replaces the LOP correction box
      if ((changes.presentDays ?? "") === adjPresent0 || changes.presentDays === "") delete changes.presentDays;
      const res = await fetch(`${API}/adjust`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ empId: detailKey.empId, month: detailKey.month, by: myEmpId, reason: adjReason.trim(), changes }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || `HTTP ${res.status}`);
      setAdjOpen(false);
      setReloadKey((k) => k + 1);
      await load();
      notify("Saved", `Recalculated. Net salary: ${inr(json.netSalary)}${json.status === "DRAFT" ? " (Draft)" : ""}`);
    } catch (e: any) {
      notify("Could not save", e?.message || "Try again");
    } finally {
      setAdjSaving(false);
    }
  };

  // ---- Admin correction of one daily attendance record ----
  // Same rule as the check-out: 460+ = Present 1.0, any minutes below that = Half day paid for the minutes (minutes / 460, max 0.99), 0 = Absent
  // minutes of a full day for this person (460 normally, e.g. 400 for a 09:00-17:00 shift)
  const reqMin = Number(dayEdit?.requiredMinutes) || 460;
  const dayPreview = (m: number) => {
    if (m >= reqMin) return { status: "PRESENT", payable: "1" };
    if (m > 0) return { status: "HALF_DAY", payable: String(Math.min(0.99, Math.round((m * 100) / reqMin) / 100)) };
    return { status: "ABSENT", payable: "0" };
  };

  // hours <-> minutes helpers for the day edit form
  const fmtHM = (m: number) => `${Math.floor(m / 60)} h ${m % 60} min`;
  const hoursFromMin = (m: string) => (m === "" ? "" : String(Math.round((Number(m) / 60) * 100) / 100));

  const openDayEdit = (d: any) => {
    setDayEdit(d);
    // net minutes = paid part (max 460) + overtime
    const net = d.netMinutes === null || d.netMinutes === undefined ? null : Number(d.netMinutes);
    const req = Number(d.requiredMinutes) || 460;
    const approvedOt = Math.round(Number(d.approvedOtHours || 0) * 60);
    setDayMinutes(net === null ? "" : String(Math.min(net, req)));
    const otStart = net === null ? "" : String(Math.max(approvedOt, net > req ? net - req : 0));
    setDayOtMin(otStart);
    setDayOtHrs(hoursFromMin(otStart));
    setDayPenalty(d.penaltyInr === null || d.penaltyInr === undefined ? "" : String(Number(d.penaltyInr)));
    setDayReason("");
  };

  const saveDayEdit = async () => {
    if (!detailKey || !dayEdit) return;
    if (dayMinutes === "") {
      notify("Minutes needed", "Please enter the worked minutes.");
      return;
    }
    if (Number(dayMinutes) < reqMin && Number(dayOtMin || 0) > 0) {
      notify("Overtime not allowed", "Overtime can only be added to a full day (" + reqMin + " paid minutes).");
      return;
    }
    if (!dayReason.trim()) {
      notify("Reason needed", "Please write why this day is being changed.");
      return;
    }
    setDaySaving(true);
    try {
      const res = await fetch(`${API}/day-edit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          empId: detailKey.empId,
          date: dayEdit.date,
          netMinutes: Number(dayMinutes),
          otMinutes: dayOtMin === "" ? 0 : Number(dayOtMin),
          penaltyInr: dayPenalty === "" ? null : Number(dayPenalty),
          by: myEmpId,
          reason: dayReason.trim(),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || `HTTP ${res.status}`);
      setDayEdit(null);
      setReloadKey((k) => k + 1);
      await load();
      notify("Saved", `Day updated and month recalculated. Net salary: ${inr(json.netSalary)}${json.status === "DRAFT" ? " (Draft)" : ""}`);
    } catch (e: any) {
      notify("Could not save", e?.message || "Try again");
    } finally {
      setDaySaving(false);
    }
  };

  const recalcOne = async () => {
    if (!detailKey) return;
    setCalculating(true);
    try {
      const res = await fetch(`${API}/calculate?empId=${encodeURIComponent(detailKey.empId)}&month=${detailKey.month}`, { method: "POST" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || `HTTP ${res.status}`);
      setReloadKey((k) => k + 1);
      await load();
      if (json.warnings?.length) notify("Calculated with notes", json.warnings.join("\n"));
    } catch (e: any) {
      notify("Could not calculate", e?.message || "Try again");
    } finally {
      setCalculating(false);
    }
  };

  const runAll = () => {
    const months = monthsBetween(fromDate, toDate);
    const go = async () => {
      setCalculating(true);
      try {
        for (const m of months) {
          const res = await fetch(`${API}/run?month=${m}`, { method: "POST" });
          if (!res.ok) throw new Error(`${m}: HTTP ${res.status}`);
        }
        await load();
        notify("Done", `Salary calculated for ${months.join(", ")} (saved as DRAFT).`);
      } catch (e: any) {
        notify("Could not calculate", e?.message || "Try again");
      } finally {
        setCalculating(false);
      }
    };
    const msg = `Calculate salary for all employees for ${months.join(", ")}? Drafts are overwritten; finalized months are kept.`;
    if (Platform.OS === "web") {
      if (window.confirm(msg)) go();
    } else {
      Alert.alert("Calculate all", msg, [{ text: "Cancel", style: "cancel" }, { text: "Calculate", onPress: go }]);
    }
  };

  // ---- Recalculate only some people (instead of "Calculate all") ----
  // Same server call as the detail screen's Recalculate: one employee, one month. A PAID month is never touched.
  const calcOneRow = async (empId: string, month: string): Promise<{ ok: boolean; message?: string }> => {
    try {
      const res = await fetch(`${API}/calculate?empId=${encodeURIComponent(empId)}&month=${month}`, { method: "POST" });
      const json = await res.json().catch(() => ({}));
      return res.ok ? { ok: true } : { ok: false, message: json.message || `HTTP ${res.status}` };
    } catch {
      return { ok: false, message: "Could not reach the server" };
    }
  };

  // Row icon: recalculate this employee for this month
  const recalcRow = async (r: Row) => {
    const k = rowKey(r);
    if (rowBusy[k] || batch) return;
    setRowBusy((b) => ({ ...b, [k]: true }));
    const out = await calcOneRow(r.empId, r.salaryMonth);
    setRowBusy((b) => {
      const n = { ...b };
      delete n[k];
      return n;
    });
    if (!out.ok) notify("Could not calculate", `${r.userName} (${r.salaryMonth}): ${out.message}`);
    await load();
  };

  const isPaid = (r: Row) => String(r.status || "").toUpperCase() === "PAID";
  const pickable = rows.filter((r) => !isPaid(r));
  const pickedRows = rows.filter((r) => picked[rowKey(r)]);
  const allPicked = pickable.length > 0 && pickable.every((r) => picked[rowKey(r)]);
  const togglePick = (r: Row) => {
    if (isPaid(r)) return;
    const k = rowKey(r);
    setPicked((p) => {
      const n = { ...p };
      if (n[k]) delete n[k];
      else n[k] = true;
      return n;
    });
  };
  const toggleAll = () => {
    if (allPicked) setPicked({});
    else {
      const n: Record<string, boolean> = {};
      pickable.forEach((r) => (n[rowKey(r)] = true));
      setPicked(n);
    }
  };

  // "Calculate selected": the ticked rows one after another (keeps the server load small), with progress
  const runSelected = () => {
    const list = pickedRows.filter((r) => !isPaid(r));
    if (list.length === 0 || batch || calculating) return;
    const go = async () => {
      setBatch({ done: 0, total: list.length });
      const failed: string[] = [];
      for (let i = 0; i < list.length; i++) {
        const r = list[i];
        const out = await calcOneRow(r.empId, r.salaryMonth);
        if (!out.ok) failed.push(`${r.userName} (${r.salaryMonth}): ${out.message}`);
        setBatch({ done: i + 1, total: list.length });
      }
      setBatch(null);
      setPicked({});
      await load();
      const ok = list.length - failed.length;
      notify(
        failed.length ? "Calculated with errors" : "Done",
        `${ok} of ${list.length} salary record(s) recalculated (saved as DRAFT).` +
          (failed.length ? `\n\nNot calculated:\n${failed.slice(0, 10).join("\n")}${failed.length > 10 ? `\n…and ${failed.length - 10} more` : ""}` : "")
      );
    };
    const msg = `Recalculate salary for the ${list.length} selected record(s)? Drafts are overwritten; PAID months are not touched.`;
    if (Platform.OS === "web") {
      if (window.confirm(msg)) go();
    } else {
      Alert.alert("Calculate selected", msg, [{ text: "Cancel", style: "cancel" }, { text: "Calculate", onPress: go }]);
    }
  };

  // "Complete payment": the ticked rows become PAID -> month locked, the employee can now see / download the payslip
  const [paying, setPaying] = useState(false);
  const runMarkPaid = () => {
    const list = pickedRows.filter((r) => !isPaid(r));
    if (list.length === 0 || batch || calculating || paying) return;
    const byMonth: Record<string, string[]> = {};
    list.forEach((r) => (byMonth[r.salaryMonth] = [...(byMonth[r.salaryMonth] || []), r.empId]));
    const go = async () => {
      setPaying(true);
      let paid = 0;
      const failed: string[] = [];
      try {
        for (const [month, empIds] of Object.entries(byMonth)) {
          try {
            const res = await fetch(`${API}/mark-paid`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ month, empIds }),
            });
            const json = await res.json().catch(() => ({}));
            if (res.ok) paid += Number(json.paid || 0);
            else failed.push(`${month}: ${json.message || `HTTP ${res.status}`}`);
          } catch {
            failed.push(`${month}: Could not reach the server`);
          }
        }
        setPicked({});
        await load();
        notify(
          failed.length ? "Payment completed with errors" : "Payment completed",
          `${paid} salary record(s) marked PAID. Those employees can now download their payslip.` +
            (failed.length ? `\n\nNot done:\n${failed.join("\n")}` : "")
        );
      } finally {
        setPaying(false);
      }
    };
    const msg =
      `Complete payment for the ${list.length} selected record(s)?\n\n` +
      `They become PAID: the month is locked (no more recalculation or edits) and the employees can see and download their payslip.`;
    if (Platform.OS === "web") {
      if (window.confirm(msg)) go();
    } else {
      Alert.alert("Complete payment", msg, [{ text: "Cancel", style: "cancel" }, { text: "Complete payment", onPress: go }]);
    }
  };

  // suggestions while typing: name or employee id contains the text (max 6)
  const suggestions = (() => {
    const t = searchText.trim().toLowerCase();
    if (!searchFocus || t.length < 1) return [];
    return (Object.values(people) as { empId: string; userName: string; department?: string }[])
      .filter((p) => p.userName.toLowerCase().includes(t) || p.empId.toLowerCase().includes(t))
      .sort((a, b) => Number(b.userName.toLowerCase().startsWith(t)) - Number(a.userName.toLowerCase().startsWith(t)) || a.userName.localeCompare(b.userName))
      .slice(0, 6);
  })();

  // the daily allowance column only when some row has one (from Nov 2026 it is paid on the Daily Allowance page)
  const cols = COLS.filter((c) => c.key !== "allow" || rows.some((r) => Number(r.dailyAllowance) > 0));
  // same column order as before the redesign: ... Gross, Deductions, Net pay, Status at the end
  const STATUS_CELL: Col = { key: "status", label: "Status", w: STATUS_W };
  const cells: Col[] = [...cols, STATUS_CELL];
  const nameW = isWebDesktop ? NAME_W_WEB : NAME_W;
  const tableWidth = SEL_W + ACT_W + nameW + cells.reduce((s, c) => s + c.w, 0);
  const laterCols = isWebDesktop ? ["Gross", "Deductions", "Net pay", "Status"] : [];

  // pages of the table (the selection and the totals still cover every row of the filter)
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const pageNo = Math.min(page, pages - 1);
  const shownRows = rows.slice(pageNo * PAGE_SIZE, pageNo * PAGE_SIZE + PAGE_SIZE);

  // website: a tap on a row opens the side panel; phone: the full details screen as before
  const panelRow = isWebDesktop && panelKey ? rows.find((r) => rowKey(r) === panelKey) || null : null;
  const openFull = (r: Row) => {
    setDetailTab("SLIP");
    setDetailKey({ empId: r.empId, month: r.salaryMonth });
  };
  const openRow = (r: Row) => (isWebDesktop ? setPanelKey(rowKey(r)) : openFull(r));

  // ---------- look (TL finish, company theme) ----------
  const glass = { borderWidth: 1, borderColor: "rgba(255,255,255,0.2)", backgroundColor: "rgba(255,255,255,0.10)" };
  const glassBtn = (s: any) => [
    { height: 46, borderRadius: 14, paddingHorizontal: 16, flexDirection: "row" as const, alignItems: "center" as const, justifyContent: "center" as const, gap: 8 },
    glass,
    s?.hovered ? { backgroundColor: "rgba(255,255,255,0.18)" } : null,
  ];
  const onHeroText = { fontSize: 14, fontWeight: "700" as const, color: "#FFFFFF" };
  const card = [{ backgroundColor: bt.card, borderRadius: RADIUS.card }, f.card];
  const BAD = "#C2352C";
  const GOOD = { bg: "#E4F6EC", fg: "#1B7A4A" };
  const STATUS_UI: Record<string, { bg: string; fg: string; label: string }> = {
    NOT_CALCULATED: { bg: "#EEF0F6", fg: "#5B5F85", label: "Not calculated" },
    DRAFT: { bg: "#FEF2D9", fg: "#9A6200", label: "Draft" },
    FINALIZED: { bg: GOOD.bg, fg: GOOD.fg, label: "Finalized" },
    PAID: { bg: bt.cardTint, fg: bt.primary, label: "Paid" },
  };
  const Pill = ({ status }: { status: string }) => {
    const s = STATUS_UI[String(status || "").toUpperCase()] || { bg: "#EEF0F6", fg: "#5B5F85", label: String(status || "").replace("_", " ") };
    return (
      <View style={{ alignSelf: "flex-start", paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, backgroundColor: s.bg }}>
        <Text style={{ fontSize: 11.5, fontWeight: "700", color: s.fg }}>{s.label}</Text>
      </View>
    );
  };
  const AVATAR = [
    { bg: bt.cardTint, fg: bt.primary },
    { bg: "#FCE8F1", fg: "#A3245E" },
    { bg: "#E4F6EC", fg: "#1B7A4A" },
    { bg: "#FEF2D9", fg: "#9A6200" },
  ];
  const initials = (n: string) => String(n || "?").trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
  const avatarOf = (id: string) => AVATAR[Array.from(String(id)).reduce((s, ch) => s + ch.charCodeAt(0), 0) % AVATAR.length];

  const TickBox = ({ on, disabled }: { on: boolean; disabled?: boolean }) => (
    <View
      style={{
        width: 20, height: 20, borderRadius: 6, borderWidth: 1.5, alignItems: "center", justifyContent: "center",
        backgroundColor: on ? bt.primary : disabled ? bt.canvas : bt.card,
        borderColor: on ? bt.primary : disabled ? bt.border : bt.low,
      }}
    >
      {on ? <Check size={13} color="#FFFFFF" strokeWidth={3} /> : null}
    </View>
  );

  const Chip = ({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) => (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      style={(s: any) => [
        { height: 38, paddingHorizontal: 16, borderRadius: 999, justifyContent: "center", marginRight: 8, borderWidth: 1 },
        active ? { backgroundColor: bt.primary, borderColor: bt.primary } : { backgroundColor: s.hovered ? bt.canvas : bt.card, borderColor: f.hairline },
        active ? f.primaryGlow : null,
      ]}
    >
      <Text style={{ fontSize: 13, fontWeight: "700", color: active ? "#FFFFFF" : bt.muted }}>{label}</Text>
    </Pressable>
  );

  // ---------- header pieces ----------
  const goBack = () => (navigation?.canGoBack?.() ? navigation.goBack?.() : navigation?.navigate?.("Home"));
  const backBtn = (
    <Pressable onPress={goBack} accessibilityRole="button" accessibilityLabel="Back" style={(s: any) => [...glassBtn(s), { width: isWebDesktop ? 50 : 44, height: isWebDesktop ? 50 : 44, paddingHorizontal: 0 }]}>
      <ChevronLeft size={20} color="#FFFFFF" />
    </Pressable>
  );
  const refreshBtn = (
    <Pressable onPress={load} accessibilityRole="button" accessibilityLabel="Refresh" style={(s: any) => [...glassBtn(s), { width: isWebDesktop ? 46 : 44, height: isWebDesktop ? 46 : 44, paddingHorizontal: 0 }]}>
      {loading ? <ActivityIndicator size="small" color="#FFFFFF" /> : <RotateCw size={17} color="#FFFFFF" />}
    </Pressable>
  );
  const excelBtn = (
    <Pressable onPress={exportExcel} disabled={exporting} accessibilityRole="button" accessibilityLabel="Export Excel"
      style={(s: any) => [...glassBtn(s), { opacity: exporting ? 0.6 : 1 }, !isWebDesktop ? { height: 44, paddingHorizontal: 12, gap: 6 } : null]}>
      {exporting ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Download size={16} color="#FFFFFF" />}
      <Text style={onHeroText}>Excel</Text>
    </Pressable>
  );
  const calcAllBtn = (phone: boolean) => (
    <Pressable onPress={runAll} disabled={calculating || !!batch} accessibilityRole="button"
      style={[{ height: phone ? 48 : 46, flex: phone ? 1 : undefined, borderRadius: phone ? 16 : 14, paddingHorizontal: 18, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8,
        backgroundColor: phone ? bt.hero : "#FFFFFF", opacity: calculating || batch ? 0.6 : 1 }, phone ? f.heroGlow : null]}>
      {calculating ? <ActivityIndicator size="small" color={phone ? "#FFFFFF" : bt.hero} /> : <Calculator size={16} color={phone ? "#FFFFFF" : bt.hero} />}
      <Text style={{ fontSize: 14, fontWeight: "800", color: phone ? "#FFFFFF" : bt.hero }}>Calculate all</Text>
    </Pressable>
  );
  const allowanceBtn = (phone: boolean) =>
    phone ? (
      <Pressable onPress={() => navigation?.navigate?.("DailyAllowance")} accessibilityRole="button"
        style={[{ height: 48, flex: 1, borderRadius: 16, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, backgroundColor: bt.card }, f.card]}>
        <Wallet size={16} color={bt.primary} />
        <Text style={{ fontSize: 14, fontWeight: "700", color: bt.hero }}>Daily Allowance</Text>
      </Pressable>
    ) : (
      <Pressable onPress={() => navigation?.navigate?.("DailyAllowance")} accessibilityRole="button" style={glassBtn}>
        <Wallet size={16} color="#FFFFFF" />
        <Text style={onHeroText}>Daily Allowance</Text>
      </Pressable>
    );

  const viewTabs = (full: boolean) =>
    isAdmin ? (
      <View accessibilityRole="tablist" style={[{ flexDirection: "row", gap: 4, padding: 4, borderRadius: 15, alignSelf: full ? "stretch" : "flex-start" }, glass]}>
        {([["ALL", "All employees"], ["ME", "My payslip"]] as const).map(([k, label]) => {
          const on = view === k;
          return (
            <Pressable key={k} onPress={() => setView(k)} accessibilityRole="tab" accessibilityState={{ selected: on }}
              style={{ flex: full ? 1 : undefined, height: 42, paddingHorizontal: 18, borderRadius: 11, alignItems: "center", justifyContent: "center", backgroundColor: on ? "#FFFFFF" : "transparent" }}>
              <Text style={{ fontSize: 14, fontWeight: on ? "800" : "700", color: on ? bt.hero : "#FFFFFF" }}>{label}</Text>
            </Pressable>
          );
        })}
      </View>
    ) : null;

  const heroTitle = (title: string, sub: string) => (
    <View style={{ flex: 1, minWidth: 0 }}>
      <Text style={{ fontSize: isWebDesktop ? 28 : 22, lineHeight: isWebDesktop ? 34 : 28, fontWeight: "800", letterSpacing: -0.5, color: "#FFFFFF" }} numberOfLines={1}>{title}</Text>
      <Text style={{ fontSize: 13.5, fontWeight: "500", color: "rgba(255,255,255,0.74)", marginTop: 2 }} numberOfLines={1}>{sub}</Text>
    </View>
  );

  // gradient header: full-bleed on the phone, a rounded card on the website
  const hero = (bottom: number, children: React.ReactNode) => (
    <LinearGradient
      colors={f.heroGradient}
      locations={[0, 0.55, 1]}
      start={{ x: 0.15, y: 0 }}
      end={{ x: 0.85, y: 1 }}
      style={
        isWebDesktop
          ? { borderRadius: 28, paddingTop: 24, paddingBottom: bottom, paddingHorizontal: 26, overflow: "hidden" }
          : { paddingTop: 14, paddingBottom: bottom, paddingHorizontal: 18, borderBottomLeftRadius: 30, borderBottomRightRadius: 30, overflow: "hidden" }
      }
    >
      <LinearGradient pointerEvents="none" colors={[alpha(bt.accent, 0.24), alpha(bt.accent, 0)]} start={{ x: 1, y: 0 }} end={{ x: 0.5, y: 0.8 }}
        style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }} />
      {children}
    </LinearGradient>
  );

  const dateFrom = (
    <CrossPlatformDatePicker glass label="From Date" value={fromDate}
      onChange={(d: Date) => { setFromDate(d); if (toIso(d) > toIsoStr) setToDate(d); }} />
  );
  const dateTo = (
    <CrossPlatformDatePicker glass label="To Date" value={toDate}
      onChange={(d: Date) => { setToDate(d); if (toIso(d) < fromIso) setFromDate(d); }} />
  );
  const monthsNote = (
    <Text style={{ fontSize: 11.5, fontWeight: "600", color: "rgba(255,255,255,0.68)", marginTop: 10 }} numberOfLines={2}>
      Showing salary months: {monthsBetween(fromDate, toDate).join(", ")}. Each month is shown in full.
    </Text>
  );

  // ---------- totals (all 8, floating over the header) ----------
  const T = totals || {};
  const money = (k: string) => (totals ? inr(T[k]) : "—");
  const notCalc = Number(T.notCalculated || 0);
  const statTiles: { label: string; value: string; color?: string; warn?: boolean }[] = [
    { label: "Records", value: totals ? String(T.rows ?? 0) : "—" },
    { label: "Gross", value: money("grossEarnings") },
    { label: "Deductions", value: money("totalDeductions"), color: BAD },
    { label: "PF", value: money("pfDeduction") },
    { label: "ESI", value: money("esiDeduction") },
    { label: "Penalties", value: money("attendancePenaltyInr"), color: BAD },
    { label: "Not calculated", value: totals ? String(notCalc) : "—", warn: notCalc > 0 },
  ];
  const tile = (s: (typeof statTiles)[number], compact: boolean) => (
    <View key={s.label}
      style={{
        flexGrow: 1, flexBasis: compact ? "30%" : "22%", minWidth: compact ? 0 : 150,
        borderRadius: compact ? 13 : 18, paddingVertical: compact ? 8 : 14, paddingHorizontal: compact ? 10 : 18, borderWidth: 1,
        backgroundColor: s.warn ? "#FEF2D9" : bt.canvas, borderColor: s.warn ? "#F6E0B5" : f.hairline,
      }}>
      <Text style={{ fontSize: compact ? 10 : 11.5, fontWeight: "700", letterSpacing: 0.5, color: s.warn ? "#9A6200" : bt.muted }} numberOfLines={1}>
        {(compact && s.label === "Not calculated" ? "Not calc." : s.label).toUpperCase()}
      </Text>
      <Text style={{ fontSize: compact ? 14 : 21, fontWeight: "800", marginTop: 2, color: s.warn ? "#9A6200" : s.color || bt.dark }} numberOfLines={1}>
        {s.value}
      </Text>
    </View>
  );
  const netTile = (compact: boolean) => (
    <LinearGradient colors={[bt.primary, bt.primaryDark]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
      style={{ flexGrow: compact ? 0 : 1, flexBasis: compact ? "auto" : "22%", minWidth: compact ? 0 : 150, borderRadius: compact ? 16 : 18, paddingVertical: 14, paddingHorizontal: 18,
        flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between" }}>
      <View style={{ flexShrink: 1 }}>
        <Text style={{ fontSize: compact ? 12 : 11.5, fontWeight: "700", letterSpacing: compact ? 0 : 0.5, color: "rgba(255,255,255,0.78)" }}>
          {compact ? "Net payable" : "NET PAYABLE"}
        </Text>
        <Text style={{ fontSize: compact ? 26 : 21, fontWeight: "800", marginTop: 2, color: "#FFFFFF" }} numberOfLines={1}>{money("netSalary")}</Text>
      </View>
      {compact ? (
        <View style={{ alignItems: "flex-end" }}>
          <Text style={{ fontSize: 19, fontWeight: "800", color: "#FFFFFF" }}>{totals ? String(T.rows ?? 0) : "—"}</Text>
          <Text style={{ fontSize: 11, fontWeight: "600", color: "rgba(255,255,255,0.75)" }}>Records</Text>
        </View>
      ) : null}
    </LinearGradient>
  );
  const totalsCard = isWebDesktop ? (
    <View style={[{ marginTop: -116, marginHorizontal: 18, padding: 10, borderRadius: 24, backgroundColor: bt.card, flexDirection: "row", flexWrap: "wrap", gap: 10 }, f.float]}>
      {netTile(false)}
      {statTiles.map((s) => tile(s, false))}
    </View>
  ) : (
    <View style={[{ marginTop: -72, padding: 8, borderRadius: 22, backgroundColor: bt.card, gap: 6 }, f.float]}>
      {netTile(true)}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
        {statTiles.filter((s) => s.label !== "Records").map((s) => tile(s, true))}
      </View>
    </View>
  );

  // ---------- department + search ----------
  const deptChips = (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 12 }}>
      {["ALL", ...departments].map((d) => (
        <Chip key={d} label={d === "ALL" ? "All departments" : d} active={dept === d} onPress={() => setDept(d)} />
      ))}
    </ScrollView>
  );
  const applySearch = () => { setAppliedSearch(searchText.trim()); setSearchFocus(false); };
  const resetSearch = () => { setSearchText(""); setAppliedSearch(""); setSearchFocus(false); };
  const searchBtn = (
    <Pressable onPress={applySearch} accessibilityRole="button"
      style={[{ height: isWebDesktop ? 48 : 42, flex: isWebDesktop ? undefined : 1, paddingHorizontal: 22, borderRadius: 14, alignItems: "center", justifyContent: "center", backgroundColor: bt.hero }, f.heroGlow]}>
      <Text style={{ fontSize: 14, fontWeight: "800", color: "#FFFFFF" }}>Search</Text>
    </Pressable>
  );
  const resetBtn = (
    <Pressable onPress={resetSearch} accessibilityRole="button"
      style={[{ height: isWebDesktop ? 48 : 42, flex: isWebDesktop ? undefined : 1, paddingHorizontal: 20, borderRadius: 14, alignItems: "center", justifyContent: "center", backgroundColor: bt.card }, f.card]}>
      <Text style={{ fontSize: 14, fontWeight: "700", color: bt.primary }}>Reset</Text>
    </Pressable>
  );
  const searchBox = (
    <View style={[{ flex: isWebDesktop ? 1 : undefined, flexDirection: "row", alignItems: "center", height: isWebDesktop ? 48 : 46, paddingHorizontal: 14, gap: 9, borderRadius: 14, backgroundColor: bt.card }, f.card]}>
      <Search size={17} color={bt.low} />
      <TextInput
        value={searchText}
        onChangeText={(t) => { setSearchText(t); setSearchFocus(true); }}
        onFocus={() => setSearchFocus(true)}
        onBlur={() => setTimeout(() => setSearchFocus(false), 300)}
        onSubmitEditing={applySearch}
        returnKeyType="search"
        placeholder="Search by name or employee ID"
        placeholderTextColor={bt.low}
        style={{ flex: 1, minWidth: 0, fontSize: 14, fontWeight: "600", color: bt.dark, fontFamily: fontFamilyFor(bt.font, "600"), paddingVertical: 0 }}
      />
      {searchText.length > 0 || appliedSearch.length > 0 ? (
        <TouchableOpacity onPress={resetSearch} accessibilityLabel="Clear search" style={{ padding: 4 }}>
          <X size={16} color={bt.low} />
        </TouchableOpacity>
      ) : null}
    </View>
  );
  const suggestBox =
    suggestions.length > 0 ? (
      <View style={[{ backgroundColor: bt.card, borderRadius: 16, marginTop: 6, overflow: "hidden", zIndex: 50 }, f.card]}>
        {suggestions.map((p, i) => (
          <TouchableOpacity
            key={p.empId}
            // onPressIn fires before the search box's onBlur hides the list
            onPressIn={() => { setSearchText(p.userName); setAppliedSearch(p.empId); setSearchFocus(false); }}
            style={{ paddingHorizontal: 14, paddingVertical: 10, borderTopWidth: i > 0 ? 1 : 0, borderTopColor: f.hairline }}
          >
            <Text style={{ fontSize: 13, fontWeight: "700", color: bt.dark }} numberOfLines={1}>{p.userName}</Text>
            <Text style={{ fontSize: 11.5, fontWeight: "500", color: bt.muted }} numberOfLines={1}>{p.empId}{p.department ? ` · ${p.department}` : ""}</Text>
          </TouchableOpacity>
        ))}
      </View>
    ) : null;
  const searchArea = (
    <View style={{ marginBottom: 16, zIndex: 20 }}>
      {isWebDesktop ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>{searchBox}{searchBtn}{resetBtn}</View>
      ) : (
        <>
          {searchBox}
          <View style={{ flexDirection: "row", gap: 8, marginTop: 8 }}>{searchBtn}{resetBtn}</View>
        </>
      )}
      {suggestBox}
    </View>
  );

  const errorBox = error ? (
    <View style={{ backgroundColor: "#FDE9E8", borderRadius: 16, padding: 12, marginBottom: 14, borderWidth: 1, borderColor: "rgba(194,53,44,0.25)" }}>
      <Text style={{ fontSize: 13, fontWeight: "600", color: BAD }}>{error}</Text>
    </View>
  ) : null;

  // ---------- selection bar (Clear · Calculate selected · Complete payment) ----------
  const showSel = pickedRows.length > 0 || !!batch;
  const selBar = (floating: boolean) =>
    showSel ? (
      <View
        style={[
          { flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: bt.hero },
          floating
            ? [{ position: "absolute" as const, left: 16, right: 16, bottom: tabSpace.bottomOffset + TAB_BAR_HEIGHT + 14, borderRadius: 20, paddingVertical: 10, paddingLeft: 16, paddingRight: 10 }, f.float]
            : { paddingVertical: 12, paddingHorizontal: 16, flexWrap: "wrap" as const },
        ]}
      >
        <View style={{ flex: 1, minWidth: floating ? 74 : 160, flexDirection: floating ? "column" : "row", alignItems: floating ? "flex-start" : "center", gap: floating ? 2 : 12 }}>
          <Text style={{ fontSize: 14, fontWeight: "800", color: "#FFFFFF" }} numberOfLines={1}>
            {batch ? `Calculating ${batch.done} / ${batch.total}…` : `${pickedRows.length} selected`}
          </Text>
          {!batch ? (
            <TouchableOpacity onPress={() => setPicked({})} accessibilityRole="button"
              style={floating ? null : { height: 32, paddingHorizontal: 12, borderRadius: 9, justifyContent: "center", backgroundColor: "rgba(255,255,255,0.12)" }}>
              <Text style={{ fontSize: 12.5, fontWeight: "700", color: floating ? "rgba(255,255,255,0.8)" : "#FFFFFF", textDecorationLine: floating ? "underline" : "none" }}>Clear</Text>
            </TouchableOpacity>
          ) : null}
        </View>
        <TouchableOpacity onPress={runSelected} disabled={!!batch || calculating} accessibilityRole="button"
          style={{ height: 40, paddingHorizontal: floating ? 10 : 14, borderRadius: 11, borderWidth: 1, borderColor: "rgba(255,255,255,0.32)", flexDirection: "row", alignItems: "center", gap: 6, opacity: batch || calculating ? 0.6 : 1 }}>
          {batch ? <ActivityIndicator size="small" color="#FFFFFF" /> : floating ? null : <Calculator size={14} color="#FFFFFF" />}
          <Text style={{ fontSize: floating ? 12.5 : 13, fontWeight: "700", color: "#FFFFFF" }}>
            {batch ? "Working…" : floating ? `Calculate (${pickedRows.length})` : `Calculate selected (${pickedRows.length})`}
          </Text>
        </TouchableOpacity>
        {!batch ? (
          <TouchableOpacity onPress={runMarkPaid} disabled={paying || calculating} accessibilityRole="button"
            style={{ height: 40, paddingHorizontal: floating ? 10 : 14, borderRadius: 11, backgroundColor: "#1F7A4D", flexDirection: "row", alignItems: "center", gap: 6, opacity: paying || calculating ? 0.6 : 1 }}>
            {paying ? <ActivityIndicator size="small" color="#FFFFFF" /> : floating ? null : <Wallet size={14} color="#FFFFFF" />}
            <Text style={{ fontSize: floating ? 12.5 : 13, fontWeight: "800", color: "#FFFFFF" }}>{paying ? "Saving…" : "Complete payment"}</Text>
          </TouchableOpacity>
        ) : null}
      </View>
    ) : null;

  // ---------- table ----------
  const HEAD_BG = bt.canvas;
  const cellText = (c: Col, r: Row) => {
    const v = c.render ? c.render(r) : "";
    const red = (c.key === "ded" || c.key === "lopcut" || c.key === "pen") && v !== "—" && v !== "₹0";
    const lopRed = c.key === "lop" && Number(r.lopDaysTotal) > 0;
    return (
      <Text
        key={c.key}
        style={{
          width: c.w, paddingHorizontal: 10, textAlign: c.align || "left", fontSize: isWebDesktop ? 13.5 : 12.5,
          fontWeight: c.key === "net" ? "800" : c.key === "gross" || c.key === "month" ? "700" : "500",
          color: c.key === "net" ? bt.hero : red || lopRed ? BAD : v === "—" ? bt.low : bt.dark,
        }}
        numberOfLines={1}
      >
        {v}
      </Text>
    );
  };
  const tableCard = (
    <View style={[card, { overflow: "hidden", flex: isWebDesktop ? 1 : undefined, minWidth: 0 }]}>
      {isWebDesktop ? selBar(false) : null}
      {!isWebDesktop ? (
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingTop: 14, paddingBottom: 10 }}>
          <Text style={{ fontSize: 14.5, fontWeight: "800", color: bt.dark }}>{rows.length} {rows.length === 1 ? "record" : "records"}</Text>
          <Text style={{ fontSize: 12, fontWeight: "600", color: bt.muted }}>Swipe for more →</Text>
        </View>
      ) : null}
      <ScrollView horizontal showsHorizontalScrollIndicator>
        <View style={{ width: tableWidth }}>
          {/* head */}
          <View style={{ flexDirection: "row", alignItems: "center", backgroundColor: HEAD_BG, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: f.hairline }}>
            <TouchableOpacity onPress={toggleAll} disabled={pickable.length === 0 || !!batch}
              accessibilityLabel={allPicked ? "Clear all ticks" : "Select all shown"} style={{ width: SEL_W, alignItems: "center", justifyContent: "center" }}>
              <TickBox on={allPicked} disabled={pickable.length === 0} />
            </TouchableOpacity>
            <View style={{ width: ACT_W }} />
            <Text style={[headStyle, { width: nameW, paddingHorizontal: 12 }]}>Employee</Text>
            {cells.map((c) => (
              <Text key={c.key} style={[headStyle, { width: c.w, paddingHorizontal: 10, textAlign: c.align || "left" }]} numberOfLines={1}>{c.label}</Text>
            ))}
          </View>

          {rows.length === 0 && !loading ? (
            <Text style={{ fontSize: 13, fontWeight: "600", color: bt.muted, textAlign: "center", paddingVertical: 32, width: isWebDesktop ? undefined : 340 }}>
              No employees found for these filters.
            </Text>
          ) : null}
          {rows.length === 0 && loading ? (
            <View style={{ paddingVertical: 32, width: isWebDesktop ? undefined : 340, alignItems: "center" }}><ActivityIndicator color={bt.primary} /></View>
          ) : null}

          {shownRows.map((r) => {
            const k = rowKey(r);
            const sel = !!picked[k];
            const open = panelKey === k && isWebDesktop;
            const av = avatarOf(r.empId);
            return (
              <Pressable
                key={k}
                onPress={() => openRow(r)}
                style={(s: any) => ({
                  flexDirection: "row", alignItems: "center", paddingVertical: isWebDesktop ? 11 : 10, borderBottomWidth: 1, borderBottomColor: f.hairline,
                  backgroundColor: open ? alpha(bt.primary, 0.1) : sel ? alpha(bt.primary, 0.05) : s.hovered || s.pressed ? bt.canvas : bt.card,
                })}
              >
                <TouchableOpacity onPress={() => togglePick(r)} disabled={isPaid(r) || !!batch} accessibilityLabel={`Select ${r.userName} ${r.salaryMonth}`}
                  style={{ width: SEL_W, alignSelf: "stretch", alignItems: "center", justifyContent: "center" }}>
                  <TickBox on={sel} disabled={isPaid(r)} />
                </TouchableOpacity>
                <View style={{ width: ACT_W, alignItems: "center", justifyContent: "center" }}>
                  <TouchableOpacity onPress={() => recalcRow(r)} disabled={isPaid(r) || !!rowBusy[k] || !!batch} accessibilityLabel={`Recalculate ${r.userName} ${r.salaryMonth}`}
                    style={{ width: 32, height: 32, borderRadius: 10, alignItems: "center", justifyContent: "center", backgroundColor: bt.cardTint, opacity: isPaid(r) ? 0.3 : 1 }}>
                    {rowBusy[k] ? <ActivityIndicator size="small" color={bt.primary} /> : <RotateCw size={14} color={bt.primary} />}
                  </TouchableOpacity>
                </View>
                <View style={{ width: nameW, paddingHorizontal: 12, flexDirection: "row", alignItems: "center", gap: 10 }}>
                  {isWebDesktop ? (
                    <View style={{ width: 36, height: 36, borderRadius: 11, alignItems: "center", justifyContent: "center", backgroundColor: av.bg }}>
                      <Text style={{ fontSize: 13, fontWeight: "800", color: av.fg }}>{initials(r.userName)}</Text>
                    </View>
                  ) : null}
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={{ fontSize: 13, fontWeight: "800", letterSpacing: 0.2, color: bt.dark }} numberOfLines={1}>{String(r.userName || r.empId).toUpperCase()}</Text>
                    <Text style={{ fontSize: 11.5, fontWeight: "600", color: bt.muted, marginTop: 1 }} numberOfLines={1}>{r.empId}{r.department ? ` · ${r.department}` : ""}</Text>
                  </View>
                </View>
                {cells.map((c) =>
                  c.key === "status" ? (
                    <View key="status" style={{ width: c.w, paddingHorizontal: 10 }}><Pill status={r.status} /></View>
                  ) : (
                    cellText(c, r)
                  )
                )}
              </Pressable>
            );
          })}

          {/* totals of the whole filter */}
          {totals && rows.length > 0 ? (
            <View style={{ flexDirection: "row", alignItems: "center", backgroundColor: HEAD_BG, paddingVertical: 12 }}>
              <View style={{ width: SEL_W + ACT_W }} />
              <Text style={{ width: nameW, paddingHorizontal: 12, fontSize: 13, fontWeight: "800", color: bt.dark }} numberOfLines={1}>
                Total · {T.rows ?? rows.length} records
              </Text>
              {cells.map((c) => (
                <Text key={c.key} numberOfLines={1}
                  style={{ width: c.w, paddingHorizontal: 10, textAlign: c.align || "left", fontSize: 13, fontWeight: "800",
                    color: c.key === "net" ? bt.hero : c.key === "ded" || c.key === "pen" ? BAD : bt.dark }}>
                  {TOTAL_OF[c.key] ? inr(T[TOTAL_OF[c.key]]) : ""}
                </Text>
              ))}
            </View>
          ) : null}
        </View>
      </ScrollView>

      {isWebDesktop && laterCols.length > 0 && rows.length > 0 ? (
        <View style={{ paddingHorizontal: 16, paddingVertical: 9, backgroundColor: HEAD_BG, borderTopWidth: 1, borderTopColor: f.hairline }}>
          <Text style={{ fontSize: 12, fontWeight: "600", color: bt.muted }} numberOfLines={1}>Scroll → for all columns, ending with {laterCols.join(" · ")}</Text>
        </View>
      ) : null}

      {/* pager */}
      {rows.length > 0 ? (
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 10, paddingHorizontal: 16, paddingVertical: 12, borderTopWidth: 1, borderTopColor: f.hairline }}>
          <Text style={{ fontSize: 12.5, fontWeight: "600", color: bt.muted }}>
            {pageNo * PAGE_SIZE + 1}–{Math.min(rows.length, (pageNo + 1) * PAGE_SIZE)} of {rows.length}
          </Text>
          {pages > 1 ? (
            <View style={{ flexDirection: "row", gap: 6 }}>
              {pagerBtn("‹", pageNo === 0, () => setPage(pageNo - 1), false, "Previous page")}
              {isWebDesktop
                ? pageList(pageNo, pages).map((p) => pagerBtn(String(p + 1), false, () => setPage(p), p === pageNo, `Page ${p + 1}`))
                : null}
              {pagerBtn("›", pageNo >= pages - 1, () => setPage(pageNo + 1), !isWebDesktop, "Next page")}
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );

  // ---------- website side panel: the open row's salary at a glance ----------
  const line = (label: string, value: string, tone?: string, last?: boolean) => (
    <View key={label} style={{ flexDirection: "row", justifyContent: "space-between", paddingVertical: 8, borderBottomWidth: last ? 0 : 1, borderBottomColor: f.hairline }}>
      <Text style={{ fontSize: 13.5, fontWeight: "500", color: bt.dark }}>{label}</Text>
      <Text style={{ fontSize: 13.5, fontWeight: "700", color: tone || bt.dark }}>{value}</Text>
    </View>
  );
  const smallBtn = (label: string, onPress: () => void, Icon: any, disabled?: boolean) => (
    <Pressable key={label} onPress={onPress} disabled={disabled} accessibilityRole="button"
      style={(s: any) => [{ flex: 1, height: 42, borderRadius: 12, borderWidth: 1, borderColor: bt.border, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6,
        backgroundColor: s.hovered ? bt.canvas : bt.card, opacity: disabled ? 0.5 : 1 }]}>
      <Icon size={14} color={bt.primary} />
      <Text style={{ fontSize: 13, fontWeight: "700", color: bt.primary }}>{label}</Text>
    </Pressable>
  );
  const panel = panelRow ? (() => {
    const r = panelRow;
    const k = { empId: r.empId, month: r.salaryMonth };
    const av = avatarOf(r.empId);
    const otherDed = Number(r.advance || 0) + Number(r.otherDeductions || 0);
    return (
      <View style={[card, { width: 320, padding: 18, gap: 14 }]}>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
          <Text style={{ fontSize: 11.5, fontWeight: "800", letterSpacing: 0.8, color: bt.muted }}>SALARY DETAILS</Text>
          <Pressable onPress={() => setPanelKey(null)} accessibilityLabel="Close details" style={{ padding: 4 }}><X size={18} color={bt.muted} /></Pressable>
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <View style={{ width: 50, height: 50, borderRadius: 15, alignItems: "center", justifyContent: "center", backgroundColor: av.bg }}>
            <Text style={{ fontSize: 17, fontWeight: "800", color: av.fg }}>{initials(r.userName)}</Text>
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={{ fontSize: 16.5, fontWeight: "800", color: bt.dark }} numberOfLines={1}>{r.userName}</Text>
            <Text style={{ fontSize: 12.5, fontWeight: "500", color: bt.muted }} numberOfLines={1}>{r.empId} · {shortDate(r.periodStart)} → {shortDate(r.periodEnd)}</Text>
          </View>
          <Pill status={r.status} />
        </View>

        {r.calculated ? (
          <>
            <LinearGradient colors={[bt.primaryDark, bt.primary]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[{ borderRadius: 18, paddingVertical: 16, paddingHorizontal: 18 }, f.heroGlow]}>
              <Text style={{ fontSize: 12.5, fontWeight: "600", color: "rgba(255,255,255,0.78)" }}>Net pay · {r.salaryMonth}</Text>
              <Text style={{ fontSize: 28, fontWeight: "800", color: "#FFFFFF", marginTop: 2 }}>{inr(r.netSalary)}</Text>
              <View style={{ flexDirection: "row", justifyContent: "space-between", marginTop: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: "rgba(255,255,255,0.2)" }}>
                <Text style={{ fontSize: 12.5, fontWeight: "600", color: "rgba(255,255,255,0.8)" }}>Gross {inr(r.grossEarnings)}</Text>
                <Text style={{ fontSize: 12.5, fontWeight: "600", color: "rgba(255,255,255,0.8)" }}>Ded. {inr(r.totalDeductions)}</Text>
              </View>
            </LinearGradient>
            <View style={{ flexDirection: "row", gap: 8 }}>
              {[["DAYS", num(r.monthDays)], ["PRESENT", num(r.presentDaysTotal)], ["LOP", num(r.lopDaysTotal)]].map(([l, v]) => (
                <View key={l} style={{ flex: 1, borderRadius: 14, padding: 10, backgroundColor: bt.canvas, borderWidth: 1, borderColor: f.hairline }}>
                  <Text style={{ fontSize: 10.5, fontWeight: "700", letterSpacing: 0.5, color: bt.muted }} numberOfLines={1}>{l}</Text>
                  <Text style={{ fontSize: 18, fontWeight: "800", marginTop: 2, color: l === "LOP" && Number(v) > 0 ? BAD : bt.dark }}>{v}</Text>
                </View>
              ))}
            </View>
            <View>
              <Text style={panelHead}>EARNINGS</Text>
              {line("Basic", inr(r.basicEarned))}
              {line("HRA", inr(r.hraEarned))}
              {line("D.A.", inr(r.daEarned))}
              {Number(r.overtimePay) > 0 ? line(`OT (${num(r.overtimeHours)} h)`, `+${inr(r.overtimePay)}`, GOOD.fg) : null}
              {Number(r.dailyAllowance) > 0 ? line("Daily allowance", `+${inr(r.dailyAllowance)}`, GOOD.fg) : null}
              {line("Payable salary (MPS)", inr(r.monthlyPayableSalary), undefined, true)}
            </View>
            <View>
              <Text style={panelHead}>DEDUCTIONS</Text>
              {line("PF", inr(r.pfDeduction), BAD)}
              {line("ESI", inr(r.esiDeduction), BAD)}
              {line("PT", inr(r.ptDeduction ?? 0), BAD)}
              {line(`LOP cut (${num(r.lopDaysTotal)} d)`, inr(r.lopCut), BAD)}
              {line("Penalty", inr(r.attendancePenaltyInr), BAD)}
              {line("Advance + other", inr(otherDed), BAD, true)}
            </View>
          </>
        ) : (
          <View style={{ borderRadius: 14, padding: 14, backgroundColor: "#FEF2D9" }}>
            <Text style={{ fontSize: 13, fontWeight: "600", color: "#7A4A06" }}>
              This month is not calculated yet. Press Recalculate to work it out from the attendance.
            </Text>
          </View>
        )}

        <View style={{ flexDirection: "row", gap: 8 }}>
          {smallBtn("Check", () => downloadSlip(true, k), FileSearch, pdfBusy)}
          {smallBtn("History", () => { setDetailKey(k); openHistory(k); }, History)}
          {smallBtn("Edit", () => { setDetailKey(k); openAdjust(k); }, Pencil)}
        </View>
        <View style={{ flexDirection: "row", gap: 8 }}>
          <Pressable onPress={() => downloadSlip(false, k)} disabled={pdfBusy} accessibilityRole="button"
            style={{ flex: 1, height: 48, borderRadius: 14, borderWidth: 1, borderColor: bt.border, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, opacity: pdfBusy ? 0.6 : 1 }}>
            {pdfBusy ? <ActivityIndicator size="small" color={bt.hero} /> : <Download size={15} color={bt.hero} />}
            <Text style={{ fontSize: 14, fontWeight: "800", color: bt.hero }}>Payslip PDF</Text>
          </Pressable>
          <Pressable onPress={() => recalcRow(r)} disabled={isPaid(r) || !!rowBusy[rowKey(r)] || !!batch} accessibilityRole="button"
            style={[{ flex: 1, height: 48, borderRadius: 14, backgroundColor: bt.hero, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7,
              opacity: isPaid(r) || rowBusy[rowKey(r)] || batch ? 0.5 : 1 }, f.heroGlow]}>
            {rowBusy[rowKey(r)] ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Calculator size={15} color="#FFFFFF" />}
            <Text style={{ fontSize: 14, fontWeight: "800", color: "#FFFFFF" }}>Recalculate</Text>
          </Pressable>
        </View>
        <Pressable onPress={() => openFull(r)} accessibilityRole="link" style={{ alignSelf: "center", paddingVertical: 2 }}>
          <Text style={{ fontSize: 13, fontWeight: "700", color: bt.primary, textDecorationLine: "underline" }}>Open full payslip & day-wise view</Text>
        </Pressable>
      </View>
    );
  })() : null;

  const helpNote = (
    <Text style={{ fontSize: 12, fontWeight: "500", color: bt.low, marginTop: 10 }}>
      {isWebDesktop ? "Click a row for its salary details." : "Tap a row for the full salary breakdown."} ↻ recalculates that one person; tick rows (or the top box for all
      shown) and use "Calculate selected" for a few people. PAID months cannot be recalculated.
    </Text>
  );

  // ---------- "My payslip" ----------
  const myStepper = (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 6, alignSelf: isWebDesktop ? "flex-start" : "stretch" }}>
      <Pressable onPress={() => setMyMonth(shiftMonth(myMonth, -1))} accessibilityLabel="Previous month" style={(s: any) => [...glassBtn(s), { width: 44, height: 50, paddingHorizontal: 0 }]}>
        <ChevronLeft size={18} color="#FFFFFF" />
      </Pressable>
      <View style={[{ height: 50, borderRadius: 14, paddingHorizontal: 18, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, flexGrow: isWebDesktop ? 0 : 1, minWidth: 190 }, glass]}>
        <CalendarDays size={18} color={bt.accentLight} />
        <Text style={{ fontSize: 15, fontWeight: "800", color: "#FFFFFF" }}>{monthLabel(myMonth)}</Text>
      </View>
      <Pressable onPress={() => myMonth < monthKey(new Date()) && setMyMonth(shiftMonth(myMonth, 1))} disabled={myMonth >= monthKey(new Date())} accessibilityLabel="Next month"
        style={(s: any) => [...glassBtn(s), { width: 44, height: 50, paddingHorizontal: 0, opacity: myMonth >= monthKey(new Date()) ? 0.4 : 1 }]}>
        <ChevronRight size={18} color="#FFFFFF" />
      </Pressable>
    </View>
  );
  const myStatement = (
    <View style={[card, { flexDirection: "row", alignItems: "center", paddingHorizontal: 18, paddingVertical: 14, marginBottom: 14, gap: 12 }]}>
      <View style={{ width: 44, height: 44, borderRadius: 14, alignItems: "center", justifyContent: "center", backgroundColor: bt.cardTint }}>
        <FileText size={20} color={bt.primary} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ fontSize: 15, fontWeight: "800", color: bt.dark }}>Salary statement</Text>
        <Text style={{ fontSize: 12.5, fontWeight: "500", color: bt.muted, marginTop: 1 }}>{monthLabel(myMonth)}</Text>
      </View>
      <Pressable onPress={downloadMine} disabled={pdfBusy} accessibilityRole="button"
        style={[{ height: 44, paddingHorizontal: 18, borderRadius: 14, backgroundColor: bt.hero, flexDirection: "row", alignItems: "center", gap: 7, opacity: pdfBusy ? 0.6 : 1 }, f.heroGlow]}>
        {pdfBusy ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Download size={15} color="#FFFFFF" />}
        <Text style={{ fontSize: 14, fontWeight: "800", color: "#FFFFFF" }}>PDF</Text>
      </Pressable>
    </View>
  );

  // ---------- details pop-up: sheets (Edit day / History / Edit salary) ----------
  const detailRow = detailKey ? rows.find((r) => r.empId === detailKey.empId && r.salaryMonth === detailKey.month) || null : null;
  const sheetBackdrop = { position: "absolute" as const, top: 0, left: 0, right: 0, bottom: 0, backgroundColor: alpha(bt.heroDeep, 0.55) };
  const sheetScroll = { padding: 16, paddingTop: isWebDesktop ? 48 : insets.top + 40, paddingBottom: 40 + insets.bottom, alignItems: "center" as const };
  const sheetCard = [{ width: "100%" as const, backgroundColor: bt.card, borderRadius: RADIUS.card, padding: isWebDesktop ? 24 : 18 }, f.float];
  const fieldLabel = { fontSize: 12, fontWeight: "700" as const, color: bt.muted, marginBottom: 6 };
  const fieldHint = { fontSize: 11.5, fontWeight: "500" as const, color: bt.low, marginTop: 4 };
  const inputStyle = {
    height: 48, borderRadius: 14, borderWidth: 1, borderColor: bt.border, backgroundColor: bt.canvas, paddingHorizontal: 14,
    fontSize: 14.5, color: bt.dark, fontFamily: fontFamilyFor(bt.font, "600"),
  };
  const reasonStyle = { height: undefined, minHeight: 76, paddingTop: 12, paddingBottom: 12, textAlignVertical: "top" as const };
  const sheetGroup = { fontSize: 11.5, fontWeight: "800" as const, letterSpacing: 0.8, color: bt.muted, marginBottom: 8 };
  const emptyNote = { fontSize: 13, fontWeight: "500" as const, color: bt.low, marginBottom: 4 };
  const logItem = { borderRadius: 14, padding: 12, marginBottom: 8, backgroundColor: bt.canvas, borderWidth: 1, borderColor: f.hairline };
  const logTitle = { fontSize: 13, fontWeight: "800" as const, color: bt.dark };
  const sheetHead = (title: string, onClose: () => void, sub?: string) => (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 14 }}>
      <View style={{ width: 44, height: 44, borderRadius: 14, alignItems: "center", justifyContent: "center", backgroundColor: bt.cardTint }}>
        <Pencil size={19} color={bt.primary} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ fontSize: 17, fontWeight: "800", color: bt.dark }} numberOfLines={1}>{title}</Text>
        {sub ? <Text style={{ fontSize: 12.5, fontWeight: "500", color: bt.muted }} numberOfLines={1}>{sub}</Text> : null}
      </View>
      <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" style={{ width: 38, height: 38, borderRadius: 12, alignItems: "center", justifyContent: "center", backgroundColor: bt.canvas }}>
        <X size={18} color={bt.muted} />
      </Pressable>
    </View>
  );
  const sheetActions = (onCancel: () => void, onSave: () => void, saving: boolean) => (
    <View style={{ flexDirection: "row", gap: 10, marginTop: 20 }}>
      <Pressable onPress={onCancel} accessibilityRole="button" style={{ flex: 1, height: 50, borderRadius: 15, backgroundColor: bt.cardTint, alignItems: "center", justifyContent: "center" }}>
        <Text style={{ fontSize: 14.5, fontWeight: "800", color: bt.primary }}>Cancel</Text>
      </Pressable>
      <Pressable onPress={onSave} disabled={saving} accessibilityRole="button"
        style={[{ flex: 1, height: 50, borderRadius: 15, backgroundColor: bt.hero, alignItems: "center", justifyContent: "center", opacity: saving ? 0.6 : 1 }, f.heroGlow]}>
        {saving ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Text style={{ fontSize: 14.5, fontWeight: "800", color: "#FFFFFF" }}>Save & recalculate</Text>}
      </Pressable>
    </View>
  );

  const isMine = view === "ME" || !isAdmin;
  const myTitle = isAdmin ? "Salary" : "My Payslip";

  // ---------- website page ----------
  const webPage = isMine ? (
    <ScreenContainer>
      <View style={{ marginBottom: 18 }}>
        {hero(26, <>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 16 }}>
            {backBtn}
            {heroTitle(myTitle, "Your own salary details")}
          </View>
          <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 14, marginTop: 20 }}>
            {viewTabs(false)}
            {myStepper}
          </View>
        </>)}
      </View>
      {myStatement}
      <PayslipView empId={myEmpId} month={myMonth} mode="my" />
    </ScreenContainer>
  ) : (
    <ScreenContainer>
      {hero(142, <>
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 16 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 16, flex: 1, minWidth: 300 }}>
            {backBtn}
            {heroTitle("Salary View", "All employees · by salary month")}
          </View>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
            {allowanceBtn(false)}
            {refreshBtn}
            {excelBtn}
            {calcAllBtn(false)}
          </View>
        </View>
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "flex-end", gap: 14, marginTop: 20 }}>
          {viewTabs(false)}
          <MonthFilter glass noMargin from={fromDate} to={toDate} onChange={(a, b) => { setFromDate(a); setToDate(b); }} />
          <View style={{ flexDirection: "row", gap: 10, width: 340 }}>{dateFrom}{dateTo}</View>
        </View>
        {monthsNote}
      </>)}
      {totalsCard}
      <View style={{ height: 22 }} />
      {deptChips}
      {searchArea}
      {errorBox}
      <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 20 }}>
        {tableCard}
        {panel}
      </View>
      {helpNote}
    </ScreenContainer>
  );

  // ---------- phone page ----------
  const phonePage = (
    <SafeAreaView style={{ flex: 1, backgroundColor: bt.primaryDark }} edges={["top"]}>
      <ScrollView
        style={{ flex: 1 }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ flexGrow: 1, backgroundColor: bt.canvas, paddingBottom: tabSpace.contentPadding + (!isMine && showSel ? 80 : 0) }}
      >
        {isMine ? (
          <>
            {hero(24, <>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                {backBtn}
                {heroTitle(myTitle, "Your own salary details")}
              </View>
              <View style={{ marginTop: 16, gap: 10 }}>
                {viewTabs(true)}
                {myStepper}
              </View>
            </>)}
            <View style={{ paddingHorizontal: 16, paddingTop: 16 }}>
              {myStatement}
              <PayslipView empId={myEmpId} month={myMonth} mode="my" />
            </View>
          </>
        ) : (
          <>
            {hero(92, <>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                {backBtn}
                {heroTitle("Salary View", "By salary month")}
                {refreshBtn}
                {excelBtn}
              </View>
              <View style={{ marginTop: 16, gap: 10 }}>
                {viewTabs(true)}
                <MonthFilter glass stretch noMargin from={fromDate} to={toDate} onChange={(a, b) => { setFromDate(a); setToDate(b); }} />
                <View style={{ flexDirection: "row", gap: 8 }}>{dateFrom}{dateTo}</View>
              </View>
              {monthsNote}
            </>)}
            <View style={{ paddingHorizontal: 16 }}>
              {totalsCard}
              <View style={{ flexDirection: "row", gap: 10, marginTop: 14, marginBottom: 14 }}>
                {calcAllBtn(true)}
                {allowanceBtn(true)}
              </View>
              {deptChips}
              {searchArea}
              {errorBox}
              {tableCard}
              {helpNote}
            </View>
          </>
        )}
      </ScrollView>
      {!isMine ? selBar(true) : null}
    </SafeAreaView>
  );

  return (
    // nativeID: the website's shared stylesheet leaves this page in the company font (see webDesktopStyles.web.ts)
    <View nativeID="paycore-themed" style={{ flex: 1, backgroundColor: bt.canvas }}>
      {isWebDesktop ? webPage : phonePage}

      {/* Single person detail */}
      <Modal visible={!!detailKey} animationType="slide" onRequestClose={() => setDetailKey(null)}>
        <View nativeID="paycore-themed" style={{ flex: 1, backgroundColor: bt.canvas }}>
          {/* header: theme gradient with the actions and the Payslip / Day-wise switch */}
          <LinearGradient
            colors={f.heroGradient}
            locations={[0, 0.55, 1]}
            start={{ x: 0.15, y: 0 }}
            end={{ x: 0.85, y: 1 }}
            style={{ paddingTop: (isWebDesktop ? 22 : insets.top + 12), paddingBottom: 18, paddingHorizontal: isWebDesktop ? 32 : 16, borderBottomLeftRadius: 28, borderBottomRightRadius: 28, overflow: "hidden" }}
          >
            <LinearGradient pointerEvents="none" colors={[alpha(bt.accent, 0.24), alpha(bt.accent, 0)]} start={{ x: 1, y: 0 }} end={{ x: 0.5, y: 0.8 }}
              style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }} />
            <View style={{ width: "100%", maxWidth: DETAIL_MAX_W, alignSelf: "center" }}>
              <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 12 }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 12, flex: 1, minWidth: 240 }}>
                  <Pressable onPress={() => setDetailKey(null)} accessibilityRole="button" accessibilityLabel="Close" style={(s: any) => [...glassBtn(s), { width: 44, height: 44, paddingHorizontal: 0 }]}>
                    <X size={19} color="#FFFFFF" />
                  </Pressable>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={{ fontSize: isWebDesktop ? 24 : 20, lineHeight: isWebDesktop ? 30 : 26, fontWeight: "800", letterSpacing: -0.4, color: "#FFFFFF" }} numberOfLines={1}>Salary details</Text>
                    <Text style={{ fontSize: 13, fontWeight: "500", color: "rgba(255,255,255,0.74)", marginTop: 1 }} numberOfLines={1}>
                      {detailRow ? `${detailRow.userName} · ` : ""}{detailKey?.empId} · {detailKey ? monthLabel(detailKey.month) : ""}
                    </Text>
                  </View>
                </View>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, width: isWebDesktop ? undefined : "100%" }}>
                  <Pressable onPress={() => downloadSlip(false)} disabled={pdfBusy} accessibilityRole="button"
                    style={(s: any) => [...glassBtn(s), { height: 42, paddingHorizontal: 13, gap: 6, opacity: pdfBusy ? 0.6 : 1 }]}>
                    {pdfBusy ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Download size={15} color="#FFFFFF" />}
                    <Text style={{ fontSize: 13, fontWeight: "700", color: "#FFFFFF" }}>PDF</Text>
                  </Pressable>
                  <Pressable onPress={() => downloadSlip(true)} disabled={pdfBusy} accessibilityRole="button"
                    style={(s: any) => [...glassBtn(s), { height: 42, paddingHorizontal: 13, gap: 6, opacity: pdfBusy ? 0.6 : 1 }]}>
                    <FileSearch size={15} color="#FFFFFF" />
                    <Text style={{ fontSize: 13, fontWeight: "700", color: "#FFFFFF" }}>Check</Text>
                  </Pressable>
                  <Pressable onPress={() => openHistory()} accessibilityRole="button" style={(s: any) => [...glassBtn(s), { height: 42, paddingHorizontal: 13, gap: 6 }]}>
                    <History size={15} color="#FFFFFF" />
                    <Text style={{ fontSize: 13, fontWeight: "700", color: "#FFFFFF" }}>History</Text>
                  </Pressable>
                  <Pressable onPress={() => openAdjust()} accessibilityRole="button" style={(s: any) => [...glassBtn(s), { height: 42, paddingHorizontal: 13, gap: 6 }]}>
                    <Pencil size={15} color="#FFFFFF" />
                    <Text style={{ fontSize: 13, fontWeight: "700", color: "#FFFFFF" }}>Edit</Text>
                  </Pressable>
                  <Pressable onPress={recalcOne} disabled={calculating} accessibilityRole="button"
                    style={[{ height: 42, paddingHorizontal: 16, borderRadius: 14, backgroundColor: "#FFFFFF", flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7,
                      opacity: calculating ? 0.6 : 1 }, !isWebDesktop ? { flexGrow: 1 } : null]}>
                    {calculating ? <ActivityIndicator size="small" color={bt.hero} /> : <Calculator size={15} color={bt.hero} />}
                    <Text style={{ fontSize: 13.5, fontWeight: "800", color: bt.hero }}>Recalculate</Text>
                  </Pressable>
                </View>
              </View>

              <View accessibilityRole="tablist" style={[{ flexDirection: "row", gap: 4, padding: 4, borderRadius: 15, marginTop: 16, alignSelf: isWebDesktop ? "flex-start" : "stretch" }, glass]}>
                {([["SLIP", "Payslip"], ["DAYS", "Day-wise"]] as const).map(([k, label]) => {
                  const on = detailTab === k;
                  return (
                    <Pressable key={k} onPress={() => setDetailTab(k)} accessibilityRole="tab" accessibilityState={{ selected: on }}
                      style={{ flex: isWebDesktop ? undefined : 1, minWidth: 140, height: 40, paddingHorizontal: 18, borderRadius: 11, alignItems: "center", justifyContent: "center", backgroundColor: on ? "#FFFFFF" : "transparent" }}>
                      <Text style={{ fontSize: 14, fontWeight: on ? "800" : "700", color: on ? bt.hero : "#FFFFFF" }}>{label}</Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          </LinearGradient>

          <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 40 + insets.bottom, width: "100%", maxWidth: DETAIL_MAX_W + 32, alignSelf: "center" }}>
            {detailKey && (detailTab === "SLIP" ? (
              <PayslipView empId={detailKey.empId} month={detailKey.month} mode="admin" reloadKey={reloadKey} showEmployerShare onEditDay={openDayEdit} />
            ) : (
              <View style={[card, { overflow: "hidden" }]}>
                <MonthDaysPanel key={`${detailKey.empId}-${detailKey.month}-${reloadKey}`} empId={detailKey.empId} month={detailKey.month} adminEmpId={myEmpId} isDesktop={isWebDesktop} />
              </View>
            ))}
          </ScrollView>

          {/* Admin correction of one day */}
          {dayEdit && (
            <View style={sheetBackdrop}>
              <ScrollView contentContainerStyle={sheetScroll} keyboardShouldPersistTaps="handled">
                <View style={[sheetCard, { maxWidth: 560 }]}>
                  {sheetHead(`Edit day · ${dayEdit.date}`, () => setDayEdit(null))}
                  <View style={{ borderRadius: 14, padding: 12, backgroundColor: bt.canvas, borderWidth: 1, borderColor: f.hairline, marginBottom: 14 }}>
                    <Text style={{ fontSize: 12.5, fontWeight: "600", color: bt.muted }}>
                      Recorded: <Text style={{ fontWeight: "800", color: bt.dark }}>{dayEdit.status}</Text> · in {dayEdit.firstIn ? String(dayEdit.firstIn).slice(11, 16) : "-"} · out{" "}
                      {dayEdit.lastOut ? String(dayEdit.lastOut).slice(11, 16) : "-"} · {num(dayEdit.netMinutes)} min · pay day {num(dayEdit.payableDays)}
                    </Text>
                  </View>

                  <Text style={fieldLabel}>Paid minutes for the day ({reqMin} = full day, max {reqMin})</Text>
                  <TextInput
                    value={dayMinutes}
                    onChangeText={(t) => setDayMinutes(t.replace(/[^0-9]/g, "").slice(0, 3))}
                    keyboardType="number-pad"
                    placeholder={`e.g. ${reqMin}`}
                    placeholderTextColor={bt.low}
                    style={inputStyle}
                  />
                  {dayMinutes !== "" ? (
                    <Text style={{ fontSize: 12.5, fontWeight: "700", color: bt.primary, marginTop: 6 }}>
                      {(() => { const p = dayPreview(Number(dayMinutes)); return `Becomes ${p.status} · pay day ${p.payable}`; })()}
                      <Text style={{ fontWeight: "500", color: bt.muted }}>  = {fmtHM(Number(dayMinutes))}</Text>
                    </Text>
                  ) : null}

                  <Text style={[fieldLabel, { marginTop: 14 }]}>Overtime (after {reqMin} minutes) - type hours or minutes</Text>
                  <View style={{ flexDirection: "row", gap: 10 }}>
                    <View style={{ flex: 1 }}>
                      <TextInput
                        value={dayOtHrs}
                        onChangeText={(t) => {
                          const c = t.replace(/[^0-9.]/g, "").replace(/(\..*)\./g, "$1");
                          setDayOtHrs(c);
                          setDayOtMin(c === "" || c === "." ? "" : String(Math.round(parseFloat(c) * 60)));
                        }}
                        keyboardType="decimal-pad"
                        placeholder="0"
                        placeholderTextColor={bt.low}
                        style={inputStyle}
                      />
                      <Text style={fieldHint}>hours (e.g. 1.5)</Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <TextInput
                        value={dayOtMin}
                        onChangeText={(t) => {
                          const c = t.replace(/[^0-9]/g, "");
                          setDayOtMin(c);
                          setDayOtHrs(hoursFromMin(c));
                        }}
                        keyboardType="number-pad"
                        placeholder="0"
                        placeholderTextColor={bt.low}
                        style={inputStyle}
                      />
                      <Text style={fieldHint}>minutes (e.g. 90)</Text>
                    </View>
                  </View>
                  <Text style={{ fontSize: 12.5, fontWeight: "700", color: bt.primary, marginTop: 6 }}>
                    Overtime {fmtHM(Number(dayOtMin || 0))} · day total {fmtHM(Math.min(Number(dayMinutes || 0), reqMin) + Number(dayOtMin || 0))}
                  </Text>

                  <Text style={[fieldLabel, { marginTop: 14 }]}>Penalty ₹ for the day (leave as it is to keep)</Text>
                  <TextInput
                    value={dayPenalty}
                    onChangeText={(t) => setDayPenalty(t.replace(/[^0-9]/g, ""))}
                    keyboardType="number-pad"
                    placeholder="0"
                    placeholderTextColor={bt.low}
                    style={inputStyle}
                  />

                  <Text style={[fieldLabel, { marginTop: 14 }]}>Reason (required)</Text>
                  <TextInput
                    value={dayReason}
                    onChangeText={setDayReason}
                    placeholder="e.g. App was down, worked the full day"
                    placeholderTextColor={bt.low}
                    multiline
                    style={[inputStyle, reasonStyle]}
                  />

                  {sheetActions(() => setDayEdit(null), saveDayEdit, daySaving)}
                </View>
              </ScrollView>
            </View>
          )}

          {/* Edit history: salary edits + day-wise attendance edits */}
          {histOpen && (
            <View style={sheetBackdrop}>
              <ScrollView contentContainerStyle={sheetScroll}>
                <View style={[sheetCard, { maxWidth: 620 }]}>
                  {sheetHead(`Edit history · ${detailKey ? monthLabel(detailKey.month) : ""}`, () => setHistOpen(false))}
                  {histLoading ? (
                    <ActivityIndicator size="small" color={bt.primary} style={{ marginVertical: 20 }} />
                  ) : (
                    <>
                      <Text style={sheetGroup}>SALARY EDITS ({adjLog.length})</Text>
                      {adjLog.length === 0 ? (
                        <Text style={emptyNote}>No salary edits this month.</Text>
                      ) : (
                        adjLog.map((g, i) => (
                          <View key={`a${i}`} style={logItem}>
                            <Text style={logTitle}>{FIELD_NAMES[g.field_name] || g.field_name}: {g.old_value} → {g.new_value}</Text>
                            {renderMeta(g)}
                          </View>
                        ))
                      )}

                      <Text style={[sheetGroup, { marginTop: 16 }]}>DAY-WISE ATTENDANCE EDITS ({dayLog.length})</Text>
                      {dayLog.length === 0 ? (
                        <Text style={emptyNote}>No day edits this month.</Text>
                      ) : (
                        dayLog.map((g, i) => (
                          <View key={`d${i}`} style={logItem}>
                            <Text style={logTitle}>Attendance day: {g.date}</Text>
                            <Text style={[logTitle, { fontWeight: "600" }]}>{dayChange(g)}</Text>
                            {renderMeta(g)}
                          </View>
                        ))
                      )}
                    </>
                  )}
                  <Pressable onPress={() => setHistOpen(false)} accessibilityRole="button"
                    style={{ height: 48, borderRadius: 14, backgroundColor: bt.cardTint, alignItems: "center", justifyContent: "center", marginTop: 18 }}>
                    <Text style={{ fontSize: 14.5, fontWeight: "800", color: bt.primary }}>Close</Text>
                  </Pressable>
                </View>
              </ScrollView>
            </View>
          )}

          {/* Admin correction form (Edit salary of the month) */}
          {adjOpen && (
            <View style={sheetBackdrop}>
              <ScrollView contentContainerStyle={sheetScroll} keyboardShouldPersistTaps="handled">
                <View style={[sheetCard, { maxWidth: 760 }]}>
                  {sheetHead(`Edit salary · ${detailRow ? detailRow.userName : detailKey?.empId}`, () => setAdjOpen(false), detailKey ? `${detailKey.empId} · ${monthLabel(detailKey.month)}` : undefined)}
                  <View style={{ borderRadius: 14, padding: 12, backgroundColor: bt.cardTint, marginBottom: 16 }}>
                    <Text style={{ fontSize: 12.5, fontWeight: "600", color: bt.hero }}>
                      Use + or - to correct what the system recorded. Your edits stay after Recalculate. A finalized month goes back to Draft.
                    </Text>
                  </View>
                  <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: 14 }}>
                    {ADJ_INPUTS.map((fi) => (
                      <View key={fi.key} style={{ width: isWebDesktop ? "48%" : "100%", flexGrow: 1, marginBottom: 12 }}>
                        <Text style={fieldLabel}>{fi.label}</Text>
                        <TextInput
                          value={adjForm[fi.key] ?? ""}
                          onChangeText={(t) => setAdjForm((p) => ({ ...p, [fi.key]: t.replace(/[^0-9.\-]/g, "") }))}
                          keyboardType="numbers-and-punctuation"
                          placeholder="0"
                          placeholderTextColor={bt.low}
                          style={inputStyle}
                        />
                      </View>
                    ))}
                  </View>
                  <Text style={[fieldLabel, { marginTop: 2 }]}>Reason (required)</Text>
                  <TextInput
                    value={adjReason}
                    onChangeText={setAdjReason}
                    placeholder="e.g. Permission request missed, emergency leave approved by HR"
                    placeholderTextColor={bt.low}
                    multiline
                    style={[inputStyle, reasonStyle]}
                  />
                  {adjLog.length > 0 && (
                    <View style={{ marginTop: 16 }}>
                      <Text style={sheetGroup}>PREVIOUS EDITS</Text>
                      {adjLog.slice(0, 5).map((g, i) => (
                        <View key={i} style={logItem}>
                          <Text style={logTitle}>{FIELD_NAMES[g.field_name] || g.field_name}: {g.old_value} → {g.new_value}</Text>
                          {renderMeta(g)}
                        </View>
                      ))}
                    </View>
                  )}
                  {sheetActions(() => setAdjOpen(false), saveAdjust, adjSaving)}
                </View>
              </ScrollView>
            </View>
          )}
        </View>
      </Modal>
    </View>
  );
}