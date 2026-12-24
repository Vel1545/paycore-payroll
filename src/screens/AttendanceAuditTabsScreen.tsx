// Daily Attendance (admin): one date at a time.
//   Toolbar (date · search · department) -> summary tiles (tap = filter) -> missed check-out alert
//   -> Attendance / Leaves / Claims register with row actions:
//        Adjust day (check-out, penalty, emergency OT, emergency OD) and one-shot check-out approval for many people.
// Date ranges / whole months are on the Monthly Attendance page.
import React, { useState, useEffect, useMemo, useRef } from "react";
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import {
  View,
  Keyboard,
  ScrollView,
  TouchableOpacity,
  Pressable,
  TextInput,
  ActivityIndicator,
  Platform,
  Modal,
  Alert,
} from "react-native";
import SourceBadge, { normalizeSource } from "../components/SourceBadge";
import {
  AlarmClock,
  AlertTriangle,
  Building2,
  Calculator,
  CalendarOff,
  CheckSquare,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Clock,
  Coffee,
  Download,
  IndianRupee,
  MapPin,
  Pencil,
  Search,
  Square,
  Timer,
  Briefcase,
  UserCheck,
  Users,
  UserX,
  X,
} from "lucide-react-native";
import { BASE_HOST } from "../constants/config";
import { authHeaders } from "../services/apiAuth";
import { formatINR } from "../utils/currency";
import { useResponsive } from "../hooks/useResponsive";
import { Text } from "../components/ui/AppText";
import ScreenContainer from "../components/ScreenContainer";
import { DashboardHeroControls } from "../components/adminHub/OverallDashboard";
import { LinearGradient } from "expo-linear-gradient";
import { SafeAreaView } from "react-native-safe-area-context";
import { alpha, useBrand } from "../theme/brandTheme";
import { finish, RADIUS } from "../theme/finish";
import { fontFamilyFor } from "../theme/fonts";
import { useTabBarSpace } from "../hooks/useTabBarSpace";
import {
  AttendanceRow,
  adminEmpId,
  hasTime,
  inr,
  isLate,
  liveState,
  minutesLabel,
  notify,
  statusMeta,
  to12h,
  useThemedC,
} from "../components/dailyAttendance/shared";
import { Button, KpiTile, Pill, Segmented } from "../components/dailyAttendance/ui";
import BulkCheckoutModal from "../components/dailyAttendance/BulkCheckoutModal";
import DayAdjustModal from "../components/dailyAttendance/DayAdjustModal";

type TabType = "ATTENDANCE" | "LEAVE" | "CLAIMS";
type LeaveFilterType = "ALL" | "PERMISSION" | "HALF_DAY" | "FULL_DAY";
type QuickFilter = "ALL" | "PRESENT" | "LATE" | "HALF_DAY" | "ON_DUTY" | "ABSENT" | "OFF" | "MISSING_OUT";

const PAGE_SIZE = 100; // records shown per page
const LEAVE_CATEGORIES: LeaveFilterType[] = ["ALL", "PERMISSION", "HALF_DAY", "FULL_DAY"];
// statuses the Excel export can filter by on the server
const SERVER_STATUSES: QuickFilter[] = ["PRESENT", "ABSENT", "ON_DUTY", "HALF_DAY"];

const ALL_COLUMNS = [
  { id: "date", label: "Date" },
  { id: "empId", label: "Emp ID" },
  { id: "empName", label: "Employee Name" },
  { id: "department", label: "Department" },
  { id: "status", label: "Status" },
  { id: "checkIn", label: "Check In" },
  { id: "checkOut", label: "Check Out" },
  { id: "punchSource", label: "Punch Source (Biometric / Phone)" },
  { id: "workedHours", label: "Worked Hours" },
  { id: "breaks", label: "Breaks Summary" },
  { id: "breakHistory", label: "Break History (each break)" },
  { id: "otMinutes", label: "OT Minutes" },
  { id: "penaltyHours", label: "Penalty Hours" },
  { id: "penaltyInr", label: "Penalty Amount" },
  { id: "penaltyDetails", label: "Penalty Details (late / early exit / break)" },
];

// ---------------------------------------------------------------------------
// Date helpers
// ---------------------------------------------------------------------------
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

const formatDateToISO = (date: Date): string => {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
};

const DAY_PRESETS = [
  { key: "TODAY", label: "Today", offset: 0 },
  { key: "YESTERDAY", label: "Yesterday", offset: -1 },
] as const;

const addDays = (d: Date, n: number) => {
  const x = startOfDay(d);
  x.setDate(x.getDate() + n);
  return x;
};

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const longDate = (d: Date) => `${WEEKDAYS[d.getDay()]}, ${String(d.getDate()).padStart(2, "0")} ${MONTHS_SHORT[d.getMonth()]} ${d.getFullYear()}`;

const initials = (name?: string) =>
  String(name || "?")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p.charAt(0).toUpperCase())
    .join("") || "?";

// Colour of each summary card: fg = strip / number / label, bg = soft card fill
const TONES = {
  employees: { fg: "#4F46E5", bg: "#EEF2FF" },   // indigo
  present: { fg: "#059669", bg: "#ECFDF5" },     // emerald
  late: { fg: "#EA580C", bg: "#FFF7ED" },        // orange
  halfDay: { fg: "#CA8A04", bg: "#FEFCE8" },     // yellow
  onDuty: { fg: "#7C3AED", bg: "#F5F3FF" },      // violet
  absent: { fg: "#DC2626", bg: "#FEF2F2" },      // red
  off: { fg: "#475569", bg: "#F8FAFC" },         // slate
  noCheckout: { fg: "#D97706", bg: "#FFFBEB" },  // amber
  penalty: { fg: "#BE123C", bg: "#FFF1F2" },     // rose
};

// Table column widths (attendance register)
const COL = { chk: 44, emp: 240, dept: 150, shift: 130, status: 160, in: 120, out: 130, worked: 96, breaks: 100, otod: 110, penalty: 110, action: 110 };
const TABLE_W = Object.values(COL).reduce((a, b) => a + b, 0) + 32;

const webNoOutline: any = Platform.OS === "web" ? { outlineStyle: "none" } : null;

