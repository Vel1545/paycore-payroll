import React, { useState, useEffect, useCallback } from "react";
import { useFocusEffect } from "@react-navigation/native";
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  Platform,
  ActivityIndicator,
  Modal,
  TextInput,
  KeyboardAvoidingView
} from "react-native";
import {
  ChevronLeft,
  Camera,
  ShieldCheck,
  Fingerprint,
  Coffee,
  Utensils,
  Clock,
  AlertTriangle,
  X,
  ChevronRight,
  Send
} from "lucide-react-native";
import ScreenContainer from "../components/ScreenContainer";
import { UserSession } from "../services/UserSession";
import { BASE_HOST } from "../constants/config";
import { useResponsive } from "../hooks/useResponsive";
import { Badge, WebPageHeader } from "../components/web/webUi";

interface AttendanceScreenProps {
  navigation: {
    navigate: (screen: string) => void;
    goBack?: () => void;
    canGoBack?: () => boolean;
  };
}

interface BreakSessionItem {
  id?: string;
  type?: "TEA" | "LUNCH" | "PERSONAL";
  title?: string;
  startTime?: string;
  endTime?: string;
  durationMinutes?: number;
  durationSeconds?: number;
}

interface AttendanceRecord {
  id: string;
  date: string;
  checkIn: string;
  checkOut: string;
  status: "Present" | "Leave" | "Off Day" | "Half Day" | "Absent";
  recordType?: "PRESENT" | "LEAVE" | "PERMISSION" | "OD" | "OFF_DAY" | "ABSENT";
  statusBadge?: string;
  subtitle?: string;
  detailRight?: string;
  isApproved?: boolean;
  dateIso?: string;                       // optional: "YYYY-MM-DD" from backend (recommended)
  checkoutRequestStatus?: "PENDING" | "APPROVED" | "REJECTED" | null;
  // Break and Penalty Fields from Backend
  breakMinutes?: number;
  excessBreakMinutes?: number;
  penaltyHours?: number;
  totalPenaltyInr?: number;
  breakHistory?: BreakSessionItem[];
  break_history_json?: string | BreakSessionItem[];
}

const API_BASE_URL = `${BASE_HOST}/api/attendance`;

