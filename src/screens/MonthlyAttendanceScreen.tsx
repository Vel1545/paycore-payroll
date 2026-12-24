// Monthly Attendance: every employee in one table, one status code per day, totals at the end.
// Data: GET /api/attendance/monthly-register (backend MonthlyAttendanceController).
// Who sees whom is decided by the server (user_roles.employee_access: ALL or a list of employees).
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import { CalendarDays, CalendarRange, ChevronLeft, ChevronRight, Download, History, RefreshCw, Search, X } from "lucide-react-native";
import { useFocusEffect } from "@react-navigation/native";
import { LinearGradient } from "expo-linear-gradient";
import { SafeAreaView } from "react-native-safe-area-context";
import CrossPlatformDatePicker from "../components/CrossPlatformDatePicker";
import ScreenContainer from "../components/ScreenContainer";
import { Text } from "../components/ui/AppText";
import { BASE_HOST } from "../constants/config";
import { authHeaders } from "../services/apiAuth";
import { UserSession } from "../services/UserSession";
import { getSavedSession } from "../utils/authStorage";
import { useResponsive } from "../hooks/useResponsive";
import { useTabBarSpace } from "../hooks/useTabBarSpace";
import { alpha, useBrand } from "../theme/brandTheme";
import { finish, RADIUS } from "../theme/finish";
import { fontFamilyFor } from "../theme/fonts";

const glass = { borderWidth: 1, borderColor: "rgba(255,255,255,0.2)", backgroundColor: "rgba(255,255,255,0.10)" };
const glassHover = { backgroundColor: "rgba(255,255,255,0.18)" };
const webNoOutline = Platform.OS === "web" ? ({ outlineStyle: "none" } as any) : null;

type DateCol = { date: string; day: string; holiday: boolean };
type RegisterRow = {
  empId: string;
  name: string;
  department: string;
  active: boolean;
  days: Record<string, string>;
  totalPresent: number;
  totalAbsent: number;
  totalLeave: number;
  totalOtHours: number;
  odDays: number;
  penaltyInr: number;
};
type Register = {
  from: string;
  to: string;
  dates: DateCol[];
  rows: RegisterRow[];
  departments: string[];
  legend: Record<string, string>;
};

// Two months: relieving settlement = last month + this month up to the relieving date
const MAX_DAYS = 62;
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

// Table sizes (fixed so the pinned left column and the scrolling part line up)
const ROW_H = 44;
const HEAD_H = 50;
const PIN_W = 200;
const DEPT_W = 120;
const DAY_W = 70;
const TOTAL_W = 92;

// Colour of each day code: [background, text]
const CODE_STYLE: Record<string, [string, string]> = {
  P: ["#E8F7EE", "#15803D"],
  "P/P": ["#E0F2FE", "#0369A1"],
  "P/E": ["#FEF3C7", "#B45309"],
  "P/OD": ["#EDE9FE", "#6D28D9"],
  HL: ["#FFEDD5", "#C2410C"],
  WFH: ["#CCFBF1", "#0F766E"],
  L: ["#FCE7F3", "#BE185D"],
  A: ["#FDECEB", "#C2352C"],
  WO: ["#F1F5F9", "#64748B"],
  S: ["#F1F5F9", "#475569"],
  WOR: ["#F1F5F9", "#475569"],
  HO: ["#E0E7FF", "#4338CA"],
  NP: ["#F8FAFC", "#64748B"],
  "-": ["transparent", "#CBD5E1"],
};

type HistoryType = "PENALTY" | "OT" | "OD";
const TOTALS: { key: keyof RegisterRow; label: string; money?: boolean; history?: HistoryType }[] = [
  { key: "totalPresent", label: "TOTAL PRESENT" },
  { key: "totalAbsent", label: "TOTAL ABSENT" },
  { key: "totalLeave", label: "TOTAL LEAVE" },
  { key: "totalOtHours", label: "TOTAL OT (HRS)", history: "OT" },
  { key: "odDays", label: "OD", history: "OD" },
  { key: "penaltyInr", label: "PENALTY (₹)", money: true, history: "PENALTY" },
];
const HISTORY_TITLE: Record<HistoryType, string> = { PENALTY: "Penalty history", OT: "Overtime history", OD: "OD history" };

const pad = (n: number) => String(n).padStart(2, "0");
const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const monthKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const toDate = (v: any): Date => {
  if (v instanceof Date) return startOfDay(v);
  const [y, m, d] = String(v).split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
};
const dmy = (isoDate: string) => {
  const [y, m, d] = isoDate.split("-");
  return `${d}-${m}-${y}`;
};
const daysBetween = (a: Date, b: Date) => Math.round((startOfDay(b).getTime() - startOfDay(a).getTime()) / 86400000) + 1;
const fmtNum = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1).replace(/\.0$/, ""));

function showMessage(title: string, msg: string) {
  if (Platform.OS === "web") window.alert(`${title}\n\n${msg}`);
  else Alert.alert(title, msg);
}