// ---------------------------------------------------------------------------
// Pagination bar (outside the sideways-scrolling table, so it never scrolls away)
// ---------------------------------------------------------------------------
function PaginationBar({
  page,
  totalPages,
  total,
  pageSize,
  onChange,
}: {
  page: number;
  totalPages: number;
  total: number;
  pageSize: number;
  onChange: (p: number) => void;
}) {
  const C = useThemedC();
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  const atStart = page <= 1;
  const atEnd = page >= totalPages;
  const btn = (disabled: boolean) => ({
    width: 36, height: 36, borderRadius: 11, borderWidth: 1, alignItems: "center" as const, justifyContent: "center" as const,
    borderColor: disabled ? C.border : C.borderStrong, backgroundColor: disabled ? C.canvas : C.surface,
  });

  return (
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingVertical: 12, borderTopWidth: 1, borderTopColor: C.border }}>
      <Text style={{ fontSize: 12, color: C.muted }}>
        Showing <Text style={{ fontWeight: "700", color: C.ink }}>{from}–{to}</Text> of <Text style={{ fontWeight: "700", color: C.ink }}>{total}</Text>
        {totalPages > 1 ? `  ·  Page ${page} of ${totalPages}` : ""}
      </Text>
      {totalPages > 1 && (
        <View style={{ flexDirection: "row", gap: 6 }}>
          <TouchableOpacity disabled={atStart} onPress={() => onChange(1)} style={btn(atStart)}>
            <ChevronsLeft size={15} color={atStart ? "#CBD5E1" : C.primary} />
          </TouchableOpacity>
          <TouchableOpacity disabled={atStart} onPress={() => onChange(page - 1)} style={btn(atStart)}>
            <ChevronLeft size={15} color={atStart ? "#CBD5E1" : C.primary} />
          </TouchableOpacity>
          <TouchableOpacity disabled={atEnd} onPress={() => onChange(page + 1)} style={btn(atEnd)}>
            <ChevronRight size={15} color={atEnd ? "#CBD5E1" : C.primary} />
          </TouchableOpacity>
          <TouchableOpacity disabled={atEnd} onPress={() => onChange(totalPages)} style={btn(atEnd)}>
            <ChevronsRight size={15} color={atEnd ? "#CBD5E1" : C.primary} />
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
}

// Summary tile: tap to filter the register
function HeadCell({ w, children, align = "left" }: { w: number; children?: React.ReactNode; align?: "left" | "right" | "center" }) {
  const C = useThemedC();
  return (
    <View style={{ width: w, paddingHorizontal: 8, alignItems: align === "left" ? "flex-start" : align === "right" ? "flex-end" : "center" }}>
      {typeof children === "string" ? (
        <Text style={{ fontSize: 11, fontWeight: "700", color: C.muted, textTransform: "uppercase", letterSpacing: 0.4 }}>{children}</Text>
      ) : (
        children
      )}
    </View>
  );
}

function Cell({ w, children, align = "left" }: { w: number; children: React.ReactNode; align?: "left" | "right" | "center" }) {
  return (
    <View style={{ width: w, paddingHorizontal: 8, justifyContent: "center", alignItems: align === "left" ? "flex-start" : align === "right" ? "flex-end" : "center" }}>
      {children}
    </View>
  );
}

export default function AttendanceAuditTabsScreen({ navigation, route }: any) {
  const { isWebDesktop, isMobile } = useResponsive();
  const C = useThemedC();
  const bt = useBrand();
  const f = finish(bt);
  const tabSpace = useTabBarSpace();
  // Global filters: ONE day (opens on today). From / to stay the same date for the API calls.
  const [selectedDate, setSelectedDate] = useState<Date>(() => startOfDay(new Date()));
  // Opened from the Reports Hub ("Go to") with { date: "2026-11-05" }: show that day, then forget the param
  const paramDate: string | undefined = route?.params?.date;
  useEffect(() => {
    if (!paramDate || !/^\d{4}-\d{2}-\d{2}$/.test(paramDate)) return;
    const [y, m, d] = paramDate.split("-").map(Number);
    setSelectedDate(new Date(y, m - 1, d));
    navigation?.setParams?.({ date: undefined });
  }, [paramDate, navigation]);
  const fromDate = selectedDate;
  const toDate = selectedDate;
  const [selectedDept, setSelectedDept] = useState("ALL");
  const [deptPickerOpen, setDeptPickerOpen] = useState(false);
  const [empIdInput, setEmpIdInput] = useState("");
  const [appliedEmp, setAppliedEmp] = useState("");
  const [directory, setDirectory] = useState<{ empId: string; empName: string }[]>([]);
  const [quickFilter, setQuickFilter] = useState<QuickFilter>("ALL");
  // punch source filter: a day matches when its check-in or check-out came from that source
  const [selectedSource, setSelectedSource] = useState<"ALL" | "BIOMETRIC" | "PHONE">("ALL");

  const [activeTab, setActiveTab] = useState<TabType>("ATTENDANCE");
  const [selectedLeaveCategory, setSelectedLeaveCategory] = useState<LeaveFilterType>("ALL");

  // Pagination
  const [page, setPage] = useState(1);
  const scrollRef = useRef<ScrollView>(null);
  const tableTop = useRef(0);
  const sectionsTop = useRef(0); // y of the block that holds the register (the table measures itself inside it)

  // Cell history popups
  const [modalType, setModalType] = useState<"PUNCH" | "BREAK" | "PENALTY" | null>(null);
  const [selectedRecord, setSelectedRecord] = useState<any>(null);

  // Admin actions
  const [adjustRow, setAdjustRow] = useState<AttendanceRow | null>(null);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [picked, setPicked] = useState<Record<string, boolean>>({});

  // Excel export
  const [isExportModalVisible, setIsExportModalVisible] = useState(false);
  const [selectedColumns, setSelectedColumns] = useState<string[]>([
    "date", "empId", "empName", "department", "status", "checkIn", "checkOut", "workedHours", "breaks", "breakHistory",
  ]);
  const [isExporting, setIsExporting] = useState(false);
  const [allEmployees, setAllEmployees] = useState<{ empId: string; empName: string }[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);

  // Data
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [auditData, setAuditData] = useState<any>({ attendanceList: [], leaveList: [], claimList: [] });
  const [availableDepartments, setAvailableDepartments] = useState<string[]>(["ALL"]);
  const reqId = useRef(0);

  const fetchAuditData = async () => {
    const my = ++reqId.current;
    setIsLoading(true);
    setLoadError(null);
    try {
      const fromStr = formatDateToISO(fromDate);
      const toStr = formatDateToISO(toDate);
      const url =
        `${BASE_HOST}/api/attendance/audit-summary?fromDate=${fromStr}&toDate=${toStr}` +
        `&empId=${encodeURIComponent(appliedEmp || "ALL")}&department=${encodeURIComponent(selectedDept)}`;
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      if (my !== reqId.current) return; // a newer search already started: ignore this old answer
      setAuditData(json);
      setPicked({});

      setAllEmployees((prev) => {
        const map = new Map<string, string>();
        prev.forEach((e) => map.set(e.empId, e.empName));
        [...(json.attendanceList || []), ...(json.leaveList || [])].forEach((row: any) => {
          if (row.empId && row.empId !== "ALL") map.set(row.empId, row.empName || row.empId);
        });
        return Array.from(map.entries()).map(([empId, empName]) => ({ empId, empName }));
      });

      setAvailableDepartments((prev) => {
        const set = new Set(prev);
        set.add("ALL");
        [...(json.attendanceList || []), ...(json.leaveList || []), ...(json.claimList || [])].forEach((row: any) => {
          if (row.department && row.department.trim()) set.add(row.department.trim());
        });
        return Array.from(set);
      });
    } catch (err) {
      if (my === reqId.current) {
        console.warn("Failed to fetch audit data:", err);
        setLoadError("Could not load the attendance. Check the connection and try again.");
      }
    } finally {
      if (my === reqId.current) setIsLoading(false);
    }
  };

  // All employees (not only those in the current result) for the suggestions
  useEffect(() => {
    (async () => {
      try {
        const res = await fetch(`${BASE_HOST}/api/admin/users`);
        if (!res.ok) return;
        const data = await res.json();
        if (Array.isArray(data)) {
          setDirectory(
            data.filter((u: any) => u?.empId).map((u: any) => ({ empId: u.empId, empName: u.fullName || u.userName || u.empId }))
          );
        }
      } catch {
        /* suggestions fall back to the employees seen in the results */
      }
    })();
  }, []);

  const suggestionPool = useMemo(() => {
    const map = new Map<string, string>();
    directory.forEach((e) => map.set(e.empId, e.empName));
    allEmployees.forEach((e) => {
      if (!map.has(e.empId)) map.set(e.empId, e.empName);
    });
    return Array.from(map.entries()).map(([empId, empName]) => ({ empId, empName }));
  }, [directory, allEmployees]);

  const filteredSuggestions = useMemo(() => {
    const q = empIdInput.trim().toLowerCase();
    if (!q) return [];
    return suggestionPool.filter((e) => e.empId.toLowerCase().includes(q) || e.empName.toLowerCase().includes(q)).slice(0, 6);
  }, [suggestionPool, empIdInput]);

  const appliedLabel = useMemo(() => {
    if (!appliedEmp) return "";
    const hit = suggestionPool.find((e) => e.empId.toLowerCase() === appliedEmp.toLowerCase());
    return hit ? `${hit.empName} (${hit.empId})` : appliedEmp;
  }, [appliedEmp, suggestionPool]);

  const applySearch = (value: string) => {
    setEmpIdInput(value);
    setAppliedEmp(value.trim());
    setShowSuggestions(false);
    Keyboard.dismiss();
  };

  const clearSearch = () => {
    setEmpIdInput("");
    setAppliedEmp("");
    setShowSuggestions(false);
  };

  // ----- the selected day -----
  const fromIso = formatDateToISO(fromDate);
  const toIso = formatDateToISO(toDate);
  const todayStart = startOfDay(new Date());
  const isToday = fromIso === formatDateToISO(todayStart);
  const activePreset = DAY_PRESETS.find((p) => formatDateToISO(addDays(todayStart, p.offset)) === fromIso)?.key ?? "";

  const applyPreset = (key: string) => {
    const p = DAY_PRESETS.find((x) => x.key === key);
    setSelectedDate(addDays(new Date(), p ? p.offset : 0));
  };

  const shiftDay = (by: number) => {
    const next = addDays(selectedDate, by);
    setSelectedDate(next > todayStart ? todayStart : next);
  };

  const isFiltered =
    appliedEmp !== "" || selectedDept !== "ALL" || quickFilter !== "ALL" || selectedSource !== "ALL" || selectedLeaveCategory !== "ALL" || activePreset !== "TODAY";

  const resetAllFilters = () => {
    clearSearch();
    setSelectedDept("ALL");
    setQuickFilter("ALL");
    setSelectedSource("ALL");
    setSelectedLeaveCategory("ALL");
    applyPreset("TODAY");
  };

  useEffect(() => {
    fetchAuditData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fromIso, selectedDept, appliedEmp]);

  // ----- attendance rows, summary and filters -----
  const allRows: AttendanceRow[] = auditData.attendanceList || [];
  const now = new Date();

  const summary = useMemo(() => {
    const s = { total: allRows.length, PRESENT: 0, LATE: 0, HALF_DAY: 0, ON_DUTY: 0, ABSENT: 0, OFF: 0, MISSING_OUT: 0, ON_SHIFT: 0, penalty: 0 };
    for (const r of allRows) {
      const st = String(r.status || "").toUpperCase();
      if (st === "PRESENT") s.PRESENT++;
      else if (st === "HALF_DAY") s.HALF_DAY++;
      else if (st === "ON_DUTY") s.ON_DUTY++;
      else if (st === "WEEK_OFF" || st === "HOLIDAY") s.OFF++;
      else if (st === "ABSENT") s.ABSENT++;
      if (isLate(r)) s.LATE++;
      const live = liveState(r, now);
      if (live === "MISSING_OUT") s.MISSING_OUT++;
      if (live === "ON_SHIFT") s.ON_SHIFT++;
      s.penalty += Number(r.penaltyInr) || 0;
    }
    return s;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auditData.attendanceList]);

  const missingRows = useMemo(() => allRows.filter((r) => liveState(r) === "MISSING_OUT"), [auditData.attendanceList]); // eslint-disable-line react-hooks/exhaustive-deps

  const matchesQuick = (r: AttendanceRow) => {
    const st = String(r.status || "").toUpperCase();
    switch (quickFilter) {
      case "ALL": return true;
      case "LATE": return isLate(r);
      case "OFF": return st === "WEEK_OFF" || st === "HOLIDAY";
      case "MISSING_OUT": return liveState(r) === "MISSING_OUT";
      default: return st === quickFilter;
    }
  };

  const filteredAttendanceList = useMemo(() => {
    return allRows.filter((item) => {
      if (!matchesQuick(item)) return false;
      if (selectedSource === "ALL") return true;
      const srcs = [item.checkInSource, item.checkOutSource].filter(Boolean).map((x) => normalizeSource(x as string));
      return srcs.includes(selectedSource);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auditData.attendanceList, quickFilter, selectedSource]);

  const filteredLeaves = useMemo(() => {
    return (auditData.leaveList || []).filter((item: any) => selectedLeaveCategory === "ALL" || item.category === selectedLeaveCategory);
  }, [auditData.leaveList, selectedLeaveCategory]);

  const claimList: any[] = auditData.claimList || [];

  // ----- pagination -----
  const activeTotal =
    activeTab === "ATTENDANCE" ? filteredAttendanceList.length : activeTab === "LEAVE" ? filteredLeaves.length : claimList.length;
  const totalPages = Math.max(1, Math.ceil(activeTotal / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageStart = (safePage - 1) * PAGE_SIZE;

  const pagedAttendance = useMemo(() => filteredAttendanceList.slice(pageStart, pageStart + PAGE_SIZE), [filteredAttendanceList, pageStart]);
  const pagedLeaves = useMemo(() => filteredLeaves.slice(pageStart, pageStart + PAGE_SIZE), [filteredLeaves, pageStart]);
  const pagedClaims = useMemo(() => claimList.slice(pageStart, pageStart + PAGE_SIZE), [claimList, pageStart]);

  useEffect(() => {
    setPage(1);
  }, [activeTab, fromIso, selectedDept, appliedEmp, quickFilter, selectedSource, selectedLeaveCategory]);

  const goToPage = (p: number) => {
    setPage(Math.min(Math.max(1, p), totalPages));
    scrollRef.current?.scrollTo({ y: Math.max(0, tableTop.current - 8), animated: true });
  };

  // ----- selection for the one-shot check-out approval (only rows without a check-out) -----
  const pickedIds = Object.keys(picked).filter((k) => picked[k]);
  const pageMissing = pagedAttendance.filter((r) => liveState(r) === "MISSING_OUT");
  const allPagePicked = pageMissing.length > 0 && pageMissing.every((r) => picked[r.empId]);
  const togglePick = (id: string) => setPicked((p) => ({ ...p, [id]: !p[id] }));
  const togglePageAll = () =>
    setPicked((p) => {
      const n = { ...p };
      pageMissing.forEach((r) => (n[r.empId] = !allPagePicked));
      return n;
    });

  const openHistory = (row: any, type: "PUNCH" | "BREAK" | "PENALTY") => {
    setSelectedRecord(row);
    setModalType(type);
  };
  const handleCloseModal = () => {
    setModalType(null);
    setSelectedRecord(null);
  };

  const toggleColumn = (colId: string) =>
    setSelectedColumns((prev) => (prev.includes(colId) ? prev.filter((id) => id !== colId) : [...prev, colId]));

  const exportStatus = SERVER_STATUSES.includes(quickFilter) ? quickFilter : "ALL";

  const handleExportExcel = async () => {
    if (selectedColumns.length === 0) {
      notify("Choose columns", "Please select at least one column to export.");
      return;
    }
    setIsExporting(true);
    try {
      const fileName = `daily_attendance_${fromIso}.xlsx`;
      // The whole day (not only the page on screen): rows grouped by department, department-wise totals at the bottom
      const url =
        `${BASE_HOST}/api/admin/reports/attendance/export-excel?fromDate=${fromIso}&toDate=${toIso}` +
        `&empId=${encodeURIComponent(appliedEmp || "ALL")}&department=${encodeURIComponent(selectedDept)}` +
        `&status=${exportStatus}&columns=${selectedColumns.join(",")}`;

      if (Platform.OS === "web") {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const blob = await res.blob();
        const link = document.createElement("a");
        link.href = window.URL.createObjectURL(blob);
        link.setAttribute("download", fileName);
        document.body.appendChild(link);
        link.click();
        link.remove();
      } else {
        const downloadResult = await FileSystem.downloadAsync(url, `${FileSystem.documentDirectory}${fileName}`, { headers: authHeaders() });
        if (downloadResult.status !== 200) throw new Error(`HTTP ${downloadResult.status}`);
        if (await Sharing.isAvailableAsync()) {
          await Sharing.shareAsync(downloadResult.uri, {
            mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            dialogTitle: "Save Daily Attendance",
          });
        }
      }
      setIsExportModalVisible(false);
    } catch (err) {
      console.error("Export failed:", err);
      notify("Download failed", "Could not create the Excel file. Please try again.");
    } finally {
      setIsExporting(false);
    }
  };

  // ---- Recalculate: re-run minutes / status / pay day for the selected day with the current rules ----
  const [isRecalculating, setIsRecalculating] = useState(false);

  const runRecalculate = async () => {
    setIsRecalculating(true);
    try {
      const me = await adminEmpId();
      const res = await fetch(
        `${BASE_HOST}/api/admin/attendance/recompute?from=${fromIso}&to=${toIso}` +
          `&empId=${encodeURIComponent(appliedEmp || "ALL")}&adminEmpId=${encodeURIComponent(me)}`,
        { method: "POST" },
      );
      const data: any = await res.json().catch(() => ({}));
      if (!res.ok) {
        notify("Recalculate failed", data?.message || `Server error (${res.status}).`);
        return;
      }
      const errors: string[] = Array.isArray(data.errors) ? data.errors : [];
      notify(
        "Recalculation finished",
        `Days checked: ${data.daysChecked ?? 0}\n` +
          `Days updated: ${data.daysChanged ?? 0}\n` +
          `Status changed (e.g. Half day → Present): ${data.statusChanged ?? 0}\n` +
          `Salaries recalculated: ${data.salariesRecalculated ?? 0}` +
          (data.skippedPaidMonthDays ? `\nSkipped (month already PAID): ${data.skippedPaidMonthDays} day(s)` : "") +
          (errors.length ? `\n\nProblems (${errors.length}):\n${errors.slice(0, 5).join("\n")}` : ""),
      );
      fetchAuditData();
    } catch {
      notify("Recalculate failed", "Could not reach the server. Please try again.");
    } finally {
      setIsRecalculating(false);
    }
  };

  const confirmRecalculate = () => {
    if (isRecalculating) return;
    const who = appliedEmp ? `employee ${appliedEmp}` : "ALL employees";
    const msg =
      `Recalculate worked minutes, late penalty, attendance status and pay day for ${who} ` +
      `on ${longDate(selectedDate)} with the current rules?\n\n` +
      `Days edited by hand and PAID months are not changed. Salaries of the affected months are recalculated.`;
    if (Platform.OS === "web") {
      if (window.confirm(msg)) runRecalculate();
      return;
    }
    Alert.alert("Recalculate attendance", msg, [
      { text: "Cancel", style: "cancel" },
      { text: "Recalculate", onPress: runRecalculate },
    ]);
  };

  const goBack = () => (navigation?.canGoBack?.() ? navigation.goBack() : navigation?.navigate("Home"));
  const pct = (n: number) => (summary.total ? `${Math.round((n * 100) / summary.total)}% of ${summary.total}` : "—");
  const quickLabel: Record<QuickFilter, string> = {
    ALL: "All employees", PRESENT: "Present", LATE: "Late arrivals", HALF_DAY: "Half day", ON_DUTY: "On duty",
    ABSENT: "Absent", OFF: "Week off / Holiday", MISSING_OUT: "Missing check-out",
  };
  const toggleQuick = (f: QuickFilter) => setQuickFilter((cur) => (cur === f ? "ALL" : f));

  const wide = isWebDesktop;
  const glass = { borderWidth: 1, borderColor: "rgba(255,255,255,0.2)", backgroundColor: "rgba(255,255,255,0.10)" };
  const inputFont = { fontFamily: fontFamilyFor(bt.font, "600"), fontWeight: "normal" as const };

  // ================= Header: title, recalculate, day controls (same as the Overall dashboard) =================
  const backBtn = (
    <Pressable onPress={goBack} accessibilityRole="button" accessibilityLabel="Go back"
      style={(s: any) => [{ width: wide ? 48 : 44, height: wide ? 48 : 44, borderRadius: 15, alignItems: "center", justifyContent: "center" }, glass, s.hovered ? { backgroundColor: "rgba(255,255,255,0.18)" } : null]}>
      <ChevronLeft size={20} color="#FFFFFF" />
    </Pressable>
  );
  const recalcBtn = (
    <Pressable onPress={confirmRecalculate} disabled={isRecalculating} accessibilityRole="button" accessibilityLabel={isRecalculating ? "Recalculating…" : "Recalculate"}
      style={(s: any) => [{ height: wide ? 46 : 44, width: wide ? undefined : 44, paddingHorizontal: wide ? 16 : 0, borderRadius: 14, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7 },
        glass, s.hovered ? { backgroundColor: "rgba(255,255,255,0.18)" } : null]}>
      {isRecalculating ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Calculator size={16} color="#FFFFFF" />}
      {wide ? <Text style={{ fontSize: 13.5, fontWeight: "700", color: "#FFFFFF" }}>{isRecalculating ? "Recalculating…" : "Recalculate"}</Text> : null}
    </Pressable>
  );
  const heroTitle = (
    <View style={{ flex: 1, minWidth: 0 }}>
      <Text style={{ fontSize: wide ? 30 : 26, lineHeight: wide ? 36 : 32, fontWeight: "800", letterSpacing: -0.6, color: "#FFFFFF" }} numberOfLines={1}>Daily attendance</Text>
      <Text style={{ fontSize: 13.5, fontWeight: "600", color: "rgba(255,255,255,0.78)", marginTop: 2 }} numberOfLines={1}>
        {wide ? "Attendance, check-outs, penalties, OT & OD · one day at a time" : "Check-outs, penalties, OT & OD"}
      </Text>
    </View>
  );
  const hero = (
    <LinearGradient colors={f.heroGradient} locations={[0, 0.55, 1]} start={{ x: 0.15, y: 0 }} end={{ x: 0.85, y: 1 }}
      style={wide
        ? { borderRadius: 28, paddingTop: 26, paddingBottom: 104, paddingHorizontal: 26, overflow: "hidden" }
        : { paddingTop: 14, paddingBottom: 92, paddingHorizontal: 18, borderBottomLeftRadius: 30, borderBottomRightRadius: 30, overflow: "hidden" }}>
      <LinearGradient pointerEvents="none" colors={[alpha(bt.accent, 0.24), alpha(bt.accent, 0)]} start={{ x: 1, y: 0 }} end={{ x: 0.5, y: 0.8 }}
        style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }} />
      {wide ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 16 }}>
          {backBtn}
          {heroTitle}
          {recalcBtn}
        </View>
      ) : (
        <>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            {backBtn}
            <View style={{ flex: 1 }} />
            {recalcBtn}
          </View>
          <View style={{ marginTop: 16 }}>{heroTitle}</View>
        </>
      )}
      <DashboardHeroControls
        date={selectedDate}
        onDateChange={(d) => setSelectedDate(startOfDay(d) > todayStart ? todayStart : startOfDay(d))}
        loading={isLoading}
        updatedAt={null}
        onRefresh={fetchAuditData}
        wide={wide}
      />
    </LinearGradient>
  );

  // ================= Floating card: employee search · department · active filters =================
  const toolbar = (
    <View style={[{ marginTop: wide ? -76 : -66, marginHorizontal: wide ? 18 : 16, padding: wide ? 16 : 14, borderRadius: RADIUS.card, backgroundColor: C.surface, zIndex: 10 }, f.float]}>
      <View style={{ flexDirection: wide ? "row" : "column", alignItems: wide ? "flex-start" : "stretch", gap: 10 }}>
        <View style={{ flex: wide ? 1 : undefined }}>
          <View style={{ flexDirection: "row", alignItems: "center", height: 48, borderWidth: 1, borderColor: C.borderStrong, borderRadius: 14, paddingHorizontal: 14, gap: 10, backgroundColor: C.canvas }}>
            <Search size={17} color={C.faint} />
            <TextInput
              value={empIdInput}
              onChangeText={(text) => {
                setEmpIdInput(text);
                setShowSuggestions(true);
              }}
              onFocus={() => setShowSuggestions(true)}
              onSubmitEditing={() => applySearch(empIdInput)}
              returnKeyType="search"
              autoCapitalize="none"
              autoCorrect={false}
              placeholder="Search employee name or ID"
              placeholderTextColor={C.faint}
              accessibilityLabel="Search employee"
              style={{ flex: 1, fontSize: 14, color: C.ink, ...inputFont, ...webNoOutline }}
            />
            {empIdInput.length > 0 && (
              <TouchableOpacity onPress={clearSearch} accessibilityLabel="Clear search">
                <X size={15} color={C.muted} />
              </TouchableOpacity>
            )}
          </View>
          {/* Suggestions: part of the layout (not floating), so every row can be tapped on Android */}
          {showSuggestions && filteredSuggestions.length > 0 && (
            <View style={{ marginTop: 6, borderWidth: 1, borderColor: C.border, borderRadius: 14, overflow: "hidden", backgroundColor: C.surface }}>
              {filteredSuggestions.map((item) => (
                <Pressable key={item.empId} onPress={() => applySearch(item.empId)}
                  style={(s: any) => ({ flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 12, paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: C.border, backgroundColor: s.hovered ? C.canvas : C.surface })}>
                  <View style={{ width: 32, height: 32, borderRadius: 11, backgroundColor: C.primarySoft, alignItems: "center", justifyContent: "center" }}>
                    <Text style={{ fontSize: 11.5, fontWeight: "800", color: C.primary }}>{initials(item.empName)}</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 13.5, fontWeight: "700", color: C.ink }} numberOfLines={1}>{item.empName}</Text>
                    <Text style={{ fontSize: 11.5, fontWeight: "500", color: C.muted }}>{item.empId}</Text>
                  </View>
                </Pressable>
              ))}
            </View>
          )}
        </View>

        {/* Department */}
        <Pressable onPress={() => setDeptPickerOpen(true)} accessibilityRole="button" accessibilityLabel="Department"
          style={(s: any) => ({ height: 48, borderWidth: 1, borderColor: selectedDept === "ALL" ? C.borderStrong : C.primary, borderRadius: 14, paddingHorizontal: 14, flexDirection: "row", alignItems: "center", gap: 9,
            backgroundColor: selectedDept === "ALL" ? (s.hovered ? C.border : C.canvas) : C.primarySoft, width: wide ? 250 : undefined })}>
          <Building2 size={16} color={selectedDept === "ALL" ? C.muted : C.primary} />
          <Text style={{ flex: 1, fontSize: 13.5, fontWeight: "700", color: selectedDept === "ALL" ? C.ink : C.primary }} numberOfLines={1}>
            {selectedDept === "ALL" ? "All departments" : selectedDept}
          </Text>
          <ChevronDown size={16} color={C.muted} />
        </Pressable>
      </View>

      {/* Active filters line */}
      <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8, marginTop: 12 }}>
        <Text style={{ fontSize: 12.5, fontWeight: "500", color: C.muted }}>
          Showing <Text style={{ fontWeight: "800", color: C.ink }}>{longDate(selectedDate)}</Text>. For a date range or a whole month, use{" "}
        </Text>
        <TouchableOpacity onPress={() => navigation?.navigate?.("MonthlyAttendance")}>
          <Text style={{ fontSize: 12.5, fontWeight: "800", color: C.primary, textDecorationLine: "underline" }}>Monthly Attendance</Text>
        </TouchableOpacity>
        {appliedEmp !== "" && <FilterChip label={`Employee: ${appliedLabel}`} onClear={clearSearch} />}
        {selectedDept !== "ALL" && <FilterChip label={`Department: ${selectedDept}`} onClear={() => setSelectedDept("ALL")} />}
        {quickFilter !== "ALL" && <FilterChip label={quickLabel[quickFilter]} onClear={() => setQuickFilter("ALL")} />}
        {selectedSource !== "ALL" && <FilterChip label={`Punch: ${selectedSource === "BIOMETRIC" ? "Biometric" : "Phone"}`} onClear={() => setSelectedSource("ALL")} />}
        {isFiltered && (
          <TouchableOpacity onPress={resetAllFilters} style={{ height: 28, paddingHorizontal: 11, borderRadius: 999, backgroundColor: C.dangerSoft, justifyContent: "center" }}>
            <Text style={{ fontSize: 12, fontWeight: "800", color: C.danger }}>Reset all</Text>
          </TouchableOpacity>
        )}
      </View>
    </View>
  );

  const pageBody = (
    <>
      {hero}
      {toolbar}
      <View
        style={{ paddingHorizontal: wide ? 0 : 16, marginTop: 18, gap: 16 }}
        onLayout={(e) => {
          sectionsTop.current = e.nativeEvent.layout.y;
        }}
      >

        {/* ================= 2. Summary tiles (tap = filter) ================= */}
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
          <KpiTile label="Employees" value={summary.total} hint={summary.ON_SHIFT ? `${summary.ON_SHIFT} still on shift` : "In this view"}
            icon={<Users size={14} color={TONES.employees.fg} />} compact={isMobile} basis={wide ? "18%" : undefined} tone={TONES.employees} active={quickFilter === "ALL"} onPress={() => setQuickFilter("ALL")} />
          <KpiTile label="Present" value={summary.PRESENT} hint={pct(summary.PRESENT)}
            icon={<UserCheck size={14} color={TONES.present.fg} />} compact={isMobile} basis={wide ? "18%" : undefined} tone={TONES.present} active={quickFilter === "PRESENT"} onPress={() => toggleQuick("PRESENT")} />
          <KpiTile label="Late" value={summary.LATE} hint="Late check-in"
            icon={<AlarmClock size={14} color={TONES.late.fg} />} compact={isMobile} basis={wide ? "18%" : undefined} tone={TONES.late} active={quickFilter === "LATE"} onPress={() => toggleQuick("LATE")} />
          <KpiTile label="Half day" value={summary.HALF_DAY} hint={pct(summary.HALF_DAY)}
            icon={<Timer size={14} color={TONES.halfDay.fg} />} compact={isMobile} basis={wide ? "18%" : undefined} tone={TONES.halfDay} active={quickFilter === "HALF_DAY"} onPress={() => toggleQuick("HALF_DAY")} />
          <KpiTile label="On duty" value={summary.ON_DUTY} hint={pct(summary.ON_DUTY)}
            icon={<Briefcase size={14} color={TONES.onDuty.fg} />} compact={isMobile} basis={wide ? "18%" : undefined} tone={TONES.onDuty} active={quickFilter === "ON_DUTY"} onPress={() => toggleQuick("ON_DUTY")} />
          <KpiTile label="Absent" value={summary.ABSENT} hint={pct(summary.ABSENT)}
            icon={<UserX size={14} color={TONES.absent.fg} />} compact={isMobile} basis={wide ? "18%" : undefined} tone={TONES.absent} active={quickFilter === "ABSENT"} onPress={() => toggleQuick("ABSENT")} />
          <KpiTile label="Week off / Hol." value={summary.OFF} hint={pct(summary.OFF)}
            icon={<CalendarOff size={14} color={TONES.off.fg} />} compact={isMobile} basis={wide ? "18%" : undefined} tone={TONES.off} active={quickFilter === "OFF"} onPress={() => toggleQuick("OFF")} />
          <KpiTile label="No check-out" value={summary.MISSING_OUT} hint="Needs action"
            icon={<Clock size={14} color={TONES.noCheckout.fg} />} compact={isMobile} basis={wide ? "18%" : undefined} tone={TONES.noCheckout} active={quickFilter === "MISSING_OUT"} onPress={() => toggleQuick("MISSING_OUT")} />
          <KpiTile label="Penalty" value={inr(summary.penalty)} hint="Total for the day"
            icon={<IndianRupee size={14} color={TONES.penalty.fg} />} compact={isMobile} basis={wide ? "18%" : undefined} tone={TONES.penalty} />
        </View>

        {/* ================= 3. Missed check-out alert ================= */}
        {missingRows.length > 0 && (
          <View style={{ flexDirection: isMobile ? "column" : "row", alignItems: isMobile ? "stretch" : "center", gap: 12, backgroundColor: "#FFF8E6", borderWidth: 1, borderColor: "#F6D88F", borderRadius: 20, padding: 16 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 12, flex: 1 }}>
              <View style={{ width: 42, height: 42, borderRadius: 14, backgroundColor: C.warnSoft, alignItems: "center", justifyContent: "center" }}>
                <AlertTriangle size={18} color={C.warn} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 14, fontWeight: "800", color: "#78350F" }}>
                  {missingRows.length} employee{missingRows.length === 1 ? "" : "s"} checked in but did not check out
                </Text>
                <Text style={{ fontSize: 12, color: "#92400E", marginTop: 2 }}>
                  Approve all of them at their shift end time in one step, or choose a custom time.
                </Text>
              </View>
            </View>
            <View style={{ flexDirection: "row", gap: 8 }}>
              <Button label="Show them" variant="secondary" onPress={() => { setActiveTab("ATTENDANCE"); setQuickFilter("MISSING_OUT"); }} />
              <Button label="Approve check-outs" onPress={() => { setPicked({}); setBulkOpen(true); }} icon={<Clock size={14} color="#FFFFFF" />} />
            </View>
          </View>
        )}

        {/* ================= 4. Register ================= */}
        <View
          style={[{ backgroundColor: C.surface, borderRadius: RADIUS.card, overflow: "hidden" }, f.card]}
          onLayout={(e) => {
            tableTop.current = sectionsTop.current + e.nativeEvent.layout.y;
          }}
        >
          {/* Tabs */}
          <View style={{ paddingHorizontal: 14, paddingTop: 14, paddingBottom: 2 }}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, alignSelf: "flex-start", maxWidth: "100%", borderRadius: 15, backgroundColor: C.canvas, borderWidth: 1, borderColor: C.border }}
            contentContainerStyle={{ gap: 4, padding: 4 }}>
            {([
              { key: "ATTENDANCE", label: "Attendance", count: allRows.length },
              { key: "LEAVE", label: "Leaves & permissions", count: auditData.leaveList?.length || 0 },
              { key: "CLAIMS", label: "Claims", count: claimList.length },
            ] as { key: TabType; label: string; count: number }[]).map((t) => {
              const on = activeTab === t.key;
              return (
                <Pressable key={t.key} onPress={() => setActiveTab(t.key)} accessibilityRole="tab" accessibilityState={{ selected: on }}
                  style={(s: any) => [{ height: 38, paddingHorizontal: 14, borderRadius: 11, flexDirection: "row", alignItems: "center", gap: 7, backgroundColor: on ? C.primary : s.hovered ? C.border : "transparent" }, on ? f.primaryGlow : null]}>
                  <Text style={{ fontSize: 13, fontWeight: on ? "800" : "700", color: on ? "#FFFFFF" : C.muted }}>{t.label}</Text>
                  <View style={{ minWidth: 22, paddingHorizontal: 7, paddingVertical: 1, borderRadius: 999, alignItems: "center", backgroundColor: on ? "rgba(255,255,255,0.22)" : C.surface }}>
                    <Text style={{ fontSize: 11, fontWeight: "800", color: on ? "#FFFFFF" : C.muted }}>{t.count}</Text>
                  </View>
                </Pressable>
              );
            })}
          </ScrollView>
          </View>

          {/* Tab toolbar */}
          {activeTab === "ATTENDANCE" && (
            <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 10, paddingHorizontal: 16, paddingVertical: 12 }}>
              <View>
                <Text style={{ fontSize: 15, fontWeight: "800", color: C.ink }}>{quickLabel[quickFilter]}</Text>
                <Text style={{ fontSize: 12, color: C.muted }}>{filteredAttendanceList.length} of {allRows.length} employees</Text>
              </View>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                <Segmented small value={selectedSource} onChange={(k) => setSelectedSource(k as any)}
                  options={[
                    { key: "ALL", label: "All punches", accent: C.primary },
                    { key: "BIOMETRIC", label: "Biometric", accent: "#0D9488" },
                    { key: "PHONE", label: "Phone", accent: "#2563EB" },
                  ]} />
                <Button label="Export Excel" variant="success" onPress={() => setIsExportModalVisible(true)} icon={<Download size={14} color="#FFFFFF" />} />
              </View>
            </View>
          )}
          {activeTab === "LEAVE" && (
            <View style={{ paddingHorizontal: 16, paddingVertical: 12 }}>
              <Segmented small value={selectedLeaveCategory} onChange={(k) => setSelectedLeaveCategory(k as LeaveFilterType)}
                options={LEAVE_CATEGORIES.map((c) => ({ key: c, label: c === "ALL" ? "All" : c.replace("_", " ").toLowerCase().replace(/^\w/, (x) => x.toUpperCase()) }))} />
            </View>
          )}

          {/* Selection bar */}
          {activeTab === "ATTENDANCE" && pickedIds.length > 0 && (
            <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 10, marginHorizontal: 16, marginBottom: 12, paddingHorizontal: 12, paddingVertical: 8, backgroundColor: C.primarySoft, borderRadius: 14 }}>
              <Text style={{ fontSize: 13, fontWeight: "700", color: C.primary, flex: 1 }}>{pickedIds.length} selected without check-out</Text>
              <Button label="Approve check-out" onPress={() => setBulkOpen(true)} icon={<Clock size={14} color="#FFFFFF" />} />
              <TouchableOpacity onPress={() => setPicked({})}>
                <Text style={{ fontSize: 12, fontWeight: "700", color: C.muted }}>Clear</Text>
              </TouchableOpacity>
            </View>
          )}

          {isLoading ? (
            <View style={{ paddingVertical: 56, alignItems: "center" }}>
              <ActivityIndicator color={C.primary} />
              <Text style={{ fontSize: 12, fontWeight: "600", color: C.muted, marginTop: 10 }}>Loading attendance…</Text>
            </View>
          ) : loadError ? (
            <View style={{ paddingVertical: 48, alignItems: "center", gap: 12 }}>
              <Text style={{ fontSize: 13, fontWeight: "700", color: C.danger }}>{loadError}</Text>
              <Button label="Try again" onPress={fetchAuditData} />
            </View>
          ) : (
            <ScrollView key={activeTab} horizontal showsHorizontalScrollIndicator={Platform.OS === "web"} contentContainerStyle={{ minWidth: "100%" }}>
              {/* ---------------- ATTENDANCE ---------------- */}
              {activeTab === "ATTENDANCE" && (
                <View style={{ width: TABLE_W, minWidth: "100%" as any }}>
                  <View style={{ flexDirection: "row", alignItems: "center", height: 40, paddingHorizontal: 16, backgroundColor: C.canvas, borderTopWidth: 1, borderBottomWidth: 1, borderColor: C.border }}>
                    <HeadCell w={COL.chk}>
                      {pageMissing.length > 0 ? (
                        <TouchableOpacity onPress={togglePageAll} accessibilityLabel="Select everyone without check-out on this page">
                          {allPagePicked ? <CheckSquare size={16} color={C.primary} /> : <Square size={16} color={C.faint} />}
                        </TouchableOpacity>
                      ) : null}
                    </HeadCell>
                    <HeadCell w={COL.emp}>Employee</HeadCell>
                    <HeadCell w={COL.dept}>Department</HeadCell>
                    <HeadCell w={COL.shift}>Shift</HeadCell>
                    <HeadCell w={COL.status}>Status</HeadCell>
                    <HeadCell w={COL.in}>Check-in</HeadCell>
                    <HeadCell w={COL.out}>Check-out</HeadCell>
                    <HeadCell w={COL.worked} align="right">Worked</HeadCell>
                    <HeadCell w={COL.breaks} align="center">Breaks</HeadCell>
                    <HeadCell w={COL.otod} align="center">OT / OD</HeadCell>
                    <HeadCell w={COL.penalty} align="right">Penalty</HeadCell>
                    <HeadCell w={COL.action} align="center">Action</HeadCell>
                  </View>

                  {filteredAttendanceList.length === 0 ? (
                    <View style={{ paddingVertical: 56, alignItems: "center" }}>
                      <Text style={{ fontSize: 13, fontWeight: "600", color: C.muted }}>
                        {quickFilter === "ALL" ? "No attendance records for this day." : `No employees in “${quickLabel[quickFilter]}”.`}
                      </Text>
                    </View>
                  ) : (
                    pagedAttendance.map((row, i) => {
                      const st = statusMeta(row.status);
                      const live = liveState(row);
                      const missing = live === "MISSING_OUT";
                      const late = isLate(row);
                      const penalty = Math.round(Number(row.penaltyInr) || 0);
                      const breaks = Number(row.totalBreakCount) || 0;
                      const on = !!picked[row.empId];
                      return (
                        <Pressable
                          key={`${row.empId}-${row.date}`}
                          style={(s: any) => ({
                            flexDirection: "row",
                            alignItems: "center",
                            minHeight: 60,
                            paddingHorizontal: 16,
                            paddingVertical: 8,
                            borderBottomWidth: 1,
                            borderBottomColor: C.border,
                            backgroundColor: on ? C.primarySoft : s.hovered ? alpha(C.primary, 0.05) : (pageStart + i) % 2 ? C.row : C.surface,
                          })}
                        >
                          <Cell w={COL.chk}>
                            {missing ? (
                              <TouchableOpacity onPress={() => togglePick(row.empId)} accessibilityLabel={`Select ${row.empName}`}>
                                {on ? <CheckSquare size={16} color={C.primary} /> : <Square size={16} color={C.faint} />}
                              </TouchableOpacity>
                            ) : null}
                          </Cell>

                          <Cell w={COL.emp}>
                            <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                              <View style={{ width: 36, height: 36, borderRadius: 12, backgroundColor: C.primarySoft, alignItems: "center", justifyContent: "center" }}>
                                <Text style={{ fontSize: 12, fontWeight: "800", color: C.primary }}>{initials(row.empName)}</Text>
                              </View>
                              <View style={{ flexShrink: 1 }}>
                                <Text style={{ fontSize: 13, fontWeight: "700", color: C.ink }} numberOfLines={1}>{row.empName}</Text>
                                <Text style={{ fontSize: 11, color: C.muted }}>
                                  {row.empId}{row.manualEdited ? "  ·  Edited" : ""}
                                </Text>
                              </View>
                            </View>
                          </Cell>

                          <Cell w={COL.dept}>
                            <Text style={{ fontSize: 12, color: C.text }} numberOfLines={1}>{row.department || "—"}</Text>
                          </Cell>

                          <Cell w={COL.shift}>
                            <Text style={{ fontSize: 12, color: C.text }} numberOfLines={1}>
                              {row.shiftStart ? `${to12h(row.shiftStart).replace(" ", "")} – ${to12h(row.shiftEnd).replace(" ", "")}` : "—"}
                            </Text>
                          </Cell>

                          <Cell w={COL.status}>
                            <View style={{ gap: 4 }}>
                              <Pill label={st.label} fg={st.fg} bg={st.bg} />
                              {missing ? <Pill label="No check-out" fg={C.warn} bg={C.warnSoft} />
                                : live === "ON_SHIFT" ? <Pill label="On shift" fg={C.info} bg={C.infoSoft} />
                                : late ? <Pill label="Late" fg={C.warn} bg={C.warnSoft} /> : null}
                              {row.checkoutRequestStatus === "PENDING" ? <Text style={{ fontSize: 10, fontWeight: "700", color: C.primary }}>Request pending</Text> : null}
                            </View>
                          </Cell>

                          <Cell w={COL.in}>
                            <TouchableOpacity disabled={!hasTime(row.checkIn)} onPress={() => openHistory(row, "PUNCH")}>
                              <Text style={{ fontSize: 13, fontWeight: "600", color: hasTime(row.checkIn) ? C.ink : C.faint }}>{to12h(row.checkIn)}</Text>
                              {row.checkInSource ? <View style={{ marginTop: 3 }}><SourceBadge source={row.checkInSource} compact /></View> : null}
                            </TouchableOpacity>
                          </Cell>

                          <Cell w={COL.out}>
                            {missing ? (
                              <TouchableOpacity onPress={() => setAdjustRow(row)}>
                                <Text style={{ fontSize: 12, fontWeight: "700", color: C.warn, textDecorationLine: "underline" }}>Set check-out</Text>
                              </TouchableOpacity>
                            ) : (
                              <TouchableOpacity disabled={!hasTime(row.checkOut)} onPress={() => openHistory(row, "PUNCH")}>
                                <Text style={{ fontSize: 13, fontWeight: "600", color: hasTime(row.checkOut) ? C.ink : C.faint }}>
                                  {hasTime(row.checkOut) ? to12h(row.checkOut) : "--:--"}
                                </Text>
                                {row.checkOutSource ? <View style={{ marginTop: 3 }}><SourceBadge source={row.checkOutSource} compact /></View> : null}
                              </TouchableOpacity>
                            )}
                          </Cell>

                          <Cell w={COL.worked} align="right">
                            <Text style={{ fontSize: 13, fontWeight: "700", color: C.ink }}>{row.totalWorkedHours && row.totalWorkedHours !== "00h 00m" ? row.totalWorkedHours : "—"}</Text>
                          </Cell>

                          <Cell w={COL.breaks} align="center">
                            <TouchableOpacity disabled={breaks === 0} onPress={() => openHistory(row, "BREAK")} style={{ alignItems: "center" }}>
                              <Text style={{ fontSize: 12, fontWeight: "700", color: breaks ? C.primary : C.faint, textDecorationLine: breaks ? "underline" : "none" }}>
                                {breaks ? `${breaks} · ${row.totalBreakMinutes || 0}m` : "—"}
                              </Text>
                            </TouchableOpacity>
                          </Cell>

                          <Cell w={COL.otod} align="center">
                            <Text style={{ fontSize: 12, fontWeight: "700", color: row.overtimeMinutes ? C.warn : C.faint }}>
                              {row.overtimeMinutes ? `OT ${minutesLabel(row.overtimeMinutes)}` : "—"}
                            </Text>
                            {row.odMinutes ? <Text style={{ fontSize: 11, fontWeight: "700", color: C.violet }}>OD {minutesLabel(row.odMinutes)}</Text> : null}
                          </Cell>

                          <Cell w={COL.penalty} align="right">
                            <TouchableOpacity disabled={!penalty && !(row.penaltyHistory || []).length} onPress={() => openHistory(row, "PENALTY")}>
                              <Text style={{ fontSize: 13, fontWeight: "800", textAlign: "right", color: penalty ? C.danger : C.faint, textDecorationLine: penalty ? "underline" : "none" }}>
                                {penalty ? inr(penalty) : "—"}
                              </Text>
                              {row.penaltyHours ? <Text style={{ fontSize: 10, color: C.muted, textAlign: "right" }}>{row.penaltyHours}h</Text> : null}
                            </TouchableOpacity>
                          </Cell>

                          <Cell w={COL.action} align="center">
                            <TouchableOpacity onPress={() => setAdjustRow(row)} accessibilityLabel={`Adjust ${row.empName}`}
                              style={{ flexDirection: "row", alignItems: "center", gap: 5, height: 32, paddingHorizontal: 12, borderRadius: 10, borderWidth: 1, borderColor: C.borderStrong, backgroundColor: C.surface }}>
                              <Pencil size={12} color={C.ink} />
                              <Text style={{ fontSize: 12, fontWeight: "700", color: C.ink }}>Adjust</Text>
                            </TouchableOpacity>
                          </Cell>
                        </Pressable>
                      );
                    })
                  )}
                </View>
              )}

              {/* ---------------- LEAVES & PERMISSIONS ---------------- */}
              {activeTab === "LEAVE" && (
                <View style={{ width: 960, minWidth: "100%" as any }}>
                  <View style={{ flexDirection: "row", alignItems: "center", height: 40, paddingHorizontal: 16, backgroundColor: C.canvas, borderTopWidth: 1, borderBottomWidth: 1, borderColor: C.border }}>
                    <HeadCell w={110}>Date</HeadCell>
                    <HeadCell w={240}>Employee</HeadCell>
                    <HeadCell w={140}>Category</HeadCell>
                    <HeadCell w={160}>Time / Window</HeadCell>
                    <HeadCell w={290}>Reason</HeadCell>
                  </View>
                  {filteredLeaves.length === 0 ? (
                    <View style={{ paddingVertical: 56, alignItems: "center" }}>
                      <Text style={{ fontSize: 13, fontWeight: "600", color: C.muted }}>No leave or permission records for this day.</Text>
                    </View>
                  ) : (
                    pagedLeaves.map((row: any, i: number) => (
                      <View key={`${row.id || i}`} style={{ flexDirection: "row", alignItems: "center", minHeight: 52, paddingHorizontal: 16, borderBottomWidth: 1, borderBottomColor: C.border, backgroundColor: (pageStart + i) % 2 ? C.row : C.surface }}>
                        <Cell w={110}><Text style={{ fontSize: 12, fontWeight: "600", color: C.ink }}>{row.date}</Text></Cell>
                        <Cell w={240}>
                          <Text style={{ fontSize: 13, fontWeight: "700", color: C.ink }} numberOfLines={1}>{row.empName}</Text>
                          <Text style={{ fontSize: 11, color: C.muted }}>{row.empId}</Text>
                        </Cell>
                        <Cell w={140}><Pill label={String(row.category || "").replace("_", " ")} fg={C.primary} bg={C.primarySoft} /></Cell>
                        <Cell w={160}><Text style={{ fontSize: 12, fontWeight: "600", color: "#0F766E" }}>{row.timeRange || "Full day"}</Text></Cell>
                        <Cell w={290}><Text style={{ fontSize: 12, color: C.text }} numberOfLines={2}>{row.reason || "—"}</Text></Cell>
                      </View>
                    ))
                  )}
                </View>
              )}

              {/* ---------------- CLAIMS ---------------- */}
              {activeTab === "CLAIMS" && (
                <View style={{ width: 1000, minWidth: "100%" as any }}>
                  <View style={{ flexDirection: "row", alignItems: "center", height: 40, paddingHorizontal: 16, backgroundColor: C.canvas, borderTopWidth: 1, borderBottomWidth: 1, borderColor: C.border }}>
                    <HeadCell w={130}>Approved</HeadCell>
                    <HeadCell w={230}>Employee</HeadCell>
                    <HeadCell w={150}>Department</HeadCell>
                    <HeadCell w={120} align="right">Amount</HeadCell>
                    <HeadCell w={220}>Purpose</HeadCell>
                    <HeadCell w={120} align="right">Approved by</HeadCell>
                  </View>
                  {claimList.length === 0 ? (
                    <View style={{ paddingVertical: 56, alignItems: "center" }}>
                      <Text style={{ fontSize: 13, fontWeight: "600", color: C.muted }}>No approved claims for this day.</Text>
                    </View>
                  ) : (
                    pagedClaims.map((row: any, i: number) => (
                      <View key={`${row.claimId || i}`} style={{ flexDirection: "row", alignItems: "center", minHeight: 52, paddingHorizontal: 16, borderBottomWidth: 1, borderBottomColor: C.border, backgroundColor: (pageStart + i) % 2 ? C.row : C.surface }}>
                        <Cell w={130}><Text style={{ fontSize: 12, fontWeight: "600", color: C.ink }}>{row.approvedDate ? String(row.approvedDate).slice(0, 10) : "—"}</Text></Cell>
                        <Cell w={230}>
                          <Text style={{ fontSize: 13, fontWeight: "700", color: C.ink }} numberOfLines={1}>{row.empName}</Text>
                          <Text style={{ fontSize: 11, color: C.muted }}>{row.empId}</Text>
                        </Cell>
                        <Cell w={150}><Text style={{ fontSize: 12, color: C.text }} numberOfLines={1}>{row.department || "—"}</Text></Cell>
                        <Cell w={120} align="right">
                          <Text style={{ fontSize: 13, fontWeight: "800", color: C.success }}>{formatINR(row.amount)}</Text>
                          {row.requestedAmount != null && Number(row.requestedAmount) !== Number(row.amount) && (
                            <Text style={{ fontSize: 10, color: C.faint }}>asked {formatINR(row.requestedAmount)}</Text>
                          )}
                        </Cell>
                        <Cell w={220}><Text style={{ fontSize: 12, color: C.text }} numberOfLines={2}>{row.purpose || "—"}</Text></Cell>
                        <Cell w={120} align="right"><Text style={{ fontSize: 12, fontWeight: "700", color: C.primary }}>{row.approvedBy || "Admin"}</Text></Cell>
                      </View>
                    ))
                  )}
                </View>
              )}
            </ScrollView>
          )}

          {!isLoading && !loadError && activeTotal > 0 && (
            <PaginationBar page={safePage} totalPages={totalPages} total={activeTotal} pageSize={PAGE_SIZE} onChange={goToPage} />
          )}
        </View>
      </View>
    </>
  );

  // =====================================================================================================
  return (
    <View nativeID="paycore-themed" style={{ flex: 1, backgroundColor: C.canvas }}>
      {wide ? (
        <ScreenContainer scrollRef={scrollRef}>{pageBody}</ScreenContainer>
      ) : (
        <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: bt.primaryDark }}>
          <ScrollView ref={scrollRef} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ flexGrow: 1, backgroundColor: C.canvas, paddingBottom: tabSpace.contentPadding }}>
            {pageBody}
          </ScrollView>
        </SafeAreaView>
      )}

      {/* ================= Department picker ================= */}
      <Modal visible={deptPickerOpen} transparent animationType="fade" onRequestClose={() => setDeptPickerOpen(false)}>
        <Pressable nativeID="paycore-themed" onPress={() => setDeptPickerOpen(false)} style={{ flex: 1, backgroundColor: alpha(bt.heroDeep, 0.5), alignItems: "center", justifyContent: "center", padding: 16 }}>
          <Pressable style={[{ width: "100%", maxWidth: 380, maxHeight: "70%", backgroundColor: C.surface, borderRadius: RADIUS.card, overflow: "hidden" }, f.float]}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 18, paddingVertical: 16, borderBottomWidth: 1, borderBottomColor: C.border }}>
              <View style={{ width: 38, height: 38, borderRadius: 12, backgroundColor: C.primarySoft, alignItems: "center", justifyContent: "center" }}>
                <Building2 size={17} color={C.primary} />
              </View>
              <Text style={{ fontSize: 16, fontWeight: "800", color: C.ink }}>Department</Text>
            </View>
            <ScrollView>
              {availableDepartments.map((d) => {
                const on = selectedDept === d;
                return (
                  <TouchableOpacity key={d} onPress={() => { setSelectedDept(d); setDeptPickerOpen(false); }}
                    style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: C.border, backgroundColor: on ? C.primarySoft : C.surface }}>
                    <Text style={{ fontSize: 13, fontWeight: on ? "800" : "600", color: on ? C.primary : C.ink }}>{d === "ALL" ? "All departments" : d}</Text>
                    {on ? <CheckSquare size={15} color={C.primary} /> : null}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>

      {/* ================= Admin actions ================= */}
      <DayAdjustModal
        row={adjustRow}
        dateLabel={longDate(selectedDate)}
        onClose={() => setAdjustRow(null)}
        onSaved={(msg) => {
          setAdjustRow(null);
          fetchAuditData();
          notify("Saved", msg);
        }}
      />
      <BulkCheckoutModal
        visible={bulkOpen}
        rows={missingRows}
        initialSelected={pickedIds}
        dateLabel={longDate(selectedDate)}
        onClose={() => setBulkOpen(false)}
        onDone={fetchAuditData}
      />

      {/* ================= History popups (punch / break / penalty) ================= */}
      <Modal visible={modalType !== null} transparent animationType="fade" onRequestClose={handleCloseModal}>
        <View nativeID="paycore-themed" style={{ flex: 1, backgroundColor: alpha(bt.heroDeep, 0.5), justifyContent: "center", alignItems: "center", padding: 16 }}>
          <View style={[{ width: "100%", maxWidth: 460, backgroundColor: C.surface, borderRadius: RADIUS.card, overflow: "hidden" }, f.float]}>
            <View style={{ flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", paddingHorizontal: 18, paddingTop: 16, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: C.border }}>
              <View style={{ flexDirection: "row", gap: 10, flexShrink: 1 }}>
                <View style={{ width: 38, height: 38, borderRadius: 12, backgroundColor: modalType === "PENALTY" ? C.dangerSoft : C.primarySoft, alignItems: "center", justifyContent: "center" }}>
                  {modalType === "PUNCH" && <Clock size={16} color={C.primary} />}
                  {modalType === "BREAK" && <Coffee size={16} color={C.primary} />}
                  {modalType === "PENALTY" && <AlertTriangle size={16} color={C.danger} />}
                </View>
                <View style={{ flexShrink: 1 }}>
                  <Text style={{ fontSize: 15, fontWeight: "800", color: C.ink }}>
                    {modalType === "PUNCH" ? "Punch history" : modalType === "BREAK" ? "Break history" : "Penalty history"}
                  </Text>
                  <Text style={{ fontSize: 12, color: C.muted }} numberOfLines={1}>
                    {selectedRecord?.empName} · {selectedRecord?.empId} · {selectedRecord?.date}
                  </Text>
                </View>
              </View>
              <TouchableOpacity onPress={handleCloseModal} style={{ width: 30, height: 30, borderRadius: 10, backgroundColor: C.canvas, alignItems: "center", justifyContent: "center" }}>
                <X size={15} color={C.ink} />
              </TouchableOpacity>
            </View>

            <ScrollView style={{ maxHeight: 360 }} contentContainerStyle={{ padding: 16 }}>
              {modalType === "PUNCH" && (
                !selectedRecord?.punchEvents || selectedRecord.punchEvents.length === 0 ? (
                  <Text style={{ fontSize: 12, color: C.muted, textAlign: "center", paddingVertical: 20 }}>
                    No detailed punches saved. First punch {to12h(selectedRecord?.checkIn)} · Last punch {to12h(selectedRecord?.checkOut)}
                  </Text>
                ) : (
                  selectedRecord.punchEvents.map((event: any, idx: number) => (
                    <View key={idx} style={{ flexDirection: "row", alignItems: "flex-start", gap: 10, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: C.border }}>
                      <Pill label={String(event.type || "").replace(/_/g, " ")} fg={event.type === "CHECK_IN" ? C.success : C.primary} bg={event.type === "CHECK_IN" ? C.successSoft : C.primarySoft} />
                      <View style={{ flex: 1 }}>
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                          <Text style={{ fontSize: 13, fontWeight: "700", color: C.ink }}>{event.time}</Text>
                          <SourceBadge source={event.source ?? "PHONE"} compact />
                        </View>
                        {event.lat && event.lng ? (
                          <View style={{ flexDirection: "row", alignItems: "center", gap: 4, marginTop: 2 }}>
                            <MapPin size={10} color={C.muted} />
                            <Text style={{ fontSize: 11, color: C.muted }}>
                              {Number(event.lat).toFixed(4)}, {Number(event.lng).toFixed(4)} ({event.mode || "OFFICE"})
                            </Text>
                          </View>
                        ) : null}
                      </View>
                    </View>
                  ))
                )
              )}

              {modalType === "BREAK" && (
                !selectedRecord?.breakHistory || selectedRecord.breakHistory.length === 0 ? (
                  <Text style={{ fontSize: 12, color: C.muted, textAlign: "center", paddingVertical: 20 }}>
                    No break details saved. Total {selectedRecord?.totalBreakMinutes || 0} min ({selectedRecord?.totalBreakCount || 0} breaks)
                  </Text>
                ) : (
                  selectedRecord.breakHistory.map((brk: any, idx: number) => {
                    const title = brk.title || (brk.type ? `${brk.type} Break` : `Break #${idx + 1}`);
                    const start = brk.startTime || brk.start_time || "--:--";
                    const end = brk.endTime || brk.end_time || "Ongoing";
                    const duration = brk.durationMinutes ?? brk.duration_minutes ?? brk.duration ?? 0;
                    return (
                      <View key={brk.id || idx} style={{ borderWidth: 1, borderColor: C.border, borderRadius: 14, padding: 13, marginBottom: 8 }}>
                        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                          <Text style={{ fontSize: 13, fontWeight: "700", color: C.ink }}>{title}</Text>
                          <Text style={{ fontSize: 13, fontWeight: "800", color: C.primary }}>{duration} min</Text>
                        </View>
                        <Text style={{ fontSize: 12, color: C.text }}>{start} → {end}</Text>
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 4, marginTop: 4 }}>
                          <SourceBadge source={brk.startSource ?? "PHONE"} compact />
                          {brk.endTime || brk.end_time ? (
                            <>
                              <Text style={{ fontSize: 9, color: C.faint }}>→</Text>
                              <SourceBadge source={brk.endSource ?? "PHONE"} compact />
                            </>
                          ) : null}
                        </View>
                      </View>
                    );
                  })
                )
              )}

              {modalType === "PENALTY" && (
                !selectedRecord?.penaltyHistory || selectedRecord.penaltyHistory.length === 0 ? (
                  <Text style={{ fontSize: 12, color: C.muted, textAlign: "center", paddingVertical: 20 }}>
                    No penalty entries saved. Total {inr(selectedRecord?.penaltyInr)} ({selectedRecord?.penaltyHours || 0}h)
                  </Text>
                ) : (
                  selectedRecord.penaltyHistory.map((item: any, idx: number) => {
                    const t = item.timestamp ? new Date(item.timestamp) : null;
                    const time = t && !isNaN(t.getTime()) ? t.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "--:--";
                    const admin = item.reason === "ADMIN_PENALTY";
                    return (
                      <View key={idx} style={{ borderWidth: 1, borderColor: admin ? C.primarySoft : "#FECDD3", backgroundColor: admin ? C.primarySoft : "#FFF7F7", borderRadius: 14, padding: 13, marginBottom: 8 }}>
                        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                          <Pill label={admin ? "SET BY ADMIN" : String(item.reason || "DEDUCTION").replace(/_/g, " ")} fg={admin ? C.primary : C.danger} bg={admin ? C.primarySoft : C.dangerSoft} />
                          {item.penalty_inr !== undefined && <Text style={{ fontSize: 13, fontWeight: "800", color: admin ? C.primary : C.danger }}>{inr(item.penalty_inr)}</Text>}
                        </View>
                        <Text style={{ fontSize: 12, color: C.text }}>
                          {admin
                            ? `Calculated ${inr(item.calculated_inr)} → set to ${inr(item.penalty_inr)}${item.decided_by ? ` by ${item.decided_by}` : ""}${item.note ? `\n${item.note}` : ""}`
                            : `${item.minutes ?? 0} min (${Number(item.penalty_hours || 0).toFixed(1)}h) · at ${time}`}
                        </Text>
                      </View>
                    );
                  })
                )
              )}
            </ScrollView>

            <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 8, padding: 12, borderTopWidth: 1, borderTopColor: C.border, backgroundColor: C.canvas }}>
              {modalType === "PENALTY" && selectedRecord ? (
                <Button label="Edit penalty" variant="secondary" icon={<Pencil size={13} color={C.ink} />}
                  onPress={() => { const r = selectedRecord; handleCloseModal(); setAdjustRow(r); }} />
              ) : null}
              <Button label="Close" onPress={handleCloseModal} />
            </View>
          </View>
        </View>
      </Modal>

      {/* ================= Excel export ================= */}
      <Modal visible={isExportModalVisible} transparent animationType="fade" onRequestClose={() => setIsExportModalVisible(false)}>
        <View nativeID="paycore-themed" style={{ flex: 1, backgroundColor: alpha(bt.heroDeep, 0.5), justifyContent: "center", alignItems: "center", padding: 16 }}>
          <View style={[{ width: "100%", maxWidth: 540, backgroundColor: C.surface, borderRadius: RADIUS.card, overflow: "hidden" }, f.float]}>
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", paddingHorizontal: 18, paddingTop: 16, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: C.border }}>
              <View style={{ flexShrink: 1 }}>
                <Text style={{ fontSize: 15, fontWeight: "800", color: C.ink }}>Export daily attendance</Text>
                <Text style={{ fontSize: 12, color: C.muted, marginTop: 2 }}>
                  {longDate(selectedDate)} · {selectedDept === "ALL" ? "All departments" : selectedDept} · {exportStatus === "ALL" ? "All statuses" : exportStatus.replace("_", " ")}
                </Text>
              </View>
              <TouchableOpacity onPress={() => setIsExportModalVisible(false)} style={{ width: 30, height: 30, borderRadius: 10, backgroundColor: C.canvas, alignItems: "center", justifyContent: "center" }}>
                <X size={15} color={C.ink} />
              </TouchableOpacity>
            </View>

            <ScrollView style={{ maxHeight: 420 }} contentContainerStyle={{ padding: 18 }}>
              <View style={{ backgroundColor: C.primarySoft, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12, marginBottom: 16 }}>
                <Text style={{ fontSize: 12, fontWeight: "600", color: C.primary, lineHeight: 17 }}>
                  Employees are grouped by department. At the bottom of the sheet: department-wise totals of Present, Absent, Half Day, Leave, Permission, On Duty and Week Off / Holiday.
                  {quickFilter !== "ALL" && exportStatus === "ALL" ? `\n“${quickLabel[quickFilter]}” is a screen filter only: the file has every status.` : ""}
                </Text>
              </View>
              <Text style={{ fontSize: 11, fontWeight: "700", color: C.muted, textTransform: "uppercase", letterSpacing: 0.4, marginBottom: 8 }}>Columns</Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                {ALL_COLUMNS.map((col) => {
                  const isChecked = selectedColumns.includes(col.id);
                  return (
                    <TouchableOpacity key={col.id} onPress={() => toggleColumn(col.id)}
                      style={{ flexDirection: "row", alignItems: "center", gap: 7, paddingHorizontal: 12, paddingVertical: 9, borderRadius: 12, borderWidth: 1,
                        borderColor: isChecked ? C.primary : C.border, backgroundColor: isChecked ? C.primarySoft : C.surface }}>
                      {isChecked ? <CheckSquare size={14} color={C.primary} /> : <Square size={14} color={C.faint} />}
                      <Text style={{ fontSize: 12, fontWeight: "600", color: isChecked ? C.primary : C.text }}>{col.label}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </ScrollView>

            <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 8, padding: 14, borderTopWidth: 1, borderTopColor: C.border, backgroundColor: C.canvas }}>
              <Button label="Cancel" variant="secondary" onPress={() => setIsExportModalVisible(false)} />
              <Button label="Download" onPress={handleExportExcel} busy={isExporting} icon={<Download size={14} color="#FFFFFF" />} />
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

function FilterChip({ label, onClear }: { label: string; onClear: () => void }) {
  const C = useThemedC();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingLeft: 10, paddingRight: 6, paddingVertical: 3, borderRadius: 999, backgroundColor: C.primarySoft }}>
      <Text style={{ fontSize: 12, fontWeight: "700", color: C.primary }} numberOfLines={1}>{label}</Text>
      <TouchableOpacity onPress={onClear} accessibilityLabel={`Remove ${label}`}>
        <X size={12} color={C.primary} />
      </TouchableOpacity>
    </View>
  );
}
