import React, { useState, useEffect, useRef } from "react";
import {
  View,KeyboardAvoidingView,
  Text,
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
  ChevronRight,
  CheckCircle2,
  Calendar as CalendarIcon,CalendarOff,
  Clock,
  FileText,
  Wallet,
  AlertCircle,
  Home,
  X,
} from "lucide-react-native";
import DateTimePicker from "@react-native-community/datetimepicker";
import WebBackButton from "../components/WebBackButton";
import * as DocumentPicker from "expo-document-picker";
import ScreenContainer from "../components/ScreenContainer";
import WfhCard from "../components/Wfhcard";
import Permissionpunchcard from "../components/Permissionpunchcard";
import { UserSession } from "../services/UserSession";
import { BASE_HOST } from "../constants/config";
import WeekOffCard from "../components/Weekoffcard";
import { useResponsive } from "../hooks/useResponsive";
import { Badge, WebPageHeader } from "../components/web/webUi";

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

interface DatePickerFieldProps {
  label: string;
  value: Date;
  onChange: (date: Date) => void;
}

function DatePickerField({ label, value, onChange }: DatePickerFieldProps) {
  const [showNativePicker, setShowNativePicker] = useState(false);

  const formatDateDisplay = (date: Date) => {
    return date.toLocaleDateString("en-US", {
      month: "short",
      day: "2-digit",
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
      <View className="flex-1">
        <Text className="text-[10px] font-bold text-brand-muted uppercase tracking-wider mb-1.5">
          {label}
        </Text>
        <View className="bg-brand-canvas border border-brand-border rounded-xl p-3 flex-row justify-between items-center">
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
              fontSize: "12px",
              fontWeight: "700",
              color: "#1F1B3D",
              width: "100%",
              cursor: "pointer",
            }}
          />
        </View>
      </View>
    );
  }

  return (
    <View className="flex-1">
      <Text className="text-[10px] font-bold text-brand-muted uppercase tracking-wider mb-1.5">
        {label}
      </Text>
      <TouchableOpacity
        onPress={() => setShowNativePicker(true)}
        className="bg-brand-canvas border border-brand-border rounded-xl p-3 flex-row justify-between items-center"
      >
        <Text className="text-xs font-bold text-brand-dark">{formatDateDisplay(value)}</Text>
        <CalendarIcon size={15} color="#5B4FD1" />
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
  const [showNativePicker, setShowNativePicker] = useState(false);

  if (Platform.OS === "web") {
    return (
      <View className="flex-1">
        <Text className="text-[10px] font-bold text-brand-muted uppercase tracking-wider mb-1.5">{label}</Text>
        <View className="bg-brand-canvas border border-brand-border rounded-xl p-3 flex-row justify-between items-center">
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
              fontSize: "12px",
              fontWeight: "700",
              color: "#1F1B3D",
              width: "100%",
              cursor: "pointer",
            }}
          />
        </View>
      </View>
    );
  }

  return (
    <View className="flex-1">
      <Text className="text-[10px] font-bold text-brand-muted uppercase tracking-wider mb-1.5">{label}</Text>
      <TouchableOpacity
        onPress={() => setShowNativePicker(true)}
        className="bg-brand-canvas border border-brand-border rounded-xl p-3 flex-row justify-between items-center"
      >
        <Text className="text-xs font-bold text-brand-dark">{formatTime12(value)}</Text>
        <Clock size={15} color="#5B4FD1" />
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
  const [expenseAmount, setExpenseAmount] = useState("320.50");
  const [expenseDate, setExpenseDate] = useState<Date>(new Date());
  const [expenseDescription, setExpenseDescription] = useState("");
  const [attachedFiles, setAttachedFiles] = useState<AttachedFile[]>([]);

  // Overtime State
  const [otProject, setOtProject] = useState("PRJ-8092 • Core Banking Migration");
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
  const [advanceReason, setAdvanceReason] = useState("Personal Requirements");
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
  const leaveOptions = [
    "Annual / Paid Vacation (EL)",
    "Casual Leave (CL)",
    "Sick / Medical Leave (SL)",
    "On Duty / Client Visit (OD)",
  ];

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

  const formatDateIso = (date: Date) => date.toISOString().split("T")[0];

  const formatFileSize = (bytes?: number) => {
    if (!bytes) return "";
    if (bytes < 1024 * 1024) return `(${(bytes / 1024).toFixed(1)} KB)`;
    return `(${(bytes / (1024 * 1024)).toFixed(1)} MB)`;
  };

  const calculateLeaveDays = () => {
    if (requestType === "HALF_DAY") return 0.5;
    if (requestType === "PERMISSION" || (requestType === "OD" && odMode === "HOURLY")) return 0;
    const diffTime = Math.abs(toDate.getTime() - fromDate.getTime());
    return Math.max(1, Math.ceil(diffTime / (1000 * 60 * 60 * 24)) + 1);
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
        reason: `${otProject?.trim() || "Project Overtime Work"} [OT Slot: ${otSlotText} • ${otHoursPicked}h]`,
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
    Alert.alert("Error", err.message || "Could not submit request to server.");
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
          form.append("file", { uri: bill.uri, name, type: bill.mimeType || "application/octet-stream" } as any);
        }
      }
      const fileName = attachedFiles[0].name || "bill";

      let res = await fetch(`${API_BASE_URL}/users/${UserSession.empId}/expense-with-bill`, { method: "POST", body: form });
      if (res.status === 404 || res.status === 405) {
        // older server: the claim without the file (as before)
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
        const msg = attachedFiles.length === 1
          ? "Expense claim submitted with the bill."
          : `Expense claim submitted with ${attachedFiles.length} bills.`;
        Platform.OS === "web" ? window.alert(msg) : Alert.alert("Success", msg);
        setExpenseDescription("");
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
          reason: advanceReason?.trim() || "Salary Advance Request",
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

  return (
     <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
    <ScreenContainer webMaxWidth={960} webHeader={<WebPageHeader title="Unified Request" subtitle="Submit leaves, reimbursement claims, overtime or advances" onBack={() => (navigation?.canGoBack?.() ? navigation.goBack() : navigation?.navigate("Home"))}><Badge label={String(CURRENT_EMP_ID)} /></WebPageHeader>}>
      {/* 1. Header */}
      {!isWebDesktop && (
      <View className="mb-4">
        <View className="flex-row items-center justify-between">
          <View className="flex-row items-center">
            <WebBackButton />
            <Text className="text-2xl font-black text-brand-dark tracking-tight">
              Unified Request
            </Text>
          </View>
          <View className="bg-brand-cardTint px-2.5 py-1 rounded-full border border-brand-primary/20">
            <Text className="text-[10px] font-black text-brand-primary uppercase tracking-wider">
              {CURRENT_EMP_ID}
            </Text>
          </View>
        </View>
        <Text className="text-xs font-bold text-brand-muted mt-0.5">
          Submit leaves, reimbursement claims, overtime or advances
        </Text>
      </View>
      )}

      {/* 2. Four-Tab Switcher */}
      <View className="flex-row bg-brand-cardTint/70 p-1.5 rounded-2xl mb-5 border border-brand-border">
        {[
          { id: "leave", label: "Leave", icon: CalendarIcon },
          { id: "expense", label: "Expense", icon: FileText },
          { id: "overtime", label: "Overtime", icon: Clock },
          { id: "advance", label: "Advance", icon: Wallet },
          { id: "wfh", label: "WFH", icon: Home },
          { id: "weekoff", label: "Week off", icon: CalendarOff },
        ]
          .filter((tab) => tab.id !== "wfh" || wfhVisible)
          .filter((tab) => tab.id !== "weekoff" || weekOffVisible)
          .map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <TouchableOpacity
              key={tab.id}
              onPress={() => setActiveTab(tab.id as any)}
              className={`flex-1 py-2 rounded-xl items-center justify-center ${
                isActive ? "bg-brand-primary shadow-xs" : ""
              }`}
            >
              <Icon size={14} color={isActive ? "#FFFFFF" : "#7A76A6"} />
              <Text
                numberOfLines={1}
                className={`text-[10px] font-black mt-1 ${
                  isActive ? "text-white" : "text-brand-muted"
                }`}
              >
                {tab.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {/* ========================================================================= */}
      {/* TAB 1: LEAVE / HALF DAY / PERMISSION                                      */}
      {/* ========================================================================= */}
      {activeTab === "leave" && (
        <View className="mb-4">
          {/* Balance Cards */}
          <View className="bg-white border border-brand-border rounded-2xl p-4 mb-4 shadow-xs">
            <Text className="text-[10px] font-bold text-brand-muted uppercase tracking-wider mb-2">
              Available Leave Balances
            </Text>
            <View className="flex-row justify-between">
              <View className="flex-1 bg-[#E7FAEE] rounded-xl p-2.5 items-center mr-2">
                <Text className="text-sm font-black text-[#1FAE5C]">14/18</Text>
                <Text className="text-[9.5px] font-bold text-[#1FAE5C] mt-0.5">Earned</Text>
              </View>
              <View className="flex-1 bg-[#FEF2D9] rounded-xl p-2.5 items-center mr-2">
                <Text className="text-sm font-black text-[#D08A0C]">4/8</Text>
                <Text className="text-[9.5px] font-bold text-[#D08A0C] mt-0.5">Sick</Text>
              </View>
              <View className="flex-1 bg-[#FDE9E8] rounded-xl p-2.5 items-center">
                <Text className="text-sm font-black text-[#E4453C]">6/6</Text>
                <Text className="text-[9.5px] font-bold text-[#E4453C] mt-0.5">Casual</Text>
              </View>
            </View>
          </View>

          {/* Form */}
          <View className="bg-white border border-brand-border rounded-2xl p-4 shadow-xs mb-8">
            <View className="mb-3">
              <Text className="text-[10px] font-bold text-brand-muted uppercase tracking-wider mb-1.5">
                Request Type
              </Text>
              <TouchableOpacity
                onPress={() => setShowRequestTypeModal(true)}
                className="bg-brand-canvas border border-brand-border rounded-xl p-3 flex-row justify-between items-center"
              >
                <Text className="text-xs font-bold text-brand-dark">
                  {requestType === "LEAVE"
                    ? "Full / Multi-Day Leave"
                    : requestType === "HALF_DAY"
                    ? "Half Day Leave"
                    : requestType === "OD"
                    ? "On Duty (OD) - Full Day or Hourly"
                    : "Short Permission (Hourly)"}
                </Text>
                <ChevronDown size={16} color="#7A76A6" />
              </TouchableOpacity>
            </View>

            {/* Category selection for Full or Half Day Leave */}
            {requestType !== "PERMISSION" && requestType !== "OD" && (
              <View className="mb-3">
                <Text className="text-[10px] font-bold text-brand-muted uppercase tracking-wider mb-1.5">
                  Leave Category
                </Text>
                <TouchableOpacity
                  onPress={() => setShowLeaveCategoryModal(true)}
                  className="bg-brand-canvas border border-brand-border rounded-xl p-3 flex-row justify-between items-center"
                >
                  <Text className="text-xs font-bold text-brand-dark">{leaveCategory}</Text>
                  <ChevronDown size={16} color="#7A76A6" />
                </TouchableOpacity>
              </View>
            )}

            {/* On Duty: choose full day(s) for travel, or hours for a local visit */}
            {requestType === "OD" && (
              <View className="mb-3">
                <Text className="text-[10px] font-bold text-brand-muted uppercase tracking-wider mb-1.5">
                  On Duty For
                </Text>
                <View className="flex-row">
                  <TouchableOpacity
                    onPress={() => setOdMode("FULL")}
                    className={`flex-1 py-3 px-2 rounded-xl mr-2 border items-center ${
                      odMode === "FULL" ? "bg-brand-cardTint border-brand-primary" : "bg-brand-canvas border-brand-border"
                    }`}
                  >
                    <Text className={`text-xs font-bold ${odMode === "FULL" ? "text-brand-primary" : "text-brand-dark"}`}>
                      Full Day(s)
                    </Text>
                    <Text className="text-[9.5px] text-brand-muted mt-0.5">Travel / multiple places</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => setOdMode("HOURLY")}
                    className={`flex-1 py-3 px-2 rounded-xl border items-center ${
                      odMode === "HOURLY" ? "bg-brand-cardTint border-brand-primary" : "bg-brand-canvas border-brand-border"
                    }`}
                  >
                    <Text className={`text-xs font-bold ${odMode === "HOURLY" ? "text-brand-primary" : "text-brand-dark"}`}>
                      Hourly
                    </Text>
                    <Text className="text-[9.5px] text-brand-muted mt-0.5">Local visit, 1-2 hrs</Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}

            {/* Show punch card for Permission or Hourly OD if the feature is in AUTO mode */}
{punchMode === "AUTO" && (requestType === "PERMISSION" || (requestType === "OD" && odMode === "HOURLY")) && (
  <View className="mb-4">
    <Permissionpunchcard kind={requestType} />
  </View>
)}

            {/* CASE 1: FULL DAY LEAVE (also full-day OD) */}
            {(requestType === "LEAVE" || (requestType === "OD" && odMode === "FULL")) && (
              <View className="mb-3">
                <View className="flex-row mb-2">
                  <View className="flex-1 mr-2">
                    <DatePickerField label="From Date" value={fromDate} onChange={setFromDate} />
                  </View>
                  <View className="flex-1">
                    <DatePickerField label="To Date" value={toDate} onChange={setToDate} />
                  </View>
                </View>
                <View className="bg-brand-cardTint rounded-xl p-2.5 flex-row justify-between items-center">
                  <Text className="text-[11px] font-bold text-brand-muted">Total Duration</Text>
                  <Text className="text-xs font-black text-brand-primary">
                    {calculateLeaveDays()} Working Days
                  </Text>
                </View>
              </View>
            )}

            {/* CASE 2: HALF DAY LEAVE */}
            {requestType === "HALF_DAY" && (
              <View className="mb-3">
                <View className="mb-3">
                  <DatePickerField
                    label="Leave Date"
                    value={halfDayDate}
                    onChange={setHalfDayDate}
                  />
                </View>

                {/* First Half / Second Half Selection */}
                <Text className="text-[10px] font-bold text-brand-muted uppercase tracking-wider mb-1.5">
                  Select Session
                </Text>
                <View className="flex-row mb-3">
                  <TouchableOpacity
                    onPress={() => setHalfDaySession("FIRST_HALF")}
                    className={`flex-1 py-3 px-2 rounded-xl mr-2 border items-center ${
                      halfDaySession === "FIRST_HALF"
                        ? "bg-brand-cardTint border-brand-primary"
                        : "bg-brand-canvas border-brand-border"
                    }`}
                  >
                    <Text
                      className={`text-xs font-bold ${
                        halfDaySession === "FIRST_HALF" ? "text-brand-primary" : "text-brand-dark"
                      }`}
                    >
                      First Half
                    </Text>
                    <Text className="text-[9.5px] text-brand-muted mt-0.5">Morning Session</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    onPress={() => setHalfDaySession("SECOND_HALF")}
                    className={`flex-1 py-3 px-2 rounded-xl border items-center ${
                      halfDaySession === "SECOND_HALF"
                        ? "bg-brand-cardTint border-brand-primary"
                        : "bg-brand-canvas border-brand-border"
                    }`}
                  >
                    <Text
                      className={`text-xs font-bold ${
                        halfDaySession === "SECOND_HALF" ? "text-brand-primary" : "text-brand-dark"
                      }`}
                    >
                      Second Half
                    </Text>
                    <Text className="text-[9.5px] text-brand-muted mt-0.5">Afternoon Session</Text>
                  </TouchableOpacity>
                </View>

                <View className="bg-brand-cardTint rounded-xl p-2.5 flex-row justify-between items-center">
                  <Text className="text-[11px] font-bold text-brand-muted">Total Duration</Text>
                  <Text className="text-xs font-black text-brand-primary">0.5 Working Day</Text>
                </View>
              </View>
            )}

            {/* CASE 3a: HOURLY OD - pick start and end time, hours are calculated */}
            {requestType === "OD" && odMode === "HOURLY" && !autoPunchHere && (
              <View className="mb-3">
                <View className="mb-2">
                  <DatePickerField label="OD Date" value={permDate} onChange={setPermDate} />
                </View>
                <View className="flex-row mb-2">
                  <View className="flex-1 mr-2">
                    <TimePickerField label="From Time" value={odStart} onChange={setOdStart} />
                  </View>
                  <View className="flex-1">
                    <TimePickerField label="To Time" value={odEnd} onChange={setOdEnd} />
                  </View>
                </View>
                <View className="bg-brand-cardTint rounded-xl p-2.5 flex-row justify-between items-center">
                  <Text className="text-[11px] font-bold text-brand-muted">OD Hours (auto)</Text>
                  <Text
                    className={`text-xs font-black ${
                      odMinutesPicked > 0 && odMinutesPicked <= 720 ? "text-brand-primary" : "text-[#E4453C]"
                    }`}
                  >
                    {odMinutesPicked > 0 && odMinutesPicked <= 720
                      ? `${formatHoursLabel(odMinutesPicked)}  •  ${odSlotText}`
                      : "End time must be after start"}
                  </Text>
                </View>
              </View>
            )}

            {/* CASE 3b: PERMISSION - pick start and end time, hours are calculated */}
            {requestType === "PERMISSION" && !autoPunchHere && (
              <View className="mb-3">
                <View className="mb-2">
                  <DatePickerField label="Permission Date" value={permDate} onChange={setPermDate} />
                </View>
                <View className="flex-row mb-2">
                  <View className="flex-1 mr-2">
                    <TimePickerField label="From Time" value={permStart} onChange={setPermStart} />
                  </View>
                  <View className="flex-1">
                    <TimePickerField label="To Time" value={permEnd} onChange={setPermEnd} />
                  </View>
                </View>
                <View className="bg-brand-cardTint rounded-xl p-2.5 flex-row justify-between items-center">
                  <Text className="text-[11px] font-bold text-brand-muted">Permission Hours (auto)</Text>
                  <Text className={`text-xs font-black ${permValid ? "text-brand-primary" : "text-[#E4453C]"}`}>
                    {permValid
                      ? `${formatHoursLabel(permMinutes)}  •  ${permSlotText}`
                      : permMinutes > PERM_MAX_MIN
                      ? `Max ${PERM_MAX_MIN / 60} hours allowed`
                      : "End time must be after start"}
                  </Text>
                </View>
              </View>
            )}

            {!autoPunchHere && (<>
            <View className="mb-4">
              <Text className="text-[10px] font-bold text-brand-muted uppercase tracking-wider mb-1.5">
                Reason / Handover Note
              </Text>
              <TextInput
                value={reason}
                onChangeText={setReason}
                multiline
                numberOfLines={3}
                placeholder="Provide reason or team handover details..."
                placeholderTextColor="#A6A2CE"
                className="bg-brand-canvas border border-brand-border rounded-xl p-3 text-xs font-medium text-brand-dark min-h-[75px]"
              />
            </View>

            <TouchableOpacity
              onPress={handleSubmitLeave}
              disabled={submitting}
              className="bg-brand-primary rounded-xl py-3.5 items-center active:opacity-90 shadow-sm"
            >
              {submitting ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text className="text-white font-black text-xs uppercase tracking-wider">
                  Submit Leave Request
                </Text>
              )}
            </TouchableOpacity>
            </>)}
          </View>
        </View>
      )}

      {/* ========================================================================= */}
      {/* TAB 2: EXPENSE                                                            */}
      {/* ========================================================================= */}
      {activeTab === "expense" && (
        <View className="bg-white border border-brand-border rounded-2xl p-4 shadow-xs mb-8">
          <View className="mb-3">
            <Text className="text-[10px] font-bold text-brand-muted uppercase tracking-wider mb-1.5">
              Expense Category
            </Text>
            <TouchableOpacity
              onPress={() => setShowExpenseCategoryModal(true)}
              className="bg-brand-canvas border border-brand-border rounded-xl p-3 flex-row justify-between items-center"
            >
              <Text className="text-xs font-bold text-brand-dark">{expenseCategory}</Text>
              <ChevronDown size={16} color="#7A76A6" />
            </TouchableOpacity>
          </View>

          <View className="flex-row mb-3">
            <View className="flex-1 mr-2">
              <Text className="text-[10px] font-bold text-brand-muted uppercase tracking-wider mb-1.5">
                Amount (₹)
              </Text>
              <TextInput
                value={expenseAmount}
                onChangeText={setExpenseAmount}
                placeholder="e.g. 1,250"
                placeholderTextColor="#A6A2CE"
                keyboardType="numeric"
                className="bg-brand-canvas border border-brand-border rounded-xl p-3 text-sm font-black text-brand-primary"
              />
            </View>
            <View className="flex-1">
              <DatePickerField label="Expense Date" value={expenseDate} onChange={setExpenseDate} />
            </View>
          </View>

          <View className="mb-3">
            <Text className="text-[10px] font-bold text-brand-muted uppercase tracking-wider mb-1.5">
              Description / Purpose
            </Text>
            <TextInput
              value={expenseDescription}
              onChangeText={setExpenseDescription}
              placeholder="e.g. Client dinner and team cab fare"
              placeholderTextColor="#A6A2CE"
              className="bg-brand-canvas border border-brand-border rounded-xl p-3 text-xs font-medium text-brand-dark"
            />
          </View>

          {/* Attached bills: each can be removed */}
          {attachedFiles.length > 0 && (
            <View className="mb-2">
              {attachedFiles.map((f, i) => (
                <View
                  key={`${f.name}-${i}`}
                  className="flex-row items-center bg-brand-canvas border border-brand-border rounded-xl px-3 py-2 mb-1.5"
                >
                  <FileText size={14} color="#5B4FD1" />
                  <Text className="flex-1 text-xs font-bold text-brand-dark ml-2" numberOfLines={1}>
                    {i + 1}. {f.name} {formatFileSize(f.size)}
                  </Text>
                  <TouchableOpacity
                    onPress={() => removeAttachedFile(i)}
                    disabled={submitting}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    accessibilityLabel={`Remove ${f.name}`}
                  >
                    <X size={16} color="#94A3B8" />
                  </TouchableOpacity>
                </View>
              ))}
            </View>
          )}

          {attachedFiles.length < MAX_CLAIM_BILLS && (
            <TouchableOpacity
              onPress={handlePickDocument}
              disabled={submitting}
              className="border-2 border-dashed border-brand-border bg-brand-canvas rounded-xl p-4 items-center justify-center mb-4 active:bg-brand-cardTint"
            >
              <Upload size={22} color="#5B4FD1" />
              <View className="items-center mt-1">
                <Text className="text-xs font-bold text-brand-dark">
                  {attachedFiles.length === 0
                    ? "Upload Bill Receipts / Documents (required)"
                    : `Add more bills (${attachedFiles.length} of ${MAX_CLAIM_BILLS})`}
                </Text>
                <Text className="text-[10px] font-medium text-brand-muted mt-0.5">
                  PDF, PNG, JPG up to {MAX_BILL_MB}MB each, at most {MAX_CLAIM_BILLS} bills
                </Text>
              </View>
            </TouchableOpacity>
          )}
          {attachedFiles.length >= MAX_CLAIM_BILLS && (
            <Text className="text-[10px] font-bold text-brand-muted text-center mb-4">
              {MAX_CLAIM_BILLS} bills attached (the most for one claim).
            </Text>
          )}

          <TouchableOpacity
            onPress={handleSubmitExpense}
            disabled={submitting || attachedFiles.length === 0}
            className={`rounded-xl py-3.5 items-center shadow-sm ${
              attachedFiles.length > 0 ? "bg-brand-primary active:opacity-90" : "bg-slate-300 opacity-80"
            }`}
          >
            {submitting ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <Text className="text-white font-black text-xs uppercase tracking-wider">
                {attachedFiles.length === 0
                  ? "Attach Bill to Submit"
                  : attachedFiles.length === 1
                  ? "Submit Claim"
                  : `Submit Claim (${attachedFiles.length} bills)`}
              </Text>
            )}
          </TouchableOpacity>
        </View>
      )}

      {/* ========================================================================= */}
      {/* TAB 3: OVERTIME                                                           */}
      {/* ========================================================================= */}
    {activeTab === "overtime" && (
        <View className="bg-white border border-brand-border rounded-2xl p-4 shadow-xs mb-8">
          <View className="mb-3">
            <Text className="text-[10px] font-bold text-brand-muted uppercase tracking-wider mb-1.5">
              Project / Cost Center
            </Text>
            <TextInput
              value={otProject}
              onChangeText={setOtProject}
              placeholder="e.g. Project Apollo / Production Support"
              placeholderTextColor="#A6A2CE"
              className="bg-brand-canvas border border-brand-border rounded-xl p-3 text-xs font-bold text-brand-dark"
            />
          </View>

          <View className="mb-2">
            <DatePickerField label="OT Date" value={otDate} onChange={setOtDate} />
          </View>
          <View className="flex-row mb-2">
            <View className="flex-1 mr-2">
              <TimePickerField label="From Time" value={otStart} onChange={setOtStart} />
            </View>
            <View className="flex-1">
              <TimePickerField label="To Time" value={otEnd} onChange={setOtEnd} />
            </View>
          </View>
          <View className="bg-brand-cardTint rounded-xl p-2.5 flex-row justify-between items-center mb-4">
            <Text className="text-[11px] font-bold text-brand-muted">OT Hours (auto)</Text>
            <Text className={`text-xs font-black ${otValid ? "text-brand-primary" : "text-[#E4453C]"}`}>
              {otValid
                ? `${formatHoursLabel(otMinutes)}  •  ${otSlotText}`
                : otMinutes > OT_MAX_MIN
                ? `Max ${OT_MAX_MIN / 60} hours allowed`
                : "End time must be after start"}
            </Text>
          </View>

          <TouchableOpacity
            onPress={handleSubmitOvertime}
            disabled={submittingOt || !otValid}
            className={`rounded-xl py-3.5 items-center shadow-sm ${
              submittingOt || !otValid ? "bg-brand-primary/50" : "bg-brand-primary active:opacity-90"
            }`}
          >
            {submittingOt ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <Text className="text-white font-black text-xs uppercase tracking-wider">
                Submit Overtime for Approval
              </Text>
            )}
          </TouchableOpacity>
        </View>
      )}

      {/* ========================================================================= */}
      {/* TAB 4: ADVANCE                                                            */}
      {/* ========================================================================= */}
     {activeTab === "advance" && (() => {
        const today = new Date();
        const currentDay = today.getDate();
        // Policy: Strictly allowed AFTER the 15th (i.e., day >= 16)
        const isAdvanceWindowOpen = currentDay > 15;

        return (
          <View className="mb-8">
            {/* Top Stat Card */}
            <View className="bg-[#4D96FF] rounded-3xl p-5 shadow-sm relative overflow-hidden mb-4">
              <View className="absolute -right-6 -bottom-8 w-40 h-40 rounded-full bg-white/10 pointer-events-none" />
              <View className="absolute right-8 -bottom-12 w-32 h-32 rounded-full bg-white/10 pointer-events-none" />

              <View className="flex-row items-center justify-between">
                <Text className="text-xs font-semibold text-white/90">Available Advance</Text>
                <ChevronRight size={16} color="#FFFFFF" />
              </View>

              <Text className="text-3xl font-black text-white tracking-tight mt-2">
                {advLimit ? inr(advLimit.available) : advLimitError ? "—" : "..."}
              </Text>

              {advLimitError && !advLimit ? (
                <TouchableOpacity onPress={loadAdvLimit} className="flex-row items-center mt-2 self-start bg-white/20 rounded-lg px-2.5 py-1">
                  <Text className="text-xs font-bold text-white">Could not load your limit – tap to retry</Text>
                </TouchableOpacity>
              ) : (
                <View className="flex-row items-center mt-2">
                  <Text className="text-xs font-semibold text-white/80">
                    {advLimit
                      ? `${advLimit.workedDays} days worked × ${inr(advLimit.perDay)} = ${inr(advLimit.earned)} earned (Sundays excluded)`
                      : "Checking your limit..."}
                  </Text>
                </View>
              )}
              {!!advLimit && Number(advLimit.alreadyRequested) > 0 && (
                <Text className="text-[10px] font-semibold text-white/80 mt-1">
                  Already requested this month: {inr(advLimit.alreadyRequested)}
                </Text>
              )}
            </View>

            {/* Policy Window Status Notice */}
            <View
              className={`border rounded-2xl p-3 mb-3 flex-row items-start gap-2.5 ${
                isAdvanceWindowOpen
                  ? "bg-[#E7FAEE] border-[#1FAE5C]/30"
                  : "bg-[#FEF2D9] border-amber-300"
              }`}
            >
              <AlertCircle
                size={16}
                color={isAdvanceWindowOpen ? "#1FAE5C" : "#D97706"}
                className="mt-0.5"
              />
              <View className="flex-1">
                <Text
                  className={`text-xs font-black ${
                    isAdvanceWindowOpen ? "text-[#1FAE5C]" : "text-amber-800"
                  }`}
                >
                  {isAdvanceWindowOpen ? "Advance Window Open" : "Advance Window Closed"}
                </Text>
                <Text className="text-[11px] font-semibold text-brand-muted mt-0.5">
                  {isAdvanceWindowOpen
                    ? "Requests are open for this month's salary advance."
                    : `Salary advance requests are only accepted after the 15th of the month. Window opens in ${
                        16 - currentDay
                      } day(s).`}
                </Text>
              </View>
            </View>

            {/* Advance Request Form */}
            <View className="bg-white border border-brand-border rounded-2xl p-4 shadow-xs">
              <View className="mb-3">
                <Text className="text-[10px] font-bold text-brand-muted uppercase tracking-wider mb-1.5">
                  Advance Type
                </Text>
                <TouchableOpacity
                  onPress={() => setShowAdvanceTypeModal(true)}
                  disabled={!isAdvanceWindowOpen}
                  className={`border rounded-xl p-3 flex-row items-center justify-between ${
                    isAdvanceWindowOpen
                      ? "bg-brand-canvas border-brand-border"
                      : "bg-slate-100 border-slate-200 opacity-60"
                  }`}
                >
                  <Text className="text-xs font-bold text-brand-dark">{advanceType}</Text>
                  <ChevronDown size={16} color="#7A76A6" />
                </TouchableOpacity>
              </View>

              <View className="mb-3">
                <Text className="text-[10px] font-bold text-brand-muted uppercase tracking-wider mb-1.5">
                  Amount (INR)
                </Text>
                <TextInput
                  value={advanceAmount}
                  onChangeText={(val) => setAdvanceAmount(val.replace(/[^0-9.]/g, ""))}
                  keyboardType="decimal-pad"
                  editable={isAdvanceWindowOpen}
                  placeholder={advLimit ? `Up to ${inr(advLimit.available)}` : "0.00"}
                  placeholderTextColor="#A6A2CE"
                  className={`border rounded-xl p-3 text-sm font-black ${
                    isAdvanceWindowOpen
                      ? "bg-brand-canvas border-brand-border text-brand-primary"
                      : "bg-slate-100 border-slate-200 text-slate-400"
                  }`}
                />
              </View>

              <View className="mb-3">
                <Text className="text-[10px] font-bold text-brand-muted uppercase tracking-wider mb-1.5">
                  Reason
                </Text>
                <TextInput
                  value={advanceReason}
                  onChangeText={setAdvanceReason}
                  editable={isAdvanceWindowOpen}
                  placeholder="Enter purpose of advance"
                  placeholderTextColor="#A6A2CE"
                  className={`border rounded-xl p-3 text-xs font-medium ${
                    isAdvanceWindowOpen
                      ? "bg-brand-canvas border-brand-border text-brand-dark"
                      : "bg-slate-100 border-slate-200 text-slate-400"
                  }`}
                />
              </View>

              <View className="mb-4">
                <Text className="text-[10px] font-bold text-brand-muted uppercase tracking-wider mb-1.5">
                  Repayment Type
                </Text>
                <TouchableOpacity
                  onPress={() => setShowRepaymentTypeModal(true)}
                  disabled={!isAdvanceWindowOpen}
                  className={`border rounded-xl p-3 flex-row items-center justify-between ${
                    isAdvanceWindowOpen
                      ? "bg-brand-canvas border-brand-border"
                      : "bg-slate-100 border-slate-200 opacity-60"
                  }`}
                >
                  <Text className="text-xs font-bold text-brand-dark">{repaymentType}</Text>
                  <ChevronDown size={16} color="#7A76A6" />
                </TouchableOpacity>
              </View>

              <TouchableOpacity
                onPress={handleSubmitAdvance}
                disabled={submitting || !isAdvanceWindowOpen}
                className={`rounded-xl py-3.5 items-center shadow-sm ${
                  isAdvanceWindowOpen
                    ? "bg-brand-primary active:opacity-90"
                    : "bg-slate-300 opacity-80"
                }`}
              >
                {submitting ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text className="text-white font-black text-xs uppercase tracking-wider">
                    {isAdvanceWindowOpen ? "Submit Request" : "Window Opens on 16th"}
                  </Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        );
      })()}

      {/* ========================================================================= */}
      {/* TAB 6: WORK FROM HOME (regular WFH days, or emergency WFH like CL/ML)      */}
      {/* ========================================================================= */}
      {activeTab === "wfh" && wfhVisible && (
        <WfhCard
          empId={String(UserSession.empId || "")}
          emptyText="Work from home is not available for your schedule."
        />
      )}

      {activeTab === "weekoff" && weekOffVisible && (
  <WeekOffCard empId={String(UserSession.empId || "")} />
)}

      {/* ========================================================================= */}
      {/* MODALS                                                                    */}
      {/* ========================================================================= */}
      <Modal visible={showRequestTypeModal} transparent animationType="fade">
        <TouchableOpacity
          activeOpacity={1}
          onPress={() => setShowRequestTypeModal(false)}
          className="flex-1 bg-black/40 justify-center items-center p-4"
        >
          <View className="w-full max-w-sm bg-white rounded-2xl p-4 shadow-xl border border-brand-border">
            <Text className="text-xs font-black text-brand-dark uppercase tracking-wider mb-2">
              Select Request Type
            </Text>
            <TouchableOpacity
              onPress={() => {
                setRequestType("LEAVE");
                setShowRequestTypeModal(false);
              }}
              className={`p-3 rounded-xl border mb-2 ${
                requestType === "LEAVE"
                  ? "bg-brand-cardTint border-brand-primary"
                  : "bg-brand-canvas border-brand-border"
              }`}
            >
              <Text className="text-xs font-bold text-brand-dark">Full / Multi-Day Leave</Text>
            </TouchableOpacity>

            {/* Half Day Option */}
            <TouchableOpacity
              onPress={() => {
                setRequestType("HALF_DAY");
                setShowRequestTypeModal(false);
              }}
              className={`p-3 rounded-xl border mb-2 ${
                requestType === "HALF_DAY"
                  ? "bg-brand-cardTint border-brand-primary"
                  : "bg-brand-canvas border-brand-border"
              }`}
            >
              <Text className="text-xs font-bold text-brand-dark">Half Day Leave</Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => {
                setRequestType("PERMISSION");
                setShowRequestTypeModal(false);
              }}
              className={`p-3 rounded-xl border mb-2 ${
                requestType === "PERMISSION"
                  ? "bg-brand-cardTint border-brand-primary"
                  : "bg-brand-canvas border-brand-border"
              }`}
            >
              <Text className="text-xs font-bold text-brand-dark">Short Permission (Hourly)</Text>
            </TouchableOpacity>

            {/* On Duty: full day(s) or hourly */}
            <TouchableOpacity
              onPress={() => {
                setRequestType("OD");
                setShowRequestTypeModal(false);
              }}
              className={`p-3 rounded-xl border ${
                requestType === "OD"
                  ? "bg-brand-cardTint border-brand-primary"
                  : "bg-brand-canvas border-brand-border"
              }`}
            >
              <Text className="text-xs font-bold text-brand-dark">On Duty (OD)</Text>
              <Text className="text-[9.5px] text-brand-muted mt-0.5">
                Full day(s) for travel, or by the hour for a local visit
              </Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>

      <Modal visible={showLeaveCategoryModal} transparent animationType="fade">
        <TouchableOpacity
          activeOpacity={1}
          onPress={() => setShowLeaveCategoryModal(false)}
          className="flex-1 bg-black/40 justify-center items-center p-4"
        >
          <View className="w-full max-w-sm bg-white rounded-2xl p-4 shadow-xl border border-brand-border">
            <Text className="text-xs font-black text-brand-dark uppercase tracking-wider mb-2">
              Select Category
            </Text>
            {leaveOptions.map((opt) => (
              <TouchableOpacity
                key={opt}
                onPress={() => {
                  setLeaveCategory(opt);
                  setShowLeaveCategoryModal(false);
                }}
                className={`p-3 rounded-xl border flex-row items-center justify-between mb-2 ${
                  leaveCategory === opt
                    ? "bg-brand-cardTint border-brand-primary"
                    : "bg-brand-canvas border-brand-border"
                }`}
              >
                <Text className="text-xs font-bold text-brand-dark">{opt}</Text>
                {leaveCategory === opt && <CheckCircle2 size={15} color="#5B4FD1" />}
              </TouchableOpacity>
            ))}
          </View>
        </TouchableOpacity>
      </Modal>

      <Modal visible={showExpenseCategoryModal} transparent animationType="fade">
        <TouchableOpacity
          activeOpacity={1}
          onPress={() => setShowExpenseCategoryModal(false)}
          className="flex-1 bg-black/40 justify-center items-center p-4"
        >
          <View className="w-full max-w-sm bg-white rounded-2xl p-4 shadow-xl border border-brand-border">
            <Text className="text-xs font-black text-brand-dark uppercase tracking-wider mb-2">
              Select Expense Category
            </Text>
            {expenseOptions.map((opt) => (
              <TouchableOpacity
                key={opt}
                onPress={() => {
                  setExpenseCategory(opt);
                  setShowExpenseCategoryModal(false);
                }}
                className={`p-3 rounded-xl border flex-row items-center justify-between mb-2 ${
                  expenseCategory === opt
                    ? "bg-brand-cardTint border-brand-primary"
                    : "bg-brand-canvas border-brand-border"
                }`}
              >
                <Text className="text-xs font-bold text-brand-dark">{opt}</Text>
                {expenseCategory === opt && <CheckCircle2 size={15} color="#5B4FD1" />}
              </TouchableOpacity>
            ))}
          </View>
        </TouchableOpacity>
      </Modal>

      <Modal visible={showAdvanceTypeModal} transparent animationType="fade">
        <TouchableOpacity
          activeOpacity={1}
          onPress={() => setShowAdvanceTypeModal(false)}
          className="flex-1 bg-black/40 justify-center items-center p-4"
        >
          <View className="w-full max-w-sm bg-white rounded-2xl p-4 shadow-xl border border-brand-border">
            <Text className="text-xs font-black text-brand-dark uppercase tracking-wider mb-2">
              Select Advance Type
            </Text>
            {advanceTypeOptions.map((opt) => (
              <TouchableOpacity
                key={opt}
                onPress={() => {
                  setAdvanceType(opt);
                  setShowAdvanceTypeModal(false);
                }}
                className={`p-3 rounded-xl border flex-row items-center justify-between mb-2 ${
                  advanceType === opt
                    ? "bg-brand-cardTint border-brand-primary"
                    : "bg-brand-canvas border-brand-border"
                }`}
              >
                <Text className="text-xs font-bold text-brand-dark">{opt}</Text>
                {advanceType === opt && <CheckCircle2 size={15} color="#5B4FD1" />}
              </TouchableOpacity>
            ))}
          </View>
        </TouchableOpacity>
      </Modal>

      <Modal visible={showRepaymentTypeModal} transparent animationType="fade">
        <TouchableOpacity
          activeOpacity={1}
          onPress={() => setShowRepaymentTypeModal(false)}
          className="flex-1 bg-black/40 justify-center items-center p-4"
        >
          <View className="w-full max-w-sm bg-white rounded-2xl p-4 shadow-xl border border-brand-border">
            <Text className="text-xs font-black text-brand-dark uppercase tracking-wider mb-2">
              Select Repayment Frequency
            </Text>
            {repaymentOptions.map((opt) => (
              <TouchableOpacity
                key={opt}
                onPress={() => {
                  setRepaymentType(opt);
                  setShowRepaymentTypeModal(false);
                }}
                className={`p-3 rounded-xl border flex-row items-center justify-between mb-2 ${
                  repaymentType === opt
                    ? "bg-brand-cardTint border-brand-primary"
                    : "bg-brand-canvas border-brand-border"
                }`}
              >
                <Text className="text-xs font-bold text-brand-dark">{opt}</Text>
                {repaymentType === opt && <CheckCircle2 size={15} color="#5B4FD1" />}
              </TouchableOpacity>
            ))}
          </View>
        </TouchableOpacity>
      </Modal>
    </ScreenContainer>
    </KeyboardAvoidingView>
  );
}