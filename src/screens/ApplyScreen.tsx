import React, { useState, useEffect, useRef } from "react";
import {
  View,KeyboardAvoidingView,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Modal,
  Platform,
  Alert,
  ActivityIndicator,
} from "react-native";
import {
  Upload,
  ChevronDown,
  ChevronLeft,
  CheckCircle2,
  Send,
  Tag,
  Sun,
  Hourglass,
  Briefcase,
  IndianRupee,
  Calendar as CalendarIcon,CalendarOff,
  Clock,
  FileText,
  Wallet,
  AlertCircle,
  Home,
  X,
} from "lucide-react-native";
import DateTimePicker from "@react-native-community/datetimepicker";
import * as DocumentPicker from "expo-document-picker";
import ScreenContainer from "../components/ScreenContainer";
import WfhCard from "../components/Wfhcard";
import Permissionpunchcard from "../components/Permissionpunchcard";
import { UserSession } from "../services/UserSession";
import { BASE_HOST } from "../constants/config";
import WeekOffCard from "../components/Weekoffcard";
import { useResponsive } from "../hooks/useResponsive";
import { Badge, WebPageHeader } from "../components/web/webUi";

import { SafeAreaView } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import { Text } from "../components/ui/AppText";
import { IconTile, PillButton } from "../components/ui/Finish";
import { finish, RADIUS } from "../theme/finish";
import { fontFamilyFor } from "../theme/fonts";
import { useTabBarSpace } from "../hooks/useTabBarSpace";
import { alpha, useBrand } from "../theme/brandTheme";
import { nativeFilePart } from "../utils/uploadPart";
const API_BASE_URL = `${BASE_HOST}/api/admin/workflow`;

const CURRENT_EMP_ID = UserSession.empId;

interface AttachedFile {
  name: string;
  size?: number;
  uri: string;
  mimeType?: string;
}

// One claim can carry several bills (one total amount). Must match claims.max-bills / storage.max-file-mb on the server.
const MAX_CLAIM_BILLS = 5;
const MAX_BILL_MB = 10;
const BILL_EXTS = ["pdf", "jpg", "jpeg", "png"];

// ---------------------------------------------------------------------------
// Form field look (TL finish, follows the company theme)
// ---------------------------------------------------------------------------
function FieldLabel({ text }: { text: string }) {
  const t = useBrand();
  return (
    <Text style={{ fontSize: 11, fontWeight: "700", letterSpacing: 0.9, textTransform: "uppercase", color: t.low, marginBottom: 7, marginLeft: 2 }} numberOfLines={1}>
      {text}
    </Text>
  );
}

const fieldBox = (t: ReturnType<typeof useBrand>, off = false) => ({
  height: 50,
  borderRadius: 16,
  backgroundColor: t.canvas,
  borderWidth: 1,
  borderColor: alpha(t.hero, 0.07),
  flexDirection: "row" as const,
  alignItems: "center" as const,
  paddingHorizontal: 14,
  gap: 10,
  opacity: off ? 0.55 : 1,
});

interface DatePickerFieldProps {
  label: string;
  value: Date;
  onChange: (date: Date) => void;
}

