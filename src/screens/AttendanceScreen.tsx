import React, { useState, useEffect, useCallback } from "react";
import { useFocusEffect } from "@react-navigation/native";
import {
  View,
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
  Send,
  MapPin
} from "lucide-react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import { Text } from "../components/ui/AppText";
import { IconTile, PillButton, TimeText } from "../components/ui/Finish";
import { finish, RADIUS } from "../theme/finish";
import { fontFamilyFor } from "../theme/fonts";
import { useTabBarSpace } from "../hooks/useTabBarSpace";
import { UserSession } from "../services/UserSession";
import { BASE_HOST } from "../constants/config";
import { useResponsive, PAGE_MAX_WIDTH } from "../hooks/useResponsive";

import { alpha, useBrand } from "../theme/brandTheme";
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

  // ---------------------------------------------------------------- look (TL finish, company theme)
  const t = useBrand();
  const f = finish(t);
  const { contentPadding } = useTabBarSpace();

  const goBack = () => {
    if (navigation?.canGoBack?.() && navigation?.goBack) navigation.goBack();
    else navigation.navigate("Home");
  };

  const now = new Date();
  const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const todayLabel = `${DAYS[now.getDay()]} ${now.getDate()} ${MON[now.getMonth()]}`;
  const monthLabel = now.toLocaleDateString("en-US", { month: "long", year: "numeric" });
  const todayIso = localIso(now);

  // status colours stay fixed (same in every company theme)
  const GOOD = { bg: "#E4F6EC", fg: "#1B7A4A" };
  const WAIT = { bg: "#FEF2D9", fg: "#9A6200" };
  const BAD = { bg: "#FDE9E8", fg: "#C2352C" };
  const SKY = { bg: "#E0F2FE", fg: "#0369A1" };

  // bar under the monthly numbers: present / late-half / absent shares
  const sumTotal = monthlySummary.present + monthlySummary.lateHalf + monthlySummary.absent;
  const share = (n: number) => (sumTotal > 0 ? `${(n / sumTotal) * 100}%` : "0%");

  // "08/12" -> big 08, small /12 and a bar; anything else is shown as it comes
  const leaveCards = [
    { key: "earned", label: "Earned", value: leaveBalances.earned, color: "#1F9D55" },
    { key: "casual", label: "Casual", value: leaveBalances.casual, color: "#D48A00" },
    { key: "sick", label: "Sick", value: leaveBalances.sick, color: "#D93025" },
  ];

  const card = [{ backgroundColor: t.card, borderRadius: RADIUS.card }, f.card];
  const eyebrow = { fontSize: 11, fontWeight: "700" as const, letterSpacing: 1.1, textTransform: "uppercase" as const, color: t.low };

  const Chip = ({ label, tone }: { label: string; tone: { bg: string; fg: string } }) => (
    <View className="flex-row items-center" style={{ alignSelf: "flex-start", gap: 6, backgroundColor: tone.bg, borderRadius: 999, paddingLeft: 9, paddingRight: 10, paddingVertical: 4, marginTop: 10 }}>
      <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: tone.fg }} />
      <Text style={{ fontSize: 11.5, fontWeight: "700", color: tone.fg }}>{label}</Text>
    </View>
  );

  const SectionTitle = ({ title, right }: { title: string; right?: React.ReactNode }) => (
    <View className="flex-row items-center justify-between" style={{ paddingHorizontal: 6, marginTop: 10 }}>
      <Text style={{ fontSize: 20, lineHeight: 26, fontWeight: "800", letterSpacing: -0.4, color: t.dark }}>{title}</Text>
      {right}
    </View>
  );

  // ---------------- today's check-in / check-out boxes (phone card and website strip)
  const todayBoxes = [
    { k: "Check-in", v: todayData.checkIn, chip: todayData.hasCheckedIn ? { label: "On Time", tone: GOOD } : { label: "Pending", tone: WAIT } },
    { k: "Check-out", v: todayData.checkOut, chip: todayData.isCheckedOut ? { label: "Completed", tone: GOOD } : { label: "Pending", tone: WAIT } },
  ];
  const todayBox = (x: (typeof todayBoxes)[number]) => (
    <View key={x.k} style={{ flex: 1, minWidth: 0, backgroundColor: t.canvas, borderWidth: 1, borderColor: f.hairline, borderRadius: RADIUS.inner, paddingVertical: 14, paddingHorizontal: 12 }}>
      <Text style={{ fontSize: 11, fontWeight: "700", letterSpacing: 0.9, textTransform: "uppercase", color: t.low }}>{x.k}</Text>
      <View style={{ marginTop: 6 }}>
        <TimeText value={x.v} size={22} dim={isMissingTime(x.v)} />
      </View>
      <Chip label={x.chip.label} tone={x.chip.tone} />
    </View>
  );

  // ---------------- today: quick punch + check-in / check-out (one floating card)
  const todayCard = (
    <View
      style={[
        { padding: 6, borderRadius: 32, backgroundColor: "rgba(255,255,255,0.55)", borderWidth: 1, borderColor: "rgba(255,255,255,0.75)" },
        f.float,
      ]}
    >
      <View style={{ backgroundColor: t.card, borderRadius: 26, borderWidth: 1, borderColor: f.hairline, padding: 20 }}>
        <View style={{ paddingBottom: 14, borderBottomWidth: 1, borderBottomColor: f.hairline }}>
          <Text style={eyebrow}>Today · {todayLabel}</Text>
          <View className="flex-row items-center" style={{ gap: 6, marginTop: 3 }}>
            <MapPin size={14} color={t.primary} />
            <Text style={{ fontSize: 12.5, fontWeight: "600", color: t.muted }}>Geofence & camera clock-in</Text>
          </View>
        </View>

        <View className="flex-row" style={{ gap: 10, marginTop: 16 }}>
          {todayBoxes.map((x) => todayBox(x))}
        </View>

        <PillButton
          label="Punch"
          sub="Selfie + live GPS"
          Icon={Fingerprint}
          variant="accent"
          height={58}
          onPress={() => navigation.navigate("PunchClock")}
          style={{ marginTop: 16 }}
        />
      </View>
    </View>
  );

  // ---------------- monthly summary
  const summaryCard = (
    <View style={[card, { paddingVertical: 18, paddingHorizontal: 12 }]}>
      <View className="flex-row">
        {[
          { v: String(monthlySummary.present), l: "Present", c: "#1B7A4A" },
          { v: String(monthlySummary.lateHalf).padStart(2, "0"), l: "Late/Half", c: "#B7790B" },
          { v: String(monthlySummary.absent).padStart(2, "0"), l: "Absent", c: "#C2352C" },
          { v: `${monthlySummary.ratio}%`, l: "Ratio", c: t.primary },
        ].map((k, i) => (
          <View key={k.l} className="flex-1 items-center" style={{ borderLeftWidth: i ? 1 : 0, borderLeftColor: f.hairline, paddingHorizontal: 2 }}>
            <Text style={{ fontSize: 24, lineHeight: 30, fontWeight: "800", letterSpacing: -0.4, color: k.c, fontVariant: ["tabular-nums"] }} numberOfLines={1}>{k.v}</Text>
            <Text style={{ fontSize: 11, fontWeight: "700", letterSpacing: 0.5, textTransform: "uppercase", color: t.low, marginTop: 2 }} numberOfLines={1}>{k.l}</Text>
          </View>
        ))}
      </View>
      <View style={{ marginTop: 16, paddingTop: 14, paddingHorizontal: 4, borderTopWidth: 1, borderTopColor: f.hairline }}>
        <View className="flex-row justify-between">
          <Text style={{ fontSize: 12.5, fontWeight: "600", color: t.muted }}>Attendance this month</Text>
          <Text style={{ fontSize: 12.5, fontWeight: "800", color: t.primary }}>{monthlySummary.ratio}%</Text>
        </View>
        <View style={{ height: 8, borderRadius: 999, backgroundColor: t.cardTint, marginTop: 8, overflow: "hidden", flexDirection: "row" }}>
          <View style={{ width: share(monthlySummary.present) as any, backgroundColor: "#1F9D55" }} />
          <View style={{ width: share(monthlySummary.lateHalf) as any, backgroundColor: "#D48A00" }} />
          <View style={{ width: share(monthlySummary.absent) as any, backgroundColor: "#D93025" }} />
        </View>
      </View>
    </View>
  );

  // ---------------- leave balances
  const leaveRow = (
    <View className="flex-row" style={{ gap: 10 }}>
      {leaveCards.map((l) => {
        const m = /^\s*(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)\s*$/.exec(String(l.value ?? ""));
        const have = m ? Number(m[1]) : 0;
        const total = m ? Number(m[2]) : 0;
        const pct = total > 0 ? Math.min(100, (have / total) * 100) : 0;
        return (
          <View key={l.key} style={[card, { flex: 1, minWidth: 0, paddingVertical: 14, paddingHorizontal: 12 }]}>
            <View className="flex-row items-center" style={{ gap: 6 }}>
              <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: l.color }} />
              <Text style={{ fontSize: 12, fontWeight: "700", color: t.muted }}>{l.label}</Text>
            </View>
            <Text style={{ fontSize: 22, lineHeight: 28, fontWeight: "800", letterSpacing: -0.4, color: t.dark, marginTop: 8, fontVariant: ["tabular-nums"] }} numberOfLines={1}>
              {m ? m[1] : l.value}
              {m ? <Text style={{ fontSize: 13, fontWeight: "700", letterSpacing: 0, color: t.low }}>/{m[2]}</Text> : null}
            </Text>
            <View style={{ height: 5, borderRadius: 999, backgroundColor: t.canvas, marginTop: 10, overflow: "hidden" }}>
              <View style={{ width: `${pct}%`, height: "100%", borderRadius: 999, backgroundColor: l.color }} />
            </View>
          </View>
        );
      })}
    </View>
  );

  // ---------------- filters
  const filterRow = (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: 2, paddingVertical: 4 }}>
      {(["All", "Present", "Leave", "Permission", "OD"] as FilterTab[]).map((ft) => {
        const on = filterType === ft;
        return (
          <TouchableOpacity key={ft} onPress={() => setFilterType(ft)} activeOpacity={0.85} style={[{ borderRadius: 999 }, on ? f.primaryGlow : null]}>
            {on ? (
              <LinearGradient colors={[t.primary, t.primaryDark]} start={{ x: 0, y: 0 }} end={{ x: 0, y: 1 }} style={{ borderRadius: 999, paddingHorizontal: 16, paddingVertical: 9 }}>
                <Text style={{ fontSize: 12.5, fontWeight: "700", color: "#FFFFFF" }}>{ft}</Text>
              </LinearGradient>
            ) : (
              <View style={{ borderRadius: 999, paddingHorizontal: 16, paddingVertical: 9, backgroundColor: t.card, borderWidth: 1, borderColor: f.hairline }}>
                <Text style={{ fontSize: 12.5, fontWeight: "700", color: t.muted }}>{ft}</Text>
              </View>
            )}
          </TouchableOpacity>
        );
      })}
    </ScrollView>
  );

  // small rounded action / state chip under the record date
  const ActionChip = ({ Icon, label, tone, onPress }: { Icon: any; label: string; tone: { bg: string; fg: string }; onPress?: () => void }) => {
    const body = (
      <View className="flex-row items-center" style={{ gap: 6, backgroundColor: tone.bg, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 7 }}>
        <Icon size={13} color={tone.fg} />
        <Text style={{ fontSize: 12, fontWeight: "700", color: tone.fg }}>{label}</Text>
      </View>
    );
    return onPress ? <TouchableOpacity onPress={onPress} activeOpacity={0.85}>{body}</TouchableOpacity> : body;
  };

  const Banner = ({ Icon, text, tone }: { Icon: any; text: string; tone: { bg: string; fg: string } }) => (
    <View className="flex-row items-center justify-center" style={{ gap: 7, marginTop: 12, paddingVertical: 9, paddingHorizontal: 10, borderRadius: 14, backgroundColor: tone.bg }}>
      <Icon size={14} color={tone.fg} />
      <Text style={{ fontSize: 12, fontWeight: "700", color: tone.fg, flexShrink: 1, textAlign: "center" }}>{text}</Text>
    </View>
  );

  const TINT = { bg: t.cardTint, fg: t.primary };
  const GREY = { bg: t.canvas, fg: t.muted };

  // ---------------- records: what each row shows (shared by the phone cards and the website table)
  const recordMeta = (item: any, index: number) => {
    const isPresent = item.recordType === "PRESENT" || item.status === "Present";
    const isLeave = item.recordType === "LEAVE" || item.status === "Leave";
    const isPermission = item.recordType === "PERMISSION";
    const isOD = item.recordType === "OD";
    const isOffDay = item.recordType === "OFF_DAY" || item.status === "Off Day";

    const breakCount = Array.isArray(item.breakHistory) ? item.breakHistory.length : 0;
    const breakMins = item.breakMinutes ?? 0;
    const penaltyInrRow = item.totalPenaltyInr ?? 0;
    const recordKey = item.id || item.date || `rec-row-${index}`;
    const statusTone = isPresent ? GOOD : isLeave ? WAIT : isPermission ? TINT : isOD ? SKY : BAD;
    const statusText = item.statusBadge || (isPresent ? "PRESENT" : isLeave ? "LEAVE" : "ABSENT");
    const isToday = recordIso(item) === todayIso;

    const actions: React.ReactNode[] = [];
    if (isPresent && canRequestLatePunch(item))
      actions.push(<ActionChip key="lp" Icon={Clock} label="Late punch" tone={TINT} onPress={() => openLatePunch(item)} />);
    if (isPresent && isLatePunchCard(item) && lateElig.limitReached && !lateElig.requestStatus)
      actions.push(<ActionChip key="lpl" Icon={Clock} label={`Late punch limit ${lateElig.used}/${lateElig.limit}`} tone={GREY} />);
    if (isPresent && isLatePunchCard(item) && lateElig.requestStatus === "PENDING")
      actions.push(<ActionChip key="lps" Icon={Clock} label="Late punch sent" tone={TINT} />);
    if (isPresent && isLatePunchCard(item) && lateElig.requestStatus === "APPROVED")
      actions.push(<ActionChip key="lpa" Icon={ShieldCheck} label="Late punch approved" tone={GOOD} />);
    if (isPresent && canRequestCheckout(item))
      actions.push(<ActionChip key="mc" Icon={Send} label="Missed check-out" tone={WAIT} onPress={() => openCheckoutRequest(item)} />);

    // missed check-out request state
    const reqState = requestStatusOf(item);
    const request =
      isPresent && isMissingTime(item.checkOut) && reqState === "PENDING"
        ? { Icon: Clock, text: "Request sent · waiting for admin", tone: TINT }
        : isPresent && reqState === "APPROVED"
        ? { Icon: ShieldCheck, text: `Approved by admin${shownCheckOut(item) !== "--:--" ? ` · Check-out ${shownCheckOut(item)}` : ""}`, tone: GOOD }
        : isPresent && isMissingTime(item.checkOut) && reqState === "REJECTED"
        ? { Icon: AlertTriangle, text: "Last request was rejected. You can send it again.", tone: BAD }
        : null;

    return { isPresent, isOffDay, breakCount, breakMins, penaltyInrRow, recordKey, statusTone, statusText, isToday, actions, request };
  };

  // the breaks chip: opens the break details
  const breaksChip = (item: any, m: ReturnType<typeof recordMeta>, style?: object) => (
    <TouchableOpacity
      activeOpacity={0.8}
      onPress={() => handleOpenDetails(item)}
      className="flex-row items-center"
      style={[{ flexShrink: 1, gap: 6, paddingVertical: 8, paddingHorizontal: 10, borderRadius: 16, backgroundColor: t.canvas, borderWidth: 1, borderColor: f.hairline }, style]}
    >
      <Coffee size={15} color={t.primary} />
      <View>
        <Text style={{ fontSize: 12.5, fontWeight: "800", color: t.primary }} numberOfLines={1}>{m.breakMins}m breaks</Text>
        {m.penaltyInrRow > 0 ? (
          <Text style={{ fontSize: 11, fontWeight: "700", color: "#C2352C" }} numberOfLines={1}>−₹{m.penaltyInrRow} penalty</Text>
        ) : (
          <Text style={{ fontSize: 11, fontWeight: "600", color: t.low }} numberOfLines={1}>{m.breakCount} session{m.breakCount === 1 ? "" : "s"}</Text>
        )}
      </View>
      <ChevronRight size={14} color={t.low} />
    </TouchableOpacity>
  );

  const statusPill = (m: ReturnType<typeof recordMeta>) => (
    <View style={{ alignSelf: "flex-start", backgroundColor: m.statusTone.bg, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5 }}>
      <Text style={{ fontSize: 11, fontWeight: "800", letterSpacing: 0.4, textTransform: "uppercase", color: m.statusTone.fg }} numberOfLines={1}>
        {m.statusText}
      </Text>
    </View>
  );

  const recordsLoading = (
    <View className="py-12 items-center justify-center">
      <ActivityIndicator size="small" color={t.primary} />
    </View>
  );
  const recordsEmpty = <Text style={{ fontSize: 13, fontWeight: "600", color: t.muted }}>No records for this filter</Text>;

  // ---------------- records (phone: one card per day)
  const recordList = isLoading ? (
    recordsLoading
  ) : filteredRecords.length === 0 ? (
    <View style={[card, { paddingVertical: 28, alignItems: "center" }]}>{recordsEmpty}</View>
  ) : (
    <View style={{ gap: 12 }}>
      {filteredRecords.map((item: any, index: number) => {
        const m = recordMeta(item, index);
        return (
          <View key={m.recordKey} style={[card, { padding: 16 }]}>
            {/* date | status */}
            <View className="flex-row items-center justify-between" style={{ gap: 8 }}>
              <View style={{ flexShrink: 1 }}>
                <Text style={{ fontSize: 15, fontWeight: "800", letterSpacing: -0.2, color: t.dark }} numberOfLines={1}>{item.date}</Text>
                {m.isToday ? <Text style={{ fontSize: 11.5, fontWeight: "600", color: t.low, marginTop: 1 }}>Today</Text> : null}
              </View>
              {statusPill(m)}
            </View>

            {m.actions.length > 0 ? <View className="flex-row flex-wrap" style={{ gap: 6, marginTop: 12 }}>{m.actions}</View> : null}

            {/* missed check-out request state */}
            {m.request ? <Banner Icon={m.request.Icon} text={m.request.text} tone={m.request.tone} /> : null}

            {/* body */}
            {m.isPresent ? (
              <View className="flex-row items-center" style={{ gap: 8, marginTop: 14, paddingTop: 14, borderTopWidth: 1, borderTopColor: f.hairline }}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={{ fontSize: 11, fontWeight: "700", letterSpacing: 0.6, textTransform: "uppercase", color: t.low }} numberOfLines={1}>Check in</Text>
                  <View style={{ marginTop: 3 }}><TimeText value={item.checkIn || "--:--"} size={15} dim={isMissingTime(item.checkIn)} /></View>
                </View>

                {breaksChip(item, m)}

                <View style={{ flex: 1, minWidth: 0, alignItems: "flex-end" }}>
                  <Text style={{ fontSize: 11, fontWeight: "700", letterSpacing: 0.6, textTransform: "uppercase", color: t.low }} numberOfLines={1}>Check out</Text>
                  <View style={{ marginTop: 3 }}><TimeText value={shownCheckOut(item)} size={15} dim={shownCheckOut(item) === "--:--"} /></View>
                </View>
              </View>
            ) : (
              <View className="flex-row items-center justify-between" style={{ gap: 8, marginTop: 14, paddingTop: 14, borderTopWidth: 1, borderTopColor: f.hairline }}>
                <Text style={{ flexShrink: 1, fontSize: 13, fontWeight: "600", color: t.muted }}>{item.subtitle || "No punch recorded"}</Text>
                <Text style={{ fontSize: 13, fontWeight: "800", color: t.dark }}>{item.detailRight || (m.isOffDay ? "—" : "Absent")}</Text>
              </View>
            )}
          </View>
        );
      })}
    </View>
  );

  // ---------------- page body (phone and website share it)
  const body = (
    <View style={{ gap: 14 }}>
      {todayCard}

      <SectionTitle title="Monthly summary" right={<Text style={{ fontSize: 12.5, fontWeight: "600", color: t.low }}>{monthLabel}</Text>} />
      {summaryCard}

      <SectionTitle
        title="Leave balance"
        right={
          <TouchableOpacity onPress={() => navigation.navigate("Apply")} activeOpacity={0.85} style={{ backgroundColor: t.cardTint, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 }}>
            <Text style={{ fontSize: 12.5, fontWeight: "700", color: t.primary }}>+ Apply</Text>
          </TouchableOpacity>
        }
      />
      {leaveRow}

      <SectionTitle
        title="Attendance records"
        right={<Text style={{ fontSize: 12.5, fontWeight: "600", color: t.low }}>{filteredRecords.length} {filteredRecords.length === 1 ? "record" : "records"}</Text>}
      />
      {filterRow}
      {recordList}
    </View>
  );

  // ---------------- pop-ups (same logic as before, new look)
  const sheetInput = { backgroundColor: t.canvas, borderWidth: 1, borderColor: f.hairline, borderRadius: 14 };

  // plain functions (not components): a component made inside render would rebuild its text boxes
  // on every keystroke and close the keyboard
  const timeEntry = ({
    hour, setHour, minute, setMinute, ampm, setAmPm,
  }: { hour: string; setHour: (v: string) => void; minute: string; setMinute: (v: string) => void; ampm: "AM" | "PM"; setAmPm: (v: "AM" | "PM") => void }) => (
    <View className="flex-row items-center" style={{ marginBottom: 16 }}>
      <TextInput
        value={hour}
        onChangeText={(v) => setHour(v.replace(/[^0-9]/g, "").slice(0, 2))}
        placeholder="HH"
        placeholderTextColor={t.low}
        keyboardType="number-pad"
        maxLength={2}
        style={[sheetInput, { width: 60, textAlign: "center", paddingVertical: 10, fontSize: 16, fontFamily: fontFamilyFor(t.font, 800), color: t.dark }]}
      />
      <Text style={{ marginHorizontal: 8, fontSize: 18, fontWeight: "800", color: t.dark }}>:</Text>
      <TextInput
        value={minute}
        onChangeText={(v) => setMinute(v.replace(/[^0-9]/g, "").slice(0, 2))}
        placeholder="MM"
        placeholderTextColor={t.low}
        keyboardType="number-pad"
        maxLength={2}
        style={[sheetInput, { width: 60, textAlign: "center", paddingVertical: 10, fontSize: 16, fontFamily: fontFamilyFor(t.font, 800), color: t.dark }]}
      />
      <View className="flex-row" style={[sheetInput, { marginLeft: 12, padding: 3, borderRadius: 999 }]}>
        {(["AM", "PM"] as const).map((ap) => (
          <TouchableOpacity
            key={ap}
            onPress={() => setAmPm(ap)}
            style={{ paddingHorizontal: 14, paddingVertical: 7, borderRadius: 999, backgroundColor: ampm === ap ? t.primary : "transparent" }}
          >
            <Text style={{ fontSize: 12, fontWeight: "800", color: ampm === ap ? "#FFFFFF" : t.muted }}>{ap}</Text>
          </TouchableOpacity>
        ))}
      </View>
    </View>
  );

  const ReasonChips = ({ list, value, onPick }: { list: string[]; value: string; onPick: (r: string) => void }) => (
    <View className="flex-row flex-wrap" style={{ gap: 8, marginBottom: 14 }}>
      {list.map((r) => {
        const on = value === r;
        return (
          <TouchableOpacity
            key={r}
            onPress={() => onPick(r)}
            style={{ paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, backgroundColor: on ? t.primary : t.card, borderWidth: 1, borderColor: on ? t.primary : f.hairline }}
          >
            <Text style={{ fontSize: 12, fontWeight: "700", color: on ? "#FFFFFF" : t.muted }}>{r}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );

  const noteInput = ({ value, onChange, maxLength }: { value: string; onChange: (v: string) => void; maxLength?: number }) => (
    <TextInput
      value={value}
      onChangeText={onChange}
      placeholder="Add a note (optional)"
      placeholderTextColor={t.low}
      multiline
      maxLength={maxLength}
      style={[sheetInput, { paddingHorizontal: 14, paddingVertical: 10, fontSize: 13, fontFamily: fontFamilyFor(t.font, 500), color: t.dark, minHeight: 64, textAlignVertical: "top", marginBottom: 14 }]}
    />
  );

  const SheetHeader = ({ title, sub, onClose }: { title: string; sub?: string; onClose: () => void }) => (
    <View className="flex-row items-center justify-between" style={{ gap: 10, marginBottom: 16 }}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ fontSize: 18, fontWeight: "800", letterSpacing: -0.2, color: t.dark }}>{title}</Text>
        {sub ? <Text style={{ fontSize: 12.5, fontWeight: "600", color: t.low, marginTop: 2 }} numberOfLines={1}>{sub}</Text> : null}
      </View>
      <TouchableOpacity onPress={onClose} accessibilityLabel="Close" style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: t.canvas, alignItems: "center", justifyContent: "center" }}>
        <X size={16} color={t.muted} />
      </TouchableOpacity>
    </View>
  );

  const FieldLabel = ({ children }: { children: React.ReactNode }) => (
    <Text style={[eyebrow, { marginBottom: 8 }]}>{children}</Text>
  );

  // bottom sheet frame: phone = slides up from the bottom; website = centred card
  const sheet = (visible: boolean, onClose: () => void, children: React.ReactNode) => (
    <Modal visible={visible} transparent animationType={isWebDesktop ? "fade" : "slide"} onRequestClose={onClose}>
      <KeyboardAvoidingView
        behavior="padding"
        style={{ flex: 1, backgroundColor: "rgba(14,18,44,0.55)", justifyContent: isWebDesktop ? "center" : "flex-end", alignItems: "center", paddingHorizontal: isWebDesktop ? 16 : 0 }}
      >
        <TouchableOpacity activeOpacity={1} onPress={onClose} style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }} accessibilityLabel="Close" />
        <View
          style={{
            width: "100%",
            maxWidth: isWebDesktop ? 420 : undefined,
            maxHeight: "88%",
            backgroundColor: t.card,
            borderRadius: isWebDesktop ? 28 : undefined,
            borderTopLeftRadius: 30,
            borderTopRightRadius: 30,
            paddingTop: isWebDesktop ? 22 : 12,
            paddingHorizontal: 20,
            paddingBottom: isWebDesktop ? 22 : 30,
          }}
        >
          {!isWebDesktop ? <View style={{ width: 42, height: 5, borderRadius: 999, backgroundColor: t.border, alignSelf: "center", marginBottom: 14 }} /> : null}
          {children}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );

  const usedPct = Math.min(100, (totalBreakMins / 80) * 100);
  const allowPct = totalBreakMins > 80 ? (80 / totalBreakMins) * 100 : 100;

  const modals = (
    <>
      {/* BREAK & PENALTY DETAILS */}
      {sheet(isDetailModalVisible, () => setIsDetailModalVisible(false), (<>
        <SheetHeader title="Shift & break breakdown" sub={selectedRecord?.date} onClose={() => setIsDetailModalVisible(false)} />

        <View style={{ padding: 16, borderRadius: 20, backgroundColor: t.canvas, borderWidth: 1, borderColor: f.hairline }}>
          <View className="flex-row items-baseline justify-between">
            <Text style={{ fontSize: 13, fontWeight: "700", color: t.muted }}>Total break used</Text>
            <Text style={{ fontSize: 20, fontWeight: "800", letterSpacing: -0.3, color: totalBreakMins > 80 ? "#C2352C" : t.primary }}>
              {totalBreakMins}m<Text style={{ fontSize: 13, fontWeight: "700", letterSpacing: 0, color: t.low }}> / 80m</Text>
            </Text>
          </View>
          <View style={{ height: 10, borderRadius: 999, backgroundColor: "#FFFFFF", borderWidth: 1, borderColor: f.hairline, marginTop: 10, overflow: "hidden", flexDirection: "row" }}>
            {totalBreakMins > 80 ? (
              <>
                <View style={{ width: `${allowPct}%`, backgroundColor: t.primary }} />
                <View style={{ flex: 1, backgroundColor: "#C2352C" }} />
              </>
            ) : (
              <View style={{ width: `${usedPct}%`, backgroundColor: t.primary, borderRadius: 999 }} />
            )}
          </View>
        </View>

        {hasPenalty ? (
          <View className="flex-row items-center" style={{ gap: 10, marginTop: 12, paddingVertical: 12, paddingHorizontal: 14, borderRadius: 16, backgroundColor: BAD.bg }}>
            <AlertTriangle size={18} color={BAD.fg} />
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 12, fontWeight: "800", letterSpacing: 0.6, textTransform: "uppercase", color: BAD.fg }}>Penalty applied</Text>
              <Text style={{ fontSize: 12.5, fontWeight: "600", color: "#9B2C24" }}>
                {penaltyHours > 0 ? `Deduction: ${penaltyHours.toFixed(1)} hrs` : `Excess break: +${excessBreakMins}m`}
              </Text>
            </View>
            {penaltyInr > 0 ? <Text style={{ fontSize: 17, fontWeight: "800", color: BAD.fg }}>−₹{penaltyInr}</Text> : null}
          </View>
        ) : (
          <View style={{ marginTop: 12, paddingVertical: 10, borderRadius: 16, backgroundColor: GOOD.bg, alignItems: "center" }}>
            <Text style={{ fontSize: 12.5, fontWeight: "700", color: GOOD.fg }}>Regular shift · no penalties applied</Text>
          </View>
        )}

        <Text style={[eyebrow, { marginTop: 18, marginBottom: 10, marginLeft: 2 }]}>Break sessions ({selectedBreaks.length})</Text>

        {selectedBreaks.length === 0 ? (
          <View style={{ paddingVertical: 20, alignItems: "center", borderRadius: 16, borderWidth: 1, borderStyle: "dashed", borderColor: t.border, backgroundColor: t.canvas }}>
            <Coffee size={20} color={t.low} />
            <Text style={{ fontSize: 12.5, fontWeight: "600", color: t.muted, marginTop: 6 }}>No breaks logged for this date</Text>
          </View>
        ) : (
          <ScrollView style={{ maxHeight: 230 }} showsVerticalScrollIndicator={false}>
            {selectedBreaks.map((b, idx) => {
              const lunch = b.type === "LUNCH";
              return (
                <View key={b.id || idx} className="flex-row items-center" style={{ gap: 12, padding: 12, borderRadius: 16, borderWidth: 1, borderColor: f.hairline, marginBottom: 8 }}>
                  {lunch ? (
                    <View style={{ width: 38, height: 38, borderRadius: 13, backgroundColor: WAIT.bg, alignItems: "center", justifyContent: "center" }}>
                      <Utensils size={18} color="#B7790B" />
                    </View>
                  ) : (
                    <IconTile Icon={Coffee} size={38} />
                  )}
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={{ fontSize: 14, fontWeight: "700", color: t.dark }} numberOfLines={1}>{b.title || "Break"}</Text>
                    <Text style={{ fontSize: 12, fontWeight: "500", color: t.low }}>{b.startTime || "--"} – {b.endTime || "--"}</Text>
                  </View>
                  <Text style={{ fontSize: 15, fontWeight: "800", color: t.dark, fontVariant: ["tabular-nums"] }}>
                    {b.durationMinutes ?? (b.durationSeconds ? Math.ceil(b.durationSeconds / 60) : 0)}m
                  </Text>
                </View>
              );
            })}
          </ScrollView>
        )}

        <PillButton label="Close" variant="deep" height={54} onPress={() => setIsDetailModalVisible(false)} style={{ marginTop: 14 }} />
      </>))}

      {/* MISSED CHECK-OUT REQUEST */}
      {sheet(!!reqRecord, () => setReqRecord(null), (<>
        <SheetHeader title="Request check-out" sub={`${reqRecord?.date ?? ""} · Check-in ${reqRecord?.checkIn ?? ""}`} onClose={() => setReqRecord(null)} />
        {reqDone ? (
          <View>
            <View style={{ backgroundColor: GOOD.bg, borderRadius: 16, padding: 14, marginBottom: 14 }}>
              <Text style={{ fontSize: 13, fontWeight: "700", color: GOOD.fg, textAlign: "center" }}>{reqDone}</Text>
            </View>
            <PillButton label="Done" variant="deep" height={54} onPress={() => setReqRecord(null)} />
          </View>
        ) : (
          <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 16 }}>
            <FieldLabel>Time you left</FieldLabel>
            {timeEntry({ hour: reqHour, setHour: setReqHour, minute: reqMinute, setMinute: setReqMinute, ampm: reqAmPm, setAmPm: setReqAmPm })}
            <FieldLabel>What went wrong</FieldLabel>
            <ReasonChips list={REASONS} value={reqReason} onPick={setReqReason} />
            {noteInput({ value: reqNote, onChange: setReqNote })}
            {reqError ? <Text style={{ fontSize: 12, fontWeight: "700", color: BAD.fg, marginBottom: 12 }}>{reqError}</Text> : null}
            <PillButton label={reqSending ? "Sending…" : "Send to admin"} Icon={Send} variant="deep" height={54} busy={reqSending} onPress={submitCheckoutRequest} />
          </ScrollView>
        )}
      </>))}

      {/* LATE PUNCH REQUEST (today only) */}
      {sheet(!!lpRecord, () => setLpRecord(null), (<>
        <SheetHeader title="Late punch request" sub={`${lpRecord?.date ?? ""} · Saved check-in ${lpRecord?.checkIn ?? ""}`} onClose={() => setLpRecord(null)} />
        {lpDone ? (
          <View>
            <View style={{ backgroundColor: GOOD.bg, borderRadius: 16, padding: 14, marginBottom: 14 }}>
              <Text style={{ fontSize: 13, fontWeight: "700", color: GOOD.fg, textAlign: "center" }}>{lpDone}</Text>
            </View>
            <PillButton label="Done" variant="deep" height={54} onPress={() => setLpRecord(null)} />
          </View>
        ) : (
          <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 16 }}>
            <View style={{ alignSelf: "flex-start", backgroundColor: t.cardTint, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6, marginBottom: 14 }}>
              <Text style={{ fontSize: 12, fontWeight: "700", color: t.primary }}>
                {lateElig.used} of {lateElig.limit} late punch requests used this month
              </Text>
            </View>
            <FieldLabel>I really arrived at</FieldLabel>
            {timeEntry({ hour: lpHour, setHour: setLpHour, minute: lpMinute, setMinute: setLpMinute, ampm: lpAmPm, setAmPm: setLpAmPm })}
            <FieldLabel>What happened</FieldLabel>
            <ReasonChips list={LATE_REASONS} value={lpReason} onPick={setLpReason} />
            {noteInput({ value: lpNote, onChange: setLpNote, maxLength: 500 })}
            {lpError ? <Text style={{ fontSize: 12, fontWeight: "700", color: BAD.fg, marginBottom: 12 }}>{lpError}</Text> : null}
            <PillButton label={lpSending ? "Sending…" : "Send to admin"} Icon={Send} variant="deep" height={54} busy={lpSending} onPress={submitLatePunch} />
          </ScrollView>
        )}
      </>))}
    </>
  );

  // ---------------- laptop / PC website: theme header card, wide Today strip, records table + summary column
  if (isWebDesktop) {
    const divider = <View style={{ width: 1, alignSelf: "stretch", backgroundColor: f.hairline, marginHorizontal: 20 }} />;
    const webHeader = (
      <LinearGradient
        colors={f.heroGradient}
        locations={[0, 0.55, 1]}
        start={{ x: 0.15, y: 0 }}
        end={{ x: 0.85, y: 1 }}
        style={{ marginTop: 20, marginHorizontal: 28, borderRadius: 28, paddingTop: 22, paddingHorizontal: 24, paddingBottom: 112, overflow: "hidden" }}
      >
        <LinearGradient
          pointerEvents="none"
          colors={[alpha(t.accent, 0.24), alpha(t.accent, 0)]}
          start={{ x: 1, y: 0 }}
          end={{ x: 0.45, y: 0.65 }}
          style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}
        />
        <View className="flex-row items-center" style={{ gap: 14 }}>
          <TouchableOpacity
            onPress={goBack}
            accessibilityLabel="Back"
            activeOpacity={0.85}
            style={{ width: 44, height: 44, borderRadius: 15, backgroundColor: "rgba(255,255,255,0.10)", borderWidth: 1, borderColor: "rgba(255,255,255,0.16)", alignItems: "center", justifyContent: "center" }}
          >
            <ChevronLeft size={20} color="#FFFFFF" />
          </TouchableOpacity>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={{ fontSize: 25, lineHeight: 31, fontWeight: "800", letterSpacing: -0.5, color: "#FFFFFF" }} numberOfLines={1}>Attendance & Time</Text>
            <Text style={{ fontSize: 13, fontWeight: "500", color: "rgba(255,255,255,0.74)", marginTop: 2 }} numberOfLines={1}>Shift & biometric verification</Text>
          </View>
          <View className="flex-row items-center" style={{ height: 44, gap: 7, paddingHorizontal: 15, borderRadius: 15, backgroundColor: "rgba(255,255,255,0.10)", borderWidth: 1, borderColor: "rgba(255,255,255,0.16)" }}>
            <ShieldCheck size={15} color={t.accentLight} />
            <Text style={{ fontSize: 13, fontWeight: "800", letterSpacing: 0.5, color: "#FFFFFF" }}>{empId || "1042"}</Text>
          </View>
        </View>
      </LinearGradient>
    );

    // today as one wide strip over the header
    const todayStrip = (
      <View
        style={[
          { marginTop: -88, marginHorizontal: 44, padding: 6, borderRadius: 32, backgroundColor: "rgba(255,255,255,0.55)", borderWidth: 1, borderColor: "rgba(255,255,255,0.75)" },
          f.float,
        ]}
      >
        <View className="flex-row items-center" style={{ backgroundColor: t.card, borderRadius: 26, borderWidth: 1, borderColor: f.hairline, paddingVertical: 20, paddingHorizontal: 22 }}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={eyebrow}>Today</Text>
            <Text style={{ fontSize: 16, fontWeight: "800", color: t.dark, marginTop: 4 }} numberOfLines={1}>{todayLabel}</Text>
            <View className="flex-row items-center" style={{ gap: 6, marginTop: 8 }}>
              <MapPin size={14} color={t.primary} />
              <Text style={{ fontSize: 12.5, fontWeight: "600", color: t.muted }} numberOfLines={1}>Geofence & camera clock-in</Text>
            </View>
          </View>
          {divider}
          <View style={{ flex: 1, minWidth: 0, flexDirection: "row", alignSelf: "stretch" }}>{todayBox(todayBoxes[0])}</View>
          {divider}
          <View style={{ flex: 1, minWidth: 0, flexDirection: "row", alignSelf: "stretch" }}>{todayBox(todayBoxes[1])}</View>
          {divider}
          <View style={{ width: 290 }}>
            <PillButton label="Punch" sub="Selfie + live GPS" Icon={Fingerprint} variant="accent" height={58} onPress={() => navigation.navigate("PunchClock")} />
          </View>
        </View>
      </View>
    );

    // records as a table: one row per day
    const COL = { day: { flex: 1.05 }, status: { flex: 0.9 }, inT: { flex: 0.8 }, outT: { flex: 0.8 }, breaks: { flex: 1.35, paddingRight: 10 }, req: { flex: 1.3 } } as const;
    const cell = (s: object) => [{ minWidth: 0 }, s];
    const headText = { fontSize: 10.5, fontWeight: "800" as const, letterSpacing: 0.8, textTransform: "uppercase" as const, color: t.low };
    const filterSeg = (
      <View className="flex-row" style={{ gap: 4, padding: 4, borderRadius: 16, backgroundColor: t.canvas, borderWidth: 1, borderColor: f.hairline }}>
        {(["All", "Present", "Leave", "Permission", "OD"] as FilterTab[]).map((ft) => {
          const on = filterType === ft;
          return (
            <TouchableOpacity key={ft} onPress={() => setFilterType(ft)} activeOpacity={0.85} style={[{ borderRadius: 12 }, on ? f.primaryGlow : null]}>
              {on ? (
                <LinearGradient colors={[t.primary, t.primaryDark]} start={{ x: 0, y: 0 }} end={{ x: 0, y: 1 }} style={{ height: 34, borderRadius: 12, paddingHorizontal: 15, justifyContent: "center" }}>
                  <Text style={{ fontSize: 13, fontWeight: "700", color: "#FFFFFF" }}>{ft}</Text>
                </LinearGradient>
              ) : (
                <View style={{ height: 34, borderRadius: 12, paddingHorizontal: 15, justifyContent: "center" }}>
                  <Text style={{ fontSize: 13, fontWeight: "700", color: t.muted }}>{ft}</Text>
                </View>
              )}
            </TouchableOpacity>
          );
        })}
      </View>
    );
    const recordTable = (
      <View style={[card, { overflow: "hidden" }]}>
        <View className="flex-row items-center" style={{ gap: 10, paddingVertical: 14, paddingHorizontal: 16, borderBottomWidth: 1, borderBottomColor: f.hairline }}>
          {filterSeg}
          <View style={{ flex: 1 }} />
          <Text style={{ fontSize: 12.5, fontWeight: "600", color: t.low }}>{monthLabel}</Text>
        </View>
        <View className="flex-row items-center" style={{ gap: 10, height: 38, paddingHorizontal: 18, backgroundColor: t.canvas, borderBottomWidth: 1, borderBottomColor: f.hairline }}>
          <Text style={[headText, ...cell(COL.day)]}>Day</Text>
          <Text style={[headText, ...cell(COL.status)]}>Status</Text>
          <Text style={[headText, ...cell(COL.inT)]}>Check in</Text>
          <Text style={[headText, ...cell(COL.outT)]}>Check out</Text>
          <Text style={[headText, ...cell(COL.breaks)]}>Breaks</Text>
          <Text style={[headText, ...cell(COL.req)]}>Request</Text>
        </View>
        {isLoading ? (
          recordsLoading
        ) : filteredRecords.length === 0 ? (
          <View style={{ paddingVertical: 28, alignItems: "center" }}>{recordsEmpty}</View>
        ) : (
          filteredRecords.map((item: any, index: number) => {
            const m = recordMeta(item, index);
            const last = index === filteredRecords.length - 1;
            return (
              <View
                key={m.recordKey}
                className="flex-row items-center"
                style={{
                  gap: 10, minHeight: 60, paddingVertical: 10, paddingRight: 18, paddingLeft: m.isToday ? 15 : 18,
                  borderBottomWidth: last ? 0 : 1, borderBottomColor: f.hairline,
                  backgroundColor: m.isToday ? alpha(t.cardTint, 0.7) : "transparent",
                  borderLeftWidth: m.isToday ? 3 : 0, borderLeftColor: t.primary,
                }}
              >
                <View style={cell(COL.day)}>
                  <Text style={{ fontSize: 13.5, fontWeight: "700", color: t.dark }} numberOfLines={1}>{item.date}</Text>
                  {m.isToday ? <Text style={{ fontSize: 11.5, fontWeight: "600", color: t.low, marginTop: 1 }}>Today</Text> : null}
                </View>
                <View style={cell(COL.status)}>{statusPill(m)}</View>
                {m.isPresent ? (
                  <>
                    <View style={cell(COL.inT)}><TimeText value={item.checkIn || "--:--"} size={14} dim={isMissingTime(item.checkIn)} /></View>
                    <View style={cell(COL.outT)}><TimeText value={shownCheckOut(item)} size={14} dim={shownCheckOut(item) === "--:--"} /></View>
                    <View style={[cell(COL.breaks), { alignItems: "flex-start" }]}>{breaksChip(item, m, { paddingVertical: 6 })}</View>
                    <View style={[cell(COL.req), { flexDirection: "row", flexWrap: "wrap", gap: 6 }]}>
                      {m.actions}
                      {m.request ? (
                        <View className="flex-row items-center" style={{ gap: 6, backgroundColor: m.request.tone.bg, borderRadius: 999, paddingHorizontal: 11, paddingVertical: 6, maxWidth: "100%" }}>
                          <m.request.Icon size={13} color={m.request.tone.fg} />
                          <Text style={{ flexShrink: 1, fontSize: 11.5, fontWeight: "700", color: m.request.tone.fg }} numberOfLines={2}>{m.request.text}</Text>
                        </View>
                      ) : null}
                    </View>
                  </>
                ) : (
                  // no punch: the note across the time / breaks / request columns
                  <View className="flex-row items-center" style={[...cell({ flex: COL.inT.flex + COL.outT.flex + COL.breaks.flex + COL.req.flex }), { gap: 10 }]}>
                    <Text style={{ flex: 1, fontSize: 13, fontWeight: "600", color: t.muted }} numberOfLines={1}>{item.subtitle || "No punch recorded"}</Text>
                    {item.detailRight ? <Text style={{ fontSize: 13, fontWeight: "800", color: t.dark }} numberOfLines={1}>{item.detailRight}</Text> : null}
                  </View>
                )}
              </View>
            );
          })
        )}
      </View>
    );

    // monthly summary as 2 x 2 tiles + bar
    const summaryWeb = (
      <View style={[card, { padding: 18 }]}>
        <View className="flex-row flex-wrap" style={{ gap: 10 }}>
          {[
            { v: String(monthlySummary.present), l: "Present", c: "#1B7A4A" },
            { v: String(monthlySummary.lateHalf).padStart(2, "0"), l: "Late / Half", c: "#B7790B" },
            { v: String(monthlySummary.absent).padStart(2, "0"), l: "Absent", c: "#C2352C" },
            { v: `${monthlySummary.ratio}%`, l: "Ratio", c: t.primary },
          ].map((k) => (
            <View key={k.l} style={{ flexBasis: "46%", flexGrow: 1, paddingVertical: 12, paddingHorizontal: 14, borderRadius: 18, backgroundColor: t.canvas, borderWidth: 1, borderColor: f.hairline }}>
              <Text style={{ fontSize: 26, lineHeight: 32, fontWeight: "800", letterSpacing: -0.5, color: k.c, fontVariant: ["tabular-nums"] }} numberOfLines={1}>{k.v}</Text>
              <Text style={{ fontSize: 11, fontWeight: "700", letterSpacing: 0.7, textTransform: "uppercase", color: t.low, marginTop: 2 }} numberOfLines={1}>{k.l}</Text>
            </View>
          ))}
        </View>
        <View style={{ height: 10, borderRadius: 999, backgroundColor: t.canvas, marginTop: 14, overflow: "hidden", flexDirection: "row" }}>
          <View style={{ width: share(monthlySummary.present) as any, backgroundColor: "#1F9D55" }} />
          <View style={{ width: share(monthlySummary.lateHalf) as any, backgroundColor: "#D48A00" }} />
          <View style={{ width: share(monthlySummary.absent) as any, backgroundColor: "#D93025" }} />
        </View>
        <View className="flex-row justify-between" style={{ marginTop: 8 }}>
          <Text style={{ fontSize: 12.5, fontWeight: "600", color: t.muted }}>Attendance this month</Text>
          <Text style={{ fontSize: 12.5, fontWeight: "800", color: t.primary }}>{monthlySummary.ratio}%</Text>
        </View>
      </View>
    );

    // leave balance as rows
    const leaveWeb = (
      <View style={[card, { padding: 14, gap: 8 }]}>
        {leaveCards.map((l) => {
          const lm = /^\s*(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)\s*$/.exec(String(l.value ?? ""));
          const have = lm ? Number(lm[1]) : 0;
          const total = lm ? Number(lm[2]) : 0;
          const pct = total > 0 ? Math.min(100, (have / total) * 100) : 0;
          return (
            <View key={l.key} className="flex-row items-center" style={{ gap: 12, padding: 12, borderRadius: 18, backgroundColor: t.canvas, borderWidth: 1, borderColor: f.hairline }}>
              <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: l.color }} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={{ fontSize: 14, fontWeight: "700", color: t.dark }}>{l.label}</Text>
                <View style={{ height: 5, borderRadius: 999, backgroundColor: t.card, marginTop: 6, overflow: "hidden" }}>
                  <View style={{ width: `${pct}%`, height: "100%", borderRadius: 999, backgroundColor: l.color }} />
                </View>
              </View>
              <Text style={{ fontSize: 20, lineHeight: 26, fontWeight: "800", color: t.dark, fontVariant: ["tabular-nums"] }} numberOfLines={1}>
                {lm ? lm[1] : l.value}
                {lm ? <Text style={{ fontSize: 12, fontWeight: "700", color: t.low }}>/{lm[2]}</Text> : null}
              </Text>
            </View>
          );
        })}
      </View>
    );

    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: t.canvas }} edges={["top"]}>
        {/* nativeID: the website's shared stylesheet leaves this page in the company font (webDesktopStyles.web.ts) */}
        <View nativeID="paycore-themed" style={{ flex: 1 }}>
          <ScrollView showsVerticalScrollIndicator={false} style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1, paddingBottom: 40, backgroundColor: t.canvas }}>
            <View style={{ width: "100%", maxWidth: PAGE_MAX_WIDTH, alignSelf: "center" }}>
              {webHeader}
              {todayStrip}
              <View className="flex-row items-start" style={{ gap: 22, paddingHorizontal: 44, marginTop: 14 }}>
                <View style={{ flex: 1, minWidth: 0, gap: 14 }}>
                  <SectionTitle
                    title="Attendance records"
                    right={<Text style={{ fontSize: 12.5, fontWeight: "600", color: t.low }}>{filteredRecords.length} {filteredRecords.length === 1 ? "record" : "records"}</Text>}
                  />
                  {recordTable}
                </View>
                <View style={{ width: 340, gap: 14 }}>
                  <SectionTitle title="Monthly summary" right={<Text style={{ fontSize: 12.5, fontWeight: "600", color: t.low }}>{monthLabel}</Text>} />
                  {summaryWeb}
                  <SectionTitle
                    title="Leave balance"
                    right={
                      <TouchableOpacity onPress={() => navigation.navigate("Apply")} activeOpacity={0.85} style={{ backgroundColor: t.cardTint, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 }}>
                        <Text style={{ fontSize: 12.5, fontWeight: "700", color: t.primary }}>+ Apply</Text>
                      </TouchableOpacity>
                    }
                  />
                  {leaveWeb}
                </View>
              </View>
            </View>
          </ScrollView>
        </View>
        {modals}
      </SafeAreaView>
    );
  }

  // ---------------- phone: full-width hero header, the Today card floats over it
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.primaryDark }} edges={["top"]}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        style={{ flex: 1 }}
        contentContainerStyle={{ flexGrow: 1, paddingBottom: contentPadding, backgroundColor: t.canvas }}
      >
        <LinearGradient
          colors={f.heroGradient}
          locations={[0, 0.55, 1]}
          start={{ x: 0.15, y: 0 }}
          end={{ x: 0.85, y: 1 }}
          style={{ paddingTop: 16, paddingBottom: 104, paddingHorizontal: 20, borderBottomLeftRadius: 32, borderBottomRightRadius: 32, overflow: "hidden" }}
        >
          <LinearGradient
            pointerEvents="none"
            colors={[alpha(t.accent, 0.24), alpha(t.accent, 0)]}
            start={{ x: 1, y: 0 }}
            end={{ x: 0.45, y: 0.65 }}
            style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}
          />
          <View className="flex-row items-center" style={{ gap: 12 }}>
            <TouchableOpacity
              onPress={goBack}
              accessibilityLabel="Back"
              activeOpacity={0.85}
              style={{ width: 42, height: 42, borderRadius: 14, backgroundColor: "rgba(255,255,255,0.10)", borderWidth: 1, borderColor: "rgba(255,255,255,0.16)", alignItems: "center", justifyContent: "center" }}
            >
              <ChevronLeft size={20} color="#FFFFFF" />
            </TouchableOpacity>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={{ fontSize: 21, lineHeight: 27, fontWeight: "800", letterSpacing: -0.4, color: "#FFFFFF" }} numberOfLines={1}>Attendance & Time</Text>
              <Text style={{ fontSize: 12.5, fontWeight: "500", color: "rgba(255,255,255,0.72)", marginTop: 1 }} numberOfLines={1}>Shift & biometric verification</Text>
            </View>
            <View className="flex-row items-center" style={{ gap: 5, backgroundColor: "rgba(255,255,255,0.12)", borderRadius: 999, paddingHorizontal: 10, paddingVertical: 6 }}>
              <ShieldCheck size={13} color={t.accentLight} />
              <Text style={{ fontSize: 11, fontWeight: "700", letterSpacing: 0.4, color: "#FFFFFF" }}>{empId || "1042"}</Text>
            </View>
          </View>
        </LinearGradient>

        <View style={{ paddingHorizontal: 16, marginTop: -80 }}>{body}</View>
      </ScrollView>
      {modals}
    </SafeAreaView>
  );
}