export default function MonthlyAttendanceScreen({ navigation, route }: any) {
  const { isWebDesktop } = useResponsive();
  const wide = isWebDesktop;
  const bt = useBrand();
  const f = finish(bt);
  const line = alpha(bt.hero, 0.09);
  const tabSpace = useTabBarSpace();
  const inputFont = { fontFamily: fontFamilyFor(bt.font, "600"), fontWeight: "normal" as const };

  const [mode, setMode] = useState<"MONTH" | "RANGE">("MONTH");
  const [month, setMonth] = useState<Date>(() => {
    const t = new Date();
    return new Date(t.getFullYear(), t.getMonth(), 1);
  });
  const [fromDate, setFromDate] = useState<Date>(() => {
    const t = new Date();
    return new Date(t.getFullYear(), t.getMonth(), 1);
  });
  const [toDateValue, setToDateValue] = useState<Date>(() => startOfDay(new Date()));
  const [department, setDepartment] = useState("ALL");
  const [search, setSearch] = useState("");

  // Opened from the Reports Hub ("Go to") with { month: "2026-11" }: show that month, then forget the param
  const paramMonth: string | undefined = route?.params?.month;
  useEffect(() => {
    if (!paramMonth || !/^\d{4}-\d{2}$/.test(paramMonth)) return;
    const [y, m] = paramMonth.split("-").map(Number);
    setMode("MONTH");
    setMonth(new Date(y, m - 1, 1));
    navigation?.setParams?.({ month: undefined });
  }, [paramMonth, navigation]);

  const [data, setData] = useState<Register | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const reqId = useRef(0);

  const rangeError =
    mode === "RANGE"
      ? toDateValue < fromDate
        ? "The end date is before the start date."
        : daysBetween(fromDate, toDateValue) > MAX_DAYS
          ? `Choose at most ${MAX_DAYS} days.`
          : null
      : null;

  const rangeQuery = useMemo(
    () => (mode === "MONTH" ? `month=${monthKey(month)}` : `from=${iso(fromDate)}&to=${iso(toDateValue)}`),
    [mode, month, fromDate, toDateValue],
  );
  const query = `${rangeQuery}&department=${encodeURIComponent(department)}`;

  // popup: history behind a Penalty / OT / OD total
  const [history, setHistory] = useState<{ row: RegisterRow; type: HistoryType } | null>(null);

  // Relieving settlement: 1st of last month up to today (change "To Date" to the relieving date)
  const lastAndThisMonth = () => {
    const t = startOfDay(new Date());
    setMode("RANGE");
    setFromDate(new Date(t.getFullYear(), t.getMonth() - 1, 1));
    setToDateValue(t);
  };

  const adminEmpId = async () => UserSession.empId || (await getSavedSession()).verifiedEmpId || "";

  const load = useCallback(async () => {
    if (rangeError) return;
    const my = ++reqId.current;
    setLoading(true);
    setError(null);
    try {
      const me = await adminEmpId();
      const res = await fetch(`${BASE_HOST}/api/attendance/monthly-register?${query}&adminEmpId=${encodeURIComponent(me)}`);
      const json: any = await res.json().catch(() => ({}));
      if (my !== reqId.current) return; // a newer request already started
      if (!res.ok) {
        setData(null);
        setError(json?.message || `Server error (${res.status}).`);
        return;
      }
      setData(json as Register);
    } catch {
      if (my === reqId.current) setError("Could not reach the server. Please try again.");
    } finally {
      if (my === reqId.current) setLoading(false);
    }
  }, [query, rangeError]);

  // on open, when a filter changes, and back on the page after approving something elsewhere
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const all = data?.rows ?? [];
    if (!q) return all;
    return all.filter((r) => r.empId.toLowerCase().includes(q) || r.name.toLowerCase().includes(q));
  }, [data, search]);

  const departments = useMemo(() => ["ALL", ...(data?.departments ?? [])], [data]);

  const shiftMonth = (by: number) => setMonth((m) => new Date(m.getFullYear(), m.getMonth() + by, 1));

  const exportExcel = async () => {
    if (rangeError || exporting) return;
    setExporting(true);
    try {
      const me = await adminEmpId();
      const url = `${BASE_HOST}/api/attendance/monthly-register/export-excel?${query}&adminEmpId=${encodeURIComponent(me)}`;
      const label = mode === "MONTH" ? monthKey(month) : `${iso(fromDate)}_to_${iso(toDateValue)}`;
      const fileName = `monthly_attendance_${label}.xlsx`;
      if (Platform.OS === "web") {
        const res = await fetch(url);
        if (!res.ok) {
          const j: any = await res.json().catch(() => ({}));
          showMessage("Download failed", j?.message || `Server error (${res.status}).`);
          return;
        }
        const blob = await res.blob();
        const link = document.createElement("a");
        link.href = window.URL.createObjectURL(blob);
        link.setAttribute("download", fileName);
        document.body.appendChild(link);
        link.click();
        link.remove();
      } else {
        const result = await FileSystem.downloadAsync(url, `${FileSystem.documentDirectory}${fileName}`, { headers: authHeaders() });
        if (result.status !== 200) {
          showMessage("Download failed", `Server error (${result.status}).`);
          return;
        }
        if (await Sharing.isAvailableAsync()) {
          await Sharing.shareAsync(result.uri, {
            mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            dialogTitle: "Save Monthly Attendance",
          });
        }
      }
    } catch {
      showMessage("Download failed", "Could not create the Excel file. Please try again.");
    } finally {
      setExporting(false);
    }
  };

  const goBack = () => (navigation?.canGoBack?.() ? navigation.goBack() : navigation?.navigate("Home"));
  const rangeText = data ? `${dmy(data.from)} to ${dmy(data.to)}` : "";
  const countText = `${rows.length} employee${rows.length === 1 ? "" : "s"}`;

  // ================= Header: title, Excel, refresh, month / date range =================
  const heroCap = (label: string) => (
    <Text style={{ fontSize: 11, fontWeight: "800", letterSpacing: 0.8, color: "rgba(255,255,255,0.7)", marginBottom: 7 }}>{label}</Text>
  );

  const backBtn = (
    <Pressable onPress={goBack} accessibilityRole="button" accessibilityLabel="Go back"
      style={(s: any) => [{ width: wide ? 48 : 44, height: wide ? 48 : 44, borderRadius: 15, alignItems: "center", justifyContent: "center" }, glass, s.hovered ? glassHover : null]}>
      <ChevronLeft size={20} color="#FFFFFF" />
    </Pressable>
  );
  const excelBtn = (
    <Pressable onPress={exportExcel} disabled={exporting || !!rangeError} accessibilityRole="button" accessibilityLabel={exporting ? "Downloading…" : "Download Excel"}
      style={(s: any) => [{ height: wide ? 46 : 44, width: wide ? undefined : 44, paddingHorizontal: wide ? 18 : 0, borderRadius: 14, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8,
        opacity: rangeError ? 0.5 : 1 },
        wide ? { backgroundColor: s.hovered ? "rgba(255,255,255,0.9)" : "#FFFFFF" } : glass, !wide && s.hovered ? glassHover : null]}>
      {exporting ? <ActivityIndicator size="small" color={wide ? bt.hero : "#FFFFFF"} /> : <Download size={16} color={wide ? bt.hero : "#FFFFFF"} />}
      {wide ? <Text style={{ fontSize: 13.5, fontWeight: "800", color: bt.hero }}>{exporting ? "Downloading…" : "Download Excel"}</Text> : null}
    </Pressable>
  );
  const refreshBtn = (
    <Pressable onPress={load} disabled={loading} accessibilityRole="button" accessibilityLabel="Refresh"
      style={(s: any) => [{ height: wide ? 46 : 44, width: wide ? undefined : 44, paddingHorizontal: wide ? 16 : 0, borderRadius: 14, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7 },
        glass, s.hovered ? glassHover : null]}>
      {loading ? <ActivityIndicator size="small" color="#FFFFFF" /> : <RefreshCw size={16} color="#FFFFFF" />}
      {wide ? <Text style={{ fontSize: 13.5, fontWeight: "700", color: "#FFFFFF" }}>Refresh</Text> : null}
    </Pressable>
  );
  const heroTitle = (
    <View style={{ flex: 1, minWidth: 0 }}>
      <Text style={{ fontSize: wide ? 30 : 26, lineHeight: wide ? 36 : 32, fontWeight: "800", letterSpacing: -0.6, color: "#FFFFFF" }} numberOfLines={1}>Monthly attendance</Text>
      <Text style={{ fontSize: 13.5, fontWeight: "600", color: "rgba(255,255,255,0.78)", marginTop: 2 }} numberOfLines={1}>
        {data ? `${rangeText} · ${countText}` : "Every employee, one code per day, totals at the end"}
      </Text>
    </View>
  );

  const modeSwitch = (
    <View style={[{ flexDirection: "row", gap: 4, padding: 4, borderRadius: 15 }, glass]}>
      {(["MONTH", "RANGE"] as const).map((m) => {
        const on = mode === m;
        return (
          <Pressable key={m} onPress={() => setMode(m)} accessibilityRole="button" accessibilityState={{ selected: on }}
            style={(s: any) => ({ flex: wide ? undefined : 1, height: 40, paddingHorizontal: 18, borderRadius: 11, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7,
              backgroundColor: on ? "#FFFFFF" : s.hovered ? "rgba(255,255,255,0.12)" : "transparent" })}>
            {m === "MONTH" ? <CalendarDays size={15} color={on ? bt.hero : "#FFFFFF"} /> : <CalendarRange size={15} color={on ? bt.hero : "#FFFFFF"} />}
            <Text style={{ fontSize: 13.5, fontWeight: on ? "800" : "700", color: on ? bt.hero : "#FFFFFF" }}>{m === "MONTH" ? "Month" : "Date range"}</Text>
          </Pressable>
        );
      })}
    </View>
  );

  const stepBtn = (label: string, by: number) => (
    <Pressable onPress={() => shiftMonth(by)} accessibilityRole="button" accessibilityLabel={label}
      style={(s: any) => ({ width: 40, height: wide ? 42 : 46, borderRadius: 11, alignItems: "center", justifyContent: "center", backgroundColor: s.hovered ? "rgba(255,255,255,0.14)" : "transparent" })}>
      {by < 0 ? <ChevronLeft size={18} color="#FFFFFF" /> : <ChevronRight size={18} color="#FFFFFF" />}
    </Pressable>
  );
  const monthStepper = (
    <View style={[{ flexDirection: "row", alignItems: "center", gap: 4, padding: 4, borderRadius: 15 }, glass]}>
      {stepBtn("Previous month", -1)}
      <View style={{ flex: wide ? undefined : 1, width: wide ? 200 : undefined }}>
        <CrossPlatformDatePicker
          label="Month"
          value={month}
          onChange={(v: any) => {
            const d = toDate(v);
            setMonth(new Date(d.getFullYear(), d.getMonth(), 1));
          }}
          face={
            <View style={{ alignItems: "center", paddingVertical: 2 }}>
              <Text style={{ fontSize: 15.5, fontWeight: "800", color: "#FFFFFF" }} numberOfLines={1}>{MONTHS[month.getMonth()]} {month.getFullYear()}</Text>
              <Text style={{ fontSize: 11, fontWeight: "600", color: "rgba(255,255,255,0.7)" }}>tap to pick a month</Text>
            </View>
          }
        />
      </View>
      {stepBtn("Next month", 1)}
    </View>
  );

  const dateFace = (label: string, value: Date, onChange: (d: Date) => void) => (
    <View style={[{ borderRadius: 15, paddingHorizontal: 14, paddingVertical: 4, minWidth: wide ? 170 : 0, flex: wide ? undefined : 1 }, glass]}>
      <CrossPlatformDatePicker
        label={label}
        value={value}
        onChange={(v: any) => onChange(toDate(v))}
        face={
          <View style={{ height: 42, flexDirection: "row", alignItems: "center", gap: 9 }}>
            <CalendarDays size={16} color="rgba(255,255,255,0.8)" />
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 10.5, fontWeight: "700", color: "rgba(255,255,255,0.7)" }}>{label}</Text>
              <Text style={{ fontSize: 14.5, fontWeight: "800", color: "#FFFFFF" }} numberOfLines={1}>{dmy(iso(value))}</Text>
            </View>
          </View>
        }
      />
    </View>
  );
  const relievingBtn = (
    <Pressable onPress={lastAndThisMonth} accessibilityRole="button"
      style={(s: any) => [{ height: 50, paddingHorizontal: 14, borderRadius: 15, alignItems: "center", justifyContent: "center" }, glass, s.hovered ? glassHover : null]}>
      <Text style={{ fontSize: 12.5, fontWeight: "700", color: "#FFFFFF", textAlign: "center" }}>Last month + this month (relieving)</Text>
    </Pressable>
  );
  const rangeNote =
    mode === "RANGE" ? (
      <Text style={{ fontSize: 12, fontWeight: rangeError ? "800" : "600", color: rangeError ? "#FECACA" : "rgba(255,255,255,0.72)", marginTop: 10 }}>
        {rangeError ?? `Up to ${MAX_DAYS} days, e.g. last month + this month up to the relieving date.`}
      </Text>
    ) : null;

  const heroControls = wide ? (
    <View style={{ marginTop: 22 }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "flex-end", gap: 14 }}>
        <View>{heroCap("VIEW")}{modeSwitch}</View>
        {mode === "MONTH" ? (
          <View>{heroCap("MONTH")}{monthStepper}</View>
        ) : (
          <>
            <View>{heroCap("FROM")}{dateFace("From Date", fromDate, setFromDate)}</View>
            <View>{heroCap("TO")}{dateFace("To Date", toDateValue, setToDateValue)}</View>
            {relievingBtn}
          </>
        )}
      </View>
      {rangeNote}
    </View>
  ) : (
    <View style={{ marginTop: 18, gap: 10 }}>
      {modeSwitch}
      {mode === "MONTH" ? (
        monthStepper
      ) : (
        <>
          <View style={{ flexDirection: "row", gap: 10 }}>
            {dateFace("From Date", fromDate, setFromDate)}
            {dateFace("To Date", toDateValue, setToDateValue)}
          </View>
          {relievingBtn}
        </>
      )}
      {rangeNote}
    </View>
  );

  const hero = (
    <LinearGradient colors={f.heroGradient} locations={[0, 0.55, 1]} start={{ x: 0.15, y: 0 }} end={{ x: 0.85, y: 1 }}
      style={wide
        ? { borderRadius: 28, paddingTop: 26, paddingBottom: 100, paddingHorizontal: 26, overflow: "hidden" }
        : { paddingTop: 14, paddingBottom: 88, paddingHorizontal: 18, borderBottomLeftRadius: 30, borderBottomRightRadius: 30, overflow: "hidden" }}>
      <LinearGradient pointerEvents="none" colors={[alpha(bt.accent, 0.24), alpha(bt.accent, 0)]} start={{ x: 1, y: 0 }} end={{ x: 0.5, y: 0.8 }}
        style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }} />
      {wide ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 16 }}>
          {backBtn}
          {heroTitle}
          {refreshBtn}
          {excelBtn}
        </View>
      ) : (
        <>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            {backBtn}
            <View style={{ flex: 1 }} />
            {excelBtn}
            {refreshBtn}
          </View>
          <View style={{ marginTop: 16 }}>{heroTitle}</View>
        </>
      )}
      {heroControls}
    </LinearGradient>
  );

  // ================= Floating card: search + department =================
  const toolbar = (
    <View style={[{ marginTop: wide ? -72 : -62, marginHorizontal: wide ? 18 : 16, padding: wide ? 16 : 14, borderRadius: RADIUS.card, backgroundColor: bt.card, zIndex: 10, gap: 12 }, f.float]}>
      <View style={{ flexDirection: "row", alignItems: "center", height: 48, borderWidth: 1, borderColor: bt.border, borderRadius: 14, paddingHorizontal: 14, gap: 10, backgroundColor: bt.canvas }}>
        <Search size={17} color={bt.low} />
        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder="Search by employee ID or name"
          placeholderTextColor={bt.low}
          autoCapitalize="none"
          accessibilityLabel="Search employee"
          style={{ flex: 1, fontSize: 14, color: bt.dark, ...inputFont, ...webNoOutline }}
        />
        {search ? (
          <TouchableOpacity onPress={() => setSearch("")} accessibilityLabel="Clear search">
            <X size={15} color={bt.muted} />
          </TouchableOpacity>
        ) : null}
      </View>

      {departments.length > 2 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          {departments.map((d) => {
            const on = department.toUpperCase() === d.toUpperCase();
            return (
              <Pressable key={d} onPress={() => setDepartment(d)} accessibilityRole="button" accessibilityState={{ selected: on }}
                style={(s: any) => ({ height: 34, paddingHorizontal: 14, borderRadius: 999, justifyContent: "center", borderWidth: 1,
                  borderColor: on ? bt.primary : bt.border, backgroundColor: on ? bt.primary : s.hovered ? alpha(bt.primary, 0.06) : bt.card })}>
                <Text style={{ fontSize: 12.5, fontWeight: on ? "800" : "700", color: on ? "#FFFFFF" : bt.muted }}>{d === "ALL" ? "All departments" : d}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
      ) : null}
    </View>
  );

  // ================= Register =================
  const register = (
    <View style={[{ backgroundColor: bt.card, borderRadius: RADIUS.card, overflow: "hidden" }, f.card]}>
      <View style={{ flexDirection: wide ? "row" : "column", alignItems: wide ? "center" : "flex-start", gap: 10, paddingHorizontal: wide ? 22 : 16, paddingTop: 18, paddingBottom: 14 }}>
        <View style={{ flex: wide ? 1 : undefined }}>
          <Text style={{ fontSize: 17, fontWeight: "800", color: bt.dark }}>Register</Text>
          <Text style={{ fontSize: 12.5, fontWeight: "600", color: bt.muted, marginTop: 2 }}>
            {data ? `${rangeText} · ${countText}` : "Loading…"}
          </Text>
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 7, paddingHorizontal: 12, height: 32, borderRadius: 999, backgroundColor: bt.cardTint }}>
          <History size={14} color={bt.primary} />
          <Text style={{ fontSize: 12, fontWeight: "700", color: bt.primary }}>Tap an OT, OD or Penalty total to see the days</Text>
        </View>
      </View>

      {loading && !data ? (
        <View style={{ paddingVertical: 60, alignItems: "center", borderTopWidth: 1, borderTopColor: line }}>
          <ActivityIndicator color={bt.primary} />
          <Text style={{ fontSize: 13, fontWeight: "700", color: bt.muted, marginTop: 12 }}>Loading attendance…</Text>
        </View>
      ) : error ? (
        <View style={{ paddingVertical: 48, paddingHorizontal: 24, alignItems: "center", borderTopWidth: 1, borderTopColor: line }}>
          <Text style={{ fontSize: 13.5, fontWeight: "800", color: "#DC2626", textAlign: "center" }}>{error}</Text>
          <Pressable onPress={load} accessibilityRole="button"
            style={(s: any) => [{ marginTop: 16, height: 42, paddingHorizontal: 20, borderRadius: 12, justifyContent: "center", backgroundColor: s.hovered ? bt.primaryDark : bt.primary }, f.primaryGlow]}>
            <Text style={{ fontSize: 13.5, fontWeight: "800", color: "#FFFFFF" }}>Try again</Text>
          </Pressable>
        </View>
      ) : !data || rows.length === 0 ? (
        <View style={{ paddingVertical: 48, alignItems: "center", borderTopWidth: 1, borderTopColor: line }}>
          <Text style={{ fontSize: 13.5, fontWeight: "700", color: bt.muted }}>{search ? "No employee matches the search." : "No employees to show."}</Text>
        </View>
      ) : (
        <View style={{ opacity: loading ? 0.6 : 1 }}>
          <RegisterTable key={data.from + data.to} pinW={wide ? PIN_W : 142} dates={data.dates} rows={rows} onOpenHistory={(row, type) => setHistory({ row, type })} />
        </View>
      )}
    </View>
  );

  const pageBody = (
    <>
      {hero}
      {toolbar}
      <View style={{ paddingHorizontal: wide ? 0 : 16, marginTop: 18, gap: 16, paddingBottom: wide ? 24 : 0 }}>
        {register}
        {data ? <Legend legend={data.legend} wide={wide} /> : null}
      </View>
    </>
  );

  return (
    <View nativeID="paycore-themed" style={{ flex: 1, backgroundColor: bt.canvas }}>
      {wide ? (
        <ScreenContainer>{pageBody}</ScreenContainer>
      ) : (
        <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: bt.primaryDark }}>
          <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ flexGrow: 1, backgroundColor: bt.canvas, paddingBottom: tabSpace.contentPadding }}>
            {pageBody}
          </ScrollView>
        </SafeAreaView>
      )}

      {history && data ? (
        <HistoryModal
          row={history.row}
          type={history.type}
          rangeQuery={rangeQuery}
          rangeLabel={rangeText}
          adminEmpId={adminEmpId}
          onClose={() => setHistory(null)}
        />
      ) : null}
    </View>
  );
}