function DatePickerField({ label, value, onChange }: DatePickerFieldProps) {
  const t = useBrand();
  const [showNativePicker, setShowNativePicker] = useState(false);

  const formatDateDisplay = (date: Date) => {
    return date.toLocaleDateString("en-GB", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  };

  const formatDateIso = (date: Date) => {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, "0");
    const d = String(date.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  };

  if (Platform.OS === "web") {
    return (
      <View style={{ flex: 1 }}>
        <FieldLabel text={label} />
        <View style={fieldBox(t)}>
          <input
            type="date"
            value={formatDateIso(value)}
            onChange={(e) => {
              if (e.target.value) {
                const [year, month, day] = e.target.value.split("-").map(Number);
                onChange(new Date(year, month - 1, day));
              }
            }}
            style={{
              backgroundColor: "transparent",
              border: "none",
              outline: "none",
              fontFamily: "inherit",
              fontSize: "14px",
              fontWeight: "700",
              color: t.dark,
              width: "100%",
              cursor: "pointer",
            }}
          />
        </View>
      </View>
    );
  }

  return (
    <View style={{ flex: 1 }}>
      <FieldLabel text={label} />
      <TouchableOpacity onPress={() => setShowNativePicker(true)} activeOpacity={0.85} style={fieldBox(t)}>
        <Text style={{ flex: 1, fontSize: 14, fontWeight: "700", color: t.dark }} numberOfLines={1}>{formatDateDisplay(value)}</Text>
        <CalendarIcon size={16} color={t.muted} />
      </TouchableOpacity>

      {showNativePicker && (
        <DateTimePicker
          value={value}
          mode="date"
          display={Platform.OS === "ios" ? "spinner" : "default"}
          onValueChange={(_event, selectedDate) => {
            setShowNativePicker(false);
            if (selectedDate) {
              onChange(selectedDate);
            }
          }}
          onDismiss={() => {
            setShowNativePicker(false);
          }}
        />
      )}
    </View>
  );
}

interface TimePickerFieldProps {
  label: string;
  value: Date;
  onChange: (date: Date) => void;
}

const pad2 = (n: number) => String(n).padStart(2, "0");
const formatTime12 = (d: Date) => {
  const h = d.getHours();
  return `${pad2(h % 12 === 0 ? 12 : h % 12)}:${pad2(d.getMinutes())} ${h >= 12 ? "PM" : "AM"}`;
};

function TimePickerField({ label, value, onChange }: TimePickerFieldProps) {
  const t = useBrand();
  const [showNativePicker, setShowNativePicker] = useState(false);

  if (Platform.OS === "web") {
    return (
      <View style={{ flex: 1 }}>
        <FieldLabel text={label} />
        <View style={fieldBox(t)}>
          <input
            type="time"
            value={`${pad2(value.getHours())}:${pad2(value.getMinutes())}`}
            onChange={(e) => {
              if (e.target.value) {
                const [hh, mm] = e.target.value.split(":").map(Number);
                const next = new Date(value);
                next.setHours(hh, mm, 0, 0);
                onChange(next);
              }
            }}
            style={{
              backgroundColor: "transparent",
              border: "none",
              outline: "none",
              fontFamily: "inherit",
              fontSize: "14px",
              fontWeight: "700",
              color: t.dark,
              width: "100%",
              cursor: "pointer",
            }}
          />
        </View>
      </View>
    );
  }

  return (
    <View style={{ flex: 1 }}>
      <FieldLabel text={label} />
      <TouchableOpacity onPress={() => setShowNativePicker(true)} activeOpacity={0.85} style={fieldBox(t)}>
        <Text style={{ flex: 1, fontSize: 14, fontWeight: "700", color: t.dark }} numberOfLines={1}>{formatTime12(value)}</Text>
        <Clock size={16} color={t.muted} />
      </TouchableOpacity>

      {showNativePicker && (
        <DateTimePicker
          value={value}
          mode="time"
          is24Hour={false}
          display={Platform.OS === "ios" ? "spinner" : "default"}
          onValueChange={(_event, selectedDate) => {
            setShowNativePicker(false);
            if (selectedDate) onChange(selectedDate);
          }}
          onDismiss={() => setShowNativePicker(false)}
        />
      )}
    </View>
  );
}


export default function ApplyScreen({ route, navigation }: any) {
  const { isWebDesktop } = useResponsive();
  const [activeTab, setActiveTab] = useState<"leave" | "expense" | "overtime" | "advance" | "wfh" | "weekoff">(
    // check-out / late punch requests now live in "My Requests & Tracker" (Approvals screen), not here
    route?.params?.tab && route.params.tab !== "checkout" ? route.params.tab : "leave"
  );

  // WFH tab is shown only when the server says this person has regular WFH days (wfhDaysPerWeek > 0 or fixed
  // WFH days) or emergency WFH. With no WFH data the tab is hidden.
  const [wfhVisible, setWfhVisible] = useState(false);
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await fetch(`${BASE_HOST}/api/wfh?empId=${encodeURIComponent(String(UserSession.empId || ""))}`, {
          cache: "no-store",
        });
        if (!res.ok) return;
        const w = await res.json();
        const has =
          Number(w?.wfhDaysPerWeek) > 0 
          //|| (w?.fixedWfhDays?.length ?? 0) > 0 || w?.emergency === true;
        if (alive) {
          setWfhVisible(has);
          // opened on the WFH tab (route.params.tab) but this person has no WFH: go back to Leave
          if (!has) setActiveTab((t) => (t === "wfh" ? "leave" : t));
        }
      } catch {
        // offline or server error: keep the tab hidden
      }
    })();
    return () => {
      alive = false;
    };
  }, []);
  // Real leave balances + the leave categories of the company leave policy (null categories = policy off: own list)
  type LeaveOpts = {
    policyOn: boolean;
    leaveEnabled: boolean;
    balanceCl?: number; creditedCl?: number;
    balanceSl?: number; creditedSl?: number;
    balancePermissionHours?: number; allocatedPermissionHours?: number;
    categories?: string[] | null;
  };
  const [leaveOpts, setLeaveOpts] = useState<LeaveOpts | null>(null);
  const loadLeaveOpts = React.useCallback(async () => {
    try {
      const res = await fetch(
        `${API_BASE_URL}/users/${encodeURIComponent(String(UserSession.empId || ""))}/leave-options`,
        { cache: "no-store" }
      );
      if (res.ok) setLeaveOpts(await res.json());
    } catch {
      // offline: the tiles show "-" and the usual categories stay
    }
  }, []);
  useEffect(() => {
    loadLeaveOpts();
  }, [loadLeaveOpts]);

  // Permission / OD flow switch. The server key permissionpunch.mode decides:
  //   MANUAL (default) = normal request form only, AUTO = Start / End punch instead of the form.
  const [punchMode, setPunchMode] = useState<"MANUAL" | "AUTO">("MANUAL");
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await fetch(
          `${BASE_HOST}/api/attendance/permission-punch/current?empId=${encodeURIComponent(String(UserSession.empId || ""))}`,
          { cache: "no-store" }
        );
        if (!res.ok) return;
        const j = await res.json();
        if (alive) setPunchMode(j?.enabled === true && j?.mode === "AUTO" ? "AUTO" : "MANUAL");
      } catch {
        // offline or old server: stay on the normal form
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const [weekOffVisible, setWeekOffVisible] = useState(false);
useEffect(() => {
  let alive = true;
  (async () => {
    try {
      const res = await fetch(`${BASE_HOST}/api/weekoff?empId=${encodeURIComponent(String(UserSession.empId || ""))}`, { cache: "no-store" });
      if (!res.ok) return;
      const w = await res.json();
      const has = Number(w?.flexOffsPerWeek) > 0;
      if (alive) {
        setWeekOffVisible(has);
        if (!has) setActiveTab((t) => (t === "weekoff" ? "leave" : t));
      }
    } catch {}
  })();
  return () => { alive = false; };
}, []);

  // Leave State (Added HALF_DAY and halfDaySession)
  const [requestType, setRequestType] = useState<"LEAVE" | "HALF_DAY" | "PERMISSION" | "OD">("LEAVE");
  const [odMode, setOdMode] = useState<"FULL" | "HOURLY">("FULL"); // only used when requestType is OD
  const [halfDaySession, setHalfDaySession] = useState<"FIRST_HALF" | "SECOND_HALF">("FIRST_HALF");
  const [leaveCategory, setLeaveCategory] = useState("Casual Leave (CL)");
  const [fromDate, setFromDate] = useState<Date>(new Date());
  const [toDate, setToDate] = useState<Date>(new Date());
  const [halfDayDate, setHalfDayDate] = useState<Date>(new Date());
  const [permDate, setPermDate] = useState<Date>(new Date());
  // Short permission: pick start and end time, the hours and time window are worked out automatically
  const [permStart, setPermStart] = useState<Date>(() => {
    const d = new Date();
    d.setMinutes(0, 0, 0);
    return d;
  });
  const [permEnd, setPermEnd] = useState<Date>(() => {
    const d = new Date();
    d.setHours(d.getHours() + 1, 0, 0, 0);
    return d;
  });
  // Hourly OD: pick start and end time, the hours and time window are worked out automatically
  const [odStart, setOdStart] = useState<Date>(() => {
    const d = new Date();
    d.setMinutes(0, 0, 0);
    return d;
  });
  const [odEnd, setOdEnd] = useState<Date>(() => {
    const d = new Date();
    d.setHours(d.getHours() + 1, 0, 0, 0);
    return d;
  });
  const [reason, setReason] = useState("");

  // Expense State
  const [expenseCategory, setExpenseCategory] = useState("Travel & Client Lodging");
  const [expenseAmount, setExpenseAmount] = useState("");
  const [expenseDate, setExpenseDate] = useState<Date>(new Date());
  const [expenseDescription, setExpenseDescription] = useState("");
  const [attachedFiles, setAttachedFiles] = useState<AttachedFile[]>([]);

  // Overtime State
  const [otProject, setOtProject] = useState("");
  const [otDate, setOtDate] = useState<Date>(new Date());
  // Overtime: pick start and end time, the hours are worked out automatically
  const [otStart, setOtStart] = useState<Date>(() => {
    const d = new Date();
    d.setMinutes(0, 0, 0);
    return d;
  });
  const [otEnd, setOtEnd] = useState<Date>(() => {
    const d = new Date();
    d.setHours(d.getHours() + 1, 0, 0, 0);
    return d;
  });

  // Advance State
  const [advanceAmount, setAdvanceAmount] = useState("");
  const [advanceType, setAdvanceType] = useState("Salary Advance");
  const [advanceReason, setAdvanceReason] = useState("");
  const [repaymentType, setRepaymentType] = useState("Monthly Deduction");

  // Modals & Submission
  const [submitting, setSubmitting] = useState(false);
  const [showRequestTypeModal, setShowRequestTypeModal] = useState(false);
  const [showLeaveCategoryModal, setShowLeaveCategoryModal] = useState(false);
  const [showExpenseCategoryModal, setShowExpenseCategoryModal] = useState(false);
  const [showAdvanceTypeModal, setShowAdvanceTypeModal] = useState(false);
  const [showRepaymentTypeModal, setShowRepaymentTypeModal] = useState(false);

  const OD_CATEGORY = "On Duty / Client Visit (OD)";

  // Neither Permission nor Hourly OD hides the request form.
// Both require submitting the form first so the admin can approve.
const autoPunchHere = false;
  // Company leave policy on: only its categories (CL / SL; EL is taken from SL). Off: the usual list.
  const leaveOptions: string[] =
    leaveOpts?.policyOn && Array.isArray(leaveOpts.categories) && leaveOpts.categories.length > 0
      ? leaveOpts.categories
      : [
          "Annual / Paid Vacation (EL)",
          "Casual Leave (CL)",
          "Sick / Medical Leave (SL)",
          "On Duty / Client Visit (OD)",
        ];
  // the chosen category is no longer offered (policy switched on): fall back to the first one
  useEffect(() => {
    if (!leaveOptions.includes(leaveCategory)) setLeaveCategory(leaveOptions[0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leaveOpts]);
  const fmtBal = (v?: number) => (v == null || isNaN(Number(v)) ? "-" : String(Number(Number(v).toFixed(2))));

  const expenseOptions = [
    "Travel & Client Lodging",
    "Office Supplies & Stationary",
    "Food & Client Entertainment",
    "Certification & Course Fees",
  ];

  const advanceTypeOptions = [
    "Salary Advance",
    "Emergency Medical Loan",
    "Relocation / Travel Advance",
    "Equipment Allowance",
  ];

  const repaymentOptions = [
    "Monthly Deduction",
    "Bi-Weekly Deduction",
    "Single Bullet Repayment (Next Payroll)",
  ];

  // Local calendar date (yyyy-MM-dd). Not toISOString(): that is the UTC date, one day early in IST
  // for a date picked on the website (local midnight) or a request made between 00:00 and 05:30.
  const formatDateIso = (date: Date) => {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, "0");
    const d = String(date.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  };

  const formatFileSize = (bytes?: number) => {
    if (!bytes) return "";
    if (bytes < 1024 * 1024) return `(${(bytes / 1024).toFixed(1)} KB)`;
    return `(${(bytes / (1024 * 1024)).toFixed(1)} MB)`;
  };

  const calculateLeaveDays = () => {
    if (requestType === "HALF_DAY") return 0.5;
    if (requestType === "PERMISSION" || (requestType === "OD" && odMode === "HOURLY")) return 0;
    // calendar days only: the pickers can carry a time of day (14:00 today -> today = 1 day, not 2)
    const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const diffDays = Math.round(Math.abs(dayStart(toDate) - dayStart(fromDate)) / (1000 * 60 * 60 * 24));
    return Math.max(1, diffDays + 1);
  };

const [submittingOt, setSubmittingOt] = useState(false);

const handleSubmitOvertime = async () => {
    if (!otValid) {
      const msg = `End time must be after the start time, and overtime can be at most ${OT_MAX_MIN / 60} hours.`;
      Platform.OS === "web" ? window.alert(msg) : Alert.alert("Invalid Time", msg);
      return;
    }
    const hours = otHoursPicked;

    if (!otDate) {
      const msg = "Please select the overtime date.";
      Platform.OS === "web" ? window.alert(msg) : Alert.alert("Missing Date", msg);
      return;
    }
    if (!otProject.trim()) {
      const msg = "Please enter the project / reason for the overtime.";
      Platform.OS === "web" ? window.alert(msg) : Alert.alert("Missing Reason", msg);
      return;
    }

    // Convert Date object or formatted string to standard 'YYYY-MM-DD'
    let formattedDate = "";
    if (otDate instanceof Date) {
      const year = otDate.getFullYear();
      const month = String(otDate.getMonth() + 1).padStart(2, "0");
      const day = String(otDate.getDate()).padStart(2, "0");
      formattedDate = `${year}-${month}-${day}`;
    } else if (typeof otDate === "string") {
      const str = (otDate as string).trim();
      if (str.includes("-") && str.split("-")[0].length === 2) {
        const [d, m, y] = str.split("-");
        formattedDate = `${y}-${m}-${d}`;
      } else {
        formattedDate = str;
      }
    }

    try {
      setSubmittingOt(true);

      const payload = {
        empId: UserSession.empId,
        overtimeDate: formattedDate,
        hours: hours,
        timeSlot: otSlotText,   // saved in overtime_requests.time_slot
        reason: `${otProject.trim()} [OT Slot: ${otSlotText} • ${otHoursPicked}h]`,
      };

      const res = await fetch(`${API_BASE_URL}/users/${UserSession.empId}/overtime`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Accept": "application/json",
        },
        body: JSON.stringify(payload),
      });

      if (res.ok) {
        const data = await res.json().catch(() => null);
        const refId = data?.requestId ? ` (Ref: ${data.requestId})` : "";
        const msg = `Overtime request for ${hours} hr(s) submitted successfully!${refId}`;
        Platform.OS === "web" ? window.alert(msg) : Alert.alert("Success", msg);

        setOtProject("");
      } else {
        const errText = await res.text();
        throw new Error(errText || `Server responded with ${res.status}`);
      }
    } catch (err: any) {
      const errorMsg = err?.message || "Could not connect to backend.";
      Platform.OS === "web" ? window.alert(errorMsg) : Alert.alert("Submission Failed", errorMsg);
    } finally {
      setSubmittingOt(false);
    }
  };

  /** Adds bills to the claim (several at once); each picked file is checked here, the server checks again. */
  const handlePickDocument = async () => {
    const notifyMsg = (title: string, msg: string) =>
      Platform.OS === "web" ? window.alert(`${title}\n\n${msg}`) : Alert.alert(title, msg);
    if (attachedFiles.length >= MAX_CLAIM_BILLS) {
      notifyMsg("Limit reached", `A claim can have up to ${MAX_CLAIM_BILLS} bills.`);
      return;
    }
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ["image/jpeg", "image/png", "application/pdf"],
        multiple: true,
        copyToCacheDirectory: true,
      });
      if (result.canceled || !result.assets?.length) return;

      const next = [...attachedFiles];
      const refused: string[] = [];
      for (const file of result.assets) {
        const name = file.name || "bill";
        const size = Number(file.size || (file as any).file?.size || 0);
        const ext = name.includes(".") ? name.split(".").pop()!.toLowerCase() : "";
        if (!BILL_EXTS.includes(ext)) { refused.push(`${name} (only PDF, JPG or PNG)`); continue; }
        if (size > MAX_BILL_MB * 1024 * 1024) { refused.push(`${name} (over ${MAX_BILL_MB} MB)`); continue; }
        if (next.length >= MAX_CLAIM_BILLS) { refused.push(`${name} (only ${MAX_CLAIM_BILLS} bills per claim)`); continue; }
        if (next.some((f) => f.name === name && f.size === size)) continue;   // same file picked twice
        next.push({
          name,
          size,
          uri: file.uri,
          mimeType: file.mimeType,
          ...((file as any).file ? { file: (file as any).file } : {}), // website: the browser File for the upload
        } as AttachedFile);
      }
      setAttachedFiles(next);
      if (refused.length) notifyMsg("Some files were not added", refused.join("\n"));
    } catch {
      Alert.alert("File Error", "Unable to select document.");
    }
  };

  const removeAttachedFile = (index: number) =>
    setAttachedFiles((files) => files.filter((_, i) => i !== index));

