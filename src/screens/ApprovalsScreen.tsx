import React, { useState, useEffect, useMemo } from "react";
import {
  View,
  TouchableOpacity,
  ScrollView, 
  ActivityIndicator, 
  Alert, 
  Platform,
  TextInput,
  Modal,
  KeyboardAvoidingView,
  Pressable,
  RefreshControl
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import { Text } from "../components/ui/AppText";
import { IconTile } from "../components/ui/Finish";
import { finish, RADIUS } from "../theme/finish";
import { fontFamilyFor } from "../theme/fonts";
import { TAB_BAR_HEIGHT, useTabBarSpace } from "../hooks/useTabBarSpace";
import { 
  CheckCircle2, 
  XCircle, 
  Calendar, 
  FileSpreadsheet, 
  RotateCw,
  ChevronLeft,
  Clock,
  Wallet,
  Receipt,
  FileText,
  Send,
  Search,
  Check,
  Briefcase,
  AlertCircle,
  X,
  SlidersHorizontal,
  ChevronRight,
  Inbox
} from "lucide-react-native";
import ScreenContainer from "../components/ScreenContainer";
import CheckoutApprovalsPanel from "../components/Checkoutapprovalspanel";
import CheckinApprovalsPanel from "../utils/Checkinapprovalspanel";
import CheckinRequestsPanel from "../utils/Checkinrequestspanel";
import CheckoutRequestsPanel from "../components/Checkoutrequestspanel";
import Permissionpunchapprovalspanel from "../components/Permissionpunchapprovalspanel";
import Permissionpunchmypanel from "../components/Permissionpunchmypanel";
import CompactDatePicker from "../components/CrossPlatformDatePicker";
import { useAuth } from "../context/AuthContext";
import { UserSession } from "../services/UserSession";
import { BASE_HOST } from "../constants/config";
import { useResponsive } from "../hooks/useResponsive";
import { formatINR } from "../utils/currency";
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import { authHeaders } from "../services/apiAuth";
import { C } from "../components/dailyAttendance/shared";

type ClaimBill = { index: number; name: string };

/** Bills of a claim: "bills" from the server; older servers / claims: the single billName. */
function billsOf(item: { hasBill?: boolean; billName?: string | null; bills?: ClaimBill[] }): ClaimBill[] {
  if (item.bills && item.bills.length > 0) return item.bills;
  return item.hasBill ? [{ index: 0, name: item.billName || "" }] : [];
}

// Claim bill: View (opens it) / Download (saves it). Admins open any claim, employees their own (server checks).
// bill = which bill of the claim (a claim can have several); none = the first.
async function openClaimBill(item: { id: string; userId: string; billName?: string | null }, download: boolean, bill?: ClaimBill) {
  const index = bill?.index ?? 0;
  const params = [download ? "download=true" : "", index > 0 ? `index=${index}` : ""].filter(Boolean).join("&");
  const url = `${BASE_HOST}/api/admin/workflow/users/${encodeURIComponent(item.userId)}/claims/${encodeURIComponent(item.id)}/bill`
    + (params ? `?${params}` : "");
  const name = (bill?.name || item.billName || `Bill_${item.id}_${index + 1}`).replace(/[^A-Za-z0-9._-]/g, "_");
  const fail = (m: string) => (Platform.OS === "web" ? window.alert(m) : Alert.alert("Bill", m));
  try {
    if (Platform.OS === "web") {
      const res = await fetch(url);
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        return fail(j?.message || `Could not open the bill (HTTP ${res.status}).`);
      }
      const href = window.URL.createObjectURL(await res.blob());
      if (download) {
        const a = document.createElement("a");
        a.href = href;
        a.setAttribute("download", name);
        document.body.appendChild(a);
        a.click();
        a.remove();
      } else {
        window.open(href, "_blank");
      }
      setTimeout(() => window.URL.revokeObjectURL(href), 60000);
      return;
    }
    const out = await FileSystem.downloadAsync(url, `${FileSystem.cacheDirectory}${name}`, { headers: authHeaders() });
    if (out.status !== 200) {
      let msg = `Could not open the bill (HTTP ${out.status}).`;
      try {
        msg = JSON.parse(await FileSystem.readAsStringAsync(out.uri))?.message || msg;
      } catch {
        /* keep */
      }
      await FileSystem.deleteAsync(out.uri, { idempotent: true });
      return fail(msg);
    }
    if (await Sharing.isAvailableAsync()) {
      const lower = name.toLowerCase();
      await Sharing.shareAsync(out.uri, {
        mimeType: lower.endsWith(".pdf") ? "application/pdf" : lower.endsWith(".png") ? "image/png" : "image/jpeg",
        dialogTitle: download ? "Save the bill" : "Open the bill",
      });
    } else {
      fail(`Saved: ${out.uri}`);
    }
  } catch (e: any) {
    fail(e?.message || "Could not open the bill.");
  }
}

/** One row per bill of a claim, each with View / Download. Nothing when the claim has no stored bill. */
function ClaimBillRows({
  item,
  label = "Bill",
  small = false,
}: {
  item: { id: string; userId: string; hasBill?: boolean; billName?: string | null; bills?: ClaimBill[] };
  label?: string;
  small?: boolean;
}) {
  const bills = billsOf(item);
  const text = small ? "text-[10px]" : "text-[11px]";
  const pad = small ? "px-2.5 py-1" : "px-3 py-1.5";
  return (
    <View className="flex-1">
      {bills.map((b, i) => (
        <View key={b.index} className={`flex-row items-center ${i > 0 ? "mt-1.5" : ""}`}>
          <Text numberOfLines={1} className={`${text} font-bold text-brand-dark flex-1 pr-2`}>
            {label}{bills.length > 1 ? ` ${i + 1} of ${bills.length}` : ""}: {b.name}
          </Text>
          <TouchableOpacity onPress={() => openClaimBill(item, false, b)} className={`${pad} rounded-lg bg-white border border-brand-primary/30 mr-1.5`}>
            <Text className={`${text} font-black text-brand-primary`}>View</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => openClaimBill(item, true, b)} className={`${pad} rounded-lg bg-brand-primary`}>
            <Text className={`${text} font-black text-white`}>Download</Text>
          </TouchableOpacity>
        </View>
      ))}
    </View>
  );
}

import { alpha, themeColor, useBrand } from "../theme/brandTheme";
interface InboxRequest {
  id: string;
  canCancel?: boolean; // own permission request that has not started yet (pending or approved)
  userId: string;
  userName: string;
  category: "Leave" | "Permission" | "Expense" | "Advance" | "Shift" | "Overtime" | "OD";
  type: string;
  details: string;
  note: string;
  date: string;
  status: "PENDING" | "APPROVED" | "REJECTED";
  balance?: number;
  amount?: string;              // requested amount text (claim / advance)
  // claim / advance money: the admin's approved amount is the final settlement
  requestedAmount?: number | null;
  approvedAmount?: number | null;
  finalAmount?: number | null;  // approved when APPROVED, else requested
  amountChanged?: boolean;
  hasBill?: boolean; // claim: the bill file is stored (older claims have only a file name)
  billName?: string | null; // the first bill
  bills?: ClaimBill[];      // all bills of the claim (a claim can have several)
  billCount?: number;
  requestedHours?: number;
  requestedDays?: number;
  approvedHours?: number;
  approvedDays?: number;
  actionedBy?: string;
  actionedAt?: string;
  rejectionReason?: string;
}

// claim / advance: the admin enters the approved amount (final settlement)
const isMoney = (r: { category?: string } | null | undefined) => {
  const c = String(r?.category || "").toLowerCase();
  return c === "expense" || c === "claim" || c === "advance";
};
// requested amount as a number (older servers send only the "₹1,250" text)
const requestedOf = (r: InboxRequest): number | null => {
  if (r.requestedAmount != null && !isNaN(Number(r.requestedAmount))) return Number(r.requestedAmount);
  const n = parseFloat(String(r.amount || "").replace(/[^0-9.]/g, ""));
  return isNaN(n) ? null : n;
};

// The 4 admin groups (tabs). A notification opens one of them: route.params = { tab, requestId, kind }
type Group = "leave" | "otod" | "money" | "checkout";
const GROUP_TABS: { id: Group; label: string }[] = [
  { id: "leave", label: "Leave • Permission • Half Day" },
  { id: "otod", label: "OT & OD" },
  { id: "money", label: "Advance & Claim" },
  { id: "checkout", label: "Check-out" },
];
// kind sent by the notification -> group
const KIND_GROUP: Record<string, Group> = {
  LEAVE: "leave",
  PERMISSION: "leave",
  HALF_DAY: "leave",
  OD: "otod",
  OVERTIME: "otod",
  ADVANCE: "money",
  CLAIM: "money",
  CHECKOUT: "checkout",
  CHECKIN: "checkout",
  PERMISSION_PUNCH: "leave", // Opens Leave • Permission • Half Day tab
  OD_PUNCH: "otod",
};
// request category (from the inbox list) -> group
const groupOfCategory = (category?: string): Group => {
  const c = (category || "").toLowerCase();
  if (c === "overtime" || c === "od") return "otod";
  if (c === "expense" || c === "claim" || c === "advance") return "money";
  return "leave"; // leave, permission, half day, shift
};

// ---- phone layout helpers ----
// Phone: chips instead of the 4 big tabs; "All" = every leave / OT & OD / claim request in one list
// (check-out and punched permission / OD keep their own panels on their own chips).
type ViewGroup = Group | "all";
const MOBILE_CHIPS: { id: ViewGroup; label: string }[] = [
  { id: "all", label: "All" },
  { id: "leave", label: "Leave" },
  { id: "otod", label: "OT & OD" },
  { id: "money", label: "Claims" },
  { id: "checkout", label: "Check-out" },
];
// badge + avatar colours per request type
const TYPE_STYLE: Record<string, { label: string; bg: string; fg: string }> = {
  leave: { label: "LEAVE", bg: "#E6F0FF", fg: "#2563EB" },
  permission: { label: "PERMISSION", bg: "#EEF2FF", fg: "#4F46E5" },
  overtime: { label: "OVERTIME", bg: "#EEEAFD", fg: "#5B4FD1" },
  od: { label: "OD", bg: "#E0F2FE", fg: "#0369A1" },
  expense: { label: "CLAIM", bg: "#E3F6EC", fg: "#15803D" },
  claim: { label: "CLAIM", bg: "#E3F6EC", fg: "#15803D" },
  advance: { label: "ADVANCE", bg: "#FCE7F3", fg: "#BE185D" },
  shift: { label: "SHIFT", bg: "#F1F5F9", fg: "#475569" },
};
const typeStyle = (category?: string) =>
  TYPE_STYLE[String(category || "").toLowerCase()] || { label: String(category || "REQUEST").toUpperCase(), bg: "#F1F5F9", fg: "#475569" };
// "2026-12-01" -> "1 Dec" (anything else is shown as it came)
const shortDate = (d?: string) => {
  if (!d) return "";
  const t = new Date(d);
  return isNaN(t.getTime()) ? d : t.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
};
const initialsOf = (name?: string) =>
  name ? name.split(" ").filter(Boolean).map((n) => n[0]).join("").substring(0, 2).toUpperCase() : "EM";

interface ApprovalsScreenProps {
  route?: { params?: { tab?: string; requestId?: string; kind?: string } };
  navigation?: {
    goBack?: () => void;
    navigate?: (screen: string, params?: any) => void;
    canGoBack?: () => boolean;
  };
}

const API_BASE_URL= `${BASE_HOST}/api/admin/workflow`;