// ---------------------------------------------------------------------------------------------------------
// History popup: the days behind a Penalty / OT / OD total, for the selected range

type HistoryItem = {
  date: string;
  in?: string | null;
  out?: string | null;
  amountInr?: number;
  lateMinutes?: number;
  earlyExitMinutes?: number;
  approvedHours?: number;
  rawHours?: number;
  details?: { label?: string; source?: string; minutes?: number | null; amountInr?: number | null; note?: string | null; from?: string | null; to?: string | null; days?: number }[];
};

function HistoryModal({
  row,
  type,
  rangeQuery,
  rangeLabel,
  adminEmpId,
  onClose,
}: {
  row: RegisterRow;
  type: HistoryType;
  rangeQuery: string;
  rangeLabel: string;
  adminEmpId: () => Promise<string>;
  onClose: () => void;
}) {
  const [items, setItems] = useState<HistoryItem[] | null>(null);
  const [total, setTotal] = useState<number>(0);
  const [error, setError] = useState<string | null>(null);

  React.useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const me = await adminEmpId();
        const res = await fetch(
          `${BASE_HOST}/api/attendance/monthly-register/history?empId=${encodeURIComponent(row.empId)}&type=${type}&${rangeQuery}` +
            `&adminEmpId=${encodeURIComponent(me)}`,
        );
        const json: any = await res.json().catch(() => ({}));
        if (!alive) return;
        if (!res.ok) {
          setError(json?.message || `Server error (${res.status}).`);
          return;
        }
        setItems(Array.isArray(json.items) ? json.items : []);
        setTotal(Number(json.total ?? 0));
      } catch {
        if (alive) setError("Could not reach the server. Please try again.");
      }
    })();
    return () => {
      alive = false;
    };
  }, [row.empId, type, rangeQuery]);

  const totalText = type === "PENALTY" ? `₹${Math.round(total).toLocaleString("en-IN")}` : type === "OT" ? `${fmtNum(total)} hrs` : `${fmtNum(total)} day${total === 1 ? "" : "s"}`;
  const dayName = (isoDate: string) => ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][toDate(isoDate).getDay()];


  const bt = useBrand();
  const f = finish(bt);
  const line = alpha(bt.hero, 0.09);

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View nativeID="paycore-themed" style={{ flex: 1, backgroundColor: alpha(bt.heroDeep, 0.5), alignItems: "center", justifyContent: "center", padding: 16 }}>
        <View style={[{ width: "100%", maxWidth: 560, maxHeight: "85%", backgroundColor: bt.card, borderRadius: RADIUS.card, overflow: "hidden" }, f.float]}>
          {/* Title */}
          <View style={{ flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", paddingHorizontal: 20, paddingTop: 20, paddingBottom: 14, borderBottomWidth: 1, borderBottomColor: line }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 12, flexShrink: 1, paddingRight: 12 }}>
              <View style={{ width: 42, height: 42, borderRadius: 14, backgroundColor: bt.cardTint, alignItems: "center", justifyContent: "center" }}>
                <History size={19} color={bt.primary} />
              </View>
              <View style={{ flexShrink: 1 }}>
                <Text style={{ fontSize: 17, fontWeight: "800", color: bt.dark }}>{HISTORY_TITLE[type]}</Text>
                <Text style={{ fontSize: 12.5, fontWeight: "700", color: bt.muted, marginTop: 1 }} numberOfLines={1}>
                  {row.empId} · {row.name}
                </Text>
                <Text style={{ fontSize: 11.5, fontWeight: "600", color: bt.low, marginTop: 1 }}>{rangeLabel}</Text>
              </View>
            </View>
            <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close"
              style={(s: any) => ({ width: 36, height: 36, borderRadius: 12, backgroundColor: s.hovered ? bt.border : bt.canvas, alignItems: "center", justifyContent: "center" })}>
              <X size={16} color={bt.dark} />
            </Pressable>
          </View>

          {/* Body */}
          {error ? (
            <Text style={{ fontSize: 13.5, fontWeight: "700", color: "#DC2626", textAlign: "center", paddingHorizontal: 24, paddingVertical: 40 }}>{error}</Text>
          ) : items === null ? (
            <View style={{ paddingVertical: 48, alignItems: "center" }}>
              <ActivityIndicator color={bt.primary} />
            </View>
          ) : items.length === 0 ? (
            <Text style={{ fontSize: 13.5, fontWeight: "700", color: bt.muted, textAlign: "center", paddingHorizontal: 24, paddingVertical: 40 }}>Nothing in this range.</Text>
          ) : (
            <ScrollView contentContainerStyle={{ padding: 16, gap: 10 }}>
              {items.map((it) => (
                <View key={it.date} style={{ borderWidth: 1, borderColor: line, borderRadius: 16, padding: 14, backgroundColor: bt.card }}>
                  <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                    <Text style={{ fontSize: 13, fontWeight: "800", color: bt.dark }}>
                      {dmy(it.date)} <Text style={{ fontWeight: "600", color: bt.muted }}>({dayName(it.date)})</Text>
                    </Text>
                    <View style={{ paddingHorizontal: 10, paddingVertical: 3, borderRadius: 999, backgroundColor: bt.cardTint }}>
                      <Text style={{ fontSize: 13, fontWeight: "800", color: bt.primary }}>
                        {type === "PENALTY" ? `₹${(it.amountInr ?? 0).toLocaleString("en-IN")}` : type === "OT" ? `${fmtNum(it.approvedHours ?? 0)} hrs` : "OD"}
                      </Text>
                    </View>
                  </View>

                  {it.in || it.out ? (
                    <Text style={{ fontSize: 12, fontWeight: "600", color: bt.muted, marginTop: 4 }}>
                      In {it.in ?? "—"} · Out {it.out ?? "—"}
                    </Text>
                  ) : null}

                  {type === "OT" ? (
                    <Text style={{ fontSize: 12, fontWeight: "600", color: bt.muted, marginTop: 4 }}>
                      Approved {fmtNum(it.approvedHours ?? 0)} hrs · Worked extra {fmtNum(it.rawHours ?? 0)} hrs
                    </Text>
                  ) : null}

                  {type === "PENALTY" && ((it.lateMinutes ?? 0) > 0 || (it.earlyExitMinutes ?? 0) > 0) ? (
                    <Text style={{ fontSize: 12, fontWeight: "600", color: bt.muted, marginTop: 4 }}>
                      Late {it.lateMinutes ?? 0} min · Early exit {it.earlyExitMinutes ?? 0} min
                    </Text>
                  ) : null}

                  {(it.details ?? []).map((d, i) => (
                    <View key={i} style={{ flexDirection: "row", justifyContent: "space-between", marginTop: 8, paddingTop: 8, borderTopWidth: 1, borderTopColor: line }}>
                      <Text style={{ fontSize: 12, fontWeight: "700", color: bt.dark, flexShrink: 1, paddingRight: 8 }}>
                        {d.label ?? d.source}
                        {d.from || d.to ? `  ${d.from ? (d.source === "OD request" ? dmy(d.from) : d.from) : "—"} – ${d.to ? (d.source === "OD request" ? dmy(d.to) : d.to) : "—"}` : ""}
                        {d.minutes != null ? `  (${d.minutes} min)` : ""}
                        {d.note ? `\n${d.note}` : ""}
                      </Text>
                      {d.amountInr != null ? (
                        <Text style={{ fontSize: 12, fontWeight: "800", color: d.amountInr > 0 ? "#DC2626" : bt.muted }}>
                          {d.amountInr > 0 ? `₹${d.amountInr}` : "No penalty"}
                        </Text>
                      ) : null}
                    </View>
                  ))}
                </View>
              ))}
            </ScrollView>
          )}

          {/* Total */}
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 20, paddingVertical: 14, borderTopWidth: 1, borderTopColor: line, backgroundColor: bt.canvas }}>
            <Text style={{ fontSize: 12, fontWeight: "800", letterSpacing: 0.6, color: bt.muted }}>TOTAL</Text>
            <Text style={{ fontSize: 16, fontWeight: "800", color: bt.primary }}>{totalText}</Text>
          </View>
        </View>
      </View>
    </Modal>
  );
}