// Hourly OD: duration and time window come from the start / end time
const odMinutesPicked =
  odEnd.getHours() * 60 + odEnd.getMinutes() - (odStart.getHours() * 60 + odStart.getMinutes());
const odHoursPicked = Math.round((odMinutesPicked / 60) * 100) / 100;
const odSlotText = `${formatTime12(odStart)} - ${formatTime12(odEnd)}`;
const formatHoursLabel = (mins: number) =>
  mins <= 0 ? "-" : `${Math.floor(mins / 60)}h ${pad2(mins % 60)}m`;

// Short permission: duration and time window come from the start / end time
const PERM_MAX_MIN = 4 * 60;   // longest short permission (4 hours). Change to your policy.
const permMinutes = permEnd.getHours() * 60 + permEnd.getMinutes() - (permStart.getHours() * 60 + permStart.getMinutes());
const permHoursPicked = Math.round((permMinutes / 60) * 100) / 100;
const permSlotText = `${formatTime12(permStart)} - ${formatTime12(permEnd)}`;
const permValid = permMinutes > 0 && permMinutes <= PERM_MAX_MIN;

// Overtime: duration comes from the start / end time
const OT_MAX_MIN = 16 * 60;
const otMinutes = otEnd.getHours() * 60 + otEnd.getMinutes() - (otStart.getHours() * 60 + otStart.getMinutes());
const otHoursPicked = Math.round((otMinutes / 60) * 100) / 100;
const otSlotText = `${formatTime12(otStart)} - ${formatTime12(otEnd)}`;
const otValid = otMinutes > 0 && otMinutes <= OT_MAX_MIN;