export default function ApprovalsScreen({ navigation, route }: ApprovalsScreenProps) {
  const { isWebDesktop } = useResponsive();
  const { user } = useAuth();
  const isAdmin = user?.isAdmin ?? false;
  const currentUserId = user?.empId || user?.userId || UserSession.empId;
  // Who is approving: the person's real name (never the role "Admin"); falls back to the employee id
  const approverName: string =
    String((user as any)?.fullName || (user as any)?.name || (UserSession as any)?.name || user?.userName || currentUserId || "").trim() || "Approver";
  const userRole = user?.role ? user.role.toUpperCase() : (isAdmin ? "ADMIN" : "USER");

  const [activeFilter, setActiveFilter] = useState<"PENDING" | "APPROVED" | "HISTORY" | "REJECTED">("PENDING");
  const [requests, setRequests] = useState<InboxRequest[]>([]);
  const [loading, setLoading] = useState(false);
  const [processingId, setProcessingId] = useState<string | null>(null);

  // Admin: the 4 groups (tabs) with the number of requests waiting in each
  // phone starts on "All"; the laptop/PC website has no "All" tab and keeps starting on Leave
  const [group, setGroup] = useState<ViewGroup>(() => (isWebDesktop ? "leave" : "all"));
  useEffect(() => {
    if (isWebDesktop && group === "all") setGroup("leave");
  }, [isWebDesktop, group]);
  const [counts, setCounts] = useState<Record<Group, number>>({ leave: 0, otod: 0, money: 0, checkout: 0 });
  const [highlightId, setHighlightId] = useState<string | null>(null);

  const loadCounts = async () => {
    try {
      const r = await fetch(`${API_BASE_URL}/pending-counts`, { cache: "no-store" });
      if (r.ok) {
        const d = await r.json();
        // punched permissions / ODs waiting for verification add to the Leave and OT & OD badges
        let pPerm = 0, pOd = 0;
        try {
          const pr = await fetch(`${BASE_HOST}/api/admin/permission-punches?status=PENDING`, { cache: "no-store" });
          if (pr.ok) {
            const list = await pr.json();
            if (Array.isArray(list)) {
              pPerm = list.filter((x: any) => x.kind === "PERMISSION").length;
              pOd = list.filter((x: any) => x.kind === "OD").length;
            }
          }
        } catch { /* badge only */ }
        setCounts({ leave: (d.leave || 0) + pPerm, otod: (d.otod || 0) + pOd, money: d.money || 0, checkout: d.checkout || 0 });
        setPunchCounts({ perm: pPerm, od: pOd });
      }
    } catch { /* badges are optional */ }
  };
  const loadCheckoutPending = loadCounts; // the check-out panel calls this after an approval

  useEffect(() => {
    if (userRole === "ADMIN") loadCounts();
  }, [userRole]);

  // Opened from a notification (or the pending banner): go to the right tab and highlight the request
  useEffect(() => {
    const prm = route?.params;
    if (!prm) return;
    if (userRole !== "ADMIN") {
      // employee opened from an "approved / rejected" notification: open its category, show that request (it is decided, so under History)
      const mine = (GROUP_TABS.find((t) => t.id === prm.tab)?.id as Group | undefined) ?? (prm.kind ? KIND_GROUP[prm.kind] : undefined);
      if (mine) setGroup(mine);
      if (prm.requestId) {
        setHighlightId(String(prm.requestId));
        setActiveFilter("HISTORY");
        setSearchQuery("");
      }
      return;
    }
    const g = (GROUP_TABS.find((t) => t.id === prm.tab)?.id as Group | undefined) ?? (prm.kind ? KIND_GROUP[prm.kind] : undefined);
    if (g) setGroup(g);
    if (prm.requestId) {
      setHighlightId(String(prm.requestId));
      setActiveFilter("PENDING");
      setSearchQuery("");
      applyDatePreset("ALL");   // make sure an older request is still inside the window
    } else {
      setHighlightId(null);
    }
    loadCounts();
  }, [route?.params?.tab, route?.params?.requestId, route?.params?.kind, userRole]);

  // Search & Bulk Selection
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedRequestIds, setSelectedRequestIds] = useState<string[]>([]);

  // Admin Decision Modal States
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [activeItem, setActiveItem] = useState<InboxRequest | null>(null);
  const [actionType, setActionType] = useState<"APPROVE" | "REJECT">("APPROVE");
  const [customHours, setCustomHours] = useState("");
  const [customDays, setCustomDays] = useState("");
  const [customAmount, setCustomAmount] = useState("");
  const [adminRemarks, setAdminRemarks] = useState("");

  // Local calendar date yyyy-MM-dd (not toISOString(): that is the UTC date, yesterday before 05:30 IST)
  const localYmd = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

  // Date range states (default: last 30 days)
  const [datePreset, setDatePreset] = useState<"7D" | "30D" | "ALL" | "CUSTOM">("30D");
  const [startDate, setStartDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 30);
    return localYmd(d);
  });
  const [endDate, setEndDate] = useState(() => localYmd(new Date()));

  // ---- phone layout only ----
  const [selectMode, setSelectMode] = useState(false);   // bulk: checkboxes + bottom action bar
  const [filterOpen, setFilterOpen] = useState(false);   // date window sheet
  const insets = useSafeAreaInsets();
  // The floating tab bar (App.tsx MainTabs) sits at max(inset, Android 50 / else 16) from the bottom, 64 high.
  // ScreenContainer already leaves 100 px; this is what is still needed so nothing hides behind the bar.
  const tabBarTop = Math.max(insets.bottom, Platform.OS === "android" ? 50 : 16) + 64;
  const clearTabBar = Math.max(0, tabBarTop - 100) + 10;
  const bt = useBrand();             // company theme (phone layout)
  const tabSpace = useTabBarSpace(); // room for the floating tab bar (phone layout)
  const exitSelectMode = () => {
    setSelectMode(false);
    setSelectedRequestIds([]);
  };

  // ---- laptop/PC website only: queue table + detail pane on the right ----
  const [paneId, setPaneId] = useState<string | null>(null);               // request shown in the detail pane
  const [subView, setSubView] = useState<"requests" | "punches">("requests"); // Leave / OT & OD: requests or punched Start / End
  const [coSub, setCoSub] = useState<"checkin" | "checkout">("checkin");  // Check-in / out group: which list
  const [punchCounts, setPunchCounts] = useState({ perm: 0, od: 0 });
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = React.useRef<any>(null);
  const bulkBusy = React.useRef(false); // bulk approve in progress: ignore a double tap
  const showToast = (m: string) => {
    setToast(m);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 3500);
  };
  useEffect(() => () => clearTimeout(toastTimer.current), []);



  // Fetch Requests based on Role & Active Filters
  const fetchInbox = async () => {
    try {
      setLoading(true);
      let endpoint = "";

      if (userRole === "ADMIN") {
        // always load every status once; the tabs (Pending / Approved / History / Rejected) filter on the phone,
        // so all four counts are correct from the start
        endpoint = `${API_BASE_URL}/inbox?status=ALL&fromDate=${startDate}&toDate=${endDate}`;
      } else {
        endpoint = `${API_BASE_URL}/users/${currentUserId}/requests`;
      }

      const res = await fetch(endpoint);
      if (res.ok) {
        const data = await res.json();
        setRequests(Array.isArray(data) ? data : []);
        setSelectedRequestIds([]);
        loadCounts();
      }
    } catch {
      console.log("Could not load request records");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchInbox();
  }, [userRole, startDate, endDate]);

  // Quick date preset handler
  const applyDatePreset = (preset: "7D" | "30D" | "ALL") => {
    setDatePreset(preset);
    const now = new Date();
    const endStr = localYmd(now);

    if (preset === "ALL") {
      setStartDate("2020-01-01");
      setEndDate(endStr);
      return;
    }

    const start = new Date();
    start.setDate(now.getDate() - (preset === "7D" ? 7 : 30));
    setStartDate(localYmd(start));
    setEndDate(endStr);
  };

  // Employee: cancel an own permission / leave before it starts (an approved one gives the balance back)
  const cancelPermission = (item: InboxRequest) => {
    const what = String(item.category || "").toLowerCase() === "leave" ? "leave" : "permission";
    const run = async () => {
      setProcessingId(item.id);
      try {
        const res = await fetch(
          `${API_BASE_URL}/users/${encodeURIComponent(String(currentUserId))}/requests/${encodeURIComponent(item.id)}/cancel`,
          { method: "POST" }
        );
        const j = await res.json().catch(() => ({}));
        const msg = j?.message || (res.ok ? (what === "leave" ? "Leave cancelled." : "Permission cancelled.") : `Could not cancel (${res.status}).`);
        if (Platform.OS === "web") window.alert(msg);
        else Alert.alert(res.ok ? "Cancelled" : "Not cancelled", msg);
        if (res.ok) await fetchInbox();
      } catch {
        if (Platform.OS === "web") window.alert("Could not reach the server. Please try again.");
        else Alert.alert("No connection", "Could not reach the server. Please try again.");
      } finally {
        setProcessingId(null);
      }
    };
    const ask = `Cancel this ${what}?\n${item.details || ""}${
      item.status?.toUpperCase() === "APPROVED" ? `\n\nIt is already approved: your ${what} balance will be given back.` : ""
    }`;
    if (Platform.OS === "web") {
      if (window.confirm(ask)) run();
    } else {
      Alert.alert(`Cancel ${what}`, ask, [
        { text: "Keep", style: "cancel" },
        { text: `Cancel ${what}`, style: "destructive", onPress: run },
      ]);
    }
  };

  // Admin: an approved leave / permission (not OD) can be revoked: the balance and LOP it took are given back
  const canRevoke = (item: InboxRequest) => {
    const cat = String(item.category || "").toLowerCase();
    // userRole, not isAdminView: that const is declared further down, so reading it here crashed the phone layout
    return userRole === "ADMIN" && String(item.status || "").toUpperCase() === "APPROVED" && (cat === "leave" || cat === "permission");
  };
  const revokeLeave = (item: InboxRequest) => {
    const what = String(item.category || "").toLowerCase() === "leave" ? "leave" : "permission";
    const run = async () => {
      setProcessingId(item.id);
      try {
        const res = await fetch(
          `${API_BASE_URL}/leave/${encodeURIComponent(item.id)}/revoke?adminName=${encodeURIComponent(String(approverName || "Admin"))}`,
          { method: "POST" }
        );
        const j = await res.json().catch(() => ({}));
        const msg = j?.message || (res.ok ? "Approval revoked." : `Could not revoke (${res.status}).`);
        if (Platform.OS === "web") window.alert(msg);
        else Alert.alert(res.ok ? "Revoked" : "Not revoked", msg);
        if (res.ok) await fetchInbox();
      } catch {
        if (Platform.OS === "web") window.alert("Could not reach the server. Please try again.");
        else Alert.alert("No connection", "Could not reach the server. Please try again.");
      } finally {
        setProcessingId(null);
      }
    };
    const ask = `Revoke this approved ${what}?\n${item.details || ""}\n\nThe ${what} balance and any LOP it caused are given back, and the request becomes Cancelled.`;
    if (Platform.OS === "web") {
      if (window.confirm(ask)) run();
    } else {
      Alert.alert(`Revoke ${what}`, ask, [
        { text: "Keep", style: "cancel" },
        { text: "Revoke", style: "destructive", onPress: run },
      ]);
    }
  };
  const cancelledBy = (item: InboxRequest) =>
    String(item.rejectionReason || "").startsWith("Revoked")
      ? "Revoked by the admin"
      : userRole === "ADMIN" ? "Cancelled by the employee" : "Cancelled by you";

  // Open Decision Modal for Admin
  const openDecisionModal = (item: InboxRequest, approve: boolean) => {
    setActiveItem(item);
    setActionType(approve ? "APPROVE" : "REJECT");
    setAdminRemarks("");
    setCustomHours(item.requestedHours ? item.requestedHours.toString() : "");
    setCustomDays(item.requestedDays ? item.requestedDays.toString() : "");
    const rawAmt = item.amount ? item.amount.replace(/[^0-9.]/g, "") : "";
    setCustomAmount(rawAmt);
    setIsModalOpen(true);
  };

  // State update helper
  const handleActionSuccess = (
    targetRequestId: string,
    approve: boolean,
    remarks?: string,
    approvedHours?: number | null,
    approvedDays?: number | null,
    approvedAmount?: number | null
  ) => {
    const formattedActionDate = new Date().toLocaleString("en-US", {
      month: "short",
      day: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });

    const newStatus = approve ? "APPROVED" : "REJECTED";

    setRequests((prev) =>
      prev.map((req) => {
        if (req.id === targetRequestId) {
          return {
            ...req,
            status: newStatus,
            actionedBy: approverName,
            actionedAt: formattedActionDate,
            rejectionReason: remarks || (approve ? `Approved by ${approverName}` : `Rejected by ${approverName}`),
            approvedHours: approvedHours !== undefined && approvedHours !== null ? approvedHours : req.approvedHours,
            approvedDays: approvedDays !== undefined && approvedDays !== null ? approvedDays : req.approvedDays,
            ...(approve && approvedAmount != null
              ? {
                  approvedAmount,
                  finalAmount: approvedAmount,
                  amountChanged: requestedOf(req) != null && Number(requestedOf(req)) !== Number(approvedAmount),
                }
              : {}),
          };
        }
        return req;
      })
    );

    setSelectedRequestIds((prev) => prev.filter((id) => id !== targetRequestId));
    if (highlightId === targetRequestId) setHighlightId(null);
    loadCounts();
  };

  // Submit Modal Action
  const submitDecision = async () => {
    if (!activeItem) return;
    // claim / advance: the approved amount is the final settlement and must be entered.
    // Checked before the box closes, so it stays open with the request still in it.
    if (actionType === "APPROVE" && isMoney(activeItem)) {
      const amt = parseFloat(customAmount.replace(/[^0-9.]/g, ""));
      if (!(amt > 0)) {
        const m = "Enter the approved amount (final settlement), more than 0. To give nothing, reject the request.";
        Platform.OS === "web" ? window.alert(m) : Alert.alert("Approved amount needed", m);
        return;
      }
    }
    try {
      setProcessingId(activeItem.id);
      setIsModalOpen(false);

      const endpointType = activeItem.category.toLowerCase();
      const isApproved = actionType === "APPROVE";

      const payload = {
        approved: isApproved,
        adminName: approverName,
        remarks: adminRemarks || (isApproved ? `Approved by ${approverName}` : `Rejected by ${approverName}`),
        approvedHours: customHours ? parseFloat(customHours) : null,
        approvedDays: customDays ? parseFloat(customDays) : null,
        approvedAmount: isApproved && isMoney(activeItem) && customAmount
          ? parseFloat(customAmount.replace(/[^0-9.]/g, ""))
          : null
      };

      const res = await fetch(
        `${API_BASE_URL}/users/${activeItem.userId}/${endpointType}/${activeItem.id}/action`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload)
        }
      );

      if (res.ok) {
        handleActionSuccess(activeItem.id, isApproved, payload.remarks, payload.approvedHours, payload.approvedDays, payload.approvedAmount);
        const msg = `Request ${activeItem.id} ${isApproved ? "Approved" : "Rejected"} successfully!` +
          (isApproved && payload.approvedAmount != null ? `\nFinal amount: ${formatINR(payload.approvedAmount)}` : "");
        Platform.OS === "web" ? window.alert(msg) : Alert.alert("Success", msg);
      } else {
        const j = await res.json().catch(() => null);
        throw new Error(j?.message || `Server error (${res.status})`);
      }
    } catch (e: any) {
      const m = e?.message || "Could not process review decision.";
      Platform.OS === "web" ? window.alert(m) : Alert.alert("Could not save", m);
    } finally {
      setProcessingId(null);
      setActiveItem(null);
    }
  };

  // Direct Quick Action
  const handleDirectAction = async (item: InboxRequest, approve: boolean) => {
    // claim / advance: approving always opens the box to enter the final amount
    if (approve && isMoney(item)) {
      openDecisionModal(item, true);
      return;
    }
    try {
      setProcessingId(item.id);
      const targetUserId = item.userId || currentUserId;
      const endpointType = item.category?.toLowerCase() || "leave";

      const payload = {
        approved: approve,
        adminName: approverName,
        remarks: approve ? `Approved by ${approverName}` : `Rejected by ${approverName}`,
        approvedHours: item.requestedHours || null,
        approvedDays: item.requestedDays || null
      };

      const res = await fetch(
        `${API_BASE_URL}/users/${targetUserId}/${endpointType}/${item.id}/action`,
        {
          method: "POST",
          headers: { 
            "Content-Type": "application/json",
            "Accept": "application/json"
          },
          body: JSON.stringify(payload)
        }
      );

      if (res.ok) {
        handleActionSuccess(item.id, approve, payload.remarks, payload.approvedHours, payload.approvedDays);
        const msg = `Request ${item.id} ${approve ? "Approved" : "Rejected"} successfully!`;
        Platform.OS === "web" ? window.alert(msg) : Alert.alert("Success", msg);
      } else {
        const errorText = await res.text();
        const m = `Server error (${res.status}): ${errorText || "Could not process request"}`;
        Platform.OS === "web" ? window.alert(m) : Alert.alert("Failed", m); // Alert.alert does nothing on the website
      }
    } catch (err: any) {
      const m = `Could not connect to ${API_BASE_URL}. Ensure backend is running.`;
      Platform.OS === "web" ? window.alert(m) : Alert.alert("Network Error", m);
    } finally {
      setProcessingId(null);
    }
  };

  // Bulk Approval
  const handleBulkApprove = async (idsIn: string[]) => {
    // claims and advances need the final amount one by one: never bulk-approved
    const skipped = idsIn.filter((id) => {
      const r = requests.find((x) => x.id === id);
      return !!r && isMoney(r);
    });
    const ids = idsIn.filter((id) => !skipped.includes(id));
    if (skipped.length > 0) {
      const m = `${skipped.length} claim / advance request(s) were skipped: open each one and enter the approved amount (final settlement).`;
      Platform.OS === "web" ? window.alert(m) : Alert.alert("Approve one by one", m);
    }
    if (ids.length === 0) return;
    if (bulkBusy.current) return; // a second tap while the first run is still sending
    bulkBusy.current = true;
    const approvedIds: string[] = [];
    const failedIds: string[] = [];
    try {
      setLoading(true);
      for (const id of ids) {
        const item = requests.find((r) => r.id === id);
        if (item && item.status?.toUpperCase() === "PENDING") {
          const endpointType = item.category.toLowerCase();
          try {
            const res = await fetch(
              `${API_BASE_URL}/users/${item.userId}/${endpointType}/${item.id}/action`,
              {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  approved: true,
                  adminName: approverName,
                  remarks: `Bulk approved by ${approverName}`
                })
              }
            );
            if (res.ok) approvedIds.push(id);
            else failedIds.push(id);
          } catch {
            failedIds.push(id);
          }
        }
      }

      const nowStr = new Date().toLocaleDateString("en-US", {
        month: "short",
        day: "2-digit",
        year: "numeric"
      });

      // only the requests the server really approved change to APPROVED
      setRequests((prev) =>
        prev.map((req) =>
          approvedIds.includes(req.id)
            ? { ...req, status: "APPROVED", actionedBy: approverName, actionedAt: nowStr }
            : req
        )
      );

      // the ones that failed stay selected, ready to try again
      setSelectedRequestIds(failedIds);
      if (approvedIds.length > 0) loadCounts();
      const m = failedIds.length > 0
        ? `${approvedIds.length} approved, ${failedIds.length} could not be saved (still selected). Please try those again.`
        : "Requests approved successfully!";
      Platform.OS === "web" ? window.alert(m) : Alert.alert(failedIds.length > 0 ? "Partly done" : "Success", m);
    } catch {
      const m = "Could not process bulk approvals.";
      Platform.OS === "web" ? window.alert(m) : Alert.alert("Error", m);
    } finally {
      setLoading(false);
      bulkBusy.current = false;
    }
  };

  // Bulk Rejection (phone select mode): asks once, then rejects each selected pending request
  const handleBulkReject = (idsIn: string[]) => {
    const items = idsIn
      .map((id) => requests.find((r) => r.id === id))
      .filter((r): r is InboxRequest => !!r && r.status?.toUpperCase() === "PENDING");
    if (items.length === 0) return;
    const run = async () => {
      setLoading(true);
      let failed = 0;
      for (const item of items) {
        const remarks = `Rejected by ${approverName}`;
        try {
          const res = await fetch(
            `${API_BASE_URL}/users/${item.userId}/${item.category.toLowerCase()}/${item.id}/action`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ approved: false, adminName: approverName, remarks }),
            }
          );
          if (res.ok) handleActionSuccess(item.id, false, remarks);
          else failed++;
        } catch {
          failed++;
        }
      }
      setLoading(false);
      exitSelectMode();
      const m = failed > 0
        ? `${items.length - failed} rejected, ${failed} could not be saved. Please try those again.`
        : `${items.length} request(s) rejected.`;
      Platform.OS === "web" ? window.alert(m) : Alert.alert(failed > 0 ? "Partly done" : "Rejected", m);
    };
    const ask = `Reject ${items.length} request(s)?`;
    if (Platform.OS === "web") {
      if (window.confirm(ask)) run();
    } else {
      Alert.alert("Reject requests", ask, [
        { text: "Cancel", style: "cancel" },
        { text: "Reject", style: "destructive", onPress: run },
      ]);
    }
  };

  const toggleSelectRequest = (id: string) => {
    setSelectedRequestIds((prev) =>
      prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]
    );
  };

  const handleSelectAllToggle = () => {
    const pendingIds = filteredRequests
      .filter((r) => r.status?.toUpperCase() === "PENDING")
      .map((r) => r.id);

    setSelectedRequestIds(selectedRequestIds.length === pendingIds.length ? [] : pendingIds);
  };

  // Filtering & Sorting
  // Everyone (admin and employee) sees one category at a time
  const groupRequests = useMemo(
    () => (group === "all" ? requests : requests.filter((r) => groupOfCategory(r.category) === group)),
    [requests, group]
  );

  // Employee tabs: how many of my own requests are still pending in each category (check-out has its own lists)
  const myPending = useMemo(() => {
    const c: Record<Group, number> = { leave: 0, otod: 0, money: 0, checkout: 0 };
    requests.forEach((r) => { if (r.status?.toUpperCase() === "PENDING") c[groupOfCategory(r.category)] += 1; });
    return c;
  }, [requests]);

  const filteredRequests = useMemo(() => {
    return groupRequests
      .filter((r) => {
        const status = r.status?.toUpperCase();

        if (activeFilter === "PENDING" && status !== "PENDING") return false;
        if (activeFilter === "APPROVED" && status !== "APPROVED") return false;
        if (activeFilter === "REJECTED" && status !== "REJECTED") return false;
        if (activeFilter === "HISTORY" && status !== "APPROVED" && status !== "REJECTED") return false;

        if (searchQuery.trim()) {
          const query = searchQuery.toLowerCase();
          return (
            (r.userName?.toLowerCase().includes(query) ?? false) ||
            (r.userId?.toLowerCase().includes(query) ?? false) ||
            (r.id?.toLowerCase().includes(query) ?? false)
          );
        }
        return true;
      })
      .sort((a, b) => {
        if (highlightId) {
          if (a.id === highlightId) return -1;   // the request from the notification goes to the top
          if (b.id === highlightId) return 1;
        }
        return new Date(b.date).getTime() - new Date(a.date).getTime();
      });
  }, [groupRequests, activeFilter, searchQuery, highlightId]);

  // If the request from the notification is already decided, show it under History
  useEffect(() => {
    if (!highlightId || loading || activeFilter !== "PENDING") return;
    const hit = requests.find((r) => r.id === highlightId);
    if (hit && hit.status?.toUpperCase() !== "PENDING") setActiveFilter("HISTORY");
  }, [requests, highlightId, loading]);

  // ---- laptop/PC website: detail pane ----
  /** Shows a request in the pane and fills the decision fields with what was asked. */
  const selectPane = (item: InboxRequest) => {
    setPaneId(item.id);
    setCustomHours(item.requestedHours ? String(item.requestedHours) : "");
    setCustomDays(item.requestedDays ? String(item.requestedDays) : "");
    const req = requestedOf(item);
    setCustomAmount(req != null ? String(req) : "");
    setAdminRemarks("");
  };
  const paneItem = useMemo(() => requests.find((r) => r.id === paneId) || null, [requests, paneId]);
  // the pane always shows something: the request from the notification, else the first in the list
  useEffect(() => {
    if (!isWebDesktop || loading) return;
    if (paneId && filteredRequests.some((r) => r.id === paneId)) return;
    if (filteredRequests.length > 0) selectPane(filteredRequests[0]);
    else setPaneId(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isWebDesktop, loading, filteredRequests]);

  /** Approve / reject one request with the given figures (website pane and row buttons). */
  const sendDecision = async (
    item: InboxRequest,
    approve: boolean,
    opts: { hours?: string; days?: string; amount?: string; remarks?: string } = {}
  ): Promise<boolean> => {
    const say = (t: string, m: string) => (Platform.OS === "web" ? window.alert(`${t}\n\n${m}`) : Alert.alert(t, m));
    const amt = parseFloat(String(opts.amount || "").replace(/[^0-9.]/g, ""));
    if (approve && isMoney(item) && !(amt > 0)) {
      say("Approved amount needed", "Enter the approved amount (final settlement), more than 0. To give nothing, reject the request.");
      return false;
    }
    const remarks = (opts.remarks || "").trim() || (approve ? `Approved by ${approverName}` : `Rejected by ${approverName}`);
    const payload = {
      approved: approve,
      adminName: approverName,
      remarks,
      approvedHours: opts.hours ? parseFloat(opts.hours) : item.requestedHours || null,
      approvedDays: opts.days ? parseFloat(opts.days) : item.requestedDays || null,
      approvedAmount: approve && isMoney(item) ? amt : null,
    };
    setProcessingId(item.id);
    try {
      const res = await fetch(`${API_BASE_URL}/users/${item.userId}/${item.category.toLowerCase()}/${item.id}/action`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => null);
        throw new Error(j?.message || `Server error (${res.status})`);
      }
      handleActionSuccess(item.id, approve, remarks, payload.approvedHours, payload.approvedDays, payload.approvedAmount);
      showToast(`${item.userName}: ${typeStyle(item.category).label.toLowerCase()} ${approve ? "approved" : "rejected"}` +
        (approve && payload.approvedAmount != null ? ` · ${formatINR(payload.approvedAmount)}` : ""));
      return true;
    } catch (e: any) {
      say("Could not save", e?.message || "Could not process the decision.");
      return false;
    } finally {
      setProcessingId(null);
    }
  };

  // Tab Counters
  const pendingCount = useMemo(() =>
    groupRequests.filter((r) => r.status?.toUpperCase() === "PENDING").length, 
    [groupRequests]
  );
  const rejectCount = useMemo(() => 
    groupRequests.filter((r) => r.status?.toUpperCase() === "REJECTED").length, 
    [groupRequests]
  );
  const approvedCount = useMemo(() => 
    groupRequests.filter((r) => r.status?.toUpperCase() === "APPROVED").length, 
    [groupRequests]
  );
  const historyCount = useMemo(() => 
    groupRequests.filter((r) => {
      const s = r.status?.toUpperCase();
      return s === "APPROVED" || s === "REJECTED";
    }).length, 
    [groupRequests]
  );

  const getCategoryIcon = (category: string) => {
    switch (category) {
      case "Leave":
        return <Calendar size={13} color={themeColor.primary} />;
      case "Permission":
        return <Clock size={13} color={themeColor.primary} />;
      case "Expense":
        return <Receipt size={13} color={themeColor.primary} />;
      case "Advance":
        return <Wallet size={13} color={themeColor.primary} />;
      case "Overtime":
        return <Clock size={13} color="#D97706" />;
      case "OD":
        return <Briefcase size={13} color="#0D9488" />;
      default:
        return <FileText size={13} color={themeColor.primary} />;
    }
  };

  // Approve / reject inputs (amount for claim & advance, hours, days, remarks): the same fields in the
  // laptop/PC pop-up and in the phone bottom sheet
  const decisionBody = (
    <>
            {actionType === "APPROVE" && (
              <View className="gap-3 mb-3">
                {/* Expense / Claim / Advance */}
                {(activeItem?.category?.toLowerCase() === "expense" || 
                  activeItem?.category?.toLowerCase() === "claim" || 
                  activeItem?.category?.toLowerCase() === "advance") && (
                  <View>
                    {activeItem?.category === "Expense" && (
                      activeItem && billsOf(activeItem).length > 0 ? (
                        <View className="flex-row items-center bg-brand-cardTint border border-brand-primary/20 rounded-xl px-3 py-2 mb-2">
                          <ClaimBillRows item={activeItem} label="Verify the bill" small />
                        </View>
                      ) : (
                        <Text className="text-[11px] font-bold text-amber-700 mb-2">
                          No bill stored for this claim (older app version). Ask the employee for the bill before approving.
                        </Text>
                      )
                    )}
                    <View className="flex-row items-center justify-between bg-brand-canvas border border-brand-border rounded-xl px-3 py-2 mb-2">
                      <Text className="text-[11px] font-bold text-brand-muted">Employee requested</Text>
                      <Text className="text-sm font-black text-brand-dark">
                        {activeItem && requestedOf(activeItem) != null ? formatINR(requestedOf(activeItem)) : formatINR(activeItem?.amount)}
                      </Text>
                    </View>
                    <Text className="text-[11px] font-black text-brand-dark mb-1">
                      Approved amount (final settlement) *
                    </Text>
                    <TextInput
                      value={customAmount}
                      onChangeText={setCustomAmount}
                      placeholder="e.g. 5000"
                      keyboardType="numeric"
                      className="bg-white border-2 border-brand-primary/40 rounded-xl px-3 py-2.5 text-sm font-black text-brand-dark"
                    />
                    <Text className="text-[10px] font-semibold text-brand-muted mt-1">
                      {activeItem?.category === "Advance"
                        ? "Only this amount is approved and deducted from the salary. The employee sees this amount."
                        : "Only this amount is approved and paid with the salary. The employee sees this amount."}
                      {(() => {
                        const r = activeItem ? requestedOf(activeItem) : null;
                        const a = parseFloat(customAmount.replace(/[^0-9.]/g, ""));
                        return r != null && a > 0 && a !== r ? `  (${a < r ? "less" : "more"} than requested by ${formatINR(Math.abs(r - a))} - add a remark below)` : "";
                      })()}
                    </Text>
                  </View>
                )}

                {/* Overtime / Permission */}
                {(activeItem?.category?.toLowerCase() === "overtime" || 
                  activeItem?.category?.toLowerCase() === "permission") && (
                  <View>
                    <Text className="text-[11px] font-bold text-brand-dark mb-1">
                      Approved Hours (Requested: {activeItem?.requestedHours || "N/A"})
                    </Text>
                    <TextInput
                      value={customHours}
                      onChangeText={setCustomHours}
                      placeholder="e.g. 1.5"
                      keyboardType="numeric"
                      className="bg-brand-canvas border border-brand-border rounded-xl px-3 py-2 text-xs font-bold text-brand-dark"
                    />
                  </View>
                )}

                {/* Leave / OD */}
                {(activeItem?.category?.toLowerCase() === "leave" || 
                  activeItem?.category?.toLowerCase() === "od") && (
                  <View>
                    <Text className="text-[11px] font-bold text-brand-dark mb-1">
                      Approved Days (Requested: {activeItem?.requestedDays || "N/A"})
                    </Text>
                    <TextInput
                      value={customDays}
                      onChangeText={setCustomDays}
                      placeholder="e.g. 1.0"
                      keyboardType="numeric"
                      className="bg-brand-canvas border border-brand-border rounded-xl px-3 py-2 text-xs font-bold text-brand-dark"
                    />
                  </View>
                )}
              </View>
            )}

            {/* Remarks */}
            <View className="mb-4">
              <Text className="text-[11px] font-bold text-brand-dark mb-1">
                {actionType === "APPROVE" ? "Approval Remarks (Optional)" : "Rejection Reason (Required)"}
              </Text>
              <TextInput
                value={adminRemarks}
                onChangeText={setAdminRemarks}
                placeholder={actionType === "APPROVE" ? "e.g. Verified task completion" : "e.g. Quota exceeded"}
                multiline
                numberOfLines={2}
                className="bg-brand-canvas border border-brand-border rounded-xl px-3 py-2 text-xs font-bold text-brand-dark"
              />
            </View>
    </>
  );

  // =====================================================================================================
  // PHONE LAYOUT: header + pending pill, type chips, search / filter / select, status tabs, request cards,
  // bottom sheets for approve / reject and the date filter, bulk action bar. Same data and actions as below.
  // The laptop/PC website keeps the layout after this block unchanged.
  // =====================================================================================================
  if (!isWebDesktop) {
    const isAdminView = userRole === "ADMIN";
    const isPendingReq = (r: InboxRequest) => r.status?.toUpperCase() === "PENDING";
    const chipCount = (id: ViewGroup) => {
      const c = isAdminView ? counts : myPending;
      return id === "all" ? c.leave + c.otod + c.money : c[id] || 0;
    };
    const totalPending = isAdminView ? chipCount("all") + (counts.checkout || 0) : chipCount("all");
    const pendingVisible = filteredRequests.filter(isPendingReq);
    const nSel = selectedRequestIds.length;
    const allSelected = nSel > 0 && nSel === pendingVisible.length;
    const selectedMoney = selectedRequestIds.some((id) => {
      const r = requests.find((x) => x.id === id);
      return !!r && isMoney(r);
    });
    const canSelect = isAdminView && group !== "checkout" && activeFilter === "PENDING" && pendingVisible.length > 0;
    const filterActive = datePreset !== "30D";
    const dateLabel =
      datePreset === "7D" ? "Last 7 days"
      : datePreset === "30D" ? "Last 30 days"
      : datePreset === "ALL" ? "All time"
      : `${shortDate(startDate)} – ${shortDate(endDate)}`;
    const goBack = () => (navigation?.canGoBack?.() ? navigation.goBack?.() : navigation?.navigate?.("Home"));
    const changeGroup = (g: ViewGroup) => {
      setGroup(g);
      setHighlightId(null);
      exitSelectMode();
      if (isAdminView) loadCounts();
    };
    const changeStatus = (f: "PENDING" | "APPROVED" | "HISTORY" | "REJECTED") => {
      setActiveFilter(f);
      exitSelectMode();
    };

    // ---------------------------------------------------------------- look (TL finish, company theme)
    const f = finish(bt);
    const GOOD = { bg: "#E4F6EC", fg: "#1B7A4A" };
    const WAIT = { bg: "#FEF2D9", fg: "#9A6200" };
    const BAD = { bg: "#FDE9E8", fg: "#C2352C" };
    const card = [{ backgroundColor: bt.card, borderRadius: RADIUS.card }, f.card];
    const glassBtn = { width: 42, height: 42, borderRadius: 14, backgroundColor: "rgba(255,255,255,0.10)", borderWidth: 1, borderColor: "rgba(255,255,255,0.16)", alignItems: "center" as const, justifyContent: "center" as const };
    const softBtn = [{ height: 46, borderRadius: 16, backgroundColor: bt.card, alignItems: "center" as const, justifyContent: "center" as const }, f.card];

    const typeIcon = (category?: string) => {
      switch (String(category || "")) {
        case "Leave": return Calendar;
        case "Permission": return Clock;
        case "Expense": return Receipt;
        case "Advance": return Wallet;
        case "Overtime": return Clock;
        case "OD": return Briefcase;
        default: return FileText;
      }
    };

    // requested / approved money (pending: requested; approved: final settlement, requested struck through if different)
    const moneyBlock = (item: InboxRequest) => {
      const st = String(item.status || "").toUpperCase();
      const req = requestedOf(item);
      const fin = st === "APPROVED" && item.approvedAmount != null ? Number(item.approvedAmount) : req;
      const changed = st === "APPROVED" && item.approvedAmount != null && req != null && Number(item.approvedAmount) !== req;
      return (
        <View style={{ alignItems: "flex-end", marginLeft: 8 }}>
          <Text style={{ fontSize: 10.5, fontWeight: "700", letterSpacing: 0.6, textTransform: "uppercase", color: st === "APPROVED" ? GOOD.fg : bt.low }}>
            {st === "APPROVED" ? "Approved" : st === "REJECTED" ? "Requested · Rejected" : "Requested"}
          </Text>
          <Text style={{ fontSize: 16, fontWeight: "800", color: st === "APPROVED" ? GOOD.fg : st === "REJECTED" ? bt.low : bt.primary }}>
            {fin != null ? formatINR(fin) : formatINR(item.amount)}
          </Text>
          {changed ? (
            <Text style={{ fontSize: 11, fontWeight: "600", color: bt.low, textDecorationLine: "line-through" }}>{formatINR(req)}</Text>
          ) : null}
        </View>
      );
    };

    const avatar = (item: InboxRequest) => {
      const ts = typeStyle(item.category);
      const Icon = typeIcon(item.category);
      return (
        <View style={{ width: 46, height: 46, borderRadius: 15, alignItems: "center", justifyContent: "center", backgroundColor: ts.bg }}>
          {isAdminView ? (
            <Text style={{ fontSize: 15, fontWeight: "800", color: ts.fg }}>{initialsOf(item.userName)}</Text>
          ) : (
            <Icon size={20} color={ts.fg} />   // employee: the request type icon instead of own initials
          )}
        </View>
      );
    };

    const badge = (item: InboxRequest) => {
      const ts = typeStyle(item.category);
      return (
        <View style={{ paddingHorizontal: 9, paddingVertical: 5, borderRadius: 999, backgroundColor: ts.bg }}>
          <Text style={{ fontSize: 10.5, fontWeight: "800", letterSpacing: 0.4, color: ts.fg }}>{ts.label}</Text>
        </View>
      );
    };

    const fact = (text: string, tone?: string) => (
      <View style={{ paddingHorizontal: 9, paddingVertical: 4, borderRadius: 999, backgroundColor: bt.card, borderWidth: 1, borderColor: f.hairline }}>
        <Text style={{ fontSize: 11, fontWeight: "700", color: tone || bt.primaryDark }}>{text}</Text>
      </View>
    );

    // claim bills: one row each with View / Download (same calls as before)
    const billRows = (item: InboxRequest) => {
      const bills = billsOf(item);
      return (
        <View style={{ marginTop: 10, paddingTop: 10, borderTopWidth: 1, borderStyle: "dashed", borderTopColor: bt.border, gap: 8 }}>
          {bills.length > 0 ? (
            bills.map((b, i) => (
              <View key={b.index} className="flex-row items-center" style={{ gap: 8 }}>
                <View style={{ width: 30, height: 30, borderRadius: 10, backgroundColor: bt.card, borderWidth: 1, borderColor: f.hairline, alignItems: "center", justifyContent: "center" }}>
                  <FileText size={15} color={bt.primary} />
                </View>
                <Text style={{ flex: 1, fontSize: 12.5, fontWeight: "700", color: bt.dark }} numberOfLines={1}>
                  {bills.length > 1 ? `${i + 1} of ${bills.length}: ` : ""}{b.name || "Bill"}
                </Text>
                <TouchableOpacity onPress={() => openClaimBill(item, false, b)} activeOpacity={0.85} style={{ paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, backgroundColor: bt.cardTint }}>
                  <Text style={{ fontSize: 12, fontWeight: "800", color: bt.primary }}>View</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => openClaimBill(item, true, b)} activeOpacity={0.85} style={{ paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, backgroundColor: bt.primary }}>
                  <Text style={{ fontSize: 12, fontWeight: "800", color: "#FFFFFF" }}>Download</Text>
                </TouchableOpacity>
              </View>
            ))
          ) : (
            <Text style={{ fontSize: 12, fontWeight: "700", color: "#B45309" }}>
              Bill not uploaded (older app version){isAdminView ? " - ask the employee for the bill" : ""}
            </Text>
          )}
        </View>
      );
    };

    const rejectBtn = (onPress: () => void, disabled: boolean, label = "Reject", style?: any) => (
      <TouchableOpacity
        onPress={onPress}
        disabled={disabled}
        activeOpacity={0.85}
        className="flex-row items-center justify-center"
        style={[{ height: 48, gap: 7, borderRadius: 999, backgroundColor: BAD.bg }, style]}
      >
        <X size={16} color={BAD.fg} />
        <Text style={{ fontSize: 14, fontWeight: "800", color: BAD.fg }}>{label}</Text>
      </TouchableOpacity>
    );
    const approveBtn = (onPress: () => void, disabled: boolean, busy: boolean, label = "Approve", style?: any) => (
      <TouchableOpacity onPress={onPress} disabled={disabled || busy} activeOpacity={0.88} style={[{ borderRadius: 999 }, f.primaryGlow, style]}>
        <LinearGradient
          colors={[bt.primary, bt.primaryDark]}
          start={{ x: 0, y: 0 }}
          end={{ x: 0, y: 1 }}
          style={{ height: 48, borderRadius: 999, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, paddingHorizontal: 16 }}
        >
          {busy ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Check size={16} color="#FFFFFF" />}
          <Text style={{ fontSize: 14, fontWeight: "800", color: "#FFFFFF" }}>{label}</Text>
        </LinearGradient>
      </TouchableOpacity>
    );

    const renderCard = (item: InboxRequest) => {
      const st = String(item.status || "").toUpperCase();
      const isPending = st === "PENDING";
      const isApproved = st === "APPROVED";
      const isBusy = processingId === item.id;
      const isSelected = selectedRequestIds.includes(item.id);
      const isHighlight = item.id === highlightId;
      const title = isAdminView ? item.userName : item.type;
      const sub = isAdminView ? `${item.userId} · ${shortDate(item.date)}` : `Submitted ${shortDate(item.date)}`;

      // ---- select mode: compact row, the whole card toggles ----
      if (selectMode) {
        const summary = isMoney(item)
          ? `${item.type} · ${formatINR(requestedOf(item) ?? item.amount)}`
          : item.details || item.type;
        return (
          <TouchableOpacity
            key={item.id}
            activeOpacity={0.85}
            onPress={() => toggleSelectRequest(item.id)}
            className="flex-row items-center"
            style={[
              card,
              { gap: 12, paddingVertical: 12, paddingHorizontal: 14, marginBottom: 10 },
              isSelected ? { borderWidth: 2, borderColor: bt.primary, backgroundColor: "#F7F8FE" } : null,
            ]}
          >
            <View
              style={{
                width: 24, height: 24, borderRadius: 8, alignItems: "center", justifyContent: "center",
                backgroundColor: isSelected ? bt.primary : bt.card, borderWidth: isSelected ? 0 : 2, borderColor: bt.border,
              }}
            >
              {isSelected ? <Check size={14} color="#FFFFFF" strokeWidth={3.5} /> : null}
            </View>
            {avatar(item)}
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={{ fontSize: 14.5, fontWeight: "700", color: bt.dark }} numberOfLines={1}>{title}</Text>
              <Text style={{ fontSize: 12, fontWeight: "600", color: bt.low, marginTop: 1 }} numberOfLines={1}>{summary}</Text>
            </View>
            {badge(item)}
          </TouchableOpacity>
        );
      }

      // ---- normal card ----
      return (
        <View
          key={item.id}
          style={[card, { padding: 14, marginBottom: 12 }, isHighlight ? { borderWidth: 2, borderColor: "#F0B429", backgroundColor: "#FFFCF3" } : null]}
        >
          {isHighlight ? (
            <View className="flex-row items-center" style={{ gap: 6, marginBottom: 10 }}>
              <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: "#F0B429" }} />
              <Text style={{ fontSize: 11, fontWeight: "800", letterSpacing: 0.7, textTransform: "uppercase", color: "#B45309" }}>From your notification</Text>
            </View>
          ) : null}

          <View className="flex-row items-center" style={{ gap: 12 }}>
            {avatar(item)}
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={{ fontSize: 15.5, fontWeight: "700", color: bt.dark }} numberOfLines={1}>{title}</Text>
              <Text style={{ fontSize: 12, fontWeight: "600", color: bt.low, marginTop: 1 }} numberOfLines={1}>{sub}</Text>
            </View>
            {badge(item)}
          </View>

          {/* details */}
          <View style={{ marginTop: 12, paddingVertical: 12, paddingHorizontal: 14, borderRadius: 18, backgroundColor: bt.canvas, borderWidth: 1, borderColor: f.hairline }}>
            <View className="flex-row items-start justify-between">
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 14, lineHeight: 20, fontWeight: "700", color: bt.dark }}>
                  {isAdminView ? item.type : item.details}
                </Text>
                {isAdminView && !!item.details ? (
                  <Text style={{ fontSize: 12.5, lineHeight: 18, fontWeight: "500", color: bt.muted, marginTop: 3 }}>{item.details}</Text>
                ) : null}
              </View>
              {isMoney(item)
                ? moneyBlock(item)
                : item.amount
                  ? <Text style={{ fontSize: 15, fontWeight: "800", color: bt.primary, marginLeft: 8 }}>{formatINR(item.amount)}</Text>
                  : null}
            </View>

            {item.requestedHours || item.requestedDays || item.balance !== undefined ? (
              <View className="flex-row flex-wrap" style={{ gap: 6, marginTop: 10 }}>
                {!!item.requestedHours && fact(`Requested ${item.requestedHours} h${item.approvedHours !== undefined ? ` · Approved ${item.approvedHours} h` : ""}`)}
                {!!item.requestedDays && fact(`${item.requestedDays} day(s)${item.approvedDays !== undefined ? ` · Approved ${item.approvedDays}` : ""}`)}
                {item.balance !== undefined && fact(`Balance ${item.balance}d`, GOOD.fg)}
              </View>
            ) : null}

            {item.note ? (
              <Text style={{ fontSize: 12.5, fontWeight: "500", fontStyle: "italic", color: bt.dark, marginTop: 9 }}>"{item.note}"</Text>
            ) : null}

            {/* claim bill: view / download */}
            {item.category === "Expense" ? billRows(item) : null}
          </View>

          {/* ref + adjust */}
          <View className="flex-row items-center justify-between" style={{ marginTop: 11, marginBottom: 12, marginHorizontal: 2 }}>
            <Text style={{ flex: 1, paddingRight: 8, fontSize: 11.5, fontWeight: "600", color: bt.low }} numberOfLines={1}>Ref {item.id}</Text>
            {isAdminView && isPending ? (
              <TouchableOpacity onPress={() => openDecisionModal(item, true)} disabled={isBusy} className="flex-row items-center" style={{ paddingVertical: 2 }}>
                <Text style={{ fontSize: 12.5, fontWeight: "800", color: bt.primary }}>{isMoney(item) ? "Set amount" : "Adjust"}</Text>
                <ChevronRight size={14} color={bt.primary} />
              </TouchableOpacity>
            ) : null}
          </View>

          {isAdminView && isPending ? (
            <View className="flex-row" style={{ gap: 10 }}>
              {rejectBtn(() => handleDirectAction(item, false), isBusy, "Reject", { flex: 1 })}
              {approveBtn(() => handleDirectAction(item, true), false, isBusy, "Approve", { flex: 1.25 })}
            </View>
          ) : (
            <View style={{ gap: 8 }}>
              {(() => {
                const tone = isApproved ? GOOD : isPending ? WAIT : BAD;
                const Icon = isApproved ? CheckCircle2 : isPending ? Clock : XCircle;
                return (
                  <View className="flex-row items-center justify-between" style={{ gap: 10, paddingVertical: 11, paddingHorizontal: 13, borderRadius: 16, backgroundColor: tone.bg }}>
                    <View className="flex-row items-center" style={{ gap: 7 }}>
                      <Icon size={15} color={tone.fg} />
                      <Text style={{ fontSize: 12.5, fontWeight: "800", color: tone.fg }}>
                        {isApproved ? "Approved" : isPending ? "Pending" : st === "CANCELLED" ? "Cancelled" : "Rejected"}
                      </Text>
                    </View>
                    <Text style={{ flexShrink: 1, fontSize: 11.5, fontWeight: "600", color: bt.muted }} numberOfLines={1}>
                      {st === "CANCELLED"
                        ? cancelledBy(item).replace(/^(Cancelled|Revoked) /, "")
                        : item.actionedBy && item.actionedAt
                          ? `${item.actionedBy} · ${item.actionedAt}`
                          : "Awaiting review"}
                    </Text>
                  </View>
                );
              })()}
              {item.rejectionReason ? (
                <Text style={{ fontSize: 12.5, fontWeight: "500", color: bt.muted, paddingHorizontal: 4 }}>“{item.rejectionReason}”</Text>
              ) : null}
              {!isAdminView && item.canCancel ? (
                <TouchableOpacity
                  onPress={() => cancelPermission(item)}
                  disabled={isBusy}
                  activeOpacity={0.85}
                  style={{ height: 46, borderRadius: 999, borderWidth: 1.5, borderColor: "rgba(194,53,44,0.3)", alignItems: "center", justifyContent: "center" }}
                >
                  {isBusy ? <ActivityIndicator size="small" color={BAD.fg} /> : (
                    <Text style={{ fontSize: 13.5, fontWeight: "800", color: BAD.fg }}>
                      {String(item.category || "").toLowerCase() === "leave" ? "Cancel leave" : "Cancel permission"}
                    </Text>
                  )}
                </TouchableOpacity>
              ) : null}
              {canRevoke(item) ? (
                <TouchableOpacity
                  onPress={() => revokeLeave(item)}
                  disabled={isBusy}
                  activeOpacity={0.85}
                  style={{ height: 46, borderRadius: 999, borderWidth: 1.5, borderColor: "rgba(194,53,44,0.3)", alignItems: "center", justifyContent: "center" }}
                >
                  {isBusy ? <ActivityIndicator size="small" color={BAD.fg} /> : <Text style={{ fontSize: 13.5, fontWeight: "800", color: BAD.fg }}>Revoke approval</Text>}
                </TouchableOpacity>
              ) : null}
            </View>
          )}
        </View>
      );
    };

    // ---------------- status tiles (float over the header)
    const STATUS = [
      { id: "PENDING" as const, label: "Pending", n: pendingCount, color: WAIT.fg },
      { id: "APPROVED" as const, label: "Approved", n: approvedCount, color: GOOD.fg },
      { id: "REJECTED" as const, label: "Rejected", n: rejectCount, color: BAD.fg },
      { id: "HISTORY" as const, label: "History", n: historyCount, color: bt.dark },
    ];
    const statusTiles = (
      <View style={[{ padding: 6, borderRadius: 30, backgroundColor: "rgba(255,255,255,0.55)", borderWidth: 1, borderColor: "rgba(255,255,255,0.75)" }, f.float]}>
        <View className="flex-row" style={{ backgroundColor: bt.card, borderRadius: 24, borderWidth: 1, borderColor: f.hairline, padding: 8, gap: 4 }}>
          {STATUS.map((s) => {
            const on = activeFilter === s.id;
            const inner = (
              <>
                <Text style={{ fontSize: 22, lineHeight: 28, fontWeight: "800", letterSpacing: -0.4, color: on ? "#FFFFFF" : s.color }}>{s.n}</Text>
                <Text style={{ fontSize: 11, fontWeight: "700", color: on ? "rgba(255,255,255,0.8)" : bt.low }} numberOfLines={1}>{s.label}</Text>
              </>
            );
            return (
              <TouchableOpacity key={s.id} onPress={() => changeStatus(s.id)} activeOpacity={0.85} style={[{ flex: 1, borderRadius: 18 }, on ? f.primaryGlow : null]} accessibilityState={{ selected: on }}>
                {on ? (
                  <LinearGradient colors={[bt.primary, bt.primaryDark]} start={{ x: 0, y: 0 }} end={{ x: 0, y: 1 }} style={{ borderRadius: 18, alignItems: "center", paddingTop: 10, paddingBottom: 9 }}>
                    {inner}
                  </LinearGradient>
                ) : (
                  <View style={{ alignItems: "center", paddingTop: 10, paddingBottom: 9 }}>{inner}</View>
                )}
              </TouchableOpacity>
            );
          })}
        </View>
      </View>
    );

    // ---------------- type chips
    const typeChips = (
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, marginHorizontal: -16 }} contentContainerStyle={{ gap: 8, paddingHorizontal: 16, paddingVertical: 6 }}>
        {MOBILE_CHIPS.map((c) => {
          const on = group === c.id;
          const n = chipCount(c.id);
          const label = (
            <>
              <Text style={{ fontSize: 13, fontWeight: "700", color: on ? "#FFFFFF" : bt.dark }}>{c.label}</Text>
              {n > 0 ? (
                <View style={{ minWidth: 20, height: 20, paddingHorizontal: 6, borderRadius: 999, alignItems: "center", justifyContent: "center", backgroundColor: on ? "rgba(255,255,255,0.18)" : bt.cardTint }}>
                  <Text style={{ fontSize: 11, fontWeight: "800", color: on ? "#FFFFFF" : bt.primaryDark }}>{n}</Text>
                </View>
              ) : null}
            </>
          );
          return (
            <TouchableOpacity key={c.id} onPress={() => changeGroup(c.id)} activeOpacity={0.85} style={[{ borderRadius: 999 }, on ? f.raised : f.card]}>
              {on ? (
                <LinearGradient colors={[bt.hero, bt.heroDeep]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ height: 38, paddingHorizontal: 14, borderRadius: 999, flexDirection: "row", alignItems: "center", gap: 7 }}>
                  {label}
                </LinearGradient>
              ) : (
                <View style={{ height: 38, paddingHorizontal: 14, borderRadius: 999, flexDirection: "row", alignItems: "center", gap: 7, backgroundColor: bt.card }}>{label}</View>
              )}
            </TouchableOpacity>
          );
        })}
      </ScrollView>
    );

    // ---------------- list
    const list =
      group === "checkout" ? (
        isAdminView ? (
          <>
            <CheckinApprovalsPanel adminId={approverName} onChanged={loadCheckoutPending} highlightId={highlightId} />
            <CheckoutApprovalsPanel adminId={approverName} onChanged={loadCheckoutPending} />
          </>
        ) : (
          <>
            <CheckinRequestsPanel empId={String(currentUserId || "")} />
            <CheckoutRequestsPanel empId={String(currentUserId || "")} onOpenAttendance={() => navigation?.navigate?.("Attendance")} />
          </>
        )
      ) : (
        <>
          {/* punched permission (Leave chip) / OD (OT & OD chip): Start / End system, above the requests */}
          {(group === "leave" || group === "otod") && !selectMode ? (
            isAdminView ? (
              <Permissionpunchapprovalspanel kind={group === "leave" ? "PERMISSION" : "OD"} adminId={approverName} onChanged={loadCounts} highlightId={highlightId} />
            ) : (
              <Permissionpunchmypanel empId={String(currentUserId || "")} kind={group === "leave" ? "PERMISSION" : "OD"} />
            )
          ) : null}

          {loading ? (
            <View style={{ paddingVertical: 64, alignItems: "center", justifyContent: "center" }}>
              <ActivityIndicator size="small" color={bt.primary} />
              <Text style={{ fontSize: 12.5, fontWeight: "700", color: bt.muted, marginTop: 10 }}>Loading requests...</Text>
            </View>
          ) : filteredRequests.length === 0 ? (
            <View style={[card, { paddingVertical: 28, paddingHorizontal: 20, alignItems: "center" }]}>
              <IconTile Icon={Inbox} size={56} />
              <Text style={{ fontSize: 16, fontWeight: "800", color: bt.dark, marginTop: 12 }}>
                {activeFilter === "PENDING" ? "All caught up" : "Nothing here"}
              </Text>
              <Text style={{ fontSize: 12.5, fontWeight: "600", color: bt.low, textAlign: "center", marginTop: 4 }}>
                {isAdminView
                  ? `No ${activeFilter.toLowerCase()} requests in ${dateLabel.toLowerCase()}.`
                  : `You have no ${activeFilter.toLowerCase()} requests.`}
              </Text>
            </View>
          ) : (
            filteredRequests.map(renderCard)
          )}
        </>
      );

    // ---------------- sheets
    const sheetShell = (visible: boolean, onClose: () => void, children: React.ReactNode, keyboard = false) => {
      const body = (
        <>
          <Pressable style={{ flex: 1, backgroundColor: "rgba(14,18,44,0.55)" }} onPress={onClose} />
          <View style={{ backgroundColor: bt.card, borderTopLeftRadius: 30, borderTopRightRadius: 30, paddingHorizontal: 20, paddingTop: 12, paddingBottom: 20 + insets.bottom, maxHeight: "88%" }}>
            <View style={{ width: 42, height: 5, borderRadius: 999, backgroundColor: bt.border, alignSelf: "center", marginBottom: 14 }} />
            {children}
          </View>
        </>
      );
      return (
        <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
          {keyboard ? <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>{body}</KeyboardAvoidingView> : <View style={{ flex: 1 }}>{body}</View>}
        </Modal>
      );
    };

    const decisionSheet = sheetShell(
      isModalOpen,
      () => setIsModalOpen(false),
      <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <Text style={{ fontSize: 18, fontWeight: "800", color: bt.dark }}>
          {actionType === "APPROVE" ? `Approve ${typeStyle(activeItem?.category).label.toLowerCase()}` : "Reject request"}
        </Text>
        <Text style={{ fontSize: 12.5, fontWeight: "600", color: bt.low, marginTop: 3, marginBottom: 16 }}>
          {activeItem?.userName} · {activeItem?.userId} · Ref {activeItem?.id}
        </Text>
        {decisionBody}
        <View className="flex-row" style={{ gap: 10, marginTop: 4 }}>
          <TouchableOpacity onPress={() => setIsModalOpen(false)} activeOpacity={0.85} style={{ flex: 1, height: 54, borderRadius: 999, backgroundColor: bt.canvas, alignItems: "center", justifyContent: "center" }}>
            <Text style={{ fontSize: 14.5, fontWeight: "800", color: bt.muted }}>Cancel</Text>
          </TouchableOpacity>
          {actionType === "APPROVE" ? (
            approveBtn(submitDecision, false, false, "Approve", { flex: 1.4 })
          ) : (
            <TouchableOpacity
              onPress={submitDecision}
              activeOpacity={0.88}
              className="flex-row items-center justify-center"
              style={{ flex: 1.4, height: 54, gap: 7, borderRadius: 999, backgroundColor: BAD.fg }}
            >
              <X size={16} color="#FFFFFF" />
              <Text style={{ fontSize: 15, fontWeight: "800", color: "#FFFFFF" }}>Reject</Text>
            </TouchableOpacity>
          )}
        </View>
      </ScrollView>,
      true
    );

    const filterSheet = sheetShell(
      filterOpen,
      () => setFilterOpen(false),
      <View>
        <Text style={{ fontSize: 18, fontWeight: "800", color: bt.dark }}>Filter</Text>
        <Text style={{ fontSize: 12.5, fontWeight: "600", color: bt.low, marginTop: 3, marginBottom: 14 }}>Applies to every tab</Text>
        <Text style={{ fontSize: 11, fontWeight: "700", letterSpacing: 0.9, textTransform: "uppercase", color: bt.low, marginBottom: 8, marginLeft: 2 }}>Date window</Text>
        <View className="flex-row" style={{ gap: 8, marginBottom: 14 }}>
          {[
            { id: "7D" as const, label: "Last 7 days" },
            { id: "30D" as const, label: "Last 30 days" },
            { id: "ALL" as const, label: "All time" },
          ].map((p) => {
            const on = datePreset === p.id;
            return (
              <TouchableOpacity
                key={p.id}
                onPress={() => applyDatePreset(p.id)}
                activeOpacity={0.85}
                style={{
                  flex: 1, height: 44, borderRadius: 999, alignItems: "center", justifyContent: "center",
                  backgroundColor: on ? bt.hero : bt.canvas, borderWidth: on ? 0 : 1, borderColor: f.hairline,
                }}
              >
                <Text style={{ fontSize: 13, fontWeight: "700", color: on ? "#FFFFFF" : bt.dark }}>{p.label}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
        <View className="flex-row items-center" style={{ gap: 8, marginBottom: 18 }}>
          <CompactDatePicker label="From" value={startDate} onChange={(val: string) => { setDatePreset("CUSTOM"); setStartDate(val); }} />
          <Text style={{ fontSize: 13, fontWeight: "800", color: bt.muted }}>→</Text>
          <CompactDatePicker label="To" value={endDate} onChange={(val: string) => { setDatePreset("CUSTOM"); setEndDate(val); }} />
        </View>
        <View className="flex-row" style={{ gap: 10 }}>
          <TouchableOpacity onPress={() => applyDatePreset("30D")} activeOpacity={0.85} style={{ flex: 1, height: 52, borderRadius: 999, backgroundColor: bt.canvas, alignItems: "center", justifyContent: "center" }}>
            <Text style={{ fontSize: 14, fontWeight: "800", color: bt.muted }}>Reset</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => setFilterOpen(false)} activeOpacity={0.88} style={[{ flex: 1.4, borderRadius: 999 }, f.primaryGlow]}>
            <LinearGradient colors={[bt.primary, bt.primaryDark]} start={{ x: 0, y: 0 }} end={{ x: 0, y: 1 }} style={{ height: 52, borderRadius: 999, alignItems: "center", justifyContent: "center" }}>
              <Text style={{ fontSize: 14.5, fontWeight: "800", color: "#FFFFFF" }}>
                {loading ? "Loading…" : `Show ${filteredRequests.length} result${filteredRequests.length === 1 ? "" : "s"}`}
              </Text>
            </LinearGradient>
          </TouchableOpacity>
        </View>
      </View>
    );

    // ---------------- page
    const BULK_BAR = 86;
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: bt.primaryDark }} edges={["top"]}>
        <ScrollView
          style={{ flex: 1 }}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ flexGrow: 1, backgroundColor: bt.canvas, paddingBottom: tabSpace.contentPadding + (selectMode ? BULK_BAR : 0) }}
          refreshControl={<RefreshControl refreshing={false} onRefresh={fetchInbox} tintColor="#FFFFFF" colors={[bt.primary]} />}
        >
          {/* ---------- header ---------- */}
          <LinearGradient
            colors={f.heroGradient}
            locations={[0, 0.55, 1]}
            start={{ x: 0.15, y: 0 }}
            end={{ x: 0.85, y: 1 }}
            style={{ paddingTop: 16, paddingBottom: selectMode ? 24 : 96, paddingHorizontal: 20, borderBottomLeftRadius: 32, borderBottomRightRadius: 32, overflow: "hidden" }}
          >
            <LinearGradient
              pointerEvents="none"
              colors={[alpha(bt.accent, 0.24), alpha(bt.accent, 0)]}
              start={{ x: 1, y: 0 }}
              end={{ x: 0.45, y: 0.65 }}
              style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}
            />
            {selectMode ? (
              <View className="flex-row items-center" style={{ gap: 10 }}>
                <TouchableOpacity onPress={exitSelectMode} accessibilityLabel="Close select" activeOpacity={0.85} style={glassBtn}>
                  <X size={20} color="#FFFFFF" />
                </TouchableOpacity>
                <Text style={{ flex: 1, fontSize: 21, lineHeight: 27, fontWeight: "800", letterSpacing: -0.4, color: "#FFFFFF" }} numberOfLines={1}>{nSel} selected</Text>
                <TouchableOpacity onPress={handleSelectAllToggle} activeOpacity={0.85} style={{ paddingHorizontal: 13, paddingVertical: 9, borderRadius: 999, backgroundColor: "rgba(255,255,255,0.14)" }}>
                  <Text style={{ fontSize: 13, fontWeight: "800", color: "#FFFFFF" }}>{allSelected ? "Deselect all" : "Select all"}</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <View className="flex-row items-center" style={{ gap: 10 }}>
                {navigation ? (
                  <TouchableOpacity onPress={goBack} accessibilityLabel="Back" activeOpacity={0.85} style={glassBtn}>
                    <ChevronLeft size={20} color="#FFFFFF" />
                  </TouchableOpacity>
                ) : null}
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={{ fontSize: 21, lineHeight: 27, fontWeight: "800", letterSpacing: -0.4, color: "#FFFFFF" }} numberOfLines={1}>
                    {isAdminView ? "Approvals" : "My Requests"}
                  </Text>
                  <Text style={{ fontSize: 12.5, fontWeight: "500", color: "rgba(255,255,255,0.72)", marginTop: 1 }} numberOfLines={1}>
                    {isAdminView
                      ? totalPending > 0
                        ? `${totalPending} request${totalPending === 1 ? "" : "s"} waiting for you`
                        : "Nothing waiting · all caught up"
                      : "Leave, OT, OD and claims"}
                  </Text>
                </View>
                {!isAdminView ? (
                  <TouchableOpacity onPress={() => navigation?.navigate?.("Apply")} activeOpacity={0.88} style={[{ borderRadius: 14 }, f.accentGlow]}>
                    <LinearGradient colors={f.accentGradient} start={{ x: 0, y: 0 }} end={{ x: 0, y: 1 }} style={{ height: 42, paddingLeft: 12, paddingRight: 14, borderRadius: 14, flexDirection: "row", alignItems: "center", gap: 6 }}>
                      <Send size={15} color={bt.onAccent} />
                      <Text style={{ fontSize: 13, fontWeight: "800", color: bt.onAccent }}>New</Text>
                    </LinearGradient>
                  </TouchableOpacity>
                ) : null}
                <TouchableOpacity onPress={fetchInbox} accessibilityLabel="Refresh" activeOpacity={0.85} style={glassBtn}>
                  <RotateCw size={18} color="#FFFFFF" />
                </TouchableOpacity>
              </View>
            )}
          </LinearGradient>

          <View style={{ paddingHorizontal: 16, marginTop: selectMode ? 16 : -72 }}>
            {!selectMode ? (
              <>
                {statusTiles}
                <View style={{ marginTop: 10, marginBottom: 6 }}>{typeChips}</View>

                {group !== "checkout" && isAdminView ? (
                  <>
                    {/* ---------- search / filter / select (admin) ---------- */}
                    <View className="flex-row items-center" style={{ gap: 8 }}>
                      <View className="flex-row items-center" style={[{ flex: 1, height: 46, borderRadius: 16, backgroundColor: bt.card, paddingHorizontal: 14, gap: 9 }, f.card]}>
                        <Search size={16} color={bt.low} />
                        <TextInput
                          value={searchQuery}
                          onChangeText={setSearchQuery}
                          placeholder="Search name, ID or ref"
                          placeholderTextColor={bt.low}
                          style={{ flex: 1, fontSize: 13.5, fontWeight: "600", color: bt.dark, fontFamily: fontFamilyFor(bt.font, "600"), paddingVertical: 0 }}
                        />
                        {searchQuery.length > 0 ? (
                          <TouchableOpacity onPress={() => setSearchQuery("")} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                            <X size={15} color={bt.muted} />
                          </TouchableOpacity>
                        ) : null}
                      </View>
                      <TouchableOpacity onPress={() => setFilterOpen(true)} accessibilityLabel="Filter" activeOpacity={0.85} style={[softBtn, { width: 46 }]}>
                        <SlidersHorizontal size={17} color={bt.dark} />
                        {filterActive ? <View style={{ position: "absolute", top: 10, right: 10, width: 7, height: 7, borderRadius: 4, backgroundColor: bt.accentDeep }} /> : null}
                      </TouchableOpacity>
                      {canSelect ? (
                        <TouchableOpacity onPress={() => { setSelectedRequestIds([]); setSelectMode(true); }} activeOpacity={0.85} style={[softBtn, { paddingHorizontal: 14 }]}>
                          <Text style={{ fontSize: 13, fontWeight: "700", color: bt.primary }}>Select</Text>
                        </TouchableOpacity>
                      ) : null}
                    </View>
                    <TouchableOpacity onPress={() => setFilterOpen(true)} activeOpacity={0.8} className="flex-row justify-between" style={{ marginTop: 12, marginBottom: 10, marginHorizontal: 4 }}>
                      <Text style={{ fontSize: 12, fontWeight: "600", color: bt.low }}>{dateLabel}</Text>
                      <Text style={{ fontSize: 12, fontWeight: "600", color: bt.low }}>{filteredRequests.length} result{filteredRequests.length === 1 ? "" : "s"}</Text>
                    </TouchableOpacity>
                  </>
                ) : (
                  <View style={{ height: 8 }} />
                )}
              </>
            ) : null}

            {list}
          </View>
        </ScrollView>

        {/* ---------- bulk action bar (select mode), floating just above the tab bar ---------- */}
        {selectMode ? (
          <View
            className="flex-row items-center"
            style={[
              { position: "absolute", left: 16, right: 16, bottom: tabSpace.bottomOffset + TAB_BAR_HEIGHT + 14, gap: 10, paddingVertical: 12, paddingLeft: 16, paddingRight: 12, borderRadius: 24, backgroundColor: bt.card, borderWidth: 1, borderColor: f.hairline },
              f.float,
            ]}
          >
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={{ fontSize: 14, fontWeight: "800", color: bt.dark }}>{nSel} selected</Text>
              <Text style={{ fontSize: 11.5, fontWeight: "600", color: bt.low }} numberOfLines={2}>
                {selectedMoney ? "Claims & advances are skipped: approve them one by one" : "Tap a card to select it"}
              </Text>
            </View>
            {rejectBtn(() => handleBulkReject(selectedRequestIds), nSel === 0, "Reject", { paddingHorizontal: 14, opacity: nSel === 0 ? 0.4 : 1 })}
            {approveBtn(async () => { await handleBulkApprove(selectedRequestIds); exitSelectMode(); }, nSel === 0, false, `Approve ${nSel}`, { opacity: nSel === 0 ? 0.4 : 1 })}
          </View>
        ) : null}

        {decisionSheet}
        {filterSheet}
      </SafeAreaView>
    );
  }

  // =====================================================================================================
  // LAPTOP/PC WEBSITE: group tiles, queue table on the left, the chosen request with the decision on the right.
  // =====================================================================================================
  const isAdminView = userRole === "ADMIN";
  const isPendingReq = (r: InboxRequest) => r.status?.toUpperCase() === "PENDING";
  const pendingVisible = filteredRequests.filter(isPendingReq);
  const nSel = selectedRequestIds.length;
  const allSel = nSel > 0 && nSel === pendingVisible.length;
  const goBackWeb = () => (navigation?.canGoBack?.() ? navigation.goBack?.() : navigation?.navigate?.("Home"));
  const tally = isAdminView ? counts : myPending;
  const totalWaiting = tally.leave + tally.otod + tally.money + (isAdminView ? counts.checkout : 0);

  const changeGroupWeb = (g: Group) => {
    setGroup(g);
    setHighlightId(null);
    setSelectedRequestIds([]);
    setSubView("requests");
    if (isAdminView) loadCounts();
  };

  // ---- theme finish for the website: the same colours, gradient header, floating card and pills as the phone page
  const f = finish(bt);
  const GOOD = { bg: "#E4F6EC", fg: "#1B7A4A" };
  const WAIT = { bg: "#FEF2D9", fg: "#9A6200" };
  const BAD = { bg: "#FDE9E8", fg: "#C2352C" };
  const webOutline = Platform.OS === "web" ? ({ outlineStyle: "none" } as any) : null;

  const GROUP_UI: { id: Group; label: string; hint: string; icon: (c: string) => React.ReactNode }[] = [
    { id: "leave", label: "Leave & permission", hint: "Leave · permission · half day", icon: (c) => <Calendar size={19} color={c} /> },
    { id: "otod", label: "Overtime & OD", hint: "Overtime · on duty", icon: (c) => <Briefcase size={19} color={c} /> },
    { id: "money", label: "Advance & claims", hint: "Claims · salary advance", icon: (c) => <Wallet size={19} color={c} /> },
    { id: "checkout", label: "Check-in / out", hint: "Late check-in · missed check-out", icon: (c) => <Clock size={19} color={c} /> },
  ];

  const statusOpts = [
    { key: "PENDING", label: "Pending", count: pendingCount },
    { key: "APPROVED", label: "Approved", count: approvedCount },
    { key: "REJECTED", label: "Rejected", count: rejectCount },
    { key: "HISTORY", label: "All decided", count: historyCount },
  ];
  const dateOpts = [
    { key: "7D", label: "7 days" }, { key: "30D", label: "30 days" }, { key: "ALL", label: "All time" }, { key: "CUSTOM", label: "Custom" },
  ];

  const statusMetaOf = (st: string) =>
    st === "APPROVED" ? { label: "Approved", fg: GOOD.fg, bg: GOOD.bg }
    : st === "REJECTED" ? { label: "Rejected", fg: BAD.fg, bg: BAD.bg }
    : st === "CANCELLED" ? { label: "Cancelled", fg: C.slate, bg: C.slateSoft }
    : { label: "Pending", fg: WAIT.fg, bg: WAIT.bg };

  /** "2 days" / "1.5 h" / "₹5,000" for the row and the pane. */
  const qtyText = (r: InboxRequest) => {
    if (isMoney(r)) {
      const st = String(r.status || "").toUpperCase();
      const v = st === "APPROVED" && r.approvedAmount != null ? Number(r.approvedAmount) : requestedOf(r);
      return v != null ? formatINR(v) : r.amount ? formatINR(r.amount) : "—";
    }
    if (r.requestedDays) return `${r.requestedDays} day${Number(r.requestedDays) === 1 ? "" : "s"}`;
    if (r.requestedHours) return `${r.requestedHours} h`;
    return r.amount ? formatINR(r.amount) : "—";
  };

  const Avatar = ({ item, size = 40 }: { item: InboxRequest; size?: number }) => {
    const ts = typeStyle(item.category);
    return (
      <View style={{ width: size, height: size, borderRadius: Math.round(size * 0.33), backgroundColor: ts.bg, alignItems: "center", justifyContent: "center" }}>
        {isAdminView
          ? <Text style={{ fontSize: size > 44 ? 15 : 13, fontWeight: "800", color: ts.fg }}>{initialsOf(item.userName)}</Text>
          : getCategoryIcon(item.category)}
      </View>
    );
  };

  const TypeBadge = ({ item }: { item: InboxRequest }) => {
    const ts = typeStyle(item.category);
    return (
      <View style={{ alignSelf: "flex-start", paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, backgroundColor: ts.bg }}>
        <Text style={{ fontSize: 10, fontWeight: "800", letterSpacing: 0.5, color: ts.fg }}>{ts.label}</Text>
      </View>
    );
  };

  const wPill = (label: string, fg: string, bg: string) => (
    <View style={{ alignSelf: "center", paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, backgroundColor: bg }}>
      <Text style={{ fontSize: 11, fontWeight: "800", color: fg }}>{label}</Text>
    </View>
  );

  const Check3 = ({ on, onPress }: { on: boolean; onPress: () => void }) => (
    <Pressable onPress={onPress} accessibilityRole="checkbox" accessibilityState={{ checked: on }} hitSlop={8}
      style={{ width: 19, height: 19, borderRadius: 6, borderWidth: on ? 0 : 1.6, borderColor: "#C3C8E0", backgroundColor: on ? bt.primary : bt.card, alignItems: "center", justifyContent: "center" }}>
      {on ? <Check size={12} color="#fff" strokeWidth={3} /> : null}
    </Pressable>
  );

  /** Pill button: approve = theme gradient, reject = soft red, danger = red outline, tint = theme tint. */
  const wBtn = ({ label, onPress, kind = "approve", busy, disabled, icon, h = 46, a11y }: {
    label: string; onPress: () => void; kind?: "approve" | "reject" | "danger" | "tint"; busy?: boolean; disabled?: boolean; icon?: React.ReactNode; h?: number; a11y?: string;
  }) => {
    const off = !!disabled || !!busy;
    const fg = kind === "approve" ? "#FFFFFF" : kind === "tint" ? bt.primary : BAD.fg;
    const small = h < 40;
    const inner = { height: h, paddingHorizontal: small ? 13 : 18, borderRadius: 999, flexDirection: "row" as const, alignItems: "center" as const, justifyContent: "center" as const, gap: 6 };
    const body = (
      <>
        {busy ? <ActivityIndicator size="small" color={fg} /> : icon}
        <Text style={{ fontSize: small ? 12.5 : 14, fontWeight: "800", color: fg }} numberOfLines={1}>{label}</Text>
      </>
    );
    return (
      <Pressable onPress={onPress} disabled={off} accessibilityRole="button" accessibilityLabel={a11y ?? label}
        style={(s: any) => [{ borderRadius: 999, opacity: off ? 0.55 : s.pressed ? 0.88 : 1 }, kind === "approve" && !off ? f.primaryGlow : null]}>
        {kind === "approve" ? (
          <LinearGradient colors={[bt.primary, bt.primaryDark]} start={{ x: 0, y: 0 }} end={{ x: 0, y: 1 }} style={inner}>{body}</LinearGradient>
        ) : (
          <View style={[inner, kind === "reject" ? { backgroundColor: BAD.bg } : kind === "tint" ? { backgroundColor: bt.cardTint } : { borderWidth: 1.5, borderColor: alpha(BAD.fg, 0.3) }]}>{body}</View>
        )}
      </Pressable>
    );
  };

  /** Rounded tab bar; the chosen tab is the theme gradient (small = solid header colour). */
  const wSeg = (options: { key: string; label: string; count?: number }[], value: string, onChange: (k: string) => void, small?: boolean) => (
    <View style={{ flexDirection: "row", gap: 4, padding: 4, borderRadius: small ? 13 : 16, backgroundColor: bt.canvas, borderWidth: 1, borderColor: f.hairline }}>
      {options.map((o) => {
        const on = o.key === value;
        const r = small ? 10 : 12;
        const inner = { height: small ? 28 : 34, paddingHorizontal: 11, borderRadius: r, flexDirection: "row" as const, alignItems: "center" as const, gap: 7 };
        const body = (
          <>
            <Text style={{ fontSize: small ? 12 : 13, fontWeight: "700", color: on ? "#FFFFFF" : bt.muted }} numberOfLines={1}>{o.label}</Text>
            {o.count != null && (
              <View style={{ paddingHorizontal: 7, paddingVertical: 1, borderRadius: 999, backgroundColor: on ? "rgba(255,255,255,0.18)" : bt.card, borderWidth: 1, borderColor: on ? "transparent" : f.hairline }}>
                <Text style={{ fontSize: 11, fontWeight: "800", color: on ? "#FFFFFF" : bt.primaryDark }}>{o.count}</Text>
              </View>
            )}
          </>
        );
        return (
          <Pressable key={o.key} onPress={() => onChange(o.key)} accessibilityRole="button" accessibilityState={{ selected: on }}
            style={(s: any) => [{ borderRadius: r }, on && !small ? f.primaryGlow : null, !on && s.hovered ? { backgroundColor: bt.card } : null]}>
            {on ? (
              small
                ? <View style={[inner, { backgroundColor: bt.hero }]}>{body}</View>
                : <LinearGradient colors={[bt.primary, bt.primaryDark]} start={{ x: 0, y: 0 }} end={{ x: 0, y: 1 }} style={inner}>{body}</LinearGradient>
            ) : (
              <View style={inner}>{body}</View>
            )}
          </Pressable>
        );
      })}
    </View>
  );

  /** Pill chip (sub view), the chosen one in the header colour. */
  const wChip = (key: string, label: string, on: boolean, onPress: () => void, count?: number) => (
    <Pressable key={key} onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: on }}
      style={[{ borderRadius: 999 }, on ? [f.heroGlow, { borderWidth: 1, borderColor: "transparent" }] : f.card]}>
      <LinearGradient colors={on ? [bt.hero, bt.heroDeep] : [bt.card, bt.card]} start={{ x: 0, y: 0 }} end={{ x: 0, y: 1 }}
        style={{ height: 38, paddingHorizontal: 15, borderRadius: 999, flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Text style={{ fontSize: 13, fontWeight: "700", color: on ? "#FFFFFF" : bt.dark }} numberOfLines={1}>{label}</Text>
        {count != null && (
          <View style={{ minWidth: 20, height: 20, paddingHorizontal: 6, borderRadius: 999, alignItems: "center", justifyContent: "center", backgroundColor: on ? "rgba(255,255,255,0.18)" : bt.cardTint }}>
            <Text style={{ fontSize: 11, fontWeight: "800", color: on ? "#FFFFFF" : bt.primaryDark }}>{count}</Text>
          </View>
        )}
      </LinearGradient>
    </Pressable>
  );

  const card = { backgroundColor: bt.card, borderRadius: RADIUS.card, ...f.card };
  const bezel = { padding: 6, borderRadius: 30, backgroundColor: "rgba(255,255,255,0.55)", borderWidth: 1, borderColor: "rgba(255,255,255,0.75)", ...f.float };
  // table columns: names and request stretch; numbers, date and the action keep a fixed width so heads and values line up
  const COL = {
    emp: { flex: 2.4, minWidth: 0 },
    req: { flex: 3, minWidth: 0 },
    qty: { width: 66 },
    date: { width: 76 },
    act: { width: 128 },
  } as const;
  const ROW_PAD = { gap: 14, paddingLeft: 17, paddingRight: 18 } as const;

  const bulkApprove = (ids: string[]) => {
    const n = ids.length;
    if (n === 0) return;
    const ok = Platform.OS === "web" ? window.confirm(`Approve ${n} request(s)?\n\nClaims and advances are skipped: they need an amount one by one.`) : true;
    if (!ok) return;
    handleBulkApprove(ids).then(() => showToast(`${n} request(s) sent for approval`));
  };

  // ---- one row of the queue
  const row = (item: InboxRequest) => {
    const st = String(item.status || "").toUpperCase();
    const pending = st === "PENDING";
    const on = item.id === paneId;
    const hl = item.id === highlightId;
    const sel = selectedRequestIds.includes(item.id);
    const busy = processingId === item.id;
    const meta = statusMetaOf(st);
    return (
      <Pressable key={item.id} onPress={() => selectPane(item)} accessibilityRole="button"
        style={(s: any) => ({
          flexDirection: "row", alignItems: "center", ...ROW_PAD, paddingVertical: 16,
          borderBottomWidth: 1, borderBottomColor: f.hairline,
          backgroundColor: hl ? "#FFF7E6" : on ? bt.cardTint : s.hovered ? bt.canvas : bt.card,
          borderLeftWidth: 3, borderLeftColor: hl ? "#F0B429" : on ? bt.primary : "transparent",
        })}>
        {isAdminView && (
          <View style={{ width: 19 }}>{pending ? <Check3 on={sel} onPress={() => toggleSelectRequest(item.id)} /> : null}</View>
        )}
        <View style={[COL.emp, { flexDirection: "row", alignItems: "center", gap: 12 }]}>
          <Avatar item={item} />
          <View style={{ flexShrink: 1, gap: 2 }}>
            <Text style={{ fontSize: 14, fontWeight: "700", color: bt.dark, letterSpacing: -0.1 }} numberOfLines={1}>{isAdminView ? item.userName : item.type}</Text>
            <Text style={{ fontSize: 12, fontWeight: "600", color: bt.muted }} numberOfLines={1}>{isAdminView ? item.userId : `Ref ${item.id}`}</Text>
          </View>
        </View>
        <View style={[COL.req, { gap: 5 }]}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <TypeBadge item={item} />
            {isAdminView && <Text style={{ fontSize: 13.5, fontWeight: "700", color: bt.dark, flexShrink: 1 }} numberOfLines={1}>{item.type}</Text>}
          </View>
          <Text style={{ fontSize: 12.5, fontWeight: "500", color: bt.muted }} numberOfLines={1}>{item.details || item.note || "—"}</Text>
        </View>
        <Text style={[COL.qty, { fontSize: 14, fontWeight: "800", color: isMoney(item) ? bt.primary : bt.dark, textAlign: "center" }]} numberOfLines={1}>{qtyText(item)}</Text>
        <Text style={[COL.date, { fontSize: 13, fontWeight: "600", color: bt.dark, textAlign: "center" }]} numberOfLines={1}>{shortDate(item.date)}</Text>
        <View style={[COL.act, { flexDirection: "row", justifyContent: "flex-end", alignItems: "center", gap: 10 }]}>
          {isAdminView && pending ? (
            isMoney(item)
              ? wBtn({ label: "Set amount", kind: "tint", h: 32, onPress: () => selectPane(item) })
              : wBtn({ label: "Approve", h: 32, busy, a11y: `Approve ${item.userName}`, icon: <Check size={13} color="#fff" strokeWidth={3} />, onPress: () => sendDecision(item, true) })
          ) : (
            wPill(meta.label, meta.fg, meta.bg)
          )}
          <ChevronRight size={16} color={on ? bt.primary : bt.low} />
        </View>
      </Pressable>
    );
  };

  // ---- the chosen request + decision
  const Fact = ({ label, value, color }: { label: string; value: string; color?: string }) => (
    <View style={{ flexGrow: 1, flexBasis: "45%", backgroundColor: bt.canvas, borderWidth: 1, borderColor: f.hairline, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 10 }}>
      <Text style={{ fontSize: 10, fontWeight: "800", color: bt.muted, textTransform: "uppercase", letterSpacing: 0.7 }}>{label}</Text>
      <Text style={{ fontSize: 16, fontWeight: "800", color: color ?? bt.dark, marginTop: 2 }}>{value}</Text>
    </View>
  );
  const wLabel = (t: string) => <Text style={{ fontSize: 11.5, fontWeight: "700", color: bt.muted, marginBottom: 6, marginLeft: 2 }}>{t}</Text>;
  const fieldBox = { height: 46, borderWidth: 1, borderColor: bt.border, borderRadius: 15, backgroundColor: bt.canvas, paddingHorizontal: 14, fontSize: 14.5, fontWeight: "800" as const, color: bt.dark, ...(webOutline || {}) };

  const pane = (() => {
    const it = paneItem;
    if (!it) {
      return (
        <View style={[card, { padding: 28, alignItems: "center" }]}>
          <View style={{ marginBottom: 12 }}><IconTile Icon={FileSpreadsheet} size={52} /></View>
          <Text style={{ fontSize: 14.5, fontWeight: "800", color: bt.dark }}>No request selected</Text>
          <Text style={{ fontSize: 12.5, fontWeight: "500", color: bt.muted, textAlign: "center", marginTop: 4 }}>Pick a request from the list to see its details here.</Text>
        </View>
      );
    }
    const st = String(it.status || "").toUpperCase();
    const pending = st === "PENDING";
    const meta = statusMetaOf(st);
    const cat = String(it.category || "").toLowerCase();
    const busy = processingId === it.id;
    const req = requestedOf(it);
    const amtNow = parseFloat(customAmount.replace(/[^0-9.]/g, ""));
    const approveLabel = isMoney(it)
      ? (amtNow > 0 ? `Approve ${formatINR(amtNow)}` : "Approve")
      : (cat === "leave" || cat === "od") && customDays ? `Approve ${customDays} day${Number(customDays) === 1 ? "" : "s"}`
      : (cat === "overtime" || cat === "permission") && customHours ? `Approve ${customHours} h`
      : "Approve";
    const decide = async (approve: boolean) => {
      if (!approve && adminRemarks.trim().length < 3) {
        const m = "Write the reason for the rejection. The employee sees it.";
        Platform.OS === "web" ? window.alert(m) : Alert.alert("Reason needed", m);
        return;
      }
      await sendDecision(it, approve, { hours: customHours, days: customDays, amount: customAmount, remarks: adminRemarks });
    };
    const diffHint = req != null && amtNow > 0 && amtNow !== req ? `  ${amtNow < req ? "Less" : "More"} than asked by ${formatINR(Math.abs(req - amtNow))} – add a remark.` : "";
    return (
      <View style={{ backgroundColor: bt.card, borderRadius: RADIUS.card, borderWidth: 1, borderColor: f.hairline, overflow: "hidden" }}>
        {it.id === highlightId && (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 7, backgroundColor: "#FFF7E6", paddingHorizontal: 16, paddingVertical: 9 }}>
            <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: "#F0B429" }} />
            <Text style={{ fontSize: 10.5, fontWeight: "800", color: "#B45309", textTransform: "uppercase", letterSpacing: 0.7 }}>Opened from your notification</Text>
          </View>
        )}
        <View style={{ flexDirection: "row", alignItems: "center", gap: 14, paddingHorizontal: 18, paddingVertical: 18, borderBottomWidth: 1, borderBottomColor: f.hairline }}>
          <Avatar item={it} size={48} />
          <View style={{ flex: 1, gap: 3 }}>
            <Text style={{ fontSize: 17, fontWeight: "800", color: bt.dark, letterSpacing: -0.2 }} numberOfLines={1}>{isAdminView ? it.userName : it.type}</Text>
            <Text style={{ fontSize: 12.5, fontWeight: "600", color: bt.muted }} numberOfLines={1}>
              {isAdminView ? `${it.userId} · ` : ""}Ref {it.id}
            </Text>
          </View>
          {wPill(meta.label, meta.fg, meta.bg)}
        </View>

        <ScrollView style={{ maxHeight: 640 }} contentContainerStyle={{ paddingHorizontal: 18, paddingVertical: 18, gap: 16 }} keyboardShouldPersistTaps="handled">
          <View style={{ gap: 8 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <TypeBadge item={it} />
              <Text style={{ fontSize: 12.5, fontWeight: "600", color: bt.muted }}>Submitted {it.date}</Text>
            </View>
            {isAdminView && <Text style={{ fontSize: 15, lineHeight: 22, fontWeight: "700", color: bt.dark }} numberOfLines={3}>{it.type}</Text>}
            {!!it.details && <Text style={{ fontSize: 13.5, fontWeight: "500", color: bt.muted, lineHeight: 20 }}>{it.details}</Text>}
            {!!it.note && (
              <View style={{ backgroundColor: bt.canvas, borderRadius: 14, borderLeftWidth: 3, borderLeftColor: bt.primaryLight, paddingHorizontal: 12, paddingVertical: 10, marginTop: 4 }}>
                <Text style={{ fontSize: 12.5, fontWeight: "500", color: bt.dark, fontStyle: "italic" }}>"{it.note}"</Text>
              </View>
            )}
          </View>

          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {isMoney(it) && <Fact label="Requested" value={req != null ? formatINR(req) : formatINR(it.amount)} />}
            {isMoney(it) && st === "APPROVED" && it.approvedAmount != null && <Fact label="Approved" value={formatINR(it.approvedAmount)} color={GOOD.fg} />}
            {!!it.requestedDays && <Fact label="Days asked" value={String(it.requestedDays)} />}
            {!!it.requestedHours && <Fact label="Hours asked" value={`${it.requestedHours} h`} />}
            {st === "APPROVED" && it.approvedDays != null && !isMoney(it) && <Fact label="Days approved" value={String(it.approvedDays)} color={GOOD.fg} />}
            {st === "APPROVED" && it.approvedHours != null && !isMoney(it) && <Fact label="Hours approved" value={`${it.approvedHours} h`} color={GOOD.fg} />}
            {it.balance !== undefined && <Fact label="Leave balance" value={`${it.balance} day(s)`} color={GOOD.fg} />}
          </View>

          {it.category === "Expense" && (
            billsOf(it).length > 0 ? (
              <View style={{ borderWidth: 1, borderColor: f.hairline, borderRadius: 16, padding: 10, flexDirection: "row" }}>
                <ClaimBillRows item={it} label="Bill" small />
              </View>
            ) : (
              <View style={{ backgroundColor: WAIT.bg, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 10 }}>
                <Text style={{ fontSize: 12, fontWeight: "600", color: WAIT.fg, lineHeight: 17 }}>
                  No bill stored for this claim (older app version).{isAdminView ? " Ask the employee for the bill before approving." : ""}
                </Text>
              </View>
            )
          )}

          {isAdminView && pending ? (
            <View style={{ gap: 10, borderTopWidth: 1, borderTopColor: f.hairline, paddingTop: 14 }}>
              <Text style={{ fontSize: 13.5, fontWeight: "800", color: bt.dark }}>Your decision</Text>
              {isMoney(it) && (
                <View>
                  {wLabel("Approved amount (final settlement) *")}
                  <TextInput value={customAmount} onChangeText={setCustomAmount} keyboardType="numeric" placeholder="e.g. 5000" placeholderTextColor={bt.low} style={fieldBox} />
                  <Text style={{ fontSize: 11.5, fontWeight: "600", color: bt.muted, marginTop: 6, marginLeft: 2, lineHeight: 16 }}>
                    {it.category === "Advance" ? "Only this amount is approved and deducted from the salary." : "Only this amount is approved and paid with the salary."}
                    {diffHint ? <Text style={{ fontSize: 11.5, fontWeight: "700", color: WAIT.fg }}>{diffHint}</Text> : null}
                  </Text>
                </View>
              )}
              {(cat === "overtime" || cat === "permission") && (
                <View>
                  {wLabel(`Hours to approve (asked ${it.requestedHours || "—"})`)}
                  <TextInput value={customHours} onChangeText={setCustomHours} keyboardType="numeric" placeholder="e.g. 1.5" placeholderTextColor={bt.low} style={fieldBox} />
                </View>
              )}
              {(cat === "leave" || cat === "od") && (
                <View>
                  {wLabel(`Days to approve (asked ${it.requestedDays || "—"})`)}
                  <TextInput value={customDays} onChangeText={setCustomDays} keyboardType="numeric" placeholder="e.g. 1" placeholderTextColor={bt.low} style={fieldBox} />
                </View>
              )}
              <View>
                {wLabel("Remarks (needed to reject)")}
                <TextInput value={adminRemarks} onChangeText={setAdminRemarks} multiline placeholder="e.g. Approved for the client visit / Leave quota used up" placeholderTextColor={bt.low}
                  style={[fieldBox, { height: 72, paddingTop: 12, fontWeight: "500", fontSize: 13, textAlignVertical: "top" }]} />
              </View>
              <View style={{ flexDirection: "row", gap: 10, marginTop: 4 }}>
                <View style={{ flex: 1 }}>{wBtn({ label: "Reject", kind: "reject", h: 50, disabled: busy, icon: <XCircle size={16} color={BAD.fg} />, onPress: () => decide(false) })}</View>
                <View style={{ flex: 1.4 }}>{wBtn({ label: approveLabel, h: 50, busy, icon: <CheckCircle2 size={16} color="#fff" />, onPress: () => decide(true) })}</View>
              </View>
            </View>
          ) : (
            <View style={{ gap: 10, borderTopWidth: 1, borderTopColor: f.hairline, paddingTop: 14 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: meta.bg, borderRadius: 16, paddingHorizontal: 13, paddingVertical: 11 }}>
                {st === "APPROVED" ? <CheckCircle2 size={16} color={meta.fg} /> : st === "REJECTED" ? <XCircle size={16} color={meta.fg} /> : <Clock size={16} color={meta.fg} />}
                <Text style={{ flex: 1, fontSize: 12.5, fontWeight: "800", color: meta.fg }}>
                  {st === "CANCELLED"
                    ? cancelledBy(it)
                    : it.actionedBy && it.actionedAt
                      ? `${meta.label} by ${it.actionedBy} · ${it.actionedAt}`
                      : "Waiting for review"}
                </Text>
              </View>
              {!!it.rejectionReason && (
                <View style={{ flexDirection: "row", gap: 8, alignItems: "flex-start", paddingHorizontal: 4 }}>
                  <AlertCircle size={14} color={bt.muted} />
                  <Text style={{ flex: 1, fontSize: 12.5, fontWeight: "500", color: bt.muted }}>{it.rejectionReason}</Text>
                </View>
              )}
              {!isAdminView && it.canCancel &&
                wBtn({ label: String(it.category || "").toLowerCase() === "leave" ? "Cancel leave" : "Cancel permission", kind: "danger", busy, onPress: () => cancelPermission(it) })}
              {canRevoke(it) && wBtn({ label: "Revoke approval", kind: "danger", busy, onPress: () => revokeLeave(it) })}
            </View>
          )}
        </ScrollView>
      </View>
    );
  })();

  // ---- Leave / OT & OD / claims: queue + pane
  const punchN = group === "leave" ? punchCounts.perm : punchCounts.od;
  const queue = (
    <View style={{ flexDirection: "row", gap: 18, alignItems: "flex-start" }}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={[card, { overflow: "hidden" }]}>
          {/* toolbar */}
          <View style={{ paddingHorizontal: 20, paddingTop: 16, paddingBottom: 14, gap: 12, borderBottomWidth: 1, borderBottomColor: f.hairline }}>
            <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
              {wSeg(statusOpts, activeFilter, (k) => { setActiveFilter(k as any); setSelectedRequestIds([]); })}
              <View style={{ flex: 1 }} />
              {isAdminView && (
                <Text style={{ fontSize: 12, fontWeight: "600", color: bt.muted }}>{filteredRequests.length} result{filteredRequests.length === 1 ? "" : "s"}</Text>
              )}
            </View>
            {isAdminView && (
              <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
                <Text style={{ fontSize: 10.5, fontWeight: "800", color: bt.muted, textTransform: "uppercase", letterSpacing: 0.7 }}>Submitted</Text>
                {wSeg(dateOpts, datePreset, (k) => (k === "CUSTOM" ? setDatePreset("CUSTOM") : applyDatePreset(k as "7D" | "30D" | "ALL")), true)}
                {datePreset === "CUSTOM" && (
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                    <CompactDatePicker label="From" value={startDate} onChange={(v: string) => setStartDate(v)} />
                    <Text style={{ color: bt.muted, fontWeight: "800" }}>→</Text>
                    <CompactDatePicker label="To" value={endDate} onChange={(v: string) => setEndDate(v)} />
                  </View>
                )}
                <View style={{ flex: 1, minWidth: 220, maxWidth: 340, marginLeft: "auto", height: 42, borderWidth: 1, borderColor: bt.border, borderRadius: 15, flexDirection: "row", alignItems: "center", paddingHorizontal: 13, gap: 9, backgroundColor: bt.canvas }}>
                  <Search size={16} color={bt.low} />
                  <TextInput value={searchQuery} onChangeText={setSearchQuery} placeholder="Search name, employee ID or ref" placeholderTextColor={bt.low}
                    style={{ flex: 1, height: 40, fontSize: 13, fontWeight: "600", color: bt.dark, ...(webOutline || {}) }} />
                  {searchQuery.length > 0 && <Pressable onPress={() => setSearchQuery("")} accessibilityLabel="Clear search"><X size={14} color={bt.muted} /></Pressable>}
                </View>
              </View>
            )}
          </View>

          {/* bulk bar */}
          {isAdminView && activeFilter === "PENDING" && pendingVisible.length > 0 && (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 20, paddingVertical: 11, backgroundColor: nSel > 0 ? bt.cardTint : bt.canvas, borderBottomWidth: 1, borderBottomColor: f.hairline }}>
              <Check3 on={allSel} onPress={handleSelectAllToggle} />
              <Text style={{ fontSize: 13, fontWeight: "800", color: nSel > 0 ? bt.primaryDark : bt.dark }}>
                {nSel > 0 ? `${nSel} selected` : `Select all ${pendingVisible.length} pending`}
              </Text>
              <View style={{ flex: 1 }} />
              {nSel > 0 ? (
                <>
                  <Pressable onPress={() => setSelectedRequestIds([])}><Text style={{ fontSize: 12.5, fontWeight: "800", color: bt.muted }}>Clear</Text></Pressable>
                  {wBtn({ label: `Reject ${nSel}`, kind: "reject", h: 34, icon: <XCircle size={14} color={BAD.fg} />, onPress: () => handleBulkReject(selectedRequestIds) })}
                  {wBtn({ label: `Approve ${nSel}`, h: 34, icon: <CheckCircle2 size={14} color="#fff" />, onPress: () => bulkApprove(selectedRequestIds) })}
                </>
              ) : (
                <Pressable onPress={() => bulkApprove(pendingVisible.map((r) => r.id))}>
                  <Text style={{ fontSize: 12.5, fontWeight: "800", color: bt.primary }}>Approve all {pendingVisible.length}</Text>
                </Pressable>
              )}
            </View>
          )}

          {/* table head */}
          {filteredRequests.length > 0 && (
            <View style={{ flexDirection: "row", alignItems: "center", ...ROW_PAD, paddingVertical: 12, backgroundColor: bt.canvas, borderBottomWidth: 1, borderBottomColor: f.hairline, borderLeftWidth: 3, borderLeftColor: "transparent" }}>
              {isAdminView && <View style={{ width: 19 }} />}
              {([
                [isAdminView ? "Employee" : "Request", COL.emp, "left"],
                ["Request", COL.req, "left"],
                [isAdminView ? "Asked" : "Amount", COL.qty, "center"],
                ["Submitted", COL.date, "center"],
                ["Action", COL.act, "right"],
              ] as const).map(([t, w, a], i) => (
                <Text key={i} style={[w, { fontSize: 11, fontWeight: "800", color: bt.muted, textTransform: "uppercase", letterSpacing: 0.8, textAlign: a }]} numberOfLines={1}>
                  {t}
                </Text>
              ))}
            </View>
          )}

          {loading ? (
            <View style={{ paddingVertical: 48, alignItems: "center" }}>
              <ActivityIndicator size="small" color={bt.primary} />
              <Text style={{ fontSize: 12, fontWeight: "600", color: bt.muted, marginTop: 8 }}>Loading requests…</Text>
            </View>
          ) : filteredRequests.length === 0 ? (
            <View style={{ paddingVertical: 44, alignItems: "center", paddingHorizontal: 20 }}>
              <View style={{ marginBottom: 12 }}>
                {activeFilter === "PENDING"
                  ? <View style={{ width: 52, height: 52, borderRadius: 17, backgroundColor: GOOD.bg, alignItems: "center", justifyContent: "center" }}><CheckCircle2 size={22} color={GOOD.fg} /></View>
                  : <IconTile Icon={Inbox} size={52} />}
              </View>
              <Text style={{ fontSize: 15, fontWeight: "800", color: bt.dark }}>{activeFilter === "PENDING" ? "All caught up" : "Nothing here"}</Text>
              <Text style={{ fontSize: 12.5, fontWeight: "500", color: bt.muted, textAlign: "center", marginTop: 4 }}>
                {searchQuery ? "No request matches the search." : isAdminView ? `No ${activeFilter === "HISTORY" ? "decided" : activeFilter.toLowerCase()} requests in this period.` : `You have no ${activeFilter === "HISTORY" ? "decided" : activeFilter.toLowerCase()} requests.`}
              </Text>
            </View>
          ) : (
            filteredRequests.map(row)
          )}
        </View>
      </View>
      <View style={{ width: 380 }}><View style={bezel}>{pane}</View></View>
    </View>
  );

  const section = (title: string, sub: string, body: React.ReactNode, switcher?: React.ReactNode) => (
    <View style={[card, { padding: 18 }]}>
      <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 10, marginBottom: 14 }}>
        <View style={{ flex: 1, minWidth: 220 }}>
          <Text style={{ fontSize: 15.5, fontWeight: "800", color: bt.dark }}>{title}</Text>
          <Text style={{ fontSize: 12, fontWeight: "500", color: bt.muted, marginTop: 2 }}>{sub}</Text>
        </View>
        {switcher}
      </View>
      {body}
    </View>
  );

  const punchesView = section(
    group === "leave" ? "Punched permissions" : "Punched OD",
    "Start / End punches staff made from the app. Verify the time and the location.",
    isAdminView
      ? <Permissionpunchapprovalspanel kind={group === "leave" ? "PERMISSION" : "OD"} adminId={approverName} onChanged={loadCounts} highlightId={highlightId} />
      : <Permissionpunchmypanel empId={String(currentUserId || "")} kind={group === "leave" ? "PERMISSION" : "OD"} />,
  );

  const checkView = section(
    coSub === "checkin" ? "Late check-in requests" : "Missed check-out requests",
    coSub === "checkin" ? "Staff who asked to correct a late or missed check-in." : "Staff who forgot to check out and asked for the time to be set.",
    isAdminView
      ? (coSub === "checkin"
        ? <CheckinApprovalsPanel adminId={approverName} onChanged={loadCheckoutPending} highlightId={highlightId} />
        : <CheckoutApprovalsPanel adminId={approverName} onChanged={loadCheckoutPending} />)
      : (coSub === "checkin"
        ? <CheckinRequestsPanel empId={String(currentUserId || "")} />
        : <CheckoutRequestsPanel empId={String(currentUserId || "")} onOpenAttendance={() => navigation?.navigate?.("Attendance")} />),
    wSeg([{ key: "checkin", label: "Late check-in" }, { key: "checkout", label: "Missed check-out" }], coSub, (k) => setCoSub(k as any)),
  );

  // ---- header: theme gradient card, group tiles floating over its lower edge
  const glassW = (s: any) => ({ width: 44, height: 44, borderRadius: 15, alignItems: "center" as const, justifyContent: "center" as const, backgroundColor: s.hovered ? "rgba(255,255,255,0.18)" : "rgba(255,255,255,0.10)", borderWidth: 1, borderColor: "rgba(255,255,255,0.16)" });
  const webHero = (
    <View style={{ marginBottom: 18 }}>
      <LinearGradient colors={f.heroGradient} locations={[0, 0.55, 1]} start={{ x: 0.15, y: 0 }} end={{ x: 0.85, y: 1 }}
        style={{ borderRadius: 28, paddingTop: 22, paddingBottom: 78, paddingHorizontal: 24, overflow: "hidden" }}>
        <LinearGradient pointerEvents="none" colors={[alpha(bt.accent, 0.26), alpha(bt.accent, 0)]} start={{ x: 1, y: 0 }} end={{ x: 0.55, y: 0.9 }}
          style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }} />
        <View style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
          <Pressable onPress={goBackWeb} accessibilityRole="button" accessibilityLabel="Back" style={glassW}><ChevronLeft size={19} color="#FFFFFF" /></Pressable>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={{ fontSize: 25, lineHeight: 31, fontWeight: "800", letterSpacing: -0.5, color: "#FFFFFF" }} numberOfLines={1}>
              {isAdminView ? "Approval Queue" : "My Requests"}
            </Text>
            <Text style={{ fontSize: 13, fontWeight: "500", color: "rgba(255,255,255,0.74)", marginTop: 2 }} numberOfLines={1}>
              {isAdminView
                ? (totalWaiting > 0 ? `${totalWaiting} request${totalWaiting === 1 ? "" : "s"} waiting for you` : "Nothing waiting · all caught up")
                : "Track your leave, permission, OT, OD and claims"}
            </Text>
          </View>
          {!isAdminView ? (
            <Pressable onPress={() => navigation?.navigate?.("Apply")} accessibilityRole="button" style={[{ borderRadius: 15 }, f.accentGlow]}>
              <LinearGradient colors={f.accentGradient} start={{ x: 0, y: 0 }} end={{ x: 0, y: 1 }} style={{ height: 44, paddingLeft: 14, paddingRight: 16, borderRadius: 15, flexDirection: "row", alignItems: "center", gap: 7 }}>
                <Send size={15} color={bt.onAccent} />
                <Text style={{ fontSize: 13.5, fontWeight: "800", color: bt.onAccent }}>New request</Text>
              </LinearGradient>
            </Pressable>
          ) : null}
          <Pressable onPress={fetchInbox} accessibilityRole="button" accessibilityLabel="Refresh" style={glassW}><RotateCw size={18} color="#FFFFFF" /></Pressable>
        </View>
      </LinearGradient>

      <View style={[bezel, { marginTop: -58, marginHorizontal: 18 }]}>
        <View style={{ flexDirection: "row", gap: 6, padding: 8, borderRadius: 24, backgroundColor: bt.card, borderWidth: 1, borderColor: f.hairline }}>
          {GROUP_UI.map((g) => {
            const n = g.id === "checkout" ? (isAdminView ? counts.checkout : 0) : tally[g.id] || 0;
            const on = group === g.id;
            const plainHint = g.id === "checkout" && !isAdminView;
            const hint = plainHint ? g.hint : n > 0 ? `${n === 1 ? "1 request" : `${n} requests`} ${isAdminView ? "waiting" : "pending"}` : "All clear";
            const box = { flexDirection: "row" as const, alignItems: "center" as const, gap: 12, paddingVertical: 12, paddingHorizontal: 14, borderRadius: 18 };
            const inner = (
              <>
                <View style={{ width: 42, height: 42, borderRadius: 14, alignItems: "center", justifyContent: "center", backgroundColor: on ? "rgba(255,255,255,0.16)" : bt.cardTint }}>
                  {g.icon(on ? "#FFFFFF" : bt.primary)}
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={{ fontSize: 13.5, fontWeight: "800", color: on ? "#FFFFFF" : bt.dark }} numberOfLines={1}>{g.label}</Text>
                  <Text style={{ fontSize: 11.5, fontWeight: "600", color: on ? "rgba(255,255,255,0.75)" : !plainHint && n > 0 ? WAIT.fg : bt.muted }} numberOfLines={1}>{hint}</Text>
                </View>
                <Text style={{ fontSize: 24, lineHeight: 30, fontWeight: "800", letterSpacing: -0.4, color: on ? "#FFFFFF" : bt.dark }}>{n}</Text>
              </>
            );
            return (
              <Pressable key={g.id} onPress={() => changeGroupWeb(g.id)} accessibilityRole="button" accessibilityState={{ selected: on }}
                style={(s: any) => [{ flex: 1, minWidth: 0, borderRadius: 18 }, on ? f.primaryGlow : null, !on && s.hovered ? { backgroundColor: bt.canvas } : null]}>
                {on ? (
                  <LinearGradient colors={[bt.primary, bt.primaryDark]} start={{ x: 0, y: 0 }} end={{ x: 0, y: 1 }} style={box}>{inner}</LinearGradient>
                ) : (
                  <View style={box}>{inner}</View>
                )}
              </Pressable>
            );
          })}
        </View>
      </View>
    </View>
  );

  return (
    // nativeID: the website's shared stylesheet leaves this page in the company font (see webDesktopStyles.web.ts)
    <View nativeID="paycore-themed" style={{ flex: 1, backgroundColor: bt.canvas }}>
      <ScreenContainer>
        {webHero}

        {group === "checkout" ? checkView : (
          <>
            {(group === "leave" || group === "otod") && (
              <View style={{ flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 14 }}>
                {wChip("requests", group === "leave" ? "Leave & permission requests" : "OT & OD requests", subView === "requests", () => setSubView("requests"), pendingCount)}
                {wChip("punches", group === "leave" ? "Punched permissions" : "Punched OD", subView === "punches", () => setSubView("punches"), isAdminView ? punchN : undefined)}
                {subView === "requests" && isAdminView && punchN > 0 && (
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 6, height: 30, paddingHorizontal: 12, borderRadius: 999, backgroundColor: WAIT.bg }}>
                    <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: "#E0A21A" }} />
                    <Text style={{ fontSize: 12.5, fontWeight: "700", color: WAIT.fg }}>{punchN} punched {group === "leave" ? "permission" : "OD"}{punchN === 1 ? "" : "s"} to verify</Text>
                  </View>
                )}
              </View>
            )}
            {subView === "punches" && (group === "leave" || group === "otod") ? punchesView : queue}
          </>
        )}
      </ScreenContainer>

      {toast && (
        <View pointerEvents="none" style={{ position: "absolute", left: 0, right: 0, bottom: 28, alignItems: "center", paddingHorizontal: 16 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: bt.dark, borderRadius: 14, paddingHorizontal: 16, paddingVertical: 12, maxWidth: 560 }}>
            <CheckCircle2 size={16} color="#4ADE80" />
            <Text style={{ fontSize: 13, fontWeight: "600", color: "#fff", flexShrink: 1 }}>{toast}</Text>
          </View>
        </View>
      )}
    </View>
  );
}