// ---------------------------------------------------------------------------------------------------------

function HeadCell({ width, children, align = "center", line }: { width: number; children: React.ReactNode; align?: "center" | "left"; line: string }) {
  return (
    <View
      style={{
        width,
        height: HEAD_H,
        justifyContent: "center",
        alignItems: align === "center" ? "center" : "flex-start",
        paddingHorizontal: 10,
        borderRightWidth: 1,
        borderRightColor: line,
      }}
    >
      {children}
    </View>
  );
}

function RegisterTable({
  pinW,
  dates,
  rows,
  onOpenHistory,
}: {
  pinW: number;
  dates: DateCol[];
  rows: RegisterRow[];
  onOpenHistory: (row: RegisterRow, type: HistoryType) => void;
}) {
  const bt = useBrand();
  const line = alpha(bt.hero, 0.07);
  const rowBg = (i: number) => (i % 2 === 0 ? bt.card : alpha(bt.primary, 0.025));
  const headText = { fontSize: 11, fontWeight: "800" as const, letterSpacing: 0.5, color: bt.muted };

  return (
    <View style={{ flexDirection: "row", borderTopWidth: 1, borderTopColor: line }}>
      {/* Pinned: Emp ID + Name */}
      <View style={{ width: pinW, borderRightWidth: 1, borderRightColor: bt.border }}>
        <View style={{ height: HEAD_H, justifyContent: "center", paddingHorizontal: 16, backgroundColor: bt.canvas }}>
          <Text style={headText}>EMP ID / NAME</Text>
        </View>
        {rows.map((r, i) => (
          <View key={r.empId} style={{ height: ROW_H, justifyContent: "center", paddingHorizontal: 16, backgroundColor: rowBg(i), borderTopWidth: 1, borderTopColor: line }}>
            <Text style={{ fontSize: 11.5, fontWeight: "800", color: bt.primary }} numberOfLines={1}>
              {r.empId}
              {!r.active ? <Text style={{ fontSize: 10, fontWeight: "700", color: "#E11D48" }}>  (inactive)</Text> : null}
            </Text>
            <Text style={{ fontSize: 12, fontWeight: "700", color: bt.dark }} numberOfLines={1}>
              {r.name}
            </Text>
          </View>
        ))}
      </View>

      {/* Scrolls sideways: department, days, totals */}
      <ScrollView horizontal showsHorizontalScrollIndicator>
        <View>
          <View style={{ flexDirection: "row", backgroundColor: bt.canvas }}>
            <HeadCell width={DEPT_W} align="left" line={line}>
              <Text style={headText}>DEPARTMENT</Text>
            </HeadCell>
            {dates.map((d) => {
              const weekend = d.day === "Sun";
              return (
                <HeadCell key={d.date} width={DAY_W} line={line}>
                  <Text style={{ fontSize: 11, fontWeight: "800", color: d.holiday ? "#4338CA" : weekend ? bt.low : bt.dark }}>
                    {dmy(d.date).slice(0, 5)}
                  </Text>
                  <Text style={{ fontSize: 10, fontWeight: "700", color: d.holiday ? "#6366F1" : bt.muted }}>{d.holiday ? "Holiday" : d.day}</Text>
                </HeadCell>
              );
            })}
            {TOTALS.map((t) => (
              <HeadCell key={t.key} width={TOTAL_W} line={line}>
                <Text style={{ ...headText, fontSize: 10, letterSpacing: 0.3, textAlign: "center" }}>{t.label}</Text>
              </HeadCell>
            ))}
          </View>

          {rows.map((r, i) => (
            <View key={r.empId} style={{ flexDirection: "row", height: ROW_H, backgroundColor: rowBg(i), borderTopWidth: 1, borderTopColor: line }}>
              <View style={{ width: DEPT_W, justifyContent: "center", paddingHorizontal: 10, borderRightWidth: 1, borderRightColor: line }}>
                <Text style={{ fontSize: 12, fontWeight: "600", color: bt.muted }} numberOfLines={1}>
                  {r.department || "—"}
                </Text>
              </View>
              {dates.map((d) => {
                const code = r.days[d.date] ?? "-";
                const [bg, fg] = CODE_STYLE[code] ?? ["#F8FAFC", "#475569"];
                return (
                  <View key={d.date} style={{ width: DAY_W, alignItems: "center", justifyContent: "center", borderRightWidth: 1, borderRightColor: line }}>
                    <View style={{ minWidth: 42, paddingHorizontal: 6, paddingVertical: 4, borderRadius: 8, backgroundColor: bg, alignItems: "center" }}>
                      <Text style={{ fontSize: 10.5, fontWeight: "800", color: fg }}>{code}</Text>
                    </View>
                  </View>
                );
              })}
              {TOTALS.map((t) => {
                const v = Number(r[t.key] ?? 0);
                const text = t.money ? (v > 0 ? `₹${v.toLocaleString("en-IN")}` : "0") : fmtNum(v);
                const cell = { width: TOTAL_W, alignItems: "center" as const, justifyContent: "center" as const, borderRightWidth: 1, borderRightColor: line };
                // Penalty / OT / OD: tap to see the days behind the number
                if (t.history && v > 0) {
                  const type = t.history;
                  return (
                    <Pressable key={t.key} style={cell} onPress={() => onOpenHistory(r, type)} accessibilityRole="button" accessibilityLabel={`${HISTORY_TITLE[type]} of ${r.name}`}>
                      {(s: any) => (
                        <View style={{ paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, backgroundColor: s.hovered ? alpha(bt.primary, 0.16) : bt.cardTint }}>
                          <Text style={{ fontSize: 12.5, fontWeight: "800", color: bt.primary, textDecorationLine: "underline" }}>{text}</Text>
                        </View>
                      )}
                    </Pressable>
                  );
                }
                return (
                  <View key={t.key} style={cell}>
                    <Text style={{ fontSize: 12.5, fontWeight: "800", color: t.key === "totalAbsent" && v > 0 ? "#DC2626" : bt.dark }}>{text}</Text>
                  </View>
                );
              })}
            </View>
          ))}
        </View>
      </ScrollView>
    </View>
  );
}