// Advance limit from the server (50% of the salary earned for the working days so far, Sundays excluded)
const [advLimit, setAdvLimit] = useState<any>(null);
const [advLimitError, setAdvLimitError] = useState(false);
const advLimitSeq = useRef(0);
// newest call wins; on failure the card shows "tap to retry" instead of loading forever (the server still checks on submit)
const loadAdvLimit = async () => {
  const seq = ++advLimitSeq.current;
  setAdvLimitError(false);
  try {
    const res = await fetch(`${API_BASE_URL}/users/${encodeURIComponent(String(UserSession.empId || ""))}/advance-limit`, { cache: "no-store" });
    if (seq !== advLimitSeq.current) return;
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    setAdvLimit(await res.json());
  } catch {
    if (seq === advLimitSeq.current) setAdvLimitError(true);
  }
};
useEffect(() => {
  if (activeTab !== "advance") return;
  loadAdvLimit();
  return () => {
    advLimitSeq.current++; // ignore an answer that arrives after leaving the tab
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
}, [activeTab]);
const inr = (n: any) => `₹${Number(n || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const handleSubmitLeave = async () => {
  const isOd = requestType === "OD";
  const isOdHourly = isOd && odMode === "HOURLY";
  if (isOdHourly) {
    if (odMinutesPicked <= 0 || odMinutesPicked > 12 * 60) {
      const msg = "End time must be after the start time, and the OD can be at most 12 hours.";
      Platform.OS === "web" ? window.alert(msg) : Alert.alert("Invalid Time", msg);
      return;
    }
  }
  if (requestType === "PERMISSION" && !permValid) {
    const msg = `End time must be after the start time, and a short permission can be at most ${PERM_MAX_MIN / 60} hours.`;
    Platform.OS === "web" ? window.alert(msg) : Alert.alert("Invalid Time", msg);
    return;
  }
  // full-day leave / OD: "To" can't be before "From"
  if (requestType !== "HALF_DAY" && requestType !== "PERMISSION" && !isOdHourly && formatDateIso(toDate) < formatDateIso(fromDate)) {
    const msg = "The 'To' date is before the 'From' date. Please check the dates.";
    Platform.OS === "web" ? window.alert(msg) : Alert.alert("Check the dates", msg);
    return;
  }
  if (!reason.trim()) {
    const msg = "Please enter a reason or handover note.";
    Platform.OS === "web" ? window.alert(msg) : Alert.alert("Required", msg);
    return;
  }

  setSubmitting(true);
  try {
    // 2. Resolve dates based on request type
    let targetStartDate = formatDateIso(fromDate);
    let targetEndDate = formatDateIso(toDate);

    if (requestType === "HALF_DAY") {
      targetStartDate = formatDateIso(halfDayDate);
      targetEndDate = formatDateIso(halfDayDate);
    } else if (requestType === "PERMISSION" || isOdHourly) {
      targetStartDate = formatDateIso(permDate);
      targetEndDate = formatDateIso(permDate);
    }

    // 3. Exact payload matching LeaveRequestItem / DTO in Spring Boot
    const payload = {
      employeeId: UserSession.empId,
      leaveCategory: requestType === "PERMISSION" ? "Permission" : isOd ? OD_CATEGORY : leaveCategory,
      // Full-day OD is sent as a normal leave request with the OD category.
      // Hourly OD is sent as an hourly request ("PERMISSION") with the OD category and the hours.
      requestType: isOdHourly ? "PERMISSION" : isOd ? "LEAVE" : requestType, // "LEAVE", "HALF_DAY", "PERMISSION"
      hours: isOdHourly ? odHoursPicked : requestType === "PERMISSION" ? permHoursPicked : null,
      session: requestType === "HALF_DAY" ? halfDaySession : requestType === "PERMISSION" ? permSlotText : isOdHourly ? odSlotText : null, // half day: "FIRST_HALF"/"SECOND_HALF"; permission / hourly OD: the time slot
      startDate: targetStartDate, // "2026-09-15"
      endDate: targetEndDate,     // "2026-09-15"
      days: calculateLeaveDays(), // 0.5 for HALF_DAY, 0 for PERMISSION, or full days
      reason: isOdHourly
        ? `[OD Slot: ${odSlotText} • ${odHoursPicked}h] ${reason.trim()}`
        : requestType === "PERMISSION"
        ? `[Slot: ${permSlotText} • ${permHoursPicked}h] ${reason.trim()}`
        : reason.trim(),
    };

    // 4. Hit endpoint using dynamic logged-in user ID
    const res = await fetch(`${API_BASE_URL}/users/${UserSession.empId}/leave`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    const data = await res.json();

    if (res.ok) {
      const typeName =
        requestType === "HALF_DAY"
          ? "Half Day Leave"
          : requestType === "PERMISSION"
          ? "Permission"
          : isOdHourly
          ? "On Duty (Hourly)"
          : isOd
          ? "On Duty (Full Day)"
          : "Leave";
      
      const msg = `${typeName} request submitted successfully! (Ref: ${data.requestId})`;
      Platform.OS === "web" ? window.alert(msg) : Alert.alert("Success", msg);
      setReason("");
    } else {
      throw new Error(data.error || "Submission failed");
    }
  } catch (err: any) {
    // Alert.alert does nothing on the website
    const msg = err.message || "Could not submit request to server.";
    // the server refuses a second request for dates that already have one
    const title = /already applied/i.test(msg) ? "Already applied" : "Error";
    Platform.OS === "web" ? window.alert(msg) : Alert.alert(title, msg);
  } finally {
    setSubmitting(false);
  }
};

  const handleSubmitExpense = async () => {
    if (attachedFiles.length === 0) {
      const msg = "Please attach the bill / receipt. A claim cannot be raised without it.";
      Platform.OS === "web" ? window.alert(msg) : Alert.alert("Bill required", msg);
      return;
    }
    if ((parseFloat(expenseAmount.replace(/[^0-9.]/g, "")) || 0) <= 0) {
      const msg = "Please enter a valid claim amount.";
      Platform.OS === "web" ? window.alert(msg) : Alert.alert("Invalid Amount", msg);
      return;
    }
    setSubmitting(true);
    try {
      const amount = parseFloat(expenseAmount.replace(/[^0-9.]/g, "")) || 0;
      // The bill FILES go with the claim (each as a "file" part; one total amount): the server stores them in the
      // bucket (Claims/<Name>_<EmpID>/<Name>_<bill date>_CLM<code>_1, _2 ...) before the claim is created.
      const form = new FormData();
      form.append("claimType", String(expenseCategory));
      form.append("amount", String(amount));
      form.append("expenseDate", formatDateIso(expenseDate));
      form.append("description", expenseDescription.trim() || "Reimbursement claim");
      for (const bill of attachedFiles) {
        const name = bill.name || "bill";
        if (Platform.OS === "web") {
          const blob: Blob = (bill as any).file ?? (await (await fetch(bill.uri)).blob());
          form.append("file", blob, name);
        } else {
          form.append("file", nativeFilePart(bill.uri, name, bill.mimeType));
        }
      }
      const fileName = attachedFiles[0].name || "bill";

      let res = await fetch(`${API_BASE_URL}/users/${UserSession.empId}/expense-with-bill`, { method: "POST", body: form });
      let billsUploaded = true;
      if (res.status === 404 || res.status === 405) {
        // older server: the claim without the files (only the first file's name is sent); the employee is told below
        billsUploaded = false;
        res = await fetch(`${API_BASE_URL}/users/${UserSession.empId}/expense`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            claimType: expenseCategory,
            amount,
            expenseDate: formatDateIso(expenseDate),
            description: expenseDescription.trim() || "Reimbursement claim",
            attachmentUrl: fileName,
          }),
        });
      }

      if (res.ok) {
        const msg = !billsUploaded
          ? `Expense claim submitted, but the server could not take the ${attachedFiles.length === 1 ? "bill" : `${attachedFiles.length} bills`}. Please give the ${attachedFiles.length === 1 ? "bill" : "bills"} to HR / accounts.`
          : attachedFiles.length === 1
            ? "Expense claim submitted with the bill."
            : `Expense claim submitted with ${attachedFiles.length} bills.`;
        const title = billsUploaded ? "Success" : "Submitted without bills";
        Platform.OS === "web" ? window.alert(msg) : Alert.alert(title, msg);
        setExpenseDescription("");
        setExpenseAmount("");
        setAttachedFiles([]);
      } else {
        const j = await res.json().catch(() => ({}));
        throw new Error(j?.message || j?.error || "Could not submit the expense claim.");
      }
    } catch (e: any) {
      const msg = e?.message || "Could not submit the expense claim.";
      Platform.OS === "web" ? window.alert(msg) : Alert.alert("Error", msg);
    } finally {
      setSubmitting(false);
    }
  };

const handleSubmitAdvance = async () => {
    // 1. Policy Validation: Strictly allowed AFTER the 15th of the month
    const currentDay = new Date().getDate();
    if (currentDay <= 15) {
      const msg = "Salary Advance requests are only accepted after the 15th of each month (from the 16th onward).";
      Platform.OS === "web" ? window.alert(msg) : Alert.alert("Window Closed", msg);
      return;
    }

    // 2. Input Validation
    const cleanAmt = parseFloat(advanceAmount.replace(/[^0-9.]/g, "")) || 0;
    if (cleanAmt <= 0) {
      const msg = "Please enter a valid advance amount.";
      Platform.OS === "web" ? window.alert(msg) : Alert.alert("Invalid Amount", msg);
      return;
    }
    if (advLimit && cleanAmt > Number(advLimit.available || 0)) {
      const msg = `You can request at most ${inr(advLimit.available)} now (per-day salary × days worked so far, Sundays excluded).`;
      Platform.OS === "web" ? window.alert(msg) : Alert.alert("Above your limit", msg);
      return;
    }
    if (!advanceReason.trim()) {
      const msg = "Please enter the reason for the advance.";
      Platform.OS === "web" ? window.alert(msg) : Alert.alert("Missing Reason", msg);
      return;
    }

    try {
      setSubmitting(true);

      // 3. Backend API Request
      const endpoint = `${API_BASE_URL}/users/${UserSession.empId}/advance`;
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { 
          "Content-Type": "application/json",
          "Accept": "application/json"
        },
        body: JSON.stringify({
          amount: cleanAmt,
          reason: advanceReason.trim(),
          advanceType: advanceType || "Emergency",
          repaymentType: repaymentType || "Full Next Month"
        })
      });

      if (res.ok) {
        const data = await res.json().catch(() => null);
        const refId = data?.requestId ? ` (Ref: ${data.requestId})` : "";
        const successMsg = `Advance request of ₹${cleanAmt.toLocaleString()}${refId} submitted successfully!`;

        Platform.OS === "web" ? window.alert(successMsg) : Alert.alert("Success", successMsg);

        // Reset form inputs
        setAdvanceAmount("");
        setAdvanceReason("");
        setAdvLimit(null);
        loadAdvLimit();
      } else {
        // Parse backend rejection or exception message
        const errData = await res.json().catch(() => null);
        const errText = errData?.message || await res.text();
        throw new Error(errText || `Server returned error (${res.status})`);
      }
    } catch (e: any) {
      const errorMsg = e?.message || "Could not submit advance request. Check network connection.";
      Platform.OS === "web" ? window.alert(errorMsg) : Alert.alert("Submission Failed", errorMsg);
    } finally {
      setSubmitting(false);
    }
  };

  // ---------------------------------------------------------------- look (TL finish, company theme)
  const t = useBrand();
  const f = finish(t);
  const { contentPadding } = useTabBarSpace();
  const goBack = () => (navigation?.canGoBack?.() ? navigation.goBack() : navigation?.navigate("Home"));

  const GOOD = { bg: "#E4F6EC", fg: "#1B7A4A" };
  const WAIT = { bg: "#FEF2D9", fg: "#9A6200" };
  const BAD = { bg: "#FDE9E8", fg: "#C2352C" };

  const card = [{ backgroundColor: t.card, borderRadius: RADIUS.card }, f.card];
  const inputBox = {
    minHeight: 50,
    borderRadius: 16,
    backgroundColor: t.canvas,
    borderWidth: 1,
    borderColor: f.hairline,
    paddingHorizontal: 14,
    paddingVertical: 13,
    fontSize: 14,
    fontWeight: "600" as const,
    color: t.dark,
    fontFamily: fontFamilyFor(t.font, "600"),
  };
  const inputOff = { opacity: 0.55 };

  const sectionTitle = (title: string, right?: string) => (
    <View className="flex-row items-center justify-between" style={{ paddingHorizontal: 6, marginTop: 22, marginBottom: 12 }}>
      <Text style={{ fontSize: 20, lineHeight: 26, fontWeight: "800", letterSpacing: -0.4, color: t.dark }}>{title}</Text>
      {right ? <Text style={{ fontSize: 12.5, fontWeight: "600", color: t.low }}>{right}</Text> : null}
    </View>
  );

  const fieldLabel = (text: string) => <FieldLabel text={text} />;

  const selectField = (Icon: any, text: string, onPress: () => void, disabled = false) => (
    <TouchableOpacity onPress={onPress} disabled={disabled} activeOpacity={0.85} style={fieldBox(t, disabled)}>
      {Icon ? (
        <View style={{ width: 30, height: 30, borderRadius: 10, backgroundColor: t.card, borderWidth: 1, borderColor: f.hairline, alignItems: "center", justifyContent: "center" }}>
          <Icon size={16} color={t.primary} />
        </View>
      ) : null}
      <Text style={{ flex: 1, fontSize: 14, fontWeight: "700", color: t.dark }} numberOfLines={1}>{text}</Text>
      <ChevronDown size={16} color={t.muted} />
    </TouchableOpacity>
  );

  // short values sit on the right; long ones (hours + time slot) go on their own line below the label
  const sumStrip = (label: string, value: string, bad = false) => {
    const fg = bad ? BAD.fg : t.primaryDark;
    const long = value.length > 20;
    return (
      <View
        className={long ? undefined : "flex-row items-center justify-between"}
        style={{ gap: long ? 2 : 10, paddingVertical: 12, paddingHorizontal: 14, borderRadius: 16, backgroundColor: bad ? BAD.bg : t.cardTint }}
      >
        <Text style={{ fontSize: 12.5, fontWeight: "700", color: fg }} numberOfLines={1}>{label}</Text>
        <Text style={{ flexShrink: 1, textAlign: long ? "left" : "right", fontSize: 14, fontWeight: "800", color: fg }}>{value}</Text>
      </View>
    );
  };
  const amountStyle = (filled: boolean) =>
    filled
      ? { fontSize: 17, fontWeight: "800" as const, color: t.primary, fontFamily: fontFamilyFor(t.font, "800") }
      : null;
  const empIdText = String(UserSession.empId || CURRENT_EMP_ID || "");

  const twoChoice = (items: { key: string; title: string; sub: string }[], value: string, onPick: (k: any) => void) => (
    <View className="flex-row" style={{ gap: 10 }}>
      {items.map((it) => {
        const on = value === it.key;
        return (
          <TouchableOpacity
            key={it.key}
            onPress={() => onPick(it.key)}
            activeOpacity={0.85}
            style={{
              flex: 1, alignItems: "center", paddingVertical: 12, paddingHorizontal: 8, borderRadius: 16,
              backgroundColor: on ? t.cardTint : t.canvas, borderWidth: on ? 1.5 : 1, borderColor: on ? t.primary : f.hairline,
            }}
          >
            <Text style={{ fontSize: 13.5, fontWeight: "700", color: on ? t.primary : t.dark }}>{it.title}</Text>
            <Text style={{ fontSize: 11.5, fontWeight: "600", color: t.low, marginTop: 1 }}>{it.sub}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );

  // bottom sheet on phones, centred card on the website (plain render function: no remount on each render)
  const sheet = (visible: boolean, onClose: () => void, title: string, sub: string, children: React.ReactNode) => (
    <Modal visible={visible} transparent animationType={isWebDesktop ? "fade" : "slide"} onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: "rgba(14,18,44,0.55)", justifyContent: isWebDesktop ? "center" : "flex-end", alignItems: "center", paddingHorizontal: isWebDesktop ? 16 : 0 }}>
        <TouchableOpacity activeOpacity={1} onPress={onClose} style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }} accessibilityLabel="Close" />
        <View
          style={{
            width: "100%", maxWidth: isWebDesktop ? 440 : undefined, maxHeight: "85%",
            backgroundColor: t.card, borderRadius: isWebDesktop ? 28 : undefined, borderTopLeftRadius: 30, borderTopRightRadius: 30,
            paddingTop: isWebDesktop ? 22 : 12, paddingHorizontal: 20, paddingBottom: isWebDesktop ? 22 : 30,
          }}
        >
          {!isWebDesktop ? <View style={{ width: 42, height: 5, borderRadius: 999, backgroundColor: t.border, alignSelf: "center", marginBottom: 14 }} /> : null}
          <Text style={{ fontSize: 18, fontWeight: "800", color: t.dark }}>{title}</Text>
          {sub ? <Text style={{ fontSize: 12.5, fontWeight: "600", color: t.low, marginTop: 3 }}>{sub}</Text> : null}
          <ScrollView showsVerticalScrollIndicator={false} style={{ flexGrow: 0, marginTop: 4 }} contentContainerStyle={{ paddingBottom: 4 }}>
            {children}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );

  const choice = (key: string, title: string, selected: boolean, onPress: () => void, Icon?: any, sub?: string) => (
    <TouchableOpacity
      key={key}
      onPress={onPress}
      activeOpacity={0.85}
      className="flex-row items-center"
      style={{
        gap: 12, padding: Icon ? 14 : 15, borderRadius: 18, marginTop: 10,
        backgroundColor: selected ? "#F7F8FE" : t.card, borderWidth: selected ? 1.5 : 1, borderColor: selected ? t.primary : f.hairline,
      }}
    >
      {Icon ? <IconTile Icon={Icon} size={44} /> : null}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ fontSize: 14.5, fontWeight: "700", color: t.dark }}>{title}</Text>
        {sub ? <Text style={{ fontSize: 12, fontWeight: "600", color: t.low, marginTop: 1 }}>{sub}</Text> : null}
      </View>
      <View style={{ width: 22, height: 22, borderRadius: 11, borderWidth: selected ? 7 : 2, borderColor: selected ? t.primary : t.border }} />
    </TouchableOpacity>
  );

  // ---------------- request types (float over the header on phones)
  const TYPES = [
    { id: "leave", label: "Leave", icon: CalendarIcon },
    { id: "expense", label: "Expense", icon: FileText },
    { id: "overtime", label: "Overtime", icon: Clock },
    { id: "advance", label: "Advance", icon: Wallet },
    { id: "wfh", label: "WFH", icon: Home },
    { id: "weekoff", label: "Week off", icon: CalendarOff },
  ]
    .filter((tab) => tab.id !== "wfh" || wfhVisible)
    .filter((tab) => tab.id !== "weekoff" || weekOffVisible);

  const typePicker = (
    <View style={[{ padding: 6, borderRadius: 30, backgroundColor: "rgba(255,255,255,0.55)", borderWidth: 1, borderColor: "rgba(255,255,255,0.75)" }, f.float]}>
      <View style={{ backgroundColor: t.card, borderRadius: 24, borderWidth: 1, borderColor: f.hairline, paddingTop: 14, paddingHorizontal: 8, paddingBottom: 12 }}>
        <Text style={{ fontSize: 11, fontWeight: "700", letterSpacing: 1.1, textTransform: "uppercase", color: t.low, paddingHorizontal: 8, marginBottom: 10 }}>What do you need?</Text>
        <View className="flex-row">
          {TYPES.map((tab) => {
            const Icon = tab.icon;
            const on = activeTab === tab.id;
            return (
              <TouchableOpacity key={tab.id} onPress={() => setActiveTab(tab.id as any)} activeOpacity={0.85} style={{ flex: 1, alignItems: "center", gap: 6 }} accessibilityState={{ selected: on }}>
                {on ? (
                  <LinearGradient colors={[t.primary, t.primaryDark]} start={{ x: 0, y: 0 }} end={{ x: 0, y: 1 }} style={[{ width: 46, height: 46, borderRadius: RADIUS.tile, alignItems: "center", justifyContent: "center" }, f.primaryGlow]}>
                    <Icon size={20} color="#FFFFFF" />
                  </LinearGradient>
                ) : (
                  <IconTile Icon={Icon} size={46} />
                )}
                <Text style={{ fontSize: 11, fontWeight: "700", color: on ? t.dark : t.muted }} numberOfLines={1}>{tab.label}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>
    </View>
  );

  // ---------------- leave
  const ratio = (a: any, b: any) => {
    const x = Number(a), y = Number(b);
    return y > 0 && isFinite(x) ? Math.max(0, Math.min(1, x / y)) : 0;
  };
  const balanceTile = (value: string, total: string, label: string, tone: { bg: string; fg: string }, pct: number) => (
    <View style={{ flex: 1, minWidth: 0, backgroundColor: tone.bg, borderRadius: 18, paddingVertical: 12, paddingHorizontal: 10 }}>
      <Text style={{ fontSize: 20, fontWeight: "800", letterSpacing: -0.2, color: tone.fg }} numberOfLines={1}>
        {value}
        <Text style={{ fontSize: 12, fontWeight: "700", color: tone.fg, opacity: 0.6 }}>/{total}</Text>
      </Text>
      <Text style={{ fontSize: 11.5, fontWeight: "700", color: tone.fg, marginTop: 2 }} numberOfLines={1}>{label}</Text>
      <View style={{ height: 5, borderRadius: 999, backgroundColor: "rgba(255,255,255,0.7)", marginTop: 9, overflow: "hidden" }}>
        <View style={{ width: `${pct * 100}%`, height: "100%", borderRadius: 999, backgroundColor: tone.fg }} />
      </View>
    </View>
  );

  const requestTypeLabel =
    requestType === "LEAVE"
      ? "Full / multi-day leave"
      : requestType === "HALF_DAY"
      ? "Half day leave"
      : requestType === "OD"
      ? "On Duty (OD) · full day or hourly"
      : "Short permission (hourly)";
  const requestTypeIcon = requestType === "HALF_DAY" ? Sun : requestType === "OD" ? Briefcase : requestType === "PERMISSION" ? Hourglass : CalendarIcon;

  const leaveTab = (
    <View>
      {sectionTitle("Your balance", "This year")}
      <View style={[card, { padding: 14 }]}>
        <View className="flex-row" style={{ gap: 10 }}>
          {balanceTile(fmtBal(leaveOpts?.balanceCl), fmtBal(leaveOpts?.creditedCl), "Casual (CL)", BAD, ratio(leaveOpts?.balanceCl, leaveOpts?.creditedCl))}
          {balanceTile(fmtBal(leaveOpts?.balanceSl), fmtBal(leaveOpts?.creditedSl), "Sick (SL)", WAIT, ratio(leaveOpts?.balanceSl, leaveOpts?.creditedSl))}
          {balanceTile(fmtBal(leaveOpts?.balancePermissionHours), `${fmtBal(leaveOpts?.allocatedPermissionHours)}h`, "Permission", GOOD, ratio(leaveOpts?.balancePermissionHours, leaveOpts?.allocatedPermissionHours))}
        </View>
        {leaveOpts?.policyOn && !leaveOpts.leaveEnabled ? (
          <Text style={{ fontSize: 12, lineHeight: 17, fontWeight: "700", color: "#B45309", marginTop: 12, paddingHorizontal: 2 }}>
            Paid leave is not active for you yet. Leave applied now is Loss of Pay until your admin enables it.
          </Text>
        ) : null}
        {!leaveOpts?.policyOn ? (
          <Text style={{ fontSize: 11.5, fontWeight: "600", color: t.low, marginTop: 12, paddingHorizontal: 2 }}>Earned leave (EL) is taken from your SL balance.</Text>
        ) : null}
      </View>

      {sectionTitle("New request")}
      <View style={[card, { padding: 16, gap: 14 }]}>
        <View>
          {fieldLabel("Request type")}
          {selectField(requestTypeIcon, requestTypeLabel, () => setShowRequestTypeModal(true))}
        </View>

        {/* category for full or half day leave */}
        {requestType !== "PERMISSION" && requestType !== "OD" ? (
          <View>
            {fieldLabel("Leave category")}
            {selectField(Tag, leaveCategory, () => setShowLeaveCategoryModal(true))}
          </View>
        ) : null}

        {/* On Duty: full day(s) for travel, or hours for a local visit */}
        {requestType === "OD" ? (
          <View>
            {fieldLabel("On duty for")}
            {twoChoice(
              [
                { key: "FULL", title: "Full day(s)", sub: "Travel / multiple places" },
                { key: "HOURLY", title: "Hourly", sub: "Local visit, 1-2 hrs" },
              ],
              odMode,
              setOdMode
            )}
          </View>
        ) : null}

        {/* punch card for Permission or Hourly OD when the feature is in AUTO mode */}
        {punchMode === "AUTO" && (requestType === "PERMISSION" || (requestType === "OD" && odMode === "HOURLY")) ? (
          <Permissionpunchcard kind={requestType} />
        ) : null}

        {/* full day leave (also full-day OD) */}
        {requestType === "LEAVE" || (requestType === "OD" && odMode === "FULL") ? (
          <View style={{ gap: 12 }}>
            <View className="flex-row" style={{ gap: 10 }}>
              <DatePickerField label="From date" value={fromDate} onChange={setFromDate} />
              <DatePickerField label="To date" value={toDate} onChange={setToDate} />
            </View>
            {sumStrip("Total duration", `${calculateLeaveDays()} working days`)}
          </View>
        ) : null}

        {/* half day leave */}
        {requestType === "HALF_DAY" ? (
          <View style={{ gap: 12 }}>
            <DatePickerField label="Leave date" value={halfDayDate} onChange={setHalfDayDate} />
            <View>
              {fieldLabel("Select session")}
              {twoChoice(
                [
                  { key: "FIRST_HALF", title: "First half", sub: "Morning session" },
                  { key: "SECOND_HALF", title: "Second half", sub: "Afternoon session" },
                ],
                halfDaySession,
                setHalfDaySession
              )}
            </View>
            {sumStrip("Total duration", "0.5 working day")}
          </View>
        ) : null}

        {/* hourly OD: start and end time, hours are calculated */}
        {requestType === "OD" && odMode === "HOURLY" && !autoPunchHere ? (
          <View style={{ gap: 12 }}>
            <DatePickerField label="OD date" value={permDate} onChange={setPermDate} />
            <View className="flex-row" style={{ gap: 10 }}>
              <TimePickerField label="From time" value={odStart} onChange={setOdStart} />
              <TimePickerField label="To time" value={odEnd} onChange={setOdEnd} />
            </View>
            {odMinutesPicked > 0 && odMinutesPicked <= 720
              ? sumStrip("OD hours (auto)", `${formatHoursLabel(odMinutesPicked)} · ${odSlotText}`)
              : sumStrip("OD hours (auto)", "End time must be after start", true)}
          </View>
        ) : null}

        {/* permission: start and end time, hours are calculated */}
        {requestType === "PERMISSION" && !autoPunchHere ? (
          <View style={{ gap: 12 }}>
            <DatePickerField label="Permission date" value={permDate} onChange={setPermDate} />
            <View className="flex-row" style={{ gap: 10 }}>
              <TimePickerField label="From time" value={permStart} onChange={setPermStart} />
              <TimePickerField label="To time" value={permEnd} onChange={setPermEnd} />
            </View>
            {permValid
              ? sumStrip("Permission hours (auto)", `${formatHoursLabel(permMinutes)} · ${permSlotText}`)
              : sumStrip("Permission hours (auto)", permMinutes > PERM_MAX_MIN ? `Max ${PERM_MAX_MIN / 60} hours allowed` : "End time must be after start", true)}
          </View>
        ) : null}

        {!autoPunchHere ? (
          <>
            <View>
              {fieldLabel("Reason / handover note")}
              <TextInput
                value={reason}
                onChangeText={setReason}
                multiline
                numberOfLines={3}
                placeholder="Provide reason or team handover details..."
                placeholderTextColor={t.low}
                style={[inputBox, { minHeight: 86, textAlignVertical: "top" }]}
              />
            </View>
            <PillButton label="Submit leave request" Icon={Send} busy={submitting} onPress={handleSubmitLeave} style={{ marginTop: 2 }} />
          </>
        ) : null}
      </View>
    </View>
  );

  // ---------------- expense
  const expenseTab = (
    <View>
      {sectionTitle("New claim")}
      <View style={[card, { padding: 16, gap: 14 }]}>
        <View>
          {fieldLabel("Expense category")}
          {selectField(Tag, expenseCategory, () => setShowExpenseCategoryModal(true))}
        </View>

        <View className="flex-row" style={{ gap: 10 }}>
          <View style={{ flex: 1 }}>
            {fieldLabel("Amount (₹)")}
            <TextInput
              value={expenseAmount}
              onChangeText={setExpenseAmount}
              placeholder="e.g. 1,250"
              placeholderTextColor={t.low}
              keyboardType="numeric"
              style={[inputBox, amountStyle(!!expenseAmount)]}
            />
          </View>
          <DatePickerField label="Expense date" value={expenseDate} onChange={setExpenseDate} />
        </View>

        <View>
          {fieldLabel("Description / purpose")}
          <TextInput
            value={expenseDescription}
            onChangeText={setExpenseDescription}
            placeholder="e.g. Client dinner and team cab fare"
            placeholderTextColor={t.low}
            style={inputBox}
          />
        </View>

        <View>
          {fieldLabel("Bills")}
          {/* attached bills: each can be removed */}
          {attachedFiles.map((file, i) => (
            <View
              key={`${file.name}-${i}`}
              className="flex-row items-center"
              style={{ gap: 10, paddingVertical: 10, paddingHorizontal: 12, borderRadius: 14, backgroundColor: t.canvas, borderWidth: 1, borderColor: f.hairline, marginBottom: 8 }}
            >
              <View style={{ width: 32, height: 32, borderRadius: 10, backgroundColor: t.card, borderWidth: 1, borderColor: f.hairline, alignItems: "center", justifyContent: "center" }}>
                <FileText size={15} color={t.primary} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={{ fontSize: 13, fontWeight: "700", color: t.dark }} numberOfLines={1}>{i + 1}. {file.name}</Text>
                {file.size ? <Text style={{ fontSize: 11, fontWeight: "600", color: t.low }}>{formatFileSize(file.size)}</Text> : null}
              </View>
              <TouchableOpacity
                onPress={() => removeAttachedFile(i)}
                disabled={submitting}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                accessibilityLabel={`Remove ${file.name}`}
              >
                <X size={16} color={t.low} />
              </TouchableOpacity>
            </View>
          ))}

          {attachedFiles.length < MAX_CLAIM_BILLS ? (
            <TouchableOpacity
              onPress={handlePickDocument}
              disabled={submitting}
              activeOpacity={0.85}
              style={{ borderWidth: 2, borderStyle: "dashed", borderColor: t.border, borderRadius: 18, backgroundColor: t.canvas, padding: 16, alignItems: "center" }}
            >
              <IconTile Icon={Upload} size={46} />
              <Text style={{ fontSize: 13.5, fontWeight: "700", color: t.dark, marginTop: 8, textAlign: "center" }}>
                {attachedFiles.length === 0
                  ? "Upload bill receipts / documents (required)"
                  : `Add more bills (${attachedFiles.length} of ${MAX_CLAIM_BILLS})`}
              </Text>
              <Text style={{ fontSize: 11.5, fontWeight: "600", color: t.low, marginTop: 2, textAlign: "center" }}>
                PDF, PNG, JPG up to {MAX_BILL_MB}MB each, at most {MAX_CLAIM_BILLS} bills
              </Text>
            </TouchableOpacity>
          ) : (
            <Text style={{ fontSize: 11.5, fontWeight: "700", color: t.low, textAlign: "center", marginTop: 2 }}>
              {MAX_CLAIM_BILLS} bills attached (the most for one claim).
            </Text>
          )}
        </View>

        <PillButton
          label={
            attachedFiles.length === 0
              ? "Attach bill to submit"
              : attachedFiles.length === 1
              ? "Submit claim"
              : `Submit claim (${attachedFiles.length} bills)`
          }
          Icon={attachedFiles.length === 0 ? Upload : Send}
          disabled={attachedFiles.length === 0}
          busy={submitting}
          onPress={handleSubmitExpense}
          style={{ marginTop: 2 }}
        />
      </View>
    </View>
  );

  // ---------------- overtime
  const overtimeTab = (
    <View>
      {sectionTitle("Overtime")}
      <View style={[card, { padding: 16, gap: 14 }]}>
        <View>
          {fieldLabel("Project / cost center")}
          <TextInput
            value={otProject}
            onChangeText={setOtProject}
            placeholder="e.g. Project Apollo / Production Support"
            placeholderTextColor={t.low}
            style={[inputBox, { fontWeight: "700", fontFamily: fontFamilyFor(t.font, "700") }]}
          />
        </View>
        <DatePickerField label="OT date" value={otDate} onChange={setOtDate} />
        <View className="flex-row" style={{ gap: 10 }}>
          <TimePickerField label="From time" value={otStart} onChange={setOtStart} />
          <TimePickerField label="To time" value={otEnd} onChange={setOtEnd} />
        </View>
        {otValid
          ? sumStrip("OT hours (auto)", `${formatHoursLabel(otMinutes)} · ${otSlotText}`)
          : sumStrip("OT hours (auto)", otMinutes > OT_MAX_MIN ? `Max ${OT_MAX_MIN / 60} hours allowed` : "End time must be after start", true)}
        <PillButton label="Submit overtime" sub="Sent for approval" Icon={Send} disabled={!otValid} busy={submittingOt} onPress={handleSubmitOvertime} style={{ marginTop: 2 }} />
      </View>
    </View>
  );

  // ---------------- advance
  const advanceTab = (() => {
    const today = new Date();
    const currentDay = today.getDate();
    // Policy: strictly allowed AFTER the 15th (i.e., day >= 16)
    const isAdvanceWindowOpen = currentDay > 15;

    return (
      <View style={{ marginTop: 16 }}>
        <LinearGradient
          colors={f.heroGradient}
          locations={[0, 0.6, 1]}
          start={{ x: 0.15, y: 0 }}
          end={{ x: 0.85, y: 1 }}
          style={[{ borderRadius: RADIUS.card, padding: 20, overflow: "hidden" }, f.heroGlow]}
        >
          <LinearGradient
            pointerEvents="none"
            colors={[alpha(t.accent, 0), alpha(t.accent, 0.26)]}
            start={{ x: 0.4, y: 0.4 }}
            end={{ x: 1, y: 1 }}
            style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}
          />
          <Text style={{ fontSize: 12, fontWeight: "600", color: "rgba(255,255,255,0.75)" }}>Available advance</Text>
          <Text style={{ fontSize: 34, lineHeight: 42, fontWeight: "800", letterSpacing: -0.6, color: "#FFFFFF", marginTop: 6 }}>
            {advLimit ? inr(advLimit.available) : advLimitError ? "—" : "..."}
          </Text>
          {advLimitError && !advLimit ? (
            <TouchableOpacity onPress={loadAdvLimit} activeOpacity={0.85} style={{ alignSelf: "flex-start", marginTop: 8, backgroundColor: "rgba(255,255,255,0.16)", borderRadius: 999, paddingHorizontal: 12, paddingVertical: 7 }}>
              <Text style={{ fontSize: 12, fontWeight: "700", color: "#FFFFFF" }}>Could not load your limit – tap to retry</Text>
            </TouchableOpacity>
          ) : (
            <Text style={{ fontSize: 12, lineHeight: 17, fontWeight: "600", color: "rgba(255,255,255,0.75)", marginTop: 6 }}>
              {advLimit
                ? `${advLimit.workedDays} days worked × ${inr(advLimit.perDay)} = ${inr(advLimit.earned)} earned (Sundays excluded)`
                : "Checking your limit..."}
            </Text>
          )}
          {!!advLimit && Number(advLimit.alreadyRequested) > 0 ? (
            <View style={{ alignSelf: "flex-start", marginTop: 12, backgroundColor: "rgba(255,255,255,0.12)", borderRadius: 999, paddingHorizontal: 10, paddingVertical: 6 }}>
              <Text style={{ fontSize: 11, fontWeight: "700", color: "#FFFFFF" }}>Already requested this month: {inr(advLimit.alreadyRequested)}</Text>
            </View>
          ) : null}
        </LinearGradient>

        {/* policy window notice */}
        <View className="flex-row items-start" style={{ gap: 10, marginTop: 14, paddingVertical: 13, paddingHorizontal: 14, borderRadius: 18, backgroundColor: isAdvanceWindowOpen ? GOOD.bg : WAIT.bg }}>
          {isAdvanceWindowOpen ? <CheckCircle2 size={17} color={GOOD.fg} style={{ marginTop: 1 }} /> : <AlertCircle size={17} color={WAIT.fg} style={{ marginTop: 1 }} />}
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 12.5, fontWeight: "800", color: isAdvanceWindowOpen ? GOOD.fg : WAIT.fg }}>
              {isAdvanceWindowOpen ? "Advance window open" : "Advance window closed"}
            </Text>
            <Text style={{ fontSize: 12.5, lineHeight: 18, fontWeight: "600", color: isAdvanceWindowOpen ? GOOD.fg : WAIT.fg }}>
              {isAdvanceWindowOpen
                ? "Requests are open for this month's salary advance."
                : `Salary advance requests are only accepted after the 15th of the month. Window opens in ${16 - currentDay} day(s).`}
            </Text>
          </View>
        </View>

        <View style={[card, { padding: 16, gap: 14, marginTop: 14 }]}>
          <View>
            {fieldLabel("Advance type")}
            {selectField(Wallet, advanceType, () => setShowAdvanceTypeModal(true), !isAdvanceWindowOpen)}
          </View>
          <View>
            {fieldLabel("Amount (INR)")}
            <TextInput
              value={advanceAmount}
              onChangeText={(val) => setAdvanceAmount(val.replace(/[^0-9.]/g, ""))}
              keyboardType="decimal-pad"
              editable={isAdvanceWindowOpen}
              placeholder={advLimit ? `Up to ${inr(advLimit.available)}` : "0.00"}
              placeholderTextColor={t.low}
              style={[inputBox, amountStyle(!!advanceAmount), !isAdvanceWindowOpen && inputOff]}
            />
          </View>
          <View>
            {fieldLabel("Reason")}
            <TextInput
              value={advanceReason}
              onChangeText={setAdvanceReason}
              editable={isAdvanceWindowOpen}
              placeholder="Enter purpose of advance"
              placeholderTextColor={t.low}
              style={[inputBox, !isAdvanceWindowOpen && inputOff]}
            />
          </View>
          <View>
            {fieldLabel("Repayment type")}
            {selectField(IndianRupee, repaymentType, () => setShowRepaymentTypeModal(true), !isAdvanceWindowOpen)}
          </View>
          <PillButton
            label={isAdvanceWindowOpen ? "Submit request" : "Window opens on 16th"}
            Icon={Send}
            disabled={!isAdvanceWindowOpen}
            busy={submitting}
            onPress={handleSubmitAdvance}
            style={{ marginTop: 2 }}
          />
        </View>
      </View>
    );
  })();

  // ---------------- page body (phone and website share it)
  const body = (
    <View>
      {activeTab === "leave" ? leaveTab : null}
      {activeTab === "expense" ? expenseTab : null}
      {activeTab === "overtime" ? overtimeTab : null}
      {activeTab === "advance" ? advanceTab : null}
      {/* work from home (regular WFH days, or emergency WFH like CL/ML) */}
      {activeTab === "wfh" && wfhVisible ? (
        <View style={{ marginTop: 16 }}>
          <WfhCard empId={String(UserSession.empId || "")} emptyText="Work from home is not available for your schedule." />
        </View>
      ) : null}
      {activeTab === "weekoff" && weekOffVisible ? (
        <View style={{ marginTop: 16 }}>
          <WeekOffCard empId={String(UserSession.empId || "")} />
        </View>
      ) : null}
    </View>
  );

  // ---------------- pick-one sheets
  const sheets = (
    <>
      {sheet(
        showRequestTypeModal,
        () => setShowRequestTypeModal(false),
        "Request type",
        "What kind of leave do you need?",
        <>
          {[
            { key: "LEAVE", title: "Full / multi-day leave", sub: "One or more whole days", Icon: CalendarIcon },
            { key: "HALF_DAY", title: "Half day leave", sub: "Morning or afternoon", Icon: Sun },
            { key: "PERMISSION", title: "Short permission (hourly)", sub: "By the hour", Icon: Hourglass },
            { key: "OD", title: "On Duty (OD)", sub: "Full day(s) for travel, or by the hour for a local visit", Icon: Briefcase },
          ].map((o) =>
            choice(o.key, o.title, requestType === o.key, () => {
              setRequestType(o.key as any);
              setShowRequestTypeModal(false);
            }, o.Icon, o.sub)
          )}
        </>
      )}
      {sheet(
        showLeaveCategoryModal,
        () => setShowLeaveCategoryModal(false),
        "Leave category",
        "",
        <>
          {leaveOptions.map((opt) =>
            choice(opt, opt, leaveCategory === opt, () => {
              setLeaveCategory(opt);
              setShowLeaveCategoryModal(false);
            })
          )}
        </>
      )}
      {sheet(
        showExpenseCategoryModal,
        () => setShowExpenseCategoryModal(false),
        "Expense category",
        "",
        <>
          {expenseOptions.map((opt) =>
            choice(opt, opt, expenseCategory === opt, () => {
              setExpenseCategory(opt);
              setShowExpenseCategoryModal(false);
            })
          )}
        </>
      )}
      {sheet(
        showAdvanceTypeModal,
        () => setShowAdvanceTypeModal(false),
        "Advance type",
        "",
        <>
          {advanceTypeOptions.map((opt) =>
            choice(opt, opt, advanceType === opt, () => {
              setAdvanceType(opt);
              setShowAdvanceTypeModal(false);
            })
          )}
        </>
      )}
      {sheet(
        showRepaymentTypeModal,
        () => setShowRepaymentTypeModal(false),
        "Repayment frequency",
        "",
        <>
          {repaymentOptions.map((opt) =>
            choice(opt, opt, repaymentType === opt, () => {
              setRepaymentType(opt);
              setShowRepaymentTypeModal(false);
            })
          )}
        </>
      )}
    </>
  );

  // ---------------- laptop / PC website: its own top bar, same body
  if (isWebDesktop) {
    return (
      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
        <ScreenContainer
          webMaxWidth={960}
          webHeader={
            <WebPageHeader title="Unified Request" subtitle="Submit leaves, reimbursement claims, overtime or advances" onBack={goBack}>
              <Badge label={empIdText} />
            </WebPageHeader>
          }
        >
          <View style={{ marginBottom: 6 }}>{typePicker}</View>
          {body}
          <View style={{ height: 24 }} />
          {sheets}
        </ScreenContainer>
      </KeyboardAvoidingView>
    );
  }

  // ---------------- phone: full-width hero header, the request types float over it
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.primaryDark }} edges={["top"]}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
        <ScrollView
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          style={{ flex: 1 }}
          contentContainerStyle={{ flexGrow: 1, paddingBottom: contentPadding, backgroundColor: t.canvas }}
        >
          <LinearGradient
            colors={f.heroGradient}
            locations={[0, 0.55, 1]}
            start={{ x: 0.15, y: 0 }}
            end={{ x: 0.85, y: 1 }}
            style={{ paddingTop: 16, paddingBottom: 96, paddingHorizontal: 20, borderBottomLeftRadius: 32, borderBottomRightRadius: 32, overflow: "hidden" }}
          >
            <LinearGradient
              pointerEvents="none"
              colors={[alpha(t.accent, 0.24), alpha(t.accent, 0)]}
              start={{ x: 1, y: 0 }}
              end={{ x: 0.45, y: 0.65 }}
              style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}
            />
            <View className="flex-row items-center" style={{ gap: 10 }}>
              <TouchableOpacity
                onPress={goBack}
                accessibilityLabel="Back"
                activeOpacity={0.85}
                style={{ width: 42, height: 42, borderRadius: 14, backgroundColor: "rgba(255,255,255,0.10)", borderWidth: 1, borderColor: "rgba(255,255,255,0.16)", alignItems: "center", justifyContent: "center" }}
              >
                <ChevronLeft size={20} color="#FFFFFF" />
              </TouchableOpacity>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={{ fontSize: 21, lineHeight: 27, fontWeight: "800", letterSpacing: -0.4, color: "#FFFFFF" }} numberOfLines={1}>Unified Request</Text>
                <Text style={{ fontSize: 12.5, fontWeight: "500", color: "rgba(255,255,255,0.72)", marginTop: 1 }} numberOfLines={1}>Leave, claims, overtime or advance</Text>
              </View>
              {empIdText ? (
                <View style={{ backgroundColor: "rgba(255,255,255,0.12)", borderWidth: 1, borderColor: "rgba(255,255,255,0.16)", borderRadius: 999, paddingHorizontal: 10, paddingVertical: 6 }}>
                  <Text style={{ fontSize: 11, fontWeight: "700", color: "#FFFFFF" }}>{empIdText}</Text>
                </View>
              ) : null}
            </View>
          </LinearGradient>

          <View style={{ paddingHorizontal: 16, marginTop: -72 }}>
            {typePicker}
            {body}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
      {sheets}
    </SafeAreaView>
  );
}