export default function AttendanceScreen({ navigation }: AttendanceScreenProps) {
  const { isWebDesktop } = useResponsive();
  type FilterTab = "All" | "Present" | "Leave" | "Permission" | "OD";
  const [filterType, setFilterType] = useState<FilterTab>("All");
  const [isLoading, setIsLoading] = useState<boolean>(false);

  const empId = UserSession.empId || "EMP1042";

  // Dynamic Data States
  const [todayData, setTodayData] = useState({
    checkIn: "--:--",
    checkOut: "--:--",
    hasCheckedIn: false,
    isCheckedOut: false,
  });

  const [monthlySummary, setMonthlySummary] = useState({
    present: 0,
    lateHalf: 0,
    absent: 0,
    ratio: 100,
  });

  const [leaveBalances, setLeaveBalances] = useState({
    earned: "00/00",
    casual: "00/00",
    sick: "00/00",
  });

  const [records, setRecords] = useState<AttendanceRecord[]>([]);

  // Modal State for Break & Penalty Details
  const [selectedRecord, setSelectedRecord] = useState<AttendanceRecord | null>(null);
  const [isDetailModalVisible, setIsDetailModalVisible] = useState(false);

  // ------------------------------------------------------------------
  // Missed check-out request (only for days with a check-in and no check-out)
  // ------------------------------------------------------------------
  const REASONS = ["Server error", "Network issue", "Phone problem", "Other"];
  const [reqRecord, setReqRecord] = useState<AttendanceRecord | null>(null);
  const [reqHour, setReqHour] = useState("");
  const [reqMinute, setReqMinute] = useState("");
  const [reqAmPm, setReqAmPm] = useState<"AM" | "PM">("PM");
  const [reqReason, setReqReason] = useState("");
  const [reqNote, setReqNote] = useState("");
  const [reqError, setReqError] = useState("");
  const [reqSending, setReqSending] = useState(false);
  const [reqDone, setReqDone] = useState("");
  const [coStatuses, setCoStatuses] = useState<Record<string, string>>({}); // date -> PENDING/APPROVED/REJECTED
  const [coApprovedTimes, setCoApprovedTimes] = useState<Record<string, string>>({}); // date -> "06:45 PM"
  const [shiftEndStr, setShiftEndStr] = useState<string>("");

  // ------------------------------------------------------------------
  // Late punch request: only TODAY, only when the check-in is later than shift start + 5 min.
  // The server decides (eligibility); tomorrow the button is gone by itself.
  // ------------------------------------------------------------------
  const LATE_REASONS = ["Office phone locked", "Network problem", "Forgot to punch", "Phone problem", "Other"];
  const [lateElig, setLateElig] = useState<{
    eligible: boolean; late: boolean; requestStatus: string | null; date: string;
    used: number; limit: number; limitReached: boolean;
  }>({ eligible: false, late: false, requestStatus: null, date: "", used: 0, limit: 3, limitReached: false });
  const [lpRecord, setLpRecord] = useState<AttendanceRecord | null>(null);
  const [lpHour, setLpHour] = useState("");
  const [lpMinute, setLpMinute] = useState("");
  const [lpAmPm, setLpAmPm] = useState<"AM" | "PM">("AM");
  const [lpReason, setLpReason] = useState(LATE_REASONS[0]);
  const [lpNote, setLpNote] = useState("");
  const [lpError, setLpError] = useState("");
  const [lpSending, setLpSending] = useState(false);
  const [lpDone, setLpDone] = useState("");

  const isMissingTime = (v?: string) => !v || v.trim() === "" || /^[-\u2013\u2014:\s]+$/.test(v);

  const pad2 = (n: number) => String(n).padStart(2, "0");
  const localIso = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

  const MONTHS = ["jan","feb","mar","apr","may","jun","jul","aug","sep","oct","nov","dec"];

  // Reads the record's date text WITHOUT guessing the year wrongly.
  // (new Date("Oct 07") gives the year 2001, so a date with no year is read by hand.)
  const recordIso = (rec: AttendanceRecord): string | null => {
    if (rec.dateIso && /^\d{4}-\d{2}-\d{2}$/.test(rec.dateIso)) return rec.dateIso;
    const t = (rec.date || "").trim();
    const nowYear = new Date().getFullYear();

    let m = t.match(/(\d{4})-(\d{2})-(\d{2})/);                       // 2026-10-07
    if (m) return `${m[1]}-${m[2]}-${m[3]}`;

    m = t.match(/(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})/);                // 07/10/2026 (day first)
    if (m) return `${m[3]}-${pad2(+m[2])}-${pad2(+m[1])}`;

    const yearMatch = t.match(/\b(20\d{2})\b/);
    const year = yearMatch ? +yearMatch[1] : nowYear;

    m = t.match(/([A-Za-z]{3})[A-Za-z]*\.?\s+(\d{1,2})\b/);           // Oct 07 / October 7
    if (m && MONTHS.includes(m[1].toLowerCase())) {
      return `${year}-${pad2(MONTHS.indexOf(m[1].toLowerCase()) + 1)}-${pad2(+m[2])}`;
    }
    m = t.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3})/);        // 07 Oct / 7th Oct
    if (m && MONTHS.includes(m[2].toLowerCase())) {
      return `${year}-${pad2(MONTHS.indexOf(m[2].toLowerCase()) + 1)}-${pad2(+m[1])}`;
    }
    return null; // unknown format: no request button (safer than a wrong date)
  };

  // Today's request is allowed only after the shift end. Past days: always.
  const shiftEndPassed = (): boolean => {
    const se = shiftEndStr || ((todayData as any).shiftEnd as string | undefined); // "HH:mm"
    if (!se || !/^\d{1,2}:\d{2}/.test(se)) return false;
    const [h, m] = se.split(":").map(Number);
    const now = new Date();
    return now.getHours() * 60 + now.getMinutes() >= h * 60 + m;
  };

  const requestStatusOf = (rec: AttendanceRecord): string | null => {
    const iso = recordIso(rec);
    return rec.checkoutRequestStatus || (iso ? coStatuses[iso] : null) || null;
  };

  // Check-out text for a card: the real one, or the admin-approved time while the list is still old
  const shownCheckOut = (rec: AttendanceRecord): string => {
    if (!isMissingTime(rec.checkOut)) return rec.checkOut;
    const iso = recordIso(rec);
    if (iso && requestStatusOf(rec) === "APPROVED" && coApprovedTimes[iso]) return coApprovedTimes[iso];
    return "--:--";
  };

  const canRequestCheckout = (rec: AttendanceRecord): boolean => {
    const isPresentRec = rec.recordType === "PRESENT" || rec.status === "Present";
    if (!isPresentRec) return false;
    if (isMissingTime(rec.checkIn) || !isMissingTime(rec.checkOut)) return false;
    const st = requestStatusOf(rec);
    if (st === "PENDING" || st === "APPROVED") return false;
    const iso = recordIso(rec);
    if (!iso) return false;
    const today = localIso(new Date());
    if (iso < today) return true;
    if (iso === today) return shiftEndPassed();
    return false;
  };

  // The eligible record is today's card (the server says which date).
  const isLatePunchCard = (rec: AttendanceRecord): boolean => {
    const iso = recordIso(rec);
    return !!iso && iso === lateElig.date && lateElig.late;
  };
  const canRequestLatePunch = (rec: AttendanceRecord): boolean => isLatePunchCard(rec) && lateElig.eligible;

  const openLatePunch = (rec: AttendanceRecord) => {
    setLpRecord(rec);
    setLpHour("");
    setLpMinute("");
    setLpAmPm("AM");
    setLpReason(LATE_REASONS[0]);
    setLpNote("");
    setLpError("");
    setLpDone("");
  };

  const submitLatePunch = async () => {
    if (!lpRecord) return;
    const h = parseInt(lpHour, 10);
    const m = parseInt(lpMinute || "0", 10);
    if (isNaN(h) || h < 1 || h > 12 || isNaN(m) || m < 0 || m > 59) {
      setLpError("Enter the time you really arrived, for example 9 : 20 AM.");
      return;
    }
    let h24 = h % 12;
    if (lpAmPm === "PM") h24 += 12;
    setLpSending(true);
    setLpError("");
    try {
      const res = await fetch(`${API_BASE_URL}/checkin-requests`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          empId,
          date: lateElig.date,
          requestedTime: `${pad2(h24)}:${pad2(m)}`,
          reason: lpReason,
          note: lpNote.trim(),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setLpError(json?.message || "Could not send the request. Try again.");
        return;
      }
      setLateElig((p) => ({ ...p, eligible: false, requestStatus: "PENDING", used: p.used + 1, limitReached: p.used + 1 >= p.limit }));
      setLpDone("Request sent to admin. Your check-in and late penalty are corrected once it is approved.");
    } catch {
      setLpError("Network problem. Check your connection and try again.");
    } finally {
      setLpSending(false);
    }
  };

  const openCheckoutRequest = (rec: AttendanceRecord) => {
    setReqRecord(rec);
    setReqHour("");
    setReqMinute("");
    setReqAmPm("PM");
    setReqReason("");
    setReqNote("");
    setReqError("");
    setReqDone("");
  };

  const submitCheckoutRequest = async () => {
    if (!reqRecord) return;
    const h = parseInt(reqHour, 10);
    const m = parseInt(reqMinute || "0", 10);
    if (isNaN(h) || h < 1 || h > 12 || isNaN(m) || m < 0 || m > 59) {
      setReqError("Enter a valid time, for example 6 : 30 PM.");
      return;
    }
    if (!reqReason) {
      setReqError("Choose a reason.");
      return;
    }
    const iso = recordIso(reqRecord);
    if (!iso) {
      setReqError("Could not read the date of this record.");
      return;
    }
    let h24 = h % 12;
    if (reqAmPm === "PM") h24 += 12;
    const requestedTime = `${pad2(h24)}:${pad2(m)}`;

    setReqSending(true);
    setReqError("");
    try {
      const res = await fetch(`${API_BASE_URL}/checkout-requests`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          empId,
          date: iso,
          requestedTime,
          reason: reqReason,
          note: reqNote.trim(),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setReqError(json?.message || "Could not send the request. Try again.");
        return;
      }
      setCoStatuses((prev) => ({ ...prev, [iso]: "PENDING" }));
      setReqDone("Request sent to admin. You will see the time here once it is approved.");
    } catch {
      setReqError("Network problem. Check your connection and try again.");
    } finally {
      setReqSending(false);
    }
  };

  // Load data every time this screen opens (so an approved check-out shows up without restarting the app)
  const loadAll = useCallback(async () => {
    const today = new Date();
    const year = today.getFullYear();
    const month = today.getMonth() + 1;

    try {
      setIsLoading((prev) => prev || records.length === 0);
      const res = await fetch(`${API_BASE_URL}/overview?empId=${empId}&year=${year}&month=${month}`);
      if (res.ok) {
        const json = await res.json();
        if (json.today) setTodayData(json.today);
        if (json.monthlySummary) setMonthlySummary(json.monthlySummary);
        if (json.leaveBalances) setLeaveBalances(json.leaveBalances);

        if (json.records && Array.isArray(json.records)) {
          // Deduplicate incoming array by ID to ensure single occurrence per day
          const uniqueMap = new Map();
          json.records.forEach((rec: any) => {
            const key = rec.id || rec.date;
            if (!uniqueMap.has(key)) {
              uniqueMap.set(key, rec);
            }
          });
          setRecords(Array.from(uniqueMap.values()));
        }
      }
      try {
        const r2 = await fetch(`${API_BASE_URL}/checkout-requests/status?empId=${empId}&year=${year}&month=${month}`);
        if (r2.ok) {
          const j2 = await r2.json();
          setCoStatuses(j2.statuses || {});
          setCoApprovedTimes(j2.approvedTimes || {});
          if (j2.shiftEnd) setShiftEndStr(j2.shiftEnd);
        }
      } catch { /* request status is optional */ }
      try {
        const r3 = await fetch(`${API_BASE_URL}/checkin-requests/eligibility?empId=${empId}`);
        if (r3.ok) {
          const j3 = await r3.json();
          setLateElig({
            eligible: !!j3.eligible,
            late: !!j3.late,
            requestStatus: j3.requestStatus || null,
            date: j3.date || "",
            used: Number(j3.used ?? 0),
            limit: Number(j3.limit ?? 3),
            limitReached: !!j3.limitReached,
          });
        }
      } catch { /* late punch button is optional */ }
    } catch (err) {
      console.warn("Failed to load attendance records:", err);
    } finally {
      setIsLoading(false);
    }
  }, [empId]);

  useFocusEffect(
    useCallback(() => {
      loadAll();
    }, [loadAll])
  );

  // Filter Stream Logic
  const filteredRecords = records.filter((rec: any) => {
    if (filterType === "All") return true;
    if (filterType === "Present") return rec.recordType === "PRESENT";
    if (filterType === "Leave") return rec.recordType === "LEAVE";
    if (filterType === "Permission") return rec.recordType === "PERMISSION";
    if (filterType === "OD") return rec.recordType === "OD";
    return true;
  });

  // Helper to parse break history from JSON string or object
  const getParsedBreaks = (record: AttendanceRecord | null): BreakSessionItem[] => {
    if (!record) return [];
    if (Array.isArray(record.breakHistory)) return record.breakHistory;
    if (Array.isArray(record.break_history_json)) return record.break_history_json;
    if (typeof record.break_history_json === "string") {
      try {
        return JSON.parse(record.break_history_json);
      } catch (e) {
        return [];
      }
    }
    return [];
  };

  const handleOpenDetails = (record: AttendanceRecord) => {
    setSelectedRecord(record);
    setIsDetailModalVisible(true);
  };

  // Read values directly from backend response with safety fallbacks
  const selectedBreaks = getParsedBreaks(selectedRecord);
  const totalBreakMins = selectedRecord?.breakMinutes ?? 0;
  const excessBreakMins = selectedRecord?.excessBreakMinutes ?? 0;

  // Read real penalties returned by backend
  const penaltyHours = Number(selectedRecord?.penaltyHours ?? 0);
  const penaltyInr = Number(selectedRecord?.totalPenaltyInr ?? 0);
  const hasPenalty = penaltyHours > 0 || penaltyInr > 0 || excessBreakMins > 0;

  return (
    <ScreenContainer scrollable={false} webHeader={<WebPageHeader title="Attendance & Time" subtitle="Shift & biometric verification" onBack={() => { if (navigation?.canGoBack?.() && navigation?.goBack) { navigation.goBack(); } else { navigation.navigate("Home"); } }}><Badge label={String(empId || "1042")} /></WebPageHeader>}>
      <View className="flex-1 w-full flex-col justify-between">

        {/* ========================================================================= */}
        {/* 1. TOP PURPLE BANNER HEADER                                              */}
        {/* ========================================================================= */}
        {!isWebDesktop && (
        <View className="bg-brand-primary rounded-3xl p-4 mb-4 shadow-xs relative overflow-hidden shrink-0">
          <View
            className="absolute -top-3 -right-4 w-20 h-20 rounded-3xl border-2 border-white/20 pointer-events-none"
            style={{ transform: [{ rotate: "20deg" }] }}
          />
          <View
            className="absolute top-10 -left-6 w-16 h-16 rounded-2xl border-2 border-white/10 pointer-events-none"
            style={{ transform: [{ rotate: "-15deg" }] }}
          />

          <View className="flex-row items-center justify-between">
            <View className="flex-row items-center gap-2.5">
              <TouchableOpacity
                onPress={() => {
                  if (navigation?.canGoBack?.() && navigation?.goBack) {
                    navigation.goBack();
                  } else {
                    navigation.navigate("Home");
                  }
                }}
                className="w-9 h-9 bg-white/20 rounded-2xl items-center justify-center active:opacity-80"
              >
                <ChevronLeft size={20} color="#FFFFFF" />
              </TouchableOpacity>
              <View>
                <Text className="text-lg md:text-xl font-black text-white tracking-tight">
                  Attendance & Time
                </Text>
                <Text className="text-[10px] font-bold text-white/80">
                  PAYCORE • Shift & Biometric Verification
                </Text>
              </View>
            </View>

            <View className="bg-white/20 px-3 py-1 rounded-full border border-white/25 flex-row items-center">
              <ShieldCheck size={12} color="#FFFFFF" />
              <Text className="text-[10px] font-black text-white ml-1 uppercase tracking-wider">
                {empId || "1042"}
              </Text>
            </View>
          </View>
        </View>
        )}

        {/* ========================================================================= */}
        {/* SCROLLABLE MAIN CONTENT                                                  */}
        {/* ========================================================================= */}
        <ScrollView
          showsVerticalScrollIndicator={false}
          className="flex-1"
          contentContainerStyle={{
            paddingBottom: Platform.OS === "web" ? 80 : 110,
          }}
        >
          {/* Quick Biometric Punch Card */}
          <TouchableOpacity
            onPress={() => navigation.navigate("PunchClock")}
            activeOpacity={0.88}
            className="bg-white border border-brand-border rounded-3xl p-4 mb-4 shadow-xs flex-row items-center justify-between"
          >
            <View className="flex-row items-center gap-3">
              <View className="w-12 h-12 rounded-2xl bg-brand-cardTint items-center justify-center border border-brand-primary/20 shadow-xs">
                <Fingerprint size={24} color="#5B4FD1" />
              </View>
              <View>
                <Text className="text-xs font-black text-brand-dark">Geofence & Camera Clock-In</Text>
                <Text className="text-[10px] font-semibold text-brand-muted mt-0.5">
                  Office HQ • Live GPS Shift Check-in
                </Text>
              </View>
            </View>

            <View className="bg-brand-primary px-3 py-1.5 rounded-xl flex-row items-center shadow-xs">
              <Camera size={13} color="#FFFFFF" />
              <Text className="text-white text-[11px] font-black ml-1">Punch</Text>
            </View>
          </TouchableOpacity>

          {/* Today Check-In & Check-Out Dual Cards */}
          <View className="flex-row space-x-3 gap-3 mb-4">
            <View className="flex-1 bg-white rounded-2xl p-4 shadow-xs border border-brand-border">
              <Text className="text-[10px] font-black text-brand-muted uppercase tracking-wider mb-1">
                Today's Check-In
              </Text>
              <Text className="text-lg md:text-xl font-black text-brand-dark">
                {todayData.checkIn}
              </Text>
              <View className="bg-[#E7FAEE] self-start px-2.5 py-0.5 rounded-full flex-row items-center border border-[#1FAE5C]/20 mt-2">
                <View className="w-1.5 h-1.5 rounded-full bg-[#1FAE5C] mr-1.5" />
                <Text className="text-[9.5px] font-black text-[#1FAE5C]">
                  {todayData.hasCheckedIn ? "On Time" : "Pending"}
                </Text>
              </View>
            </View>

            <View className="flex-1 bg-white rounded-2xl p-4 shadow-xs border border-brand-border">
              <Text className="text-[10px] font-black text-brand-muted uppercase tracking-wider mb-1">
                Today's Check-Out
              </Text>
              <Text className="text-lg md:text-xl font-black text-brand-low">
                {todayData.checkOut}
              </Text>
              <View className="bg-[#FEF2D9] self-start px-2.5 py-0.5 rounded-full flex-row items-center border border-[#D08A0C]/20 mt-2">
                <View className="w-1.5 h-1.5 rounded-full bg-[#D08A0C] mr-1.5" />
                <Text className="text-[9.5px] font-black text-[#D08A0C]">
                  {todayData.isCheckedOut ? "Completed" : "Pending"}
                </Text>
              </View>
            </View>
          </View>

          {/* Monthly KPI Statistics Strip */}
          <View className="bg-white border border-brand-border rounded-3xl p-4 mb-4 shadow-xs">
            <View className="flex-row justify-between items-center mb-3">
              <Text className="text-xs font-black text-brand-dark uppercase tracking-wider">
                Monthly Summary
              </Text>
              <Text className="text-[10px] font-bold text-brand-primary">
                {new Date().toLocaleDateString("en-US", { month: "long", year: "numeric" })}
              </Text>
            </View>

            <View className="flex-row justify-between divide-x divide-slate-100">
              <View className="flex-1 items-center px-2">
                <Text className="text-base md:text-lg font-black text-[#1FAE5C]">
                  {monthlySummary.present}
                </Text>
                <Text className="text-[9.5px] font-bold text-brand-muted uppercase mt-0.5">Present</Text>
              </View>
              <View className="flex-1 items-center px-2">
                <Text className="text-base md:text-lg font-black text-[#D08A0C]">
                  {String(monthlySummary.lateHalf).padStart(2, "0")}
                </Text>
                <Text className="text-[9.5px] font-bold text-brand-muted uppercase mt-0.5">Late/Half</Text>
              </View>
              <View className="flex-1 items-center px-2">
                <Text className="text-base md:text-lg font-black text-[#E4453C]">
                  {String(monthlySummary.absent).padStart(2, "0")}
                </Text>
                <Text className="text-[9.5px] font-bold text-brand-muted uppercase mt-0.5">Absent</Text>
              </View>
              <View className="flex-1 items-center px-2">
                <Text className="text-base md:text-lg font-black text-brand-primary">
                  {monthlySummary.ratio}%
                </Text>
                <Text className="text-[9.5px] font-bold text-brand-muted uppercase mt-0.5">Ratio</Text>
              </View>
            </View>
          </View>

          {/* Leave Balances Header & Cards */}
          <View className="flex-row items-center justify-between mb-2.5 px-1">
            <Text className="text-xs font-black text-brand-dark uppercase tracking-wider">
              Available Leave Balances
            </Text>
            <TouchableOpacity onPress={() => navigation.navigate("Apply")}>
              <Text className="text-xs font-bold text-brand-primary">+ Apply</Text>
            </TouchableOpacity>
          </View>

          <View className="flex-row space-x-2.5 gap-2 mb-5">
            <View className="flex-1 bg-[#E7FAEE] border border-[#1FAE5C]/20 rounded-2xl p-3 items-center">
              <Text className="text-base font-black text-[#1FAE5C]">{leaveBalances.earned}</Text>
              <Text className="text-[9.5px] font-bold text-[#1FAE5C] mt-0.5">Earned</Text>
            </View>
            <View className="flex-1 bg-[#FEF2D9] border border-[#D08A0C]/20 rounded-2xl p-3 items-center">
              <Text className="text-base font-black text-[#D08A0C]">{leaveBalances.casual}</Text>
              <Text className="text-[9.5px] font-bold text-[#D08A0C] mt-0.5">Casual</Text>
            </View>
            <View className="flex-1 bg-[#FDE9E8] border border-[#E4453C]/20 rounded-2xl p-3 items-center">
              <Text className="text-base font-black text-[#E4453C]">{leaveBalances.sick}</Text>
              <Text className="text-[9.5px] font-bold text-[#E4453C] mt-0.5">Sick</Text>
            </View>
          </View>

          {/* ========================================================================= */}
          {/* DAILY ATTENDANCE RECORDS STREAM (SINGLE DEDUPLICATED RENDER)              */}
          {/* ========================================================================= */}
          <View className="flex-row items-center justify-between mb-3 px-1">
            <Text className="text-xs font-black text-brand-dark uppercase tracking-wider">
              Attendance Records
            </Text>

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 4 }}
              className="flex-row bg-white border border-brand-border rounded-xl p-0.5 shadow-xs"
            >
              {(["All", "Present", "Leave", "Permission", "OD"] as FilterTab[]).map((t) => (
                <TouchableOpacity
                  key={t}
                  onPress={() => setFilterType(t)}
                  className={`px-2.5 py-1 rounded-lg ${filterType === t ? "bg-brand-primary" : "bg-transparent"
                    }`}
                >
                  <Text
                    className={`text-[10px] font-bold ${filterType === t ? "text-white" : "text-brand-muted"
                      }`}
                  >
                    {t}
                  </Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>

          {/* Records Stream */}
          {isLoading ? (
            <View className="py-12 items-center justify-center">
              <ActivityIndicator size="small" color="#5B4FD1" />
            </View>
          ) : (
            <View className="space-y-2.5">
              {filteredRecords.map((item: any, index: number) => {
                const isPresent = item.recordType === "PRESENT" || item.status === "Present";
                const isLeave = item.recordType === "LEAVE" || item.status === "Leave";
                const isPermission = item.recordType === "PERMISSION";
                const isOD = item.recordType === "OD";
                const isOffDay = item.recordType === "OFF_DAY" || item.status === "Off Day";

                const breakCount = Array.isArray(item.breakHistory) ? item.breakHistory.length : 0;
                const breakMins = item.breakMinutes ?? 0;
                const penaltyInr = item.totalPenaltyInr ?? 0;

                const recordKey = item.id || item.date || `rec-row-${index}`;

                return (
                  <View
                    key={recordKey}
                    className="bg-white border border-brand-border rounded-2xl p-3.5 shadow-xs mb-3"
                  >
                    {/* 1. Header: Date | small request buttons | Status Badge */}
                    <View className="flex-row items-center pb-2 mb-2 border-b border-slate-100">
                      <Text className="text-xs font-black text-brand-dark">{item.date}</Text>

                      {/* Small action buttons sit between the date and the status, so the card body stays short */}
                      <View className="flex-1 flex-row flex-wrap items-center justify-center px-2" style={{ gap: 4 }}>
                        {isPresent && canRequestLatePunch(item) && (
                          <TouchableOpacity
                            onPress={() => openLatePunch(item)}
                            activeOpacity={0.85}
                            className="flex-row items-center bg-brand-cardTint border border-brand-primary/30 rounded-full px-2.5 py-1"
                          >
                            <Clock size={10} color="#5B4FD1" />
                            <Text className="text-[9.5px] font-black text-brand-primary ml-1">Late punch</Text>
                          </TouchableOpacity>
                        )}
                        {isPresent && isLatePunchCard(item) && lateElig.limitReached && !lateElig.requestStatus && (
                          <View className="flex-row items-center bg-slate-100 border border-slate-200 rounded-full px-2.5 py-1">
                            <Clock size={10} color="#7A76A6" />
                            <Text className="text-[9.5px] font-black text-brand-muted ml-1">Late punch limit {lateElig.used}/{lateElig.limit}</Text>
                          </View>
                        )}
                        {isPresent && isLatePunchCard(item) && lateElig.requestStatus === "PENDING" && (
                          <View className="flex-row items-center bg-brand-cardTint border border-brand-primary/20 rounded-full px-2.5 py-1">
                            <Clock size={10} color="#5B4FD1" />
                            <Text className="text-[9.5px] font-black text-brand-primary ml-1">Late punch sent</Text>
                          </View>
                        )}
                        {isPresent && isLatePunchCard(item) && lateElig.requestStatus === "APPROVED" && (
                          <View className="flex-row items-center bg-[#E7FAEE] border border-[#1FAE5C]/30 rounded-full px-2.5 py-1">
                            <ShieldCheck size={10} color="#1FAE5C" />
                            <Text className="text-[9.5px] font-black text-[#1FAE5C] ml-1">Late punch approved</Text>
                          </View>
                        )}
                        {isPresent && canRequestCheckout(item) && (
                          <TouchableOpacity
                            onPress={() => openCheckoutRequest(item)}
                            activeOpacity={0.85}
                            className="flex-row items-center bg-[#FEF2D9] border border-[#D08A0C]/30 rounded-full px-2.5 py-1"
                          >
                            <Send size={10} color="#D08A0C" />
                            <Text className="text-[9.5px] font-black text-[#D08A0C] ml-1">Missed check-out</Text>
                          </TouchableOpacity>
                        )}
                      </View>

                      <View
                        className={`px-2.5 py-0.5 rounded-full border ${isPresent
                            ? "bg-[#E7FAEE] border-[#1FAE5C]/20"
                            : isLeave
                              ? "bg-[#FEF2D9] border-[#D08A0C]/20"
                              : isPermission
                                ? "bg-brand-cardTint border-brand-primary/20"
                                : isOD
                                  ? "bg-[#E0F2FE] border-[#0284C7]/20"
                                  : "bg-[#FDE9E8] border-[#E4453C]/20"
                          }`}
                      >
                        <Text
                          className={`text-[9.5px] font-black uppercase ${isPresent
                              ? "text-[#1FAE5C]"
                              : isLeave
                                ? "text-[#D08A0C]"
                                : isPermission
                                  ? "text-brand-primary"
                                  : isOD
                                    ? "text-[#0284C7]"
                                    : "text-[#E4453C]"
                            }`}
                        >
                          {item.statusBadge || (isPresent ? "PRESENT" : isLeave ? "LEAVE" : "ABSENT")}
                        </Text>
                      </View>
                    </View>

                    {/* Missed check-out request */}
                    {isPresent && isMissingTime(item.checkOut) && requestStatusOf(item) === "PENDING" && (
                      <View className="flex-row items-center justify-center bg-brand-cardTint border border-brand-primary/20 rounded-xl py-2 mb-2">
                        <Clock size={12} color="#5B4FD1" />
                        <Text className="text-[11px] font-black text-brand-primary ml-1.5">Request sent • waiting for admin</Text>
                      </View>
                    )}
                    {isPresent && requestStatusOf(item) === "APPROVED" && (
                      <View className="flex-row items-center justify-center bg-[#E7FAEE] border border-[#1FAE5C]/30 rounded-xl py-2 mb-2">
                        <ShieldCheck size={12} color="#1FAE5C" />
                        <Text className="text-[11px] font-black text-[#1FAE5C] ml-1.5">
                          Approved by admin{shownCheckOut(item) !== "--:--" ? ` • Check-out ${shownCheckOut(item)}` : ""}
                        </Text>
                      </View>
                    )}
                    {isPresent && isMissingTime(item.checkOut) && requestStatusOf(item) === "REJECTED" && (
                      <View className="bg-rose-50 border border-rose-200 rounded-xl py-1.5 mb-2 items-center">
                        <Text className="text-[10.5px] font-black text-rose-600">Last request was rejected. You can send it again.</Text>
                      </View>
                    )}

                    {/* 2. Body: Balanced 3-Column Center-Aligned Row */}
                    {isPresent ? (
                      <View className="flex-row items-center justify-between py-1">
                        {/* Left Column: Check In */}
                        <View className="flex-1 items-start">
                          <Text className="text-[10px] font-bold text-brand-muted uppercase tracking-wider">
                            Check In
                          </Text>
                          <Text className="text-xs font-black text-brand-dark mt-0.5">
                            {item.checkIn || "--:--"}
                          </Text>
                        </View>

                        {/* Center Column: Direct Break History Button */}
                        <View className="flex-1 items-center px-1">
                          <TouchableOpacity
                            activeOpacity={0.75}
                            onPress={() => handleOpenDetails(item)}
                            className="bg-brand-cardTint border border-brand-primary/25 px-2.5 py-1.5 rounded-xl items-center flex-row gap-1 shadow-2xs active:bg-[#E3E0F8]"
                          >
                            <Coffee size={12} color="#5B4FD1" />
                            <View className="items-center">
                              <Text className="text-[10.5px] font-black text-brand-primary">
                                {breakMins}m Breaks
                              </Text>
                              {penaltyInr > 0 ? (
                                <Text className="text-[8.5px] font-bold text-rose-600">
                                  -₹{penaltyInr} penalty
                                </Text>
                              ) : (
                                <Text className="text-[8.5px] font-semibold text-brand-muted">
                                  {breakCount} session{breakCount === 1 ? "" : "s"}
                                </Text>
                              )}
                            </View>
                            <ChevronRight size={11} color="#5B4FD1" />
                          </TouchableOpacity>
                        </View>

                        {/* Right Column: Check Out */}
                        <View className="flex-1 items-end">
                          <Text className="text-[10px] font-bold text-brand-muted uppercase tracking-wider">
                            Check Out
                          </Text>
                          <Text className="text-xs font-black text-brand-dark mt-0.5">
                            {shownCheckOut(item)}
                          </Text>
                        </View>
                      </View>
                    ) : (
                      <View className="flex-row justify-between items-center py-1">
                        <Text className="text-[11px] font-semibold text-brand-muted">
                          {item.subtitle || "No punch recorded"}
                        </Text>
                        <Text className="text-[11px] font-black text-brand-dark">
                          {item.detailRight || (isOffDay ? "—" : "Absent")}
                        </Text>
                      </View>
                    )}
                  </View>
                );
              })}
            </View>
          )}
        </ScrollView>

        {/* ========================================================================= */}
        {/* BREAK & PENALTY DETAILS MODAL                                            */}
        {/* ========================================================================= */}
        <Modal
          visible={isDetailModalVisible}
          transparent
          animationType="fade"
          onRequestClose={() => setIsDetailModalVisible(false)}
        >
          <View className="flex-1 bg-black/60 items-center justify-center px-4">
            <View className="w-full max-w-sm bg-white rounded-3xl p-5 shadow-2xl border border-brand-border">

              {/* Modal Header */}
              <View className="flex-row items-center justify-between pb-3 mb-3 border-b border-brand-border">
                <View>
                  <Text className="text-sm font-black text-brand-dark">Shift & Break Breakdown</Text>
                  <Text className="text-[10px] font-semibold text-brand-muted">{selectedRecord?.date}</Text>
                </View>
                <TouchableOpacity
                  onPress={() => setIsDetailModalVisible(false)}
                  className="w-7 h-7 rounded-full bg-brand-canvas items-center justify-center active:bg-slate-200"
                >
                  <X size={16} color="#1F1B3D" />
                </TouchableOpacity>
              </View>

              {/* Penalty / Allowance Overview Card */}
              <View className="bg-brand-canvas border border-brand-border rounded-2xl p-3 mb-3">
                <View className="flex-row items-center justify-between mb-2">
                  <View className="flex-row items-center gap-1.5">
                    <Clock size={13} color="#5B4FD1" />
                    <Text className="text-[11px] font-bold text-brand-dark">Total Break Used</Text>
                  </View>
                  <Text className={`text-xs font-black ${totalBreakMins > 80 ? "text-rose-600" : "text-brand-primary"}`}>
                    {totalBreakMins}m / 80m
                  </Text>
                </View>

                {/* Check hasPenalty instead of just excessBreakMins */}
                {hasPenalty ? (
                  <View className="bg-rose-50 border border-rose-200 rounded-xl p-2.5 mt-1">
                    <View className="flex-row items-center gap-1.5 mb-1">
                      <AlertTriangle size={13} color="#E11D48" />
                      <Text className="text-[10px] font-black text-rose-700 uppercase tracking-wider">
                        Shift & Break Penalty Applied
                      </Text>
                    </View>
                    <View className="flex-row justify-between items-center">
                      <Text className="text-[10px] font-semibold text-rose-600">
                        {penaltyHours > 0 ? `Deduction: ${penaltyHours.toFixed(1)} hrs` : `Excess break: +${excessBreakMins}m`}
                      </Text>
                      {penaltyInr > 0 && (
                        <Text className="text-xs font-black text-rose-700">
                          - ₹{penaltyInr}
                        </Text>
                      )}
                    </View>
                  </View>
                ) : (
                  <View className="bg-emerald-50 border border-emerald-200 rounded-xl p-2 mt-1">
                    <Text className="text-[10px] font-bold text-emerald-700 text-center">
                      Regular Shift • No penalties applied
                    </Text>
                  </View>
                )}
              </View>

              {/* Break Sessions Log */}
              <Text className="text-[11px] font-black text-brand-dark uppercase tracking-wider mb-2">
                Logged Break Sessions ({selectedBreaks.length})
              </Text>

              {selectedBreaks.length === 0 ? (
                <View className="py-5 items-center justify-center bg-slate-50 rounded-2xl border border-dashed border-slate-200 mb-4">
                  <Coffee size={20} color="#94A3B8" />
                  <Text className="text-xs font-semibold text-brand-muted mt-1.5">No breaks logged for this date</Text>
                </View>
              ) : (
                <ScrollView style={{ maxHeight: 180 }} showsVerticalScrollIndicator={false} className="mb-4 space-y-2">
                  {selectedBreaks.map((b, idx) => (
                    <View
                      key={b.id || idx}
                      className="flex-row items-center justify-between p-2.5 bg-brand-canvas border border-brand-border rounded-xl mb-1.5"
                    >
                      <View className="flex-row items-center gap-2">
                        <View className={`w-7 h-7 rounded-lg items-center justify-center ${b.type === "LUNCH" ? "bg-amber-100" : "bg-indigo-100"
                          }`}>
                          {b.type === "LUNCH" ? (
                            <Utensils size={13} color="#D97706" />
                          ) : (
                            <Coffee size={13} color="#5B4FD1" />
                          )}
                        </View>
                        <View>
                          <Text className="text-xs font-bold text-brand-dark">{b.title || "Break"}</Text>
                          <Text className="text-[9.5px] font-semibold text-brand-muted">
                            {b.startTime || "--"} - {b.endTime || "--"}
                          </Text>
                        </View>
                      </View>
                      <Text className="text-xs font-black text-brand-dark">
                        {b.durationMinutes ?? (b.durationSeconds ? Math.ceil(b.durationSeconds / 60) : 0)}m
                      </Text>
                    </View>
                  ))}
                </ScrollView>
              )}

              {/* Close Button */}
              <TouchableOpacity
                onPress={() => setIsDetailModalVisible(false)}
                className="w-full py-2.5 bg-brand-primary rounded-xl items-center active:opacity-90"
              >
                <Text className="text-xs font-black text-white uppercase tracking-wider">Close Details</Text>
              </TouchableOpacity>
            </View>
          </View>
        </Modal>

        {/* ========================================================================= */}
        {/* MISSED CHECK-OUT REQUEST MODAL                                           */}
        {/* ========================================================================= */}
        <Modal
          visible={!!reqRecord}
          transparent
          animationType="fade"
          onRequestClose={() => setReqRecord(null)}
        >
          <KeyboardAvoidingView
            behavior="padding"
            className="flex-1 bg-black/60 items-center justify-center px-4"
          >
            <View className="w-full max-w-sm bg-white rounded-3xl p-5 border border-brand-border">
              <View className="flex-row items-center justify-between pb-3 mb-3 border-b border-brand-border">
                <View>
                  <Text className="text-sm font-black text-brand-dark">Request Check-Out</Text>
                  <Text className="text-[10px] font-semibold text-brand-muted">
                    {reqRecord?.date} • Check-in {reqRecord?.checkIn}
                  </Text>
                </View>
                <TouchableOpacity
                  onPress={() => setReqRecord(null)}
                  className="w-7 h-7 rounded-full bg-brand-canvas items-center justify-center"
                >
                  <X size={16} color="#1F1B3D" />
                </TouchableOpacity>
              </View>

              {reqDone ? (
                <View>
                  <View className="bg-emerald-50 border border-emerald-200 rounded-xl p-3 mb-4">
                    <Text className="text-xs font-bold text-emerald-700 text-center">{reqDone}</Text>
                  </View>
                  <TouchableOpacity
                    onPress={() => setReqRecord(null)}
                    className="w-full py-2.5 bg-brand-primary rounded-xl items-center"
                  >
                    <Text className="text-xs font-black text-white uppercase tracking-wider">Done</Text>
                  </TouchableOpacity>
                </View>
              ) : (
                <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
                  <Text className="text-[10px] font-black text-brand-muted uppercase tracking-wider mb-1.5">
                    Time you left
                  </Text>
                  <View className="flex-row items-center mb-3">
                    <TextInput
                      value={reqHour}
                      onChangeText={(t) => setReqHour(t.replace(/[^0-9]/g, "").slice(0, 2))}
                      placeholder="HH"
                      placeholderTextColor="#9CA3AF"
                      keyboardType="number-pad"
                      maxLength={2}
                      className="w-14 text-center bg-brand-canvas border border-brand-border rounded-xl py-2 text-sm font-black text-brand-dark"
                    />
                    <Text className="mx-1.5 text-base font-black text-brand-dark">:</Text>
                    <TextInput
                      value={reqMinute}
                      onChangeText={(t) => setReqMinute(t.replace(/[^0-9]/g, "").slice(0, 2))}
                      placeholder="MM"
                      placeholderTextColor="#9CA3AF"
                      keyboardType="number-pad"
                      maxLength={2}
                      className="w-14 text-center bg-brand-canvas border border-brand-border rounded-xl py-2 text-sm font-black text-brand-dark"
                    />
                    <View className="flex-row ml-3 bg-brand-canvas border border-brand-border rounded-xl p-0.5">
                      {(["AM", "PM"] as const).map((ap) => (
                        <TouchableOpacity
                          key={ap}
                          onPress={() => setReqAmPm(ap)}
                          className={`px-3 py-1.5 rounded-lg ${reqAmPm === ap ? "bg-brand-primary" : "bg-transparent"}`}
                        >
                          <Text className={`text-[11px] font-black ${reqAmPm === ap ? "text-white" : "text-brand-muted"}`}>
                            {ap}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  </View>

                  <Text className="text-[10px] font-black text-brand-muted uppercase tracking-wider mb-1.5">
                    What went wrong
                  </Text>
                  <View className="flex-row flex-wrap gap-2 mb-3">
                    {REASONS.map((r) => (
                      <TouchableOpacity
                        key={r}
                        onPress={() => setReqReason(r)}
                        className={`px-3 py-1.5 rounded-full border ${
                          reqReason === r ? "bg-brand-primary border-brand-primary" : "bg-white border-brand-border"
                        }`}
                      >
                        <Text className={`text-[11px] font-bold ${reqReason === r ? "text-white" : "text-brand-muted"}`}>
                          {r}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>

                  <TextInput
                    value={reqNote}
                    onChangeText={setReqNote}
                    placeholder="Add a note (optional)"
                    placeholderTextColor="#9CA3AF"
                    multiline
                    className="bg-brand-canvas border border-brand-border rounded-xl px-3 py-2 text-xs font-semibold text-brand-dark mb-3"
                    style={{ minHeight: 60, textAlignVertical: "top" }}
                  />

                  {reqError ? (
                    <Text className="text-[11px] font-bold text-rose-600 mb-3">{reqError}</Text>
                  ) : null}

                  <TouchableOpacity
                    onPress={submitCheckoutRequest}
                    disabled={reqSending}
                    className={`w-full py-2.5 rounded-xl items-center ${reqSending ? "bg-brand-primary/60" : "bg-brand-primary"}`}
                  >
                    {reqSending ? (
                      <ActivityIndicator size="small" color="#FFFFFF" />
                    ) : (
                      <Text className="text-xs font-black text-white uppercase tracking-wider">Send to Admin</Text>
                    )}
                  </TouchableOpacity>
                </ScrollView>
              )}
            </View>
          </KeyboardAvoidingView>
        </Modal>


        {/* ========================================================================= */}
        {/* LATE PUNCH REQUEST MODAL (today only)                                    */}
        {/* ========================================================================= */}
        <Modal
          visible={!!lpRecord}
          transparent
          animationType="fade"
          onRequestClose={() => setLpRecord(null)}
        >
          <KeyboardAvoidingView
            behavior="padding"
            className="flex-1 bg-black/60 items-center justify-center px-4"
          >
            <View className="w-full max-w-sm bg-white rounded-3xl p-5 border border-brand-border">
              <View className="flex-row items-center justify-between pb-3 mb-3 border-b border-brand-border">
                <View>
                  <Text className="text-sm font-black text-brand-dark">Late Punch Request</Text>
                  <Text className="text-[10px] font-semibold text-brand-muted">
                    {lpRecord?.date} • Saved check-in {lpRecord?.checkIn}
                  </Text>
                </View>
                <TouchableOpacity
                  onPress={() => setLpRecord(null)}
                  className="w-7 h-7 rounded-full bg-brand-canvas items-center justify-center"
                >
                  <X size={16} color="#1F1B3D" />
                </TouchableOpacity>
              </View>

              {lpDone ? (
                <View>
                  <View className="bg-emerald-50 border border-emerald-200 rounded-xl p-3 mb-4">
                    <Text className="text-xs font-bold text-emerald-700 text-center">{lpDone}</Text>
                  </View>
                  <TouchableOpacity
                    onPress={() => setLpRecord(null)}
                    className="w-full py-2.5 bg-brand-primary rounded-xl items-center"
                  >
                    <Text className="text-xs font-black text-white uppercase tracking-wider">Done</Text>
                  </TouchableOpacity>
                </View>
              ) : (
                <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
                  <Text className="text-[10px] font-bold text-brand-muted mb-3">
                    {lateElig.used} of {lateElig.limit} late punch requests used this month
                  </Text>
                  <Text className="text-[10px] font-black text-brand-muted uppercase tracking-wider mb-1.5">
                    I really arrived at
                  </Text>
                  <View className="flex-row items-center mb-3">
                    <TextInput
                      value={lpHour}
                      onChangeText={(t) => setLpHour(t.replace(/[^0-9]/g, "").slice(0, 2))}
                      placeholder="HH"
                      placeholderTextColor="#9CA3AF"
                      keyboardType="number-pad"
                      maxLength={2}
                      className="w-14 text-center bg-brand-canvas border border-brand-border rounded-xl py-2 text-sm font-black text-brand-dark"
                    />
                    <Text className="mx-1.5 text-base font-black text-brand-dark">:</Text>
                    <TextInput
                      value={lpMinute}
                      onChangeText={(t) => setLpMinute(t.replace(/[^0-9]/g, "").slice(0, 2))}
                      placeholder="MM"
                      placeholderTextColor="#9CA3AF"
                      keyboardType="number-pad"
                      maxLength={2}
                      className="w-14 text-center bg-brand-canvas border border-brand-border rounded-xl py-2 text-sm font-black text-brand-dark"
                    />
                    <View className="flex-row ml-3 bg-brand-canvas border border-brand-border rounded-xl p-0.5">
                      {(["AM", "PM"] as const).map((ap) => (
                        <TouchableOpacity
                          key={ap}
                          onPress={() => setLpAmPm(ap)}
                          className={`px-3 py-1.5 rounded-lg ${lpAmPm === ap ? "bg-brand-primary" : "bg-transparent"}`}
                        >
                          <Text className={`text-[11px] font-black ${lpAmPm === ap ? "text-white" : "text-brand-muted"}`}>
                            {ap}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  </View>

                  <Text className="text-[10px] font-black text-brand-muted uppercase tracking-wider mb-1.5">
                    What happened
                  </Text>
                  <View className="flex-row flex-wrap gap-2 mb-3">
                    {LATE_REASONS.map((r) => (
                      <TouchableOpacity
                        key={r}
                        onPress={() => setLpReason(r)}
                        className={`px-3 py-1.5 rounded-full border ${
                          lpReason === r ? "bg-brand-primary border-brand-primary" : "bg-white border-brand-border"
                        }`}
                      >
                        <Text className={`text-[11px] font-bold ${lpReason === r ? "text-white" : "text-brand-muted"}`}>
                          {r}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>

                  <TextInput
                    value={lpNote}
                    onChangeText={setLpNote}
                    placeholder="Add a note (optional)"
                    placeholderTextColor="#9CA3AF"
                    multiline
                    maxLength={500}
                    className="bg-brand-canvas border border-brand-border rounded-xl px-3 py-2 text-xs font-semibold text-brand-dark mb-3"
                    style={{ minHeight: 60, textAlignVertical: "top" }}
                  />

                  {lpError ? (
                    <Text className="text-[11px] font-bold text-rose-600 mb-3">{lpError}</Text>
                  ) : null}

                  <TouchableOpacity
                    onPress={submitLatePunch}
                    disabled={lpSending}
                    className={`w-full py-2.5 rounded-xl items-center ${lpSending ? "bg-brand-primary/60" : "bg-brand-primary"}`}
                  >
                    {lpSending ? (
                      <ActivityIndicator size="small" color="#FFFFFF" />
                    ) : (
                      <Text className="text-xs font-black text-white uppercase tracking-wider">Send to Admin</Text>
                    )}
                  </TouchableOpacity>
                </ScrollView>
              )}
            </View>
          </KeyboardAvoidingView>
        </Modal>

      </View>
    </ScreenContainer>
  );
}