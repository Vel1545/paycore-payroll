// Monthly Attendance: every employee in one table, one status code per day, totals at the end.
// Data: GET /api/attendance/monthly-register (backend MonthlyAttendanceController).
// Who sees whom is decided by the server (user_roles.employee_access: ALL or a list of employees).
import React, { useCallback, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import { CalendarDays, ChevronLeft, ChevronRight, Download, RefreshCw, Search, X } from "lucide-react-native";
import { useFocusEffect } from "@react-navigation/native";
import CrossPlatformDatePicker from "../components/CrossPlatformDatePicker";
import { BASE_HOST } from "../constants/config";
import { authHeaders } from "../services/apiAuth";
import { UserSession } from "../services/UserSession";
import { getSavedSession } from "../utils/authStorage";
import { useResponsive } from "../hooks/useResponsive";
import { IconBtn, WebPageHeader, ui } from "../components/web/webUi";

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

export default function MonthlyAttendanceScreen({ navigation }: any) {
  const { isWebDesktop } = useResponsive();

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
  const title = "Monthly Attendance";
  const subtitle = data ? `${dmy(data.from)} to ${dmy(data.to)} · ${rows.length} employee${rows.length === 1 ? "" : "s"}` : undefined;

  return (
    <View className="flex-1 bg-[#F8F7FD]">
      {/* Header */}
      {isWebDesktop ? (
        <WebPageHeader title={title} subtitle={subtitle} onBack={goBack}>
          <IconBtn label={exporting ? "Downloading…" : "Download Excel"} onPress={exportExcel}>
            {exporting ? <ActivityIndicator size="small" color={ui.color.ink} /> : <Download size={16} color={ui.color.ink} />}
          </IconBtn>
          <IconBtn label="Refresh" onPress={load}>
            <RefreshCw size={16} color={ui.color.ink} />
          </IconBtn>
        </WebPageHeader>
      ) : (
        <View className="bg-brand-primary pt-10 pb-4 px-4 shadow-sm">
          <View className="flex-row items-center justify-between">
            <TouchableOpacity onPress={goBack} className="w-9 h-9 bg-white/20 rounded-xl items-center justify-center active:opacity-80">
              <ChevronLeft size={20} color="#FFFFFF" />
            </TouchableOpacity>
            <Text className="text-base font-black text-white">{title}</Text>
            <View className="flex-row" style={{ gap: 8 }}>
              <TouchableOpacity
                onPress={exportExcel}
                disabled={exporting}
                className="w-9 h-9 bg-white/20 rounded-xl items-center justify-center active:opacity-80"
              >
                {exporting ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Download size={16} color="#FFFFFF" />}
              </TouchableOpacity>
              <TouchableOpacity onPress={load} className="w-9 h-9 bg-white/20 rounded-xl items-center justify-center active:opacity-80">
                <RefreshCw size={16} color="#FFFFFF" />
              </TouchableOpacity>
            </View>
          </View>
        </View>
      )}

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: 16, paddingBottom: 110 }}>
        {/* Filters */}
        <View className="bg-white border border-brand-border rounded-2xl p-4 mb-4">
          {/* Month / date range switch */}
          <View className="flex-row mb-3" style={{ gap: 8 }}>
            {(["MONTH", "RANGE"] as const).map((m) => {
              const on = mode === m;
              return (
                <TouchableOpacity
                  key={m}
                  onPress={() => setMode(m)}
                  className={`px-3 py-1.5 rounded-full border ${on ? "bg-brand-primary border-brand-primary" : "bg-brand-canvas border-brand-border"}`}
                >
                  <Text className={`text-[11px] font-black ${on ? "text-white" : "text-brand-muted"}`}>
                    {m === "MONTH" ? "Month" : "Date range"}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {mode === "MONTH" ? (
            <View className="flex-row items-center mb-3" style={{ gap: 10 }}>
              <TouchableOpacity onPress={() => shiftMonth(-1)} className="w-9 h-9 rounded-lg border border-brand-border bg-white items-center justify-center">
                <ChevronLeft size={16} color="#5B4FD1" />
              </TouchableOpacity>
              <View className="flex-row items-center px-3 h-9 rounded-lg bg-brand-canvas border border-brand-border" style={{ gap: 6, minWidth: 170 }}>
                <CalendarDays size={15} color="#5B4FD1" />
                <Text className="text-[13px] font-black text-brand-dark">
                  {MONTHS[month.getMonth()]} {month.getFullYear()}
                </Text>
              </View>
              <TouchableOpacity onPress={() => shiftMonth(1)} className="w-9 h-9 rounded-lg border border-brand-border bg-white items-center justify-center">
                <ChevronRight size={16} color="#5B4FD1" />
              </TouchableOpacity>
            </View>
          ) : (
            <View className="mb-3">
              <View className="flex-row flex-wrap mb-2" style={{ gap: 8 }}>
                <TouchableOpacity onPress={lastAndThisMonth} className="px-3 py-1 rounded-full border bg-brand-canvas border-brand-border">
                  <Text className="text-[10px] font-black text-brand-muted">Last month + this month (relieving)</Text>
                </TouchableOpacity>
              </View>
              <View className="flex-col md:flex-row" style={{ gap: 8 }}>
                <CrossPlatformDatePicker label="From Date" value={fromDate} onChange={(v: any) => setFromDate(toDate(v))} />
                <CrossPlatformDatePicker label="To Date" value={toDateValue} onChange={(v: any) => setToDateValue(toDate(v))} />
              </View>
              {rangeError ? (
                <Text className="text-[11px] font-bold text-rose-600 mt-2">{rangeError}</Text>
              ) : (
                <Text className="text-[10px] font-semibold text-brand-muted mt-2">
                  Up to {MAX_DAYS} days, e.g. last month + this month up to the relieving date.
                </Text>
              )}
            </View>
          )}

          {/* Department */}
          {departments.length > 2 ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} className="mb-3">
              {departments.map((d) => {
                const on = department.toUpperCase() === d.toUpperCase();
                return (
                  <TouchableOpacity
                    key={d}
                    onPress={() => setDepartment(d)}
                    className={`px-3 py-1 rounded-full mr-2 border ${on ? "bg-brand-primary border-brand-primary" : "bg-brand-canvas border-brand-border"}`}
                  >
                    <Text className={`text-[10px] font-black ${on ? "text-white" : "text-brand-muted"}`}>{d === "ALL" ? "All departments" : d}</Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          ) : null}

          {/* Search */}
          <View className="flex-row items-center px-3 h-10 rounded-lg border border-brand-border bg-white" style={{ gap: 8 }}>
            <Search size={15} color="#9C98BC" />
            <TextInput
              value={search}
              onChangeText={setSearch}
              placeholder="Search by employee ID or name"
              placeholderTextColor="#9C98BC"
              autoCapitalize="none"
              style={{ flex: 1, fontSize: 13, color: "#1F1B3D", ...(Platform.OS === "web" ? ({ outlineStyle: "none" } as any) : null) }}
            />
            {search ? (
              <TouchableOpacity onPress={() => setSearch("")}>
                <X size={14} color="#6E6A94" />
              </TouchableOpacity>
            ) : null}
          </View>
        </View>

        {/* Table */}
        <View className="bg-white border border-brand-border rounded-2xl overflow-hidden mb-4">
          {loading && !data ? (
            <View className="py-16 items-center">
              <ActivityIndicator color="#5B4FD1" />
              <Text className="text-[12px] font-bold text-brand-muted mt-3">Loading attendance…</Text>
            </View>
          ) : error ? (
            <View className="py-12 px-6 items-center">
              <Text className="text-[13px] font-black text-rose-600 text-center">{error}</Text>
              <TouchableOpacity onPress={load} className="mt-4 px-4 py-2 rounded-lg bg-brand-primary">
                <Text className="text-[12px] font-black text-white">Try again</Text>
              </TouchableOpacity>
            </View>
          ) : !data || rows.length === 0 ? (
            <View className="py-12 items-center">
              <Text className="text-[13px] font-bold text-brand-muted">{search ? "No employee matches the search." : "No employees to show."}</Text>
            </View>
          ) : (
            <View style={{ opacity: loading ? 0.6 : 1 }}>
              <RegisterTable dates={data.dates} rows={rows} onOpenHistory={(row, type) => setHistory({ row, type })} />
            </View>
          )}
        </View>

        {/* Legend */}
        {data ? <Legend legend={data.legend} /> : null}
      </ScrollView>

      {history && data ? (
        <HistoryModal
          row={history.row}
          type={history.type}
          rangeQuery={rangeQuery}
          rangeLabel={`${dmy(data.from)} to ${dmy(data.to)}`}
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

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: "rgba(15,12,40,0.45)", alignItems: "center", justifyContent: "center", padding: 16 }}>
        <View style={{ width: "100%", maxWidth: 560, maxHeight: "85%", backgroundColor: "#FFFFFF", borderRadius: 16, overflow: "hidden" }}>
          {/* Title */}
          <View className="flex-row items-start justify-between px-5 pt-5 pb-3 border-b border-slate-100">
            <View style={{ flexShrink: 1, paddingRight: 12 }}>
              <Text className="text-[16px] font-black text-brand-dark">{HISTORY_TITLE[type]}</Text>
              <Text className="text-[12px] font-bold text-brand-muted mt-0.5" numberOfLines={1}>
                {row.empId} · {row.name}
              </Text>
              <Text className="text-[11px] font-semibold text-brand-muted mt-0.5">{rangeLabel}</Text>
            </View>
            <TouchableOpacity onPress={onClose} className="w-8 h-8 rounded-lg bg-slate-100 items-center justify-center">
              <X size={16} color="#1F1B3D" />
            </TouchableOpacity>
          </View>

          {/* Body */}
          {error ? (
            <Text className="text-[13px] font-bold text-rose-600 text-center px-6 py-10">{error}</Text>
          ) : items === null ? (
            <View className="py-12 items-center">
              <ActivityIndicator color="#5B4FD1" />
            </View>
          ) : items.length === 0 ? (
            <Text className="text-[13px] font-bold text-brand-muted text-center px-6 py-10">Nothing in this range.</Text>
          ) : (
            <ScrollView contentContainerStyle={{ padding: 16, gap: 10 }}>
              {items.map((it) => (
                <View key={it.date} className="border border-brand-border rounded-xl p-3">
                  <View className="flex-row items-center justify-between">
                    <Text className="text-[12px] font-black text-brand-dark">
                      {dmy(it.date)} <Text className="text-brand-muted">({dayName(it.date)})</Text>
                    </Text>
                    <Text className="text-[13px] font-black text-brand-primary">
                      {type === "PENALTY" ? `₹${(it.amountInr ?? 0).toLocaleString("en-IN")}` : type === "OT" ? `${fmtNum(it.approvedHours ?? 0)} hrs` : "OD"}
                    </Text>
                  </View>

                  {it.in || it.out ? (
                    <Text className="text-[11px] font-semibold text-brand-muted mt-1">
                      In {it.in ?? "—"} · Out {it.out ?? "—"}
                    </Text>
                  ) : null}

                  {type === "OT" ? (
                    <Text className="text-[11px] font-semibold text-brand-muted mt-1">
                      Approved {fmtNum(it.approvedHours ?? 0)} hrs · Worked extra {fmtNum(it.rawHours ?? 0)} hrs
                    </Text>
                  ) : null}

                  {type === "PENALTY" && ((it.lateMinutes ?? 0) > 0 || (it.earlyExitMinutes ?? 0) > 0) ? (
                    <Text className="text-[11px] font-semibold text-brand-muted mt-1">
                      Late {it.lateMinutes ?? 0} min · Early exit {it.earlyExitMinutes ?? 0} min
                    </Text>
                  ) : null}

                  {(it.details ?? []).map((d, i) => (
                    <View key={i} className="flex-row justify-between mt-1.5 pt-1.5 border-t border-slate-100">
                      <Text className="text-[11px] font-bold text-brand-dark" style={{ flexShrink: 1, paddingRight: 8 }}>
                        {d.label ?? d.source}
                        {d.from || d.to ? `  ${d.from ? (d.source === "OD request" ? dmy(d.from) : d.from) : "—"} – ${d.to ? (d.source === "OD request" ? dmy(d.to) : d.to) : "—"}` : ""}
                        {d.minutes != null ? `  (${d.minutes} min)` : ""}
                        {d.note ? `\n${d.note}` : ""}
                      </Text>
                      {d.amountInr != null ? (
                        <Text className={`text-[11px] font-black ${d.amountInr > 0 ? "text-rose-600" : "text-brand-muted"}`}>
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
          <View className="flex-row items-center justify-between px-5 py-3 border-t border-slate-100 bg-[#FAF9FE]">
            <Text className="text-[12px] font-black text-brand-dark uppercase">Total</Text>
            <Text className="text-[14px] font-black text-brand-primary">{totalText}</Text>
          </View>
        </View>
      </View>
    </Modal>
  );
}

// ---------------------------------------------------------------------------------------------------------

function HeadCell({ width, children, align = "center" }: { width: number; children: React.ReactNode; align?: "center" | "left" }) {
  return (
    <View
      style={{
        width,
        height: HEAD_H,
        justifyContent: "center",
        alignItems: align === "center" ? "center" : "flex-start",
        paddingHorizontal: 8,
        borderRightWidth: 1,
        borderRightColor: "#EEECFA",
      }}
    >
      {children}
    </View>
  );
}

function RegisterTable({
  dates,
  rows,
  onOpenHistory,
}: {
  dates: DateCol[];
  rows: RegisterRow[];
  onOpenHistory: (row: RegisterRow, type: HistoryType) => void;
}) {
  const rowBg = (i: number) => (i % 2 === 0 ? "#FFFFFF" : "#FBFAFE");

  return (
    <View style={{ flexDirection: "row" }}>
      {/* Pinned: Emp ID + Name */}
      <View style={{ width: PIN_W, borderRightWidth: 1, borderRightColor: "#E4E2F0" }}>
        <View style={{ height: HEAD_H, justifyContent: "center", paddingHorizontal: 12, backgroundColor: "#F1EFFC" }}>
          <Text className="text-[10px] font-black text-brand-dark uppercase">Emp ID / Name</Text>
        </View>
        {rows.map((r, i) => (
          <View key={r.empId} style={{ height: ROW_H, justifyContent: "center", paddingHorizontal: 12, backgroundColor: rowBg(i), borderTopWidth: 1, borderTopColor: "#F0EFF6" }}>
            <Text className="text-[11px] font-black text-brand-primary" numberOfLines={1}>
              {r.empId}
              {!r.active ? <Text className="text-[9px] font-bold text-rose-500">  (inactive)</Text> : null}
            </Text>
            <Text className="text-[11px] font-bold text-brand-dark" numberOfLines={1}>
              {r.name}
            </Text>
          </View>
        ))}
      </View>

      {/* Scrolls sideways: department, days, totals */}
      <ScrollView horizontal showsHorizontalScrollIndicator>
        <View>
          <View style={{ flexDirection: "row", backgroundColor: "#F1EFFC" }}>
            <HeadCell width={DEPT_W} align="left">
              <Text className="text-[10px] font-black text-brand-dark uppercase">Department</Text>
            </HeadCell>
            {dates.map((d) => {
              const weekend = d.day === "Sun";
              return (
                <HeadCell key={d.date} width={DAY_W}>
                  <Text className={`text-[10px] font-black ${d.holiday ? "text-indigo-700" : weekend ? "text-slate-400" : "text-brand-dark"}`}>
                    {dmy(d.date).slice(0, 5)}
                  </Text>
                  <Text className={`text-[9px] font-bold ${d.holiday ? "text-indigo-500" : "text-brand-muted"}`}>{d.holiday ? "Holiday" : d.day}</Text>
                </HeadCell>
              );
            })}
            {TOTALS.map((t) => (
              <HeadCell key={t.key} width={TOTAL_W}>
                <Text className="text-[9px] font-black text-brand-dark text-center">{t.label}</Text>
              </HeadCell>
            ))}
          </View>

          {rows.map((r, i) => (
            <View key={r.empId} style={{ flexDirection: "row", height: ROW_H, backgroundColor: rowBg(i), borderTopWidth: 1, borderTopColor: "#F0EFF6" }}>
              <View style={{ width: DEPT_W, justifyContent: "center", paddingHorizontal: 8, borderRightWidth: 1, borderRightColor: "#F0EFF6" }}>
                <Text className="text-[11px] font-bold text-brand-muted" numberOfLines={1}>
                  {r.department || "—"}
                </Text>
              </View>
              {dates.map((d) => {
                const code = r.days[d.date] ?? "-";
                const [bg, fg] = CODE_STYLE[code] ?? ["#F8FAFC", "#475569"];
                return (
                  <View key={d.date} style={{ width: DAY_W, alignItems: "center", justifyContent: "center", borderRightWidth: 1, borderRightColor: "#F0EFF6" }}>
                    <View style={{ minWidth: 40, paddingHorizontal: 5, paddingVertical: 3, borderRadius: 6, backgroundColor: bg, alignItems: "center" }}>
                      <Text style={{ fontSize: 10, fontWeight: "800", color: fg }}>{code}</Text>
                    </View>
                  </View>
                );
              })}
              {TOTALS.map((t) => {
                const v = Number(r[t.key] ?? 0);
                const text = t.money ? (v > 0 ? `₹${v.toLocaleString("en-IN")}` : "0") : fmtNum(v);
                const cell = { width: TOTAL_W, alignItems: "center" as const, justifyContent: "center" as const, borderRightWidth: 1, borderRightColor: "#F0EFF6" };
                // Penalty / OT / OD: tap to see the days behind the number
                if (t.history && v > 0) {
                  const type = t.history;
                  return (
                    <TouchableOpacity key={t.key} style={cell} onPress={() => onOpenHistory(r, type)} accessibilityRole="button" accessibilityLabel={`${HISTORY_TITLE[type]} of ${r.name}`}>
                      <View style={{ paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6, backgroundColor: "#F1EFFC" }}>
                        <Text className="text-[12px] font-black text-brand-primary" style={{ textDecorationLine: "underline" }}>
                          {text}
                        </Text>
                      </View>
                    </TouchableOpacity>
                  );
                }
                return (
                  <View key={t.key} style={cell}>
                    <Text className={`text-[12px] font-black ${t.key === "totalAbsent" && v > 0 ? "text-rose-600" : "text-brand-dark"}`}>{text}</Text>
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

function Legend({ legend }: { legend: Record<string, string> }) {
  return (
    <View className="bg-white border border-brand-border rounded-2xl p-4">
      <Text className="text-[11px] font-black text-brand-dark uppercase tracking-wider mb-3">Legend</Text>
      <View className="flex-row flex-wrap" style={{ gap: 10 }}>
        {Object.entries(legend).map(([code, label]) => {
          const [bg, fg] = CODE_STYLE[code] ?? ["#F8FAFC", "#475569"];
          return (
            <View key={code} className="flex-row items-center" style={{ gap: 6, minWidth: 210 }}>
              <View style={{ minWidth: 46, paddingHorizontal: 5, paddingVertical: 3, borderRadius: 6, backgroundColor: bg === "transparent" ? "#F8FAFC" : bg, alignItems: "center" }}>
                <Text style={{ fontSize: 10, fontWeight: "800", color: fg }}>{code}</Text>
              </View>
              <Text className="text-[11px] font-semibold text-brand-muted">{label}</Text>
            </View>
          );
        })}
      </View>
    </View>
  );
}