function Legend({ legend, wide }: { legend: Record<string, string>; wide: boolean }) {
  const bt = useBrand();
  const f = finish(bt);
  return (
    <View style={[{ backgroundColor: bt.card, borderRadius: RADIUS.card, padding: 20 }, f.card]}>
      <Text style={{ fontSize: 15, fontWeight: "800", color: bt.dark, marginBottom: 2 }}>Legend</Text>
      <Text style={{ fontSize: 12.5, fontWeight: "600", color: bt.muted, marginBottom: 14 }}>What each day code means</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
        {Object.entries(legend).map(([code, label]) => {
          const [bg, fg] = CODE_STYLE[code] ?? ["#F8FAFC", "#475569"];
          return (
            <View key={code} style={{ flexDirection: "row", alignItems: "center", gap: 9, width: wide ? "19%" : "47.5%", paddingVertical: 6, paddingHorizontal: 8, borderRadius: 12, backgroundColor: bt.canvas }}>
              <View style={{ minWidth: 48, paddingHorizontal: 6, paddingVertical: 4, borderRadius: 8, backgroundColor: bg === "transparent" ? bt.card : bg, alignItems: "center" }}>
                <Text style={{ fontSize: 10.5, fontWeight: "800", color: fg }}>{code}</Text>
              </View>
              <Text style={{ fontSize: 12, fontWeight: "600", color: bt.muted, flexShrink: 1 }}>{label}</Text>
            </View>
          );
        })}
      </View>
    </View>
  );
}
